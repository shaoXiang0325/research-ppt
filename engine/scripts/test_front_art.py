"""A panel can be reused by another PDF edition with a different xref map."""
import unittest
from unittest.mock import patch
from pathlib import Path
import tempfile
import pymupdf as fitz
from front_art import find_front
from figure_review import FileBudget

class FrontTest(unittest.TestCase):
    def page(self, covered=False, caption='Generated samples from a model.'):
        doc=fitz.open()
        page=doc.new_page()
        pix=fitz.Pixmap(fitz.csRGB,fitz.IRect(0,0,600,600),False)
        pix.clear_with(90)
        ref=page.insert_image((90,100,320,330),stream=pix.tobytes())
        if covered:
            page.insert_text((95,300),'ROI')
        page.insert_text((90,351),'Figure 2: '+caption)
        return doc,ref

    def runart(self, doc, ref, entry=None, fields=None):
        plan={'slides':[dict(type='cover',title='CNN 如何识别图像？',**(fields or {}))]}
        q={'image':'paper.png','sourcePage':1,'layers':[{'xref':ref}],'bounds':[0.1,.78,.9,.84]}
        with tempfile.TemporaryDirectory() as d:
            return find_front(doc,plan,[entry or q],FileBudget(Path(d)),720)

    def test_unique_caption_preserves_origin(self):
        d,ref=self.page()
        with d:
            art=self.runart(d,ref)
            self.assertEqual(art['figure'],'2')
            self.assertEqual(art['xref'],ref)
            self.assertIsNone(self.runart(d,ref,fields={'locked':True}))
            self.assertIsNone(self.runart(d,ref,fields={'coverStyle':'classic'}))
            self.assertIsNone(self.runart(d,ref,fields={'image':'manual.png'}))
            self.assertIsNone(self.runart(d,ref,entry={'image':'x','sourcePage':1,'layers':[],'bounds':[.1,.1,.8,.5]}))

    def test_caption_search_skips_text_only_pages(self):
        source, ref = self.page()
        scanned = []
        get_text = fitz.Page.get_text
        def scan(page, mode, *args, **kwargs):
            if mode == 'blocks':
                scanned.append(page.number)
            return get_text(page, mode, *args, **kwargs)
        with source, fitz.open() as doc:
            for _ in range(3):
                doc.new_page().insert_text((90, 351), 'Figure 2: Generated samples.')
            doc.insert_pdf(source)
            with patch.object(fitz.Page, 'get_text', scan):
                art = self.runart(doc, ref)
        self.assertEqual(art['page'], 4)
        self.assertEqual(scanned, [3])

    def test_already_used_image_at_another_position(self):
        for page_no in (1, 2):
            doc, ref = self.page()
            with self.subTest(page=page_no), doc:
                page = doc[0] if page_no == 1 else doc.new_page()
                page.insert_image((90, 400, 320, 630), xref=ref)
                # The candidate is eligible until the second occurrence is cited.
                self.assertIsNotNone(self.runart(doc, ref))
                cited = dict(image='crop.png', sourcePage=page_no, bounds=[.1, .45, .6, .8])
                self.assertIsNone(self.runart(doc, ref, entry=cited))

    def test_no_unlabelled_half_of_a_comparison(self):
        doc, ref = self.page()
        with doc:
            other = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 600, 600), False)
            other.clear_with(160)
            doc[0].insert_image((340, 100, 570, 330), stream=other.tobytes())
            self.assertIsNone(self.runart(doc, ref))

    def test_exclude_overlaid_or_ambiguous(self):
        for caption in ('Precision and recall.', 'Generated samples from failure analysis.',
                        'Legend for the plotted series.', 'Diagram of the network.'):
            doc, ref = self.page(caption=caption)
            with self.subTest(caption=caption), doc:
                self.assertIsNone(self.runart(doc, ref))
        doc, ref = self.page(covered=True)
        with doc:
            self.assertIsNone(self.runart(doc, ref))
