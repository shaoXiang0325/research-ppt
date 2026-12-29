"""Synthetic chart crops. These tests do not need a system OCR provider."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main, mock

import pymupdf as fitz

import legend
import legend_ocr


class LegendTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory(prefix='scholar-legend-')
        self.addCleanup(tmp.cleanup)
        self.file = Path(tmp.name)/'chart.png'
        self.pdf = fitz.open()
        self.addCleanup(self.pdf.close)
        self.page = self.pdf.new_page(width=400, height=240)
        for text, y, color in [('Example B', 105, (1, 0, 0)), ('Example A', 134, (0, 0, 1))]:
            self.page.insert_text((210, y), text, fontsize=16)
            self.page.draw_line((165, y-6), (195, y-6), color=color, width=3,
                                dashes='[6 4] 0' if y == 105 else None)
        self.clip = fitz.Rect(20, 18, 380, 220)
        self.page.get_pixmap(clip=self.clip, dpi=144).save(self.file)

    def test_pdf_coordinates_and_actual_colors(self):
        with mock.patch.object(legend_ocr, 'recognize', side_effect=AssertionError):
            data = legend.detect_legend(self.page, self.clip, self.file)
        self.assertEqual(data['method'], 'pdf-text')
        self.assertEqual([(k['label'], k['color'], k['style']) for k in data['entries']],
                         [('Example B', 'FF0000', 'dashed'), ('Example A', '0000FF', 'solid')])
        self.assertAlmostEqual(data['entries'][0]['markerBox'][0], (165-20)/360, places=2)
        self.assertAlmostEqual(data['entries'][1]['labelBox'][0], (210-20)/360, places=2)
        self.assertTrue(all(k['verification'] == 'pdf-stroke' and k['layout'] == 'column'
                            for k in data['entries']))

    def test_single_row_and_grid_keep_local_styles(self):
        for rows in (1, 2):
            page = self.pdf.new_page(width=400, height=210)
            for r in range(rows):
                for col, name in enumerate(('A', 'B')):
                    x, y = 65+165*col, 80+30*r
                    page.insert_text((x, y), name+str(r), fontsize=16)
                    page.draw_line((x-40, y-6), (x-10, y-6), width=3,
                                   color=(.8,0,0) if col else (0,0,1),
                                   dashes='[9 5] 0' if r else None)
            page.get_pixmap(dpi=144).save(self.file)
            out = legend.detect_legend(page, page.rect, self.file)
            self.assertEqual(len(out['entries']), 2*rows)
            for key in out['entries']:
                self.assertEqual(key['layout'], 'grid' if rows == 2 else 'row')
                self.assertEqual(key['verification'], 'pdf-stroke')
                self.assertEqual(key['style'], 'dashed' if key['label'][1] == '1' else 'solid')
                self.assertEqual(key['color'], 'CC0000' if key['label'][0] == 'B' else '0000FF')

    def test_unique_endpoints_only(self):
        page = self.pdf.new_page(width=400, height=240)
        def read():
            page.get_pixmap(dpi=144).save(self.file)
            return legend.detect_legend(page, page.rect, self.file)['entries']
        for text, y, color in [('Small', 110, (0,0,1)), ('Large', 180, (1,0,0))]:
            x = 350 - fitz.get_text_length(text, fontsize=16)
            page.insert_text((x, y-10), text, fontsize=16)
            page.draw_polyline([(25,y-80),(99,y-30),(160,y),(302,y-4),(350,y)],
                               color=color, width=2)
        keys = read()
        self.assertEqual([(k['label'],k['color'],k['layout']) for k in keys],
                         [('Small','0000FF','endpoint'), ('Large','FF0000','endpoint')])
        # A third curve ends just beneath the first label. No unique group.
        page.draw_polyline([(25,30),(99,75),(155,128),(302,114),(350,112)],
                           color=(0,.7,0), width=2)
        self.assertEqual(read(), [])

    def test_single_stroke_without_neighbor_or_unrelated_curve_is_not_a_legend(self):
        page = self.pdf.new_page(width=400, height=240)
        page.insert_text((160,110), 'Solitary', fontsize=16)
        page.draw_line((125,104), (152,104), color=(1,0,0), width=3)
        page.insert_text((100,180), 'Unrelated', fontsize=16)
        page.draw_polyline([(25,120),(90,155),(205,174),(300,178)], color=(0,.7,0), width=2)
        page.get_pixmap(dpi=144).save(self.file)
        self.assertEqual(legend.detect_legend(page, page.rect, self.file)['entries'], [])

    def test_actual_key_must_align_with_another_key(self):
        lines = list(legend._pdf_lines(self.page, self.clip))
        image = fitz.Pixmap(str(self.file))
        self.assertFalse(legend._keys(image, lines[:1]))
        lines[1]['confidence'] = .25
        self.assertFalse(legend._keys(image, lines))
        lines[1]['confidence'] = 1.0
        lines[1]['box'][0] = .82
        self.assertFalse(legend._keys(image, lines))

    def test_no_ocr_and_bullet_prefix(self):
        lines = list(legend._pdf_lines(self.page, self.clip))
        image_page = self.pdf.new_page(width=360, height=202)
        image_page.insert_image(image_page.rect, filename=str(self.file))
        def run():
            return legend.detect_legend(image_page, image_page.rect, self.file)
        with mock.patch.dict(os.environ, SCHOLAR_LEGEND_OCR='off'):
            self.assertEqual(run()['status'], 'disabled')
        with mock.patch.dict(os.environ, SCHOLAR_LEGEND_OCR='auto'):
            with mock.patch.object(legend_ocr, 'recognize', return_value=('none', [])):
                self.assertEqual(run()['status'], 'unavailable')
            lines[0]['text'] = '• Example B'
            lines[0]['box'][0] -= .05
            with mock.patch.object(legend_ocr, 'recognize', return_value=('vision', lines)):
                self.assertEqual([e['label'] for e in run()['entries']], ['Example B', 'Example A'])

    def test_tesseract_words_share_a_line(self):
        tsv = ('headers\n5\t1\t1\t1\t1\t1\t50\t40\t25\t10\t96\tModel\n'
               '5\t1\t1\t1\t1\t2\t80\t40\t10\t10\t92\tA')
        self.assertEqual(list(legend_ocr._tess_lines(tsv, 100, 100)),
                         [dict(text='Model A', confidence=.92, box=[.5, .4, .9, .5])])


if __name__ == '__main__':
    main()
