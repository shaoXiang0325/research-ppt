"""Deterministic regressions for grounded talks. No model or network required."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import pymupdf

from claims import check_claims, identifier_index, numbers
from story import evidence, main, review


class ClaimTests(TestCase):
    def check(self, sources, body, title='Result', notes='', other=()):
        rows=[dict(id=str(i),text=s) for i,s in enumerate(list(sources)+list(other))]
        return check_claims(rows[:len(sources)], [title,body,notes], identifier_index({'evidence':rows}))

    def test_swapped_values(self):
        src=['The Alpha-Net system achieves a warping error of 0.0003529.',
             'The sliding-window network, whose best result had a warping error of 0.000420.']
        def claim(a,b):
            return f'Alpha-Net 的翘曲误差为 {a}，滑动窗口网络的翘曲误差为 {b}。'
        a,b='0.0003529','0.000420'
        self.assertFalse(self.check(src,claim(a,b))[0])
        for body in (claim(b,a),claim(b,b)):
            self.assertIn('subject conflict',str(self.check(src,body)[0]))
        self.assertIn('absent',str(self.check(src,claim(a,'0.0007777'))[0]))

    def test_generic_names_and_notes(self):
        src=['Model A accuracy was 83%. Model B accuracy was 91%.']
        self.assertFalse(self.check(src,'模型A准确率为83%，模型B准确率为91%。')[0])
        self.assertIn('subject conflict',str(self.check(src,'Test',notes='模型A准确率为91%')[0]))

    def test_unit_split_metric_and_sign(self):
        cases=[
            (['The latency was 10ms.'],'延迟为10秒','unit conflict'),
            (['Training set FID 3.17. Test set FID 5.24.'],'测试集 FID 3.17','split conflict'),
            (['Precision 90%. Recall 75%.'],'召回率为90%','metric conflict'),
            (['The gain is 18%.'],'提高18个百分点','absent'),
            (['Change of −5.1%.'],'变化为5.1%','absent'),
        ]
        for src,text,reason in cases:
            with self.subTest(text=text):
                self.assertIn(reason,str(self.check(src,text)[0]))
        self.assertFalse(self.check(['The latency was 10 ms.'],'延迟为10毫秒')[0])

    def test_model_identifier_does_not_license_numbers(self):
        self.assertEqual(numbers('GPT-3, ViT-B/16, ResNet-50, GPT-3.5'),set())
        self.assertEqual(numbers('GPT-3 的分数为 3，提升 50%'),{'3','50%'})
        self.assertIn('absent',str(self.check(['ResNet-50 is the reference.'],'分数为50')[0]))
        self.assertIn('identifier',str(self.check(['50 tests.'],'ResNet-50')[0]))
        self.assertIn('identifier',str(self.check(['GPT-3 is used.'],'GPT-33')[0]))

    def test_citation_only_for_identifier(self):
        extra=['We use ResNet-50 with accuracy 80%.']
        errors,_,refs=self.check(['Accuracy 67%.'],'ResNet-50',other=extra)
        self.assertFalse(errors)
        self.assertEqual(refs[0]['id'],'1')
        self.assertIn('absent',str(self.check(['Accuracy 67%.'],'ResNet-50 accuracy 80%',other=extra)[0]))

    def test_uncertainty_and_audit(self):
        s=['It is unclear whether the measure is useful on this task.']
        self.assertIn('certainty',str(self.check(s,' 尚有疑问','测评不适用于新任务')[0]))
        self.assertFalse(self.check(s,'尚有疑问','测评是否不适用？')[0])
        self.assertTrue(self.check(['Often the term can be integrated.'],'Result','无条件成立')[0])
        self.assertTrue(self.check(['The score is 0.15.'],'达到0.15')[1])

    def test_do_not_treat_arbitrary_hyphenated_words_as_models(self):
        s=['A state-of-the-art system achieves 28.4 BLEU.','WMT 2014 results show 31.0 BLEU.']
        self.assertFalse(self.check(s,'WMT 2014 结果为28.4 BLEU')[0])
        s=['The baseline score was 7.4.','The Alpha-Net score was 6.3.']
        self.assertFalse(self.check(s,'从基线的7.4降至6.3')[0])

    def test_context_cannot_authorize_a_number(self):
        row={'id':'p1-2','text':'A finding.','context':'Another comparison reports 30%.'}
        self.assertIn('absent',str(check_claims([row],['Test','结果达到30%',''],{})[0]))

    def test_multiple_plain_references_do_not_request_a_caption(self):
        self.assertFalse(self.check(['Study motivation.', 'Methods.'],'Question')[1])

    def test_identifier_order_does_not_follow_ranking(self):
        rows=[{'page':34,'text':'Problems in GPT-3.'},{'page':1,'text':'GPT-3 overview.'}]
        self.assertEqual(identifier_index({'evidence':rows})['gpt-3']['page'],1)

    def test_restore_qualifier_and_table_caption(self):
        with TemporaryDirectory() as d:
            pdf=Path(d)/'study.pdf'
            with pymupdf.open() as doc:
                for s in [
                    'Often, the term of eq. (3) can be integrated analytically using this method in our experimental results.',
                    'A system achieves a 3.57% error on this image recognition benchmark in our study.',
                    'Models compared in the competition, our public test submission 3.57 Table 5. '
                    'Error rates of ensembles. The top-5 error is on the test set of ImageNet and reported by the test server.']:
                    doc.new_page().insert_textbox((60,60,500,500),s)
                doc.save(pdf)
            packet=evidence(pdf)
            rows={r['id']:r for r in packet['evidence']}
            self.assertIn('Often',rows['p1-2']['context'])
            self.assertIn('top-5',rows['p3-1']['context'])

    def test_strict_length_preserves_source_and_writes_audit(self):
        with TemporaryDirectory() as root:
            pdf,draft,plan,report=[Path(root)/f for f in ['paper.pdf','draft.json','plan.json','review.json']]
            with pymupdf.open() as d:
                d.new_page().insert_textbox((50,50,500,500),
                    'We propose a new method for this difficult problem in our experiments.')
                d.save(pdf)
            p=evidence(pdf)
            data={'sha256':p['sha256'],'cards':[dict(role=r,title=r,body='短文',
                notes='Longer explanatory notes for the presentation.',refs=['p1-1'])
                for r in ['question','method','finding','boundary']]}
            data['cards'][2]['body']='文'*76
            draft.write_text(json.dumps(data, ensure_ascii=False),encoding='utf-8')
            cmd=list(map(str,[pdf,draft,plan,'--audit',report]))
            with self.assertRaisesRegex(ValueError,'exceeds 75'):main(cmd)
            self.assertFalse(plan.exists())
            self.assertEqual(json.loads(draft.read_text(encoding='utf-8')),data)
            result=json.loads(report.read_text(encoding='utf-8'))
            self.assertFalse(result['passed'])
            self.assertEqual(result['cards'][2]['bodyLength'],76)
            with self.assertRaisesRegex(ValueError,'separate'):main(cmd)
            with self.assertRaisesRegex(ValueError,'separate'):main(cmd[:-1]+[str(plan)])
            with self.assertRaisesRegex(ValueError,'260'):review(p,data,max_body=261)
            main(cmd[:3]+['--max-body','76'])
            self.assertEqual(json.loads(plan.read_text(encoding='utf-8'))['slides'][2]['paragraphs'],['文'*76])

    def test_bound_zero_success(self):
        src = ['The final model succeeds in 18 of 30 trials, whereas the base model succeeds in none.']
        for text in ['基座模型 0/30，最终模型 18/30', 'Base model 0/30', '基座 ０／３０']:
            errors, review, _ = self.check(src, text)
            self.assertEqual(errors, [])
            self.assertIn('0/30 at 0', str(review))
        for text in ['最终模型 0/30', '基座 18/30', '基座 0/18', '基座 0/30，耗时0秒',
                     '基座失败 0/30', '基座 0%', '模型A 0/30']:
            with self.subTest(text=text):
                self.assertTrue(self.check(src, text)[0])
        self.assertFalse(self.check(['基座模型在30次试验中无一成功。'], 'Base model 0/30')[0])
        self.assertFalse(self.check(['The final model succeeds in 18 of 30 trials, the base model in none.'],
                                    '基座 0/30')[0])

    def test_do_not_infer_zero_from_irrelevant_or_uncertain_evidence(self):
        for source in ['None of the 30 trials used real data.', 'The base model had no failures in 30 trials.',
                       '30 trials took place. The base model succeeds in none.',
                       'It is not true that the base model succeeds in none of 30 trials.',
                       '基座模型在30次试验中没有失败。']:
            with self.subTest(source=source):
                self.assertTrue(self.check([source], '基座 0/30')[0])
