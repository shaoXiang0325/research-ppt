"""Offline smoke tests for figure-relative context and conservative crop selection."""
from __future__ import annotations

from unittest import TestCase, main

import pymupdf as fitz

from figure_review import Projection, pdf_text
from structure import focus_regions


class StructureTests(TestCase):
    def setUp(self):
        self.pdf = fitz.open()
        self.addCleanup(self.pdf.close)

    def ladder(self):
        p = self.pdf.new_page(width=300, height=200)
        for x in (50, 250):
            p.draw_line((x, 34), (x, 165), width=1)
        for y in (34, 100, 165):
            p.draw_line((81, y), (219, y), width=1)
            for x in (50, 250):
                p.draw_rect((x-31, y-13, x+31, y+13), fill=(.8, .8, .8))
                p.insert_text((x-20, y+4), 'Node', fontsize=5)
        return p

    @staticmethod
    def evaluate(p, scale=1.5, kind='vector', small=True, extra=()):
        profile = Projection(p, p.rect)
        spans = pdf_text(p, p.rect, scale) + list(extra)
        segments = profile.split(p.rect, spans, scale) if small else []
        return focus_regions(p, p.rect, profile, spans, scale, kind, segments, small)

    def test_crosslinks_overlap_and_text_coverage(self):
        p = self.ladder()
        results = self.evaluate(p)
        self.assertEqual(len(results), 2)
        upper, lower = results
        self.assertEqual([upper[2]['edges'], lower[2]['edges']], [['bottom'], ['top']])
        self.assertLess(lower[0].y0, 100)
        self.assertGreater(upper[0].y1, 100)
        for box, _, context in results:
            self.assertEqual(context['mode'], 'connector')
            self.assertEqual(context['axis'], 'y')
            self.assertEqual(context['crossings'], 2)
            self.assertEqual(box.x0, 0)
            self.assertEqual(box.x1, p.rect.width)
            for index, dimension in enumerate([300, 200, 300, 200]):
                self.assertAlmostEqual(context['rect'][index], box[index]/dimension, places=5)
        for label, _, _ in pdf_text(p, p.rect, 1):
            self.assertTrue(any(label in box for box, _, _ in results))
            self.assertFalse(any(label.intersects(box) and label not in box for box, _, _ in results))

    def test_avoid_tight_labels_and_low_gain(self):
        p = self.ladder()
        self.assertEqual(self.evaluate(p, scale=2.5), [])
        self.assertEqual(self.evaluate(p, small=False), [])
        blocking = [(fitz.Rect(10, 40, 30, 100), 7, 'rotated label')]
        self.assertEqual(self.evaluate(p, extra=blocking), [])

    def test_dashed_link_is_not_an_independent_panel_boundary(self):
        for angle in (0, 90):
            p = self.pdf.new_page(width=300, height=140)
            for x in (10, 177):
                p.draw_rect((x, 10, x+113, 130), fill=(.9, .9, .9))
            p.draw_line((123, 70), (177, 70), width=1, dashes='[2 5] 0')
            p.set_rotation(angle)
            results = self.evaluate(p)
            self.assertEqual(len(results), 2)
            for box, _, context in results:
                self.assertEqual(context['mode'], 'dashed')
                self.assertEqual(context['axis'], 'y' if angle else 'x')
                self.assertEqual(context['crossings'], 1)
                self.assertIn(box, p.rect)
            self.assertTrue(results[0][0].intersects(results[1][0]))
            if angle == 0:
                # The whitespace-only split would pass its 1.15 threshold,
                # but with a locator the gain falls short of 1.2.
                self.assertIsNone(self.evaluate(p, scale=2.66))

    def test_tall_embedded_diagram_and_flat_bitmap(self):
        p = self.pdf.new_page(width=150, height=300)
        p.draw_line((75, 40), (75, 260), width=1)
        for y in (40, 78, 146, 220, 260):
            p.draw_rect((40, y-10, 110, y+10), fill=(.8, .8, .8))
        pixels = p.get_pixmap(matrix=fitz.Matrix(4, 4))
        page = self.pdf.new_page(width=150, height=300)
        page.insert_image(page.rect, pixmap=pixels)
        results = self.evaluate(page, kind='raster', small=False)
        self.assertEqual(len(results), 2)
        self.assertTrue(all(box.width == 150 for box, _, _ in results))
        pixels.clear_with(160)
        page = self.pdf.new_page(width=150, height=300)
        page.insert_image(page.rect, pixmap=pixels)
        self.assertEqual(self.evaluate(page, kind='raster', small=False), [])

    def test_plain_panel_gutter_keeps_original_behavior(self):
        p = self.pdf.new_page(width=300, height=140)
        for x in (10, 177):
            p.draw_rect((x, 10, x+113, 130), fill=(.9, .9, .9))
        self.assertEqual(len(Projection(p, p.rect).split(p.rect, [], 1.5)), 2)
        self.assertEqual(self.evaluate(p), [])


if __name__ == '__main__':
    main()
