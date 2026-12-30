"""The PDF reading index must preserve source text and physical-page IDs."""
from unittest import TestCase
from reading import Reading


class ReadingTests(TestCase):
    def test_cross_page_references(self):
        for heading, appendix in [('6. References', 'A. Training details'),
                                  ('Bibliography', 'Appendix B'), ('参考文献', '附录 甲')]:
            r = Reading()
            self.assertEqual(r.prose('Body.\n' + heading + '\nCitation.'), 'Body.\n')
            self.assertEqual(r.prose('Smith, J. A model.\n2023.'), '')
            self.assertEqual(r.prose('Footer\n' + appendix + '\nDetails.'), appendix + '\nDetails.')
            self.assertEqual(r.prose('More details.'), 'More details.')

    def test_unlabelled_and_inline(self):
        r = Reading()
        prose = 'References to prior work are important.\n'
        refs = '[1] Zhu 2018\n[2] Chen 2020\n[3] Wang 2019'
        self.assertEqual(r.prose(prose + refs), prose)
        self.assertEqual(r.prose('Appendix A\nText'), 'Appendix A\nText')
        self.assertIn('Extra data', r.prose('Body\nReferences\nSmith\nAppendix\nExtra data'))

    def test_ignore_article_title_and_restore_single_word_appendix(self):
        r=Reading()
        self.assertEqual(r.prose('References\nA New Method for Training\n'), '')
        self.assertEqual(r.prose('A. Proof\nLemma'), 'A. Proof\nLemma')

    def test_context_is_not_evidence(self):
        r = Reading()
        parts = ['Existing methods require 27 complete observations per participant.',
                 'However, this is difficult when observations are missing.']
        for i, s in enumerate(parts):
            r.add(7, i, s, parts)
        rows = [dict(id='p7-1', page=7, topic='method', text=parts[0])]
        hints = r.extend(rows)
        self.assertEqual(hints['prior'], ['p7-1'])
        self.assertEqual(hints['gap'], ['p7-2'])
        self.assertEqual(rows[1]['text'], parts[1])
        self.assertEqual(rows[1]['context'], parts[0])
        self.assertNotIn('27', rows[1]['text'])
        self.assertEqual(hints, r.extend(rows))
        self.assertEqual(len(rows), 2)

    def test_chinese_multiple_roles_and_bounds(self):
        r = Reading()
        for page in range(1, 20):
            parts = ['现有方法难以处理第%d种缺失样本。'%page,
                     '为此我们采用新方法，通过多次采样改善训练效果。',
                     '实验对比不同模型的预测效果，尚未在新数据集验证。']
            for i, s in enumerate(parts):
                r.add(page, i, s, parts)
        rows = []
        hints = r.extend(rows)
        self.assertEqual(set(hints), {'prior', 'gap', 'insight', 'mechanism', 'test', 'limit'})
        self.assertTrue(all(1 <= len(v) <= 4 for v in hints.values()))
        self.assertEqual(len(rows), 6)
        self.assertEqual(hints['test'], hints['limit'])
        self.assertEqual(hints['insight'], hints['mechanism'])

    def test_neutral_and_incomplete_text(self):
        r = Reading()
        r.add(1, 0, 'This is an ordinary sentence without any signal at all.', [])
        self.assertFalse(any(r.extend([]).values()))
        for i in range(4):
            r.add(1, i, 'We compare different effects of the same treatment %d'%i + ('.' if i else ''), [])
        self.assertEqual(r.extend([])['test'], ['p1-2','p1-3'])
