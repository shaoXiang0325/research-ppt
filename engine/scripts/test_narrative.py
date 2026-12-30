"""Small paper-neutral integration tests for planned and legacy drafts."""
import json
from pathlib import Path
import tempfile
import unittest

import pymupdf
from narrative import plan, KINDS
from story import main, review, evidence


class Narrative(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root=Path(tmp.name)
        self.pdf=root/'paper.pdf'
        with pymupdf.open() as d:
            for text in ['Existing methods can be difficult to use when documents are incomplete.',
                         'Hidden tokens corrode local matches.',
                         'References\nSmith. A representation.',
                         'International Conference on Learning Representations.',
                         'A. Additional results\nWe compare against a baseline on the task of recovering missing tokens.']:
                d.new_page().insert_textbox((40,30,440,420),text)
            d.save(self.pdf)
        self.packet=evidence(self.pdf)
        def node(title,**kwargs):
            return dict(title=title,lead='What about '+title+'?',refs=['p1-1'],**kwargs)
        self.logic=dict(sha256=self.packet['sha256'],minutes=10,kind='method',audience='students',
            opening=node('Can we match short texts?',example='An incomplete text'),
            gap=node('Missing letters',prior='Exact comparison',obstacle='No complete key'),
            idea=node('Use partial words',insight='A word may survive'),
            methods=[node('Compare fragments',why='Gaps break whole matches',how='Index fragments')],
            tests=[node('Test '+p,purpose=p,contrast='Complete vs partial',result='Long matches recovered',
                        limit='Only sampled languages') for p in ['main','mechanism','transfer','alternative','extra']],
            close=node('What transfers',answer='Overlap can suffice',limit='Distinctive words needed'))

    def draft(self):
        result=plan(self.packet,self.logic)
        for card in result['cards']:
            card.update(body='Short fragments can identify the source.',cue='Short fragments',
                        notes='A matching word can sometimes recover the missing context.')
        return result

    def test_kinds_budget(self):
        for kind in KINDS:
            for minutes,n in [(3,1),(7,2),(10,3),(16,4)]:
                self.logic.update(kind=kind,minutes=minutes)
                d=self.draft()
                self.assertEqual(sum(c['duration'] for c in d['cards']),minutes*60)
                self.assertEqual(len(d['deferred']),5-n)
                self.assertEqual(d['cards'][-1]['bridge'],'')
                self.assertEqual(d['cards'][-2]['bridge'],self.logic['close']['lead'])

    def test_main_protected_even_when_last(self):
        self.logic['minutes']=4
        self.logic['tests'].reverse()
        self.assertEqual(self.draft()['cards'][-2]['title'],'Test main')

    def test_missing_motivation_and_bad_evidence(self):
        step=self.logic['methods'][0]
        step['why']=''
        with self.assertRaisesRegex(ValueError,'why'): self.draft()
        step.update(why='Hard case',refs=['p4-1'])
        with self.assertRaisesRegex(ValueError,'refs'): self.draft()

    def test_reject_drift(self):
        for key in ('title','cue','duration','refs','bridge','id'):
            d=self.draft()
            d['cards'][1][key]='phantom change'
            with self.assertRaisesRegex(ValueError,'Card 2'): review(self.packet,d)

    def test_cited_pages_and_bibliography(self):
        rich=evidence(self.pdf,[2,4,5])
        ids=[r['id'] for r in rich['evidence']]
        self.assertEqual(ids.count('p2-1'),1)
        self.assertFalse(any(r['page']==4 for r in rich['evidence']))
        self.assertTrue(any(r['page']==5 for r in rich['evidence']))
        with self.assertRaises(ValueError): evidence(self.pdf,[6])

    def test_plan_to_audit(self):
        paths=[str(self.pdf.with_name(k+'.json')) for k in ['logic','blank','filled','talk','audit']]
        logic,blank,filled,talk,audit=paths
        self.logic['pages']=[2]
        self.logic['gap']['refs']=['p2-1']
        Path(logic).write_text(json.dumps(self.logic), encoding='utf-8')
        main(['--plan',str(self.pdf),logic,blank])
        d=json.loads(Path(blank).read_text(encoding='utf-8'))
        for card in d['cards']:
            card.update(body='Some missing text',cue='missing text',notes='The matching procedure compares surviving fragments.')
        Path(filled).write_text(json.dumps(d), encoding='utf-8')
        main([str(self.pdf),filled,talk,'--audit',audit])
        slides=json.loads(Path(talk).read_text(encoding='utf-8'))['slides']
        self.assertTrue(slides[0]['notes'].endswith(d['cards'][1]['lead']))
        self.assertEqual(sum(s['duration'] for s in slides),600)
        self.assertTrue(json.loads(Path(audit).read_text(encoding='utf-8'))['passed'])
        with self.assertRaises(FileExistsError): main(['--plan',str(self.pdf),logic,blank])

    def illustrated(self):
        self.logic.update(visual=True, language='zh-CN',
            contributions=[dict(name='Hidden tokens', meaning='遮蔽局部词元', at='idea', ref='p2-1')],
            terms=[dict(name='SVR',meaning='局部语义恢复')])
        self.packet=evidence(self.pdf,[2])
        d=self.draft()
        c=d['cards']
        c[1].update(body='SVR 与 VLM 共用 harness', cue='SVR 与 VLM',
                    visual=dict(kind='parallel',rows=[['甲','局部','缺失'],['乙','全局','完整']]))
        c[2].update(visual=dict(kind='flow',rows=[['定位','局部'],['遮掩','匹配'],['恢复','SVR']]))
        c[3].update(visual=dict(kind='example',rows=[['全败','----','无差别'],['混合','++--','有差别']]))
        return d

    def test_visual_story_projection_and_stability(self):
        d=self.illustrated()
        audit=dict(cards=[])
        slides=review(self.packet,d,audit=audit)['slides']
        self.assertEqual([s['diagram']['kind'] for s in slides[1:4]],['parallel','flow','example'])
        self.assertEqual(slides[1]['summary'],'SVR（局部语义恢复） 与 VLM 共用 harness')
        self.assertEqual(slides[2]['caption'],'Hidden tokens — 遮蔽局部词元')
        self.assertIn('p2-1',str(slides[2]['sources']))
        self.assertEqual(audit['narrative']['terms'][0]['page'],2)
        self.assertEqual(audit['narrative']['pages'][1]['cue'],'SVR（局部语义恢复） 与 VLM')
        self.assertEqual(review(self.packet,d)['slides'],slides)

    def test_diagram_claims_and_omissions(self):
        d=self.illustrated()
        d['cards'][2]['visual']['rows'][0][1]='准确率 97%'
        with self.assertRaisesRegex(ValueError,'absent'):review(self.packet,d)
        d=self.illustrated()
        d['cards'][3]['visual']=None
        with self.assertRaisesRegex(ValueError,'methods'):review(self.packet,d)
        d=self.illustrated()
        d['cards'][3]['visual']['rows'][0][1]='+--'
        with self.assertRaisesRegex(ValueError,'equal-length'):review(self.packet,d)

    def test_contribution_source_and_location(self):
        for attr,value in [('name','Invented'), ('at','tests[0]'), ('ref','p1-1')]:
            d=self.illustrated()
            d['logic']['contributions'][0][attr]=value
            with self.assertRaisesRegex(ValueError,'contribution'):review(self.packet,d)
        d=self.illustrated()
        d['logic']['contributions']=[]
        with self.assertRaisesRegex(ValueError,'contributions'):review(self.packet,d)

    def test_named_contribution_index(self):
        with pymupdf.open() as doc:
            doc.new_page().insert_textbox((60,60,480,500),'We introduce a Local Query Index (LQI) for retrieval under partial observation.')
            doc.save(self.pdf)
        data=evidence(self.pdf)
        self.assertEqual(data['contributionCandidates'][0],dict(ref='p1-1',names=['LQI']))
        self.assertEqual(sum(r['id']=='p1-1' for r in data['evidence']),1)

    def test_cover_identity_survives_story_separately_from_the_optional_sentence(self):
        d=self.illustrated()
        d['logic']['paper']=dict(name='TraceNet',institution='MIT',venue='ICLR',year=2026)
        d['cards'][0].update(body='',cue='match short texts')
        audit=dict(cards=[])
        cover=review(self.packet,d,audit=audit)['slides'][0]
        self.assertEqual(cover['paper'],dict(name='TraceNet',institution='MIT',venue='ICLR',year='2026'))
        self.assertEqual(audit['narrative']['paper'],cover['paper'])
        self.assertNotIn('subtitle',cover)
        self.assertIn('matching word',cover['notes'])
        d['cards'][0]['body']='让残缺的词也能参与匹配。'
        self.assertEqual(review(self.packet,d)['slides'][0]['paper']['keyLine'],d['cards'][0]['body'])
        for body in ['第一句。第二句。','覆盖率 82%','匹配'*15,'TraceNet']:
            d['cards'][0]['body']=body
            with self.assertRaisesRegex(ValueError,'[Cc]over'):
                review(self.packet,d)

    def test_paper_labels_are_short_and_do_not_infer_publication(self):
        from story import cover_hints
        from narrative import paper_info
        self.assertEqual(cover_hints({'title':'Wrong'},'References: ICLR 2025'),{})
        stamp='Short title\narXiv:2411.12345v2 [cs.LG] 3 Jan 2025'
        self.assertEqual(cover_hints({'title':'Short title'}, stamp),
                         dict(title='Short title',preprint='2411.12345v2',year='2025'))
        self.assertEqual(cover_hints({},'1ABC 2XYZ\nABC University <a@example.org>\n1浙江大学')['affiliationLines'],
                         ['1ABC 2XYZ','1浙江大学'])
        self.assertEqual(paper_info({'name':'ViT'}),{'name':'ViT'})
        for extra in [dict(year='202X'),dict(venue='ICLR 2026'),dict(institution='MIT、CMU'),
                      dict(venue='arXiv:2411.12345'),dict(author='Full list'),dict(name='6/10')]:
            with self.assertRaises(ValueError):
                paper_info({'name':'TraceNet',**extra})

    def test_visual_plan_requests_a_name_and_preserves_legacy_story_input(self):
        d=self.illustrated()
        self.assertIn('subtitle',review(self.packet,d)['slides'][0])
        path=self.pdf.with_suffix('.json')
        out=self.pdf.with_name('planned.json')
        logic=dict(d['logic'],pages=[2])
        args=['--plan',str(self.pdf),str(path),str(out),'--visual']
        path.write_text(json.dumps(logic), encoding='utf-8')
        with self.assertRaisesRegex(ValueError,'Add paper'):
            main(args)
        self.assertFalse(out.exists())
        logic.update(paper={'name':'TraceNet'})
        path.write_text(json.dumps(logic), encoding='utf-8')
        main(args)
        planned=json.loads(out.read_text(encoding='utf-8'))
        self.assertEqual(planned['logic']['paper'],logic['paper'])
        self.assertEqual(planned['logic']['terms'],logic['terms'])
        self.assertEqual(planned['cards'][0]['body'],'')
