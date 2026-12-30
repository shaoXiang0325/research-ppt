"""Match subject-bound trial counts. Never promote 'none' to a document-wide 0."""
import re
from collections import defaultdict

ACTOR = re.compile(r'\b(?:base model|baseline|final model|model [a-z]|control group|treatment group)\b|'
                   r'基座(?:模型)?|基础模型|基线(?:模型)?|最终模型|模型[A-Z]|对照组|实验组', re.I | re.ASCII)
ALIASES = {'基座':'base model', '基座模型':'base model', '基础模型':'base model',
           '基线':'baseline', '基线模型':'baseline', '最终模型':'final model',
           '对照组':'control group', '实验组':'treatment group'}
TOTAL = re.compile(r'\b([1-9]\d*)\s+(?:trials?|attempts?|episodes?|cases?)\b|(?<!\d)([1-9]\d*)\s*次(?:试验|实验|尝试|测试)', re.I)
SUCCESS = re.compile(r'\b(?:succeeds?|succeeded|completes?|completed)\s+(?:in\s+)?(none|zero|\d+)\b|'
                     r'\b(?:none|zero|no)\s+(?:of (?:the )?\d+ trials? (?:succeeded|successful)|successes)\b|'
                     r'无一成功|全部失败|全失败|没有一次成功|成功\s*(\d+)\s*次', re.I)
FRACTION = re.compile(r'(?<![\w./-])(\d+)\s*/\s*([1-9]\d*)(?![\w/%]|\.\d)', re.ASCII)
NEGATED = re.compile(r'并非|不是|并未|(?<![a-z])(?:not|never|if|would|might|could)\b', re.I)


def actor(match):
    name = match[0].lower()
    return ALIASES.get(name, name.replace('模型', 'model '))


def observations(rows):
    facts = defaultdict(set)
    for row in rows:
        for sentence in re.split(r'(?<=[.!?])\s+|[。！？;；]', row['text']):
            counts = {a or b for a, b in TOTAL.findall(sentence)}
            if len(counts) != 1 or NEGATED.search(sentence):
                continue
            total = counts.pop()
            clauses = re.split(r',|，|\b(?:whereas|while|but|and)\b', sentence, flags=re.I)
            shared_success = re.search(r'\bsucceeds? in \d+ (?:out )?of (?:the )?\d+ trials?\b', sentence, re.I)
            for clause in clauses:
                subjects = list(ACTOR.finditer(clause))
                hits = list(SUCCESS.finditer(clause))
                if len(subjects) != 1:
                    continue
                if shared_success and re.fullmatch(r'\s*in none\.?\s*', clause[subjects[0].end():], re.I):
                    n = '0'
                elif len(hits) == 1 and hits[0].start() >= subjects[0].end():
                    n = hits[0][1] or hits[0][2] or '0'
                else:
                    continue
                if n.lower() in ('zero', 'none'):
                    n = '0'
                # A shared denominator requires an explicit parallel comparison.
                if not TOTAL.search(clause) and not re.search(r'(?:in |of )\d+ (?:of|out of) (?:the )?' +
                                                              total + r'\s+(?:trials|attempts|episodes|cases)', sentence, re.I):
                    continue
                facts[actor(subjects[0])].add((n, total, row['id']))
    return facts


def match_trials(rows, fields, normal, errors, review):
    """Mask only supported zero numerators before the regular numeric comparison."""
    facts = observations(rows)
    def check(match):
        n, total = match.groups()
        before = re.split(r'[,，。;；！？\n]|\b(?:vs|and|whereas)\b', match.string[:match.start()], flags=re.I)[-1]
        subjects = list(ACTOR.finditer(before))
        if not subjects:
            return match[0]
        who = actor(subjects[-1])
        values = facts.get(who, set())
        sources = sorted(r for a, b, r in values if (a, b) == (n, total))
        if not sources and values:
            errors.append(f'Trial count conflict for {who} {n}/{total}. Check subject and denominator.')
        if sources:
            if re.search(r'失败|错误|fail|error', before[subjects[-1].end():] +
                         re.split(r'[,，。;；！？\n]', match.string[match.end():], 1)[0].lstrip()[:8], re.I):
                errors.append(f'Check outcome direction for {who} {n}/{total}. Evidence counts successes.')
            review.append(f'Check trial protocol for {who} {n}/{total} at {sources[0]}')
            if n == '0':
                return ' /' + total
        return match[0]
    return ' '.join(FRACTION.sub(check, normal(f)) for f in fields)
