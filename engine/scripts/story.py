"""Create a short, local evidence index and verify host-written research talks."""
import hashlib
import json
import re
import unicodedata
from collections import Counter
from pathlib import Path

import pymupdf
from reading import Reading
from narrative import plan, check_plan, paper_info
from claims import check_claims, identifier_index, numbers

TOPICS = {
    'question': r'propos|\bpresent(?:s|ed|ing)?\b|introduc|problem|challenge|motiv|limitation|提出|目的|问题|挑战',
    'method': r'architecture|approach|train|algorithm|method|objective|model consists|方法|训练|架构|算法',
    'finding': r'outperform|accuracy|achiev|error|improv|results|surpass|score|state.of.the.art|提高|优于|降低|实验结果|精度',
    'boundary': r'limitation|fail|however|caution|unclear|cannot|future work|drawback|restrict|weakness|remains|difficult|局限|限制|不足|然而|尚未',
}
TABLE_END = re.compile(r'\bTable\s+[\dA-Z.]+[.:]$|表\s*\d+[.。:：]$', re.I)
ABBREV = re.compile(r'\b(?:eqs?|figs?|sect?|al|e\.g|i\.e|vs|refs?)\.$',re.I)


def compact(text):
    return ' '.join(re.sub(r'[\x00-\x1f]', ' ', unicodedata.normalize('NFKC', text)).split())


def context(parts, i):
    """Keep the old locators. Neighbouring prose is a reading aid, not numeric proof."""
    before = []
    j = i
    while j and len(before)<2 and ABBREV.search(parts[j-1]):
        before.insert(0,parts[j-1])
        j -= 1
        if len(parts[j])>85:
            break
    if before:
        return ' '.join(before)[-360:]
    if TABLE_END.search(parts[i]):
        after = []
        for s in parts[i+1:i+5]:
            if TABLE_END.search(s) or len(' '.join(after+[s]))>420:
                break
            after.append(s)
            if len(' '.join(after))>=95 and not ABBREV.search(s):
                break
        return ' '.join(after)
    return ''


def cover_hints(metadata, raw):
    """Collect first-page clues for manual attribution. Never infer a venue from citations."""
    hints = {}
    title = compact(metadata.get('title') or '')
    if 3 <= len(title) <= 240 and title.casefold() in compact(raw).casefold():
        hints['title'] = title
    stamp = re.search(r'(?im)^\s*arXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)\s*(?:\[[^\]\n]+\]\s*)?'
                      r'\d{1,2}\s+[a-z]{3,9}\s+((?:19|20)\d{2})\b', raw)
    if stamp:
        hints.update(preprint=stamp[1], year=stamp[2])
    # Author addresses often sit below the first column rather than beside the title.
    addresses = []
    for row in raw.splitlines():
        line = compact(row)
        if not 3 <= len(line) <= 220 or re.search(r'@|https?://', line, re.I):
            continue
        if (re.search(r'^(?:\d{1,2}\s*)?(?:[A-Z][\w &.,-]* )?(?:University|Institute|Laboratory)\b',line)
                or re.search(r'^\d{1,2}\s*[A-Z]{2,}.*\s\d{1,2}\s*[A-Z]',line)
                or re.search(r'^\d{0,2}\s*[\u4e00-\u9fff]{2,15}(?:大学|研究院|研究所)',line)):
            addresses.append(line)
        if len(addresses) == 4:
            break
    if addresses:
        hints['affiliationLines'] = addresses
    return hints


def evidence(pdf, include=()):
    """Return deterministic physical-page locators. Never follow links in a document."""
    by_topic = {k: [] for k in TOPICS}
    nearby, tables = {}, []
    reading = Reading()
    pinned = []
    with pymupdf.open(pdf) as doc:
        if not doc.is_pdf or doc.needs_pass or len(doc)>1500:
            raise ValueError('Use a readable PDF of at most 1500 pages.')
        pages=len(doc)
        if not isinstance(include,(list,tuple)) or len(include)>12 or not all(
                type(x) is int and 1<=x<=pages for x in include):
            raise ValueError('Use up to 12 physical PDF page numbers in pages.')
        for page in doc:
            raw=page.get_text('text', flags=pymupdf.TEXTFLAGS_TEXT | pymupdf.TEXT_DEHYPHENATE)
            if not page.number:
                cover = cover_hints(doc.metadata or {}, raw)
            if re.search('[。！？]',raw) and not re.search(r'[A-Z][a-z]{4,} [a-z]{3,}',raw):
                raw=re.sub('(?<=[。！？])', '\n\n',raw)
            raw=reading.prose(raw)
            parts=[compact(s) for s in re.split(r'(?<=[.!?])\s+(?=[A-Z(])|\n\s*\n',raw)]
            for i,s in enumerate(parts):
                if not page.number:
                    s=re.split(r'(?i)\babstract\b',s)[-1].strip()
                    parts[i]=s
                if '@' in s or re.search(r'https?://',s):
                    continue
                if page.number+1 in include and 8 <= len(s) <= 1800:
                    pinned.append(dict(id=f'p{page.number+1}-{i+1}',page=page.number+1,topic='passage',text=s))
                extra=context(parts,i)
                reading.add(page.number+1,i,s,parts)
                if extra and not re.search(r'@|https?://',extra):
                    nearby[page.number+1,i]=extra
                    if TABLE_END.search(s) and len(s)<=900:
                        tables.append((page.number+1,i,s))
                if not (20 if re.search('[一-鿿]',s) else 55)<=len(s)<=550 or s.count('[')>4:
                    continue
                for role,pat in TOPICS.items():
                    hits=len(re.findall(pat,s,re.I))
                    if not hits: continue
                    score=min(hits,3)+int(page.number==0)*2
                    if role=='finding':
                        score+=3*bool(re.search(r'\d+\.\d+|\d+%',s))
                    if role=='boundary':
                        score+=2*bool(re.search(r'limitation|fail|future work|cannot|weakness',s,re.I))
                    by_topic[role].append((-score,page.number+1,i,s))
    rows=[]; seen=set()
    for role,choices in by_topic.items():
        selected=Counter()
        for _,page,i,s in sorted(choices):
            if s in seen or selected[page]>=3: continue
            seen.add(s); selected[page]+=1
            rows.append(dict(id='p%d-%d'%(page,i+1),page=page,topic=role,text=s))
            if sum(selected.values())>=6: break
    # Preserve the original selection and add a small number of supporting tables.
    decimals=set(re.findall(r'\b\d+\.\d+\b',' '.join(r['text'] for r in rows)))
    added=0
    for page,i,s in tables:
        if s not in seen and decimals.intersection(re.findall(r'\b\d+\.\d+\b',s)):
            rows.append(dict(id='p%d-%d'%(page,i+1),page=page,topic='finding',text=s))
            seen.add(s)
            added+=1
            if added==6:
                break
    hints=reading.extend(rows)
    candidates=reading.contributions(rows)
    existing={r['id'] for r in rows}
    rows.extend(r for r in pinned if r['id'] not in existing)
    for r in rows:
        key=r['page'],int(r['id'].split('-')[1])-1
        if key in nearby:
            r['context']=nearby[key]
    if not rows:
        raise ValueError('No reliable passages found. Inspect the PDF or supply a text layer.')
    digest=hashlib.sha256()
    with open(pdf,'rb') as source:
        for block in iter(lambda: source.read(1024*1024),b''):
            digest.update(block)
    return dict(sha256=digest.hexdigest(),pages=pages,evidence=rows,reading=hints,
                contributionCandidates=candidates,coverHints=cover)


def review(packet,draft,*,max_body=None,audit=None):
    if not isinstance(draft,dict) or draft.get('sha256')!=packet['sha256']:
        raise ValueError('Draft does not match the original PDF.')
    lookup={r['id']:r for r in packet['evidence']}
    identifiers=identifier_index(packet)
    if max_body is not None and (type(max_body) is not int or not 1<=max_body<=260):
        raise ValueError('Expected --max-body between 1 and 260.')
    cards=draft.get('cards')
    if not isinstance(cards,list) or not 4<=len(cards)<=40:
        raise ValueError('Expected 4–40 cards.')
    planned='logic' in draft
    if planned:
        check_plan(packet,draft,audit)
    visual=planned and (draft['logic'].get('visual') or 'contributions' in draft['logic'])
    if visual:
        from teaching import project
        cards=project(draft,audit)
    paper=paper_info(draft['logic']['paper']) if planned and 'paper' in draft['logic'] else None
    slides=[]; roles=set(); titles=set(); failures=[]
    for i,card in enumerate(cards,1):
        def require(ok,reason):
            if not ok: raise ValueError('Card %d: %s'%(i,reason))
        require(isinstance(card,dict) and isinstance(card.get('role'),str) and card['role'] in TOPICS,'invalid role')
        role=card['role']
        require(i!=1 or role=='question','start with the research question')
        refs=card.get('refs')
        require(isinstance(refs,list) and 1<=len(refs)<=5 and all(isinstance(k,str) and k in lookup for k in refs),
                'cite one to five evidence IDs from this document')
        opening=i==1 and paper is not None
        for key,limit in [('title',75),('body',260),('notes',900)]:
            v=card.get(key)
            if opening and key=='body' and v=='': continue
            require(isinstance(v,str) and 0<len(v.strip())<=limit, 'invalid '+key)
        title,body,notes=[card[k].strip() for k in ('title','body','notes')]
        require(compact(title) not in titles,'repeated title')
        require(len(notes)>=18 and compact(notes)!=compact(body),'add explanatory notes')
        if planned and card['bridge'] and not notes.endswith(card['bridge']):
            notes+='\n'+card['bridge']
        titles.add(compact(title)); roles.add(role)
        cited=[lookup[k] for k in dict.fromkeys(refs)]
        drawing=card.get('visual') if visual else None
        labels=[cell for row in drawing['rows'] for cell in row] if drawing else []
        fields=[title,body,notes] + ([card['caption'],*labels] if visual else [])
        issues,manual,extra=check_claims(cited,fields,identifiers)
        size=len(''.join(body.split()))
        limit=max_body or (75 if re.search('[一-鿿]',body) else 260)
        if opening:
            limit=28 if re.search('[一-鿿]',body) else 80
            if body and (re.sub(r'[\s。.!！?？]', '', body) in
                         [re.sub(r'[\s。.!！?？]', '', t) for t in (title, paper['name'])]):
                issues.append('Remove the repeated cover sentence.')
            if size>limit or re.search(r'[\n\r;；]|[。！？!?]\s*\S|\.\s+\S|https?://|\d\s*(?:[%％]|/\s*\d)',body,re.I):
                issues.append('Cover body is optional. Use one short sentence without results, or leave it empty. '
                              'Move the example and numbers to notes and keep the cue in the title.')
        if i>1 and size>limit:
            issues.append(f'body length {size} exceeds {limit}. Move details to notes and retain conditions.')
        extras=list(dict.fromkeys(row['id'] for row in extra))
        if audit is not None:
            audit['cards'].append(dict(page=i, refs=refs, identifierRefs=extras, errors=issues,
                                       review=manual, bodyLength=size, bodyLimit=limit if opening or i>1 else 260))
        failures.extend(f'Card {i}: {issue}' for issue in issues)
        src=['PDF p. %d · %s · SHA256 %s'%(r['page'],r['id'],packet['sha256'][:12]) for r in cited]
        src.extend('PDF p. %d · %s · identifier only · SHA256 %s'%(
            lookup[k]['page'],k,packet['sha256'][:12]) for k in extras)
        slide=dict(title=title,notes=notes,sources=src)
        if visual and card['caption']:
            slide['caption']=card['caption']
        if planned:
            slide['duration']=card['duration']
        if opening:
            if body:
                paper['keyLine']=body
            slide.update(type='cover',paper=paper)
            if audit is not None:
                audit['narrative']['paper']=paper
            hints=packet.get('coverHints',{})
            if hints.get('title'): src.append(hints['title'])
            if hints.get('preprint'): src.append('arXiv:'+hints['preprint'])
        elif i==1:
            slide.update(type='cover',subtitle=body)
        elif drawing:
            slide.update(type='diagram',diagram=drawing,summary=body)
        else:
            slide.update(type='text',paragraphs=[body])
        slides.append(slide)
    if failures:
        raise ValueError('\n'.join(failures))
    if roles!=set(TOPICS): raise ValueError('Missing roles: '+', '.join(sorted(set(TOPICS)-roles)))
    if not isinstance(draft.get('minutes',3),int) or isinstance(draft.get('minutes'),bool) or not 1<=draft.get('minutes',3)<=600:
        raise ValueError('Use an integer duration of 1 to 600 minutes.')
    return dict(version=2,title=slides[0]['title'],language=draft.get('language','zh-CN'),
                theme='atlas',minutes=draft.get('minutes',3),optimize=True,slides=slides)


def main(args):
    args=list(args)
    include=[]
    if len(args)==4 and args[2]=='--pages':
        include=[int(x) for x in args[3].split(',')]
        args=args[:2]
    planning=args[:1]==['--plan']
    visual=planning and len(args)==5 and args[-1]=='--visual'
    if visual: args.pop()
    if planning:
        if len(args)!=4: raise ValueError('Use --plan PAPER.pdf logic.json draft.json')
        args=args[1:]
    opts={}
    while len(args)>3:
        if len(args)<5 or args[3] not in ('--audit','--max-body') or args[3] in opts:
            raise ValueError('Specify --audit NEW.json or --max-body N after the story paths.')
        opts[args[3]]=args[4]
        del args[3:5]
    if len(args) not in (2,3): raise ValueError('Specify PDF, optional draft and a new JSON output file.')
    if len(args)==3 and Path(args[1]).stat().st_size>2*1024*1024:
        raise ValueError('Draft exceeds 2 MiB.')
    if Path(args[-1]).suffix.lower()!='.json': raise ValueError('Expected a .json output file.')
    if Path(args[-1]).exists(): raise FileExistsError(args[-1])
    report=Path(opts['--audit']) if '--audit' in opts else None
    if report and (report.suffix.lower()!='.json' or report.exists() or
                   str(report.resolve()).casefold()==str(Path(args[-1]).resolve()).casefold()):
        raise ValueError('Use a separate new .json file for --audit.')
    if len(args)==3:
        draft=json.loads(Path(args[1]).read_text('utf8'))
        if isinstance(draft,dict):
            logic=draft if planning else draft.get('logic')
            if isinstance(logic,dict): include=logic.get('pages',[])
    data=evidence(args[0],include)
    if planning:
        if visual and isinstance(draft,dict):
            draft['visual']=True
            if 'paper' not in draft:
                raise ValueError('Add paper to logic.json for the opening slide. Supply name and verified '
                                 'institution, venue and year. Omit unknown fields. See references/story.md.')
        data=plan(data,draft)
    elif len(args)==3:
        audit=dict(sha256=data['sha256'],cards=[],passed=False)
        try:
            limit=int(opts['--max-body']) if '--max-body' in opts else None
            data=review(data,draft,max_body=limit,audit=audit)
            audit['passed']=True
        except ValueError as exc:
            audit['error']=str(exc)
            raise
        finally:
            if report:
                with report.open('x',encoding='utf8') as stream:
                    json.dump(audit,stream,ensure_ascii=False,indent=2)
        manual=[str(r['page']) for r in audit['cards'] if r['review']]
        if manual:
            print('Manual claim review needed on slides '+', '.join(manual)+'.')
    with open(args[-1],'x',encoding='utf8') as stream:
        json.dump(data,stream,ensure_ascii=False,indent=2)
    print('Created',args[-1])
