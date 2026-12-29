"""Local two-edition PDF fixtures. No external papers, OCR or image packages."""
from hashlib import sha256
from math import sqrt
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase, main

import pymupdf as fitz

from alternate_source import AlternateSource, _errors
from photo_pdf import inventory


def sample(size, kind):
    pixels = bytes((x*3 + y*7 + 95*(c == kind)) % 172 + 80*(c == kind)
                   for y in range(size) for x in range(size) for c in range(3))
    return fitz.Pixmap(fitz.csRGB, size, size, pixels, False)


def fixture(path, tiles, change):
    with fitz.open() as doc:
        cover = doc.new_page(width=300, height=240)
        cover.insert_text((25, 30), 'An unrelated publication' if change == 'title'
                          else 'A synthetic image paper', fontsize=17)
        cover.insert_text((25, 65), 'Someone else' if change == 'author' else 'Example author')
        p = doc.new_page(width=300, height=240)
        xy = fitz.Rect(40, 60, 168, 124)
        if not tiles:
            left = sample(64, 0)
            right = fitz.Pixmap(sample(128, 1), 64., 64.)
            rgb = b''.join(left.samples[i:i+192] + right.samples[i:i+192]
                           for i in range(0, 64*192, 192))
            base = fitz.Pixmap(fitz.csRGB, 128, 64, rgb, False)
            p.insert_image(xy, stream=base.tobytes('png'))
        else:
            p.insert_image((40, 60, 104, 124), stream=sample(64, 0).tobytes('png'))
            right = sample(128, 2 if change == 'changed' else 1)
            if change == 'repeat':
                data = fitz.Pixmap(right, 64., 64.).samples
                rgb = b''.join(b''.join(data[i:i+3]*2 for i in range(j, j+192, 3))*2
                               for j in range(0, len(data), 192))
                right = fitz.Pixmap(fitz.csRGB, 128, 128, rgb, False)
            if change != 'missing':
                shift = 1 if change == 'shift' else 0
                p.insert_image((104+shift, 60, 168+shift, 124), stream=right.tobytes('png'))
            if change == 'overlay':
                p.draw_rect((60, 62, 110, 108), width=2, color=(1, 0, 0))
        p.insert_text((40, 142), 'Figure 9: other' if change == 'caption'
                      else 'Figure 1: same results', fontsize=9)
        doc.save(path)


class AlternateTests(TestCase):
    def test_all_channels_match_direct_error_calculation(self):
        for a, b in ((bytes(256), bytes([255])*256),
                     (bytes(range(256)), bytes(reversed(range(256)))),
                     (bytes(range(256)), bytes((x*73) % 256 for x in range(256)))):
            pairs = list(zip(a, b))
            n = len(a)
            mae = sum(abs(x-y) for x,y in pairs)/n
            rmse = sqrt(sum((x-y)**2 for x,y in pairs)/n)
            power = (n*sum(x*x for x in a)-sum(a)**2)*(n*sum(y*y for y in b)-sum(b)**2)
            r = (n*sum(x*y for x,y in pairs)-sum(a)*sum(b))/sqrt(power) if power else 0.
            self.assertEqual(_errors(a,b), (mae, rmse, r))

    def setUp(self):
        td = TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name)
        self.src = self.root/'article.pdf'
        fixture(self.src, False, None)
        self.budget = SimpleNamespace(out=self.root, total=0)

    def verify(self, change=None, zoom=2):
        alt = self.root/((change or 'verified')+'.pdf')
        fixture(alt, True, change)
        entry = dict(sourceSha256=sha256(self.src.read_bytes()).hexdigest(),
                     kind='raster', layers=[{'native':[128,64]}], worstZoom=zoom,
                     warnings=['bitmap-upscale','raster-source-limited'],
                     replacement=None, details=[])
        with fitz.open(self.src) as doc, AlternateSource(alt) as other:
            p = doc[1]
            crop = fitz.Rect(39, 59, 170, 125)
            ok = other.apply(p, crop, inventory(p), entry, self.budget, 'fig', zoom)
        if not ok:
            self.assertIsNone(entry['replacement'])
            self.assertEqual(entry['layers'], [{'native':[128,64]}])
            self.assertEqual(self.budget.total, 0)
        return entry

    def test_accept_preserving_native_sampling(self):
        result = self.verify()
        audit = result['alternateSource']
        self.assertEqual(audit['status'], 'accepted', audit)
        self.assertEqual((audit['tiles'], audit['improvedTiles'], audit['unchangedTiles']), (2,1,1))
        self.assertEqual(result['worstZoom'], 2)
        self.assertEqual([b['native'] for b in result['layers']], [[64,64],[128,128]])
        self.assertIn('bitmap-upscale', result['warnings'])
        png = self.root/result['replacement']['file']
        self.assertEqual(sha256(png.read_bytes()).hexdigest(), audit['assetSha256'])
        self.assertNotIn(str(self.root), str(audit))

    def test_no_stale_flags_for_small_projection(self):
        result = self.verify(zoom=1)
        self.assertEqual(result['alternateSource']['status'], 'accepted')
        self.assertEqual(result['warnings'], [])

    def test_wrong_edition(self):
        for change in ('title','author','caption'):
            with self.subTest(change=change):
                r = self.verify(change)
                self.assertEqual(r['alternateSource']['status'], 'rejected')

    def test_changed_or_missing_tile_and_geometry(self):
        for change in ('shift','missing','changed','overlay','repeat'):
            with self.subTest(change=change):
                r = self.verify(change)
                self.assertEqual(r['alternateSource']['status'], 'rejected')

    def test_explicit_local_only(self):
        with AlternateSource(None) as a:
            self.assertIsNone(a)
        with self.assertRaises(ValueError):
            with AlternateSource('https://example.invalid/paper.pdf'):
                pass


if __name__ == '__main__':
    main()
