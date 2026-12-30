"""Local evidence checks. Only explicit contradictions block an export."""
import re
import unicodedata
from collections import defaultdict

# Entity labels and measurements have separate namespaces. A ResNet-50 citation
# is never proof of a result of 50. Keep signed measurements and units intact.
ENTITY = re.compile(r'(?<![A-Za-z0-9])(?:[A-Z][A-Za-z0-9]*(?:-[A-Za-z]+)*[-/]\d+'
                    r'(?:\.\d+)?(?:-[A-Za-z][A-Za-z0-9]*)?|[Tt]op-\d+)(?![A-Za-z0-9%]|\.\d|\s*%)')
UNIT = r'(milliseconds?|ms|秒|毫秒|seconds?|s|kg|g|MB|GB|million|billion|个百分点|percentage points?)(?![a-zA-Z])'
NUMBER = re.compile(r'(?<![\w.])[+−-]?\d+(?:,\d{3})*(?:\.\d+)?(?:[Ee][-+]?\d+)?(?:\s*%)?'
                    r'(?=(?![a-zA-Z0-9]|\.\d)|'+UNIT+r')',re.ASCII|re.I)
BOUNDARY = re.compile(r'[。！？；;]|\.(?:\s+|$)')
CLAUSE = re.compile(r'，|,(?!\d)')
UNITS = re.compile(r'\s*'+UNIT,re.I)
SUBJECT = re.compile(
    r'(?i:sliding[- ]window|baseline|control group|treatment group|(?:model|method|group|arm)\s+[a-z]\b)'
    r'|滑动窗口|滑窗|基线|对照组|实验组|(?:模型|方法|组)[甲乙丙丁A-Z]'
    r'|(?<![A-Za-z0-9])(?:(?:[A-Z][A-Za-z]*|[a-z])(?:-[A-Za-z0-9]+)+|[A-Z][A-Za-z]*[A-Z][A-Za-z0-9]*)(?![A-Za-z0-9])', re.ASCII)
METRIC = re.compile(r'warping error|翘曲误差|扭曲误差|rand[- ]?error|兰德误差|rand误差|top[- ]?[15]|'
                    r'accuracy|准确率|precision|精确率|recall|召回率|交并比|inception score|'
                    r'(?<![a-z])(?:FID|IoU|BLEU|F1|mAP|AUC)(?![a-z])',re.I)
SPLIT = re.compile(r'training set|train set|训练集|test set|测试集|validation set|验证集|development set|开发集',re.I)
ALIASES = {
    'slidingwindow': ('滑动窗口','滑窗'), 'baseline': ('基线',), 'controlgroup': ('对照组',),
    'treatmentgroup': ('实验组',), 'warpingerror': ('翘曲误差','扭曲误差'),
    'randerror': ('兰德误差','rand误差'), 'accuracy': ('准确率',), 'precision': ('精确率',),
    'recall': ('召回率',), 'iou': ('交并比',), 'trainset': ('训练集','trainingset'),
    'testset': ('测试集',), 'validationset': ('验证集',), 'developmentset': ('开发集',),
    'ms': ('毫秒','millisecond','milliseconds'), 's': ('秒','second','seconds'),
    'pp': ('个百分点','percentagepoints'),
}
ALIASES = {k:v for v,keys in ALIASES.items() for k in keys}


def normal(s):
    return unicodedata.normalize('NFKC',s).translate(str.maketrans('‐‑–−','----'))


def key(s):
    s=re.sub(r'[-\s]','',s.lower())
    group=re.fullmatch(r'(?:method|model|group|arm|组|方法|模型)([a-z])',s)
    if group:
        return group[1]
    return ALIASES.get(s,s)


def values(text):
    text=normal(text)
    masked=ENTITY.sub(lambda m:' '*len(m[0]),text)
    for m in NUMBER.finditer(masked):
        yield m.start(),m.end(),re.sub(r'[,\s]','',m[0])


def numbers(text):
    return {v for _,_,v in values(text)}


def labels(pattern,text):
    return {key(m[0]) for m in pattern.finditer(text)}


def observations(text):
    """Collect a nearby named object and metric without inferring subjects of pronouns."""
    text=re.sub(r'\bet al\.', 'et al', normal(text),flags=re.I)
    for sentence in BOUNDARY.split(text):
        subjects=labels(SUBJECT,sentence)-labels(METRIC,sentence)
        for part in CLAUSE.split(sentence):
            last=0
            for start,end,value in values(part):
                prefix=part[:start]
                # In "from baseline 3.4 to 2.1" the second value has no
                # explicit subject. Do not inherit the baseline label.
                if last and re.search(r'\b(?:to|versus|vs)\b|至|到|变为|降为|升为',part[last:start],re.I):
                    prefix=part[last:start]
                metrics=labels(METRIC,prefix)
                names=labels(SUBJECT,prefix)-metrics
                if not names and len(subjects)==1 and re.match(r'\s*(?:whose|which|with)\b',part,re.I):
                    names=subjects
                split=labels(SPLIT,prefix)
                unit=UNITS.match(part[end:])
                if not (metrics or unit or '.' in value or '%' in value):
                    continue
                last=end
                fields={'subject': names, 'metric': metrics, 'split': split}
                # A comparison with several subjects or metrics needs a reader.
                attrs={k:next(iter(s)) for k,s in fields.items() if len(s)==1}
                if unit:
                    attrs['unit']=key(unit[1])
                yield value,attrs


def check_bindings(cited, fields):
    facts=defaultdict(lambda:defaultdict(set))
    for row in cited:
        for val,attrs in observations(row['text']):
            for category,label in attrs.items():
                facts[val][category].add(label)
    errors,review=[],set()
    for field in fields:
        for val,attrs in observations(field):
            match=facts.get(val,{})
            unbound=False
            for category,label in attrs.items():
                sources=match.get(category,set())
                if label in sources and len(sources)==1:
                    continue
                unbound=True
                if len(sources)==1 and (category=='unit' or any(
                        label in r.get(category,()) for r in facts.values())):
                    # A label explicitly paired with a different value is stronger
                    # evidence than a guess based only on capitalization.
                    errors.append(f'{category} conflict for {val}: {label} vs cited {next(iter(sources))}')
            if (unbound or 'subject' not in attrs or 'metric' not in attrs) and ('.' in val or '%' in val):
                review.add(val)
    return list(dict.fromkeys(errors)),sorted(review)


def check_claims(cited,fields,index):
    written=' '.join(fields)
    source=' '.join(r['text'] for r in cited)
    context=' '.join(r['context'] for r in cited if r.get('context'))
    errors,review=[],[]
    extra=[]
    present=names(source+' '+context)
    for name in sorted({m[0] for m in ENTITY.finditer(normal(written))}):
        if name.casefold() in present:
            continue
        ref=index.get(name.casefold())
        if ref:
            extra.append(ref)
        else:
            errors.append('model, dataset or metric identifier absent from evidence: '+name)
    numeric = written
    if '/' in normal(written):
        from trials import match_trials
        numeric = match_trials(cited, fields, normal, errors, review)
    missing=numbers(numeric)-numbers(source)
    if missing:
        errors.append('numbers or percentages absent from cited passages: '+', '.join(sorted(missing)))
    conflicts,unresolved=check_bindings(cited,fields)
    errors.extend(conflicts)
    if unresolved:
        review.append('Check object, metric and conditions manually for '+', '.join(unresolved))
    if re.search(r'unclear whether|unknown whether|尚不(明确|清楚)|仍不确定',source,re.I):
        title=fields[0]
        if re.search(r'不适用|毫无意义|一定能|必然|inapplicable|never works',title,re.I) and not re.search(
                r'[?？]|尚|未必|可能|是否|未确定|\b(may|might|unclear)\b',title,re.I):
            errors.append('title states a certainty where the cited passage explicitly expresses uncertainty')
        else:
            review.append('Confirm that the title preserves the stated uncertainty')
    if re.search(r'\b(often|sometimes|provided that|in this case|under the assumption)\b|在此条件|通常',source+' '+context,re.I):
        if re.search(r'总是能够|无条件成立|在任何情况下都|无一例外|\balways applies\b|\bunconditionally\b',fields[0],re.I):
            errors.append('title generalizes a qualified observation; check the applicability conditions')
        review.append('Check applicability and assumptions in the source')
    if context:
        refs=', '.join(r['id'] for r in cited if r.get('context'))
        review.append('Read adjoining text or table caption at '+refs+' before comparing results')
    if extra:
        review.append('Check the additional identifier references. They do not support the numerical claim.')
    return errors,review,extra


def names(text):
    return {m[0].casefold() for m in ENTITY.finditer(normal(text))}


def identifier_index(packet):
    index={}
    for row in sorted(packet['evidence'],key=lambda r:r.get('page',0)):
        for name in names(row['text']+' '+row.get('context','')):
            index.setdefault(name,row)
    return index
