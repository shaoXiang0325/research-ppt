"""Locate candidate passages. Hints are reading aids, not inferred causal links."""
import re
from collections import Counter

REFS = re.compile(r'(?im)^[ \t]*(?:\d+\.?\s*)?(?:references|bibliography|参考文献|參考文獻)[ \t:：]*\r?$')
APPENDIX = re.compile(r'(?m)^[ \t]*(?:(?i:appendix|appendices|supplementary material)\b|附录|附錄|'
                      r'[A-Z]\.[ \t]+(?=[A-Z][a-z]+(?:[ -][a-zA-Z]+){0,10}[ \t]*\r?$)|'
                      r'[A-Z][ \t]+(?:Proofs?|Training|Additional|Further|Details|Supplementary|Experiments?|'
                      r'Datasets?|Implementation|Analysis|Limitations|Hyperparameters|Algorithms?)\b)')
ENTRY = re.compile(r'(?m)^[ \t]*(?:\[\d+\]\s*[A-Z一-鿿]|[A-Z][\w-]+, [A-Z]\.)')
CUES = {
    'prior': ('question', r'\b(?:previous|existing|current|prior|traditional|conventional|standard|recent|several) (?:\w+[- ]+)?(?:work|studies|approach|method|system|model|polic(?:y|ies)|practice|technique)|typically|commonly|such as|已有|以往|传统|现有|通常|此前'),
    'gap': ('question', r'\b(?:however|yet\b|but\b|unfortunately|struggle|challeng|difficult|bottleneck|prohibitive|fail|infeasible|low success|restrict|unable|cannot|expensive|in contrast to)|然而|但是|却|难以|不足|瓶颈|受限|无法|挑战|缺乏'),
    'insight': ('question', r'key (?:idea|observation|insight)|we (?:hypothesize|conjecture|observe|notice|argue|posit|therefore|ask)|motivated by|intuition|suggests? that|to (?:address|overcome|tackle|avoid|enable|support)|inspired by|核心思想|直觉|启发|观察到|为此|因此|假设|为了|关键在'),
    'mechanism': ('method', r'\b(?:we (?:use|build|train|design|introduce|propose|compute|first)|instead of|rather than|by using|each (?:step|round|iteration)|consists of|converts?|so that|in order to)|通过|首先|采用|从而|具体而言|使得|分别'),
    'test': ('finding', r'\b(?:we (?:test|compare|evaluate|assess|measure|investigate|ablate|vary)|compared (?:to|with)|whereas|ablation|baseline|to (?:verify|evaluate|isolate))|验证|评估|对比|相比|比较|消融|检验|测试'),
    'limit': ('boundary', r'\b(?:limitation|future work|remains? (?:an? (?:challenge|limitation)|unclear|unknown|open|difficult)|unclear|caution|cannot|does not imply|only (?:test|evaluat|apply)|limited to|restrict(?:ed|ion)|has yet|not yet|not been able|still (?:slow|limited|unable)|depends? heavily|covers? only|not (?:establish|generalize|evaluate|test|prove|measure|address))|局限|尚未|仅限|仍需|有待|未能|不代表|无法证明|未来工作'),
}
PATTERNS = {k: re.compile(v[1], re.I) for k, v in CUES.items()}


class Reading:
    def __init__(self):
        self.references = False
        self.proposals = []
        self.picks = {k: [] for k in CUES}

    def prose(self, raw):
        """Skip bibliography pages, including a run of unlabelled citation entries."""
        head = REFS.search(raw)
        entries = list(ENTRY.finditer(raw))
        if not head and len(entries) >= 3 and len(re.findall(r'\b(?:19|20)\d{2}[a-z]?\b', raw)) >= 3:
            head = entries[0]
        if not (self.references or head):
            return raw
        prefix = '' if self.references else raw[:head.start()]
        appendix = APPENDIX.search(raw, 0 if self.references else head.end())
        self.references = appendix is None
        if not appendix:
            return prefix
        return (prefix + '\n\n' if prefix else '') + raw[appendix.start():]

    def add(self, page, i, s, parts):
        if not (14 if re.search('[一-鿿]', s) else 38) <= len(s) <= 550 or s.count('[') > 4:
            return
        if re.search(r'https?://|@|arXiv preprint|doi:|^\[\d+\] [A-Z].*\b(?:19|20)\d\d\b', s, re.I):
            return
        complete = s.endswith(('.', '?', '!', '。', '？', '！')) and not re.search(r'\b(?:al|fig|eq|e\.g)\.$', s, re.I)
        if re.search(r'\bwe (?:also |therefore )?(?:build|present|introduce|develop|propose|release|design|call)\b|'
                     r'(?:我们|本文)(?:提出|设计|构建|引入|开发)', s, re.I):
            names = re.findall(r'(?<![\w-])(?:[A-Z][a-z]{1,12})?[A-Z]{2,}[a-zA-Z0-9-]{0,28}\b', s)
            rank = bool(names) + int(page <= 3) + int(bool(re.search(r'\([A-Z]{2,}\)', s)))
            self.proposals.append((-rank, page, i, s, list(dict.fromkeys(names))[:5]))
        for key, pattern in PATTERNS.items():
            hits = pattern.findall(s)
            if not hits:
                continue
            score = min(3, len(hits)) + 3*complete + (len(s) < 360)
            score += 2*(page <= 3 and key in ('prior', 'gap', 'insight'))
            score -= 3*bool(re.search(r'we (?:first )?describe|[.] \d+[.]$|\b(?:Fig|Sec|Tab)[.]$', s, re.I))
            score += 2*(key == 'mechanism' and bool(re.search(r'each |converts?|instead of|so that|rather than|从而|具体而言', s, re.I)))
            score += 2*(key == 'limit' and bool(re.search(r'limitation|not yet|not been able|covers? only|depends? heavily|future work|尚未|局限|仅限', s, re.I)))
            score += 2*(key == 'test' and bool(re.search(r'ablation|消融|we (?:compare|test|evaluate|assess)|to (?:verify|evaluate|isolate)|为了验证', s, re.I)))
            score += key == 'test' and bool(re.search(r'\d%|比率|显著', s))
            note = parts[i-1] if i and re.match(r'(?:this|these|such|however|therefore|to address)\b|因此|为此|然而', s, re.I) else ''
            if len(note) > 300 or re.search(r'@|https?://', note):
                note = ''
            self.picks[key].append((-score, page, i, s, note))

    def contributions(self, rows):
        """Surface author statements with their locators. The host checks attribution."""
        known = {r['id'] for r in rows}
        result = []
        for _, page, i, text, names in sorted(self.proposals)[:6]:
            ref = f'p{page}-{i+1}'
            if ref not in known:
                rows.append(dict(id=ref, page=page, topic='method', text=text))
            result.append(dict(ref=ref, names=names))
        return result

    def extend(self, rows):
        """Keep the original selection, append at most 24 distinct passages."""
        hints = {k: [] for k in CUES}
        lookup = {r['id']: r for r in rows}
        for key, choices in self.picks.items():
            pages, seen = Counter(), set()
            for _, page, i, s, note in sorted(choices):
                if s in seen or pages[page] >= 2:
                    continue
                ref = 'p%d-%d' % (page, i+1)
                if ref not in lookup:
                    lookup[ref] = dict(id=ref, page=page, topic=CUES[key][0], text=s)
                    if note:
                        lookup[ref]['context'] = note
                    rows.append(lookup[ref])
                hints[key].append(ref)
                seen.add(s)
                pages[page] += 1
                if len(hints[key]) == 4:
                    break
        return hints
