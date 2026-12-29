"""Host-authored drafts are untrusted data, including suggested references."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import pymupdf
from story import evidence, main, numbers, review


class StoryTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.pdf = Path(tmp.name) / 'study.pdf'
        with pymupdf.open() as doc:
            doc.new_page().insert_textbox((60, 60, 500, 500),
                'We propose a method for a difficult problem in document transcription.')
            doc.new_page().insert_textbox((60, 60, 500, 500),
                'The results show an accuracy of 87.5% for this sample in our experiments.')
            doc.save(self.pdf)
        self.packet = evidence(self.pdf)
        self.draft = dict(sha256=self.packet['sha256'], cards=[
            dict(role=role, title=role, body=('Accuracy was 87.5%.' if i==2 else 'Sample'),
                 notes='This result applies only to the study sample.',
                 refs=[self.packet['evidence'][int(i==2)]['id']])
            for i,role in enumerate(('question','method','finding','boundary'))])

    def test_real_page_locator_and_notes(self):
        slides = review(self.packet, self.draft)['slides']
        self.assertIn('PDF p. 2',slides[2]['sources'][0])
        self.assertIn('study sample',slides[3]['notes'])
        self.assertEqual(slides[0]['type'],'cover')

    def test_preserve_author_typography(self):
        card=self.draft['cards'][1]
        card.update(title='原文，如何核对？',body='方法（对照）',notes='这是一句完整的讲解，包含引号“对照”与全角标点。')
        slide=review(self.packet,self.draft)['slides'][1]
        self.assertEqual((slide['title'],slide['paragraphs'][0],slide['notes']),
                         (card['title'],card['body'],card['notes']))

    def test_pdf_substitution(self):
        self.draft['sha256']='0'*64
        with self.assertRaisesRegex(ValueError,'match'): review(self.packet,self.draft)

    def test_missing_or_hallucinated_locator(self):
        for refs in ([],['p42-3']):
            self.draft['cards'][2]['refs']=refs
            with self.assertRaisesRegex(ValueError,'evidence'): review(self.packet,self.draft)

    def test_wrong_page_or_percentage_in_notes(self):
        self.draft['cards'][3]['notes']='这一结果的准确度为87.5%，需要进一步验证。'
        with self.assertRaisesRegex(ValueError,'absent'): review(self.packet,self.draft)
        self.assertNotEqual(numbers('87.5%'), numbers('87.5'))
        self.assertNotEqual(numbers('−5.1%'), numbers('5.1%'))

    def test_omitted_boundary(self):
        self.draft['cards'][3]['role']='finding'
        with self.assertRaisesRegex(ValueError,'boundary'): review(self.packet,self.draft)

    def test_repeated_script(self):
        self.draft['cards'][0]['body']=self.draft['cards'][0]['notes']
        with self.assertRaisesRegex(ValueError,'explanatory'): review(self.packet,self.draft)

    def test_preserve_existing_output(self):
        target=self.pdf.with_suffix('.json')
        target.write_text('original')
        with self.assertRaises(FileExistsError): main([self.pdf,target])
        self.assertEqual(target.read_text(),'original')

    def test_blank_pdf(self):
        target=self.pdf.with_name('empty.pdf')
        with pymupdf.open() as doc:
            doc.new_page()
            doc.save(target)
        with self.assertRaisesRegex(ValueError,'passages'): evidence(target)
