"""Local regression tests for PDF evidence review. Run with python3 -B."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch

import pymupdf as fitz

from figure_review import Projection, pdf_text, review, sha256, source_meta


class FigureTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory(prefix='scholar-review-')
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.pdf = self.path / 'source.pdf'
        with fitz.open() as d:
            p = d.new_page(width=300, height=120)
            for x in [8, 158]:
                p.draw_rect((x, 8, x+134, 111), width=1)
                for y in [20, 40, 60, 80]:
                    p.insert_text((x+8, y), "Vector label", fontsize=4)
            p = d.new_page(width=300, height=120)
            # One magnified source bitmap, one at native resolution. The PDF
            # crop is rendered at high resolution but still contains both.
            tex = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 80, 80), False)
            tex.clear_with(90)
            p.insert_image((8, 8, 108, 108), stream=tex.tobytes())
            p.insert_image((210, 8, 250, 48), stream=tex.tobytes())
            p.insert_text((8, 117), "Source panels", fontsize=6)
            p = d.new_page(width=300, height=120)
            p.insert_image(p.rect, stream=tex.tobytes(), keep_proportion=False)
            d.save(self.pdf)
        cmd = [sys.executable, '-B', str(Path(__file__).with_name('source_pack.py')),
               str(self.pdf), str(self.path/'fig'), '--target-px', '400']
        for i in (1, 2, 3):
            cmd.extend(['--figure', f'{i}:0,0,1,1'])
        subprocess.run(cmd, check=True, capture_output=True)
        self.manifest = self.path/'fig'/'source.json'
        self.spec = json.loads(self.manifest.read_text())
        self.images = ['fig/'+p['images'][0]['file'] for p in self.spec['pages']]
        self.plan = dict(slides=[dict(type='figure', image=self.images[0]),
                                 dict(type='pair', figures=[dict(image=n) for n in self.images[1:]])])
        self.report = dict(optimization=dict(screen=720), pages=[
            dict(page=1, input=1, pictures=[dict(shown=[540, 216])]),
            dict(page=2, input=2, pictures=[dict(shown=[540, 216]), dict(shown=[540, 216])])])

    def analyze(self, name='out'):
        p, r = self.path/'plan.json', self.path/'report.json'
        p.write_text(json.dumps(self.plan))
        r.write_text(json.dumps(self.report))
        return review(p, r, self.pdf, self.path/name)['figures']

    def test_dpi_hashes_each_written_crop_with_and_without_embedded_images(self):
        tool = str(Path(__file__).with_name('source_pack.py'))
        for extra in ([], ['--dpi', '120', '--images']):
            folder = self.path/('dpi' if extra else 'default')
            subprocess.run([sys.executable, '-B', tool, str(self.pdf), str(folder), '--pages', '2',
                            '--figure', '2:0,0,.5,1', '--figure', '2:.5,0,1,1', *extra],
                           check=True, capture_output=True)
            images = json.loads((folder/'source.json').read_text())['pages'][0]['images']
            self.assertEqual(len(images), 4 if extra else 2)
            self.assertNotEqual(images[-1]['sha256'], images[-2]['sha256'])
            for item in images:
                self.assertEqual(sha256(folder/item['file']), item['sha256'])

    def test_vector_review_skips_bitmap_and_specialized_extensions(self):
        # Use a fresh process. Test discovery itself imports the optional modules.
        plan, report = self.path/'input.json', self.path/'layout.json'
        plan.write_text(json.dumps(dict(slides=self.plan['slides'][:1])))
        report.write_text(json.dumps(dict(pages=self.report['pages'][:1])))
        code = """import sys, json, figure_review
from pathlib import Path
result = figure_review.review(*map(Path, sys.argv[1:]))
assert result['figures'][0]['kind'] == 'vector'
print(json.dumps(sorted(sys.modules)))
"""
        modules = json.loads(subprocess.check_output(
            [sys.executable, '-B', '-c', code, plan, report, self.pdf, self.path/'review'],
            cwd=Path(__file__).resolve().parent))
        self.assertIn('legend', modules)
        self.assertFalse({'legend_ocr', 'table_recovery', 'alternate_source',
                          'raster_source', 'front_art'}.intersection(modules))

    def test_no_pymupdf_diagnostic(self):
        with patch('figure_review.fitz', None), self.assertRaisesRegex(RuntimeError, 'PyMuPDF'):
            self.analyze()

    def test_page_metadata_is_local_but_each_crop_is_verified(self):
        # Both slots use the same image. Changing it between slots must be
        # detected even while the PDF metadata is still in the cache.
        self.plan['slides'][1]['figures'][1]['image'] = self.images[1]
        self.plan['slides'][1]['locked'] = True
        image = (self.path/self.images[1]).resolve()
        original = image.read_bytes()
        scans, reads = [], []
        get_info = fitz.Page.get_image_info
        def scan(page, *args, **kwargs):
            if kwargs.get('xrefs'):
                scans.append(page.number)
            return get_info(page, *args, **kwargs)
        def read(path):
            if path == image:
                reads.append(path)
                if len(reads) == 2:
                    path.write_bytes(b'modified')
            return sha256(path)
        with patch.object(fitz.Page, 'get_image_info', scan), patch('figure_review.sha256', read):
            _, a, b = self.analyze()
            self.assertEqual(a['sourcePage'], 2)
            self.assertIn('figure-source-mismatch', b['warnings'])
            image.write_bytes(original)
            _, a, b = self.analyze('fresh')
            self.assertEqual(a['sourcePage'], b['sourcePage'])
        self.assertEqual(scans.count(1), 2)
        self.assertEqual(len(reads), 4)

    def test_locked_vector_needs_no_projection(self):
        self.plan['slides'] = self.plan['slides'][:1]
        self.plan['slides'][0]['locked'] = True
        self.report['pages'] = self.report['pages'][:1]
        with patch('figure_review.Projection', side_effect=AssertionError('unexpected render')):
            self.assertEqual(self.analyze()[0]['textCount'], 8)

    def test_vector_labels_and_panels(self):
        old = sha256(self.path/self.images[0])
        with patch('figure_review.pdf_text', wraps=pdf_text) as scan:
            v, _, _ = self.analyze()
        self.assertEqual(scan.call_count, 3)  # no additional page scans per panel
        self.assertEqual(v['textCount'], 8)
        self.assertAlmostEqual(v['medianPx'], 7.2, delta=.1)
        self.assertIn('small-figure-text', v['warnings'])
        self.assertEqual(len(v['details']), 2)
        self.assertEqual(v['details'][0]['bounds'][2], v['details'][1]['bounds'][0])
        self.assertEqual(sum(tile['textCount'] for tile in v['details']), 8)
        self.assertGreater(v['replacement']['width'], 600)
        for tile in v['details']:
            self.assertGreater(tile['gain'], 1.5)
            self.assertGreater(tile['medianPx'], v['medianPx'])
            self.assertEqual(sha256(self.path/'out'/tile['file']), tile['sha256'])
        self.assertEqual(sha256(self.path/self.images[0]), old)
        with self.assertRaises(FileExistsError):
            self.analyze()

    def test_pair_native_pixels_and_disclosure(self):
        _, mixed, raster = self.analyze()
        self.assertEqual(mixed['kind'], 'mixed')
        self.assertEqual(raster['kind'], 'raster')
        self.assertEqual([i['slot'] for i in [mixed, raster]], [0, 1])
        self.assertEqual([a['zoom'] for a in mixed['layers']], [2.25, .9])
        self.assertIn('bitmap-upscale', mixed['warnings'])
        self.assertIn('figure-text-unverified', raster['warnings'])
        self.assertIsNone(raster['replacement'])
        self.assertFalse(raster['details'])
        self.report['optimization']['screen'] = 2160
        v, m, _ = self.analyze('4k')
        self.assertEqual(v['shown'], [1620, 648])
        self.assertEqual(v['logicalShown'], [540, 216])
        self.assertEqual(v['medianPx'], 21.6)
        self.assertIn('small-figure-text', v['warnings'])
        self.assertEqual(m['worstZoom'], 6.75)

    def test_reject_modified_assets_mismatched_pdf_and_outside_paths(self):
        self.assertEqual(self.spec['sourceSha256'], sha256(self.pdf))
        (self.path/self.images[0]).write_bytes(b'changed')
        self.assertIn('figure-source-mismatch', self.analyze()[0]['warnings'])
        self.pdf.write_bytes(self.pdf.read_bytes()+b'\n')
        self.assertIn('figure-source-mismatch', self.analyze('other')[1]['warnings'])
        self.assertIsNone(source_meta(self.path, '../image.png'))
        self.plan['slides'][0]['image'] = 'missing.png'
        self.assertIn('figure-source-unavailable', self.analyze('missing')[0]['warnings'])

    def test_locked_and_legacy(self):
        self.spec.pop('sourceSha256')
        for page in self.spec['pages']:
            page['images'][0].pop('sha256')
        self.manifest.write_text(json.dumps(self.spec))
        self.assertEqual(len(self.analyze()[0]['details']), 2)
        self.plan['slides'][0]['locked'] = True
        first = self.analyze('locked')[0]
        self.assertFalse(first['details'])
        self.assertIsNone(first['replacement'])
        self.assertIn('small-figure-text', first['warnings'])

    def test_solid_connections_are_not_cut(self):
        with fitz.open() as d:
            p = d.new_page(width=200, height=100)
            p.draw_line((0,50),(200,50),width=1)
            p.draw_line((100,0),(100,100),width=1)
            self.assertEqual(Projection(p, p.rect).split(p.rect, [], 1), [])

    def test_tick_marks_on_bitmap_edge(self):
        with fitz.open() as d:
            p = d.new_page(width=400, height=200)
            p.draw_rect((376,10,380,190),color=None,fill=(0,0,0))
            for n in range(9):
                p.insert_text((385,20+20*n), str(n), fontsize=6)
            marker = Projection(p, p.rect).ticks(1)
            self.assertTrue(3 <= marker <= 6)


if __name__ == '__main__':
    main()
