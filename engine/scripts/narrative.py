"""Plan a journal club from a source-linked argument written by the host."""
import re
import unicodedata

KINDS = ('method', 'theory', 'benchmark', 'observation')
# Reading order is independent of the paper's section order.
LENSES = {
    'method': 'What bottleneck changes, and what comparison isolates that change?',
    'theory': 'Under which assumptions does the key proof step hold? What fails outside them?',
    'benchmark': 'What did the old measurement miss? How is validity tested?',
    'observation': 'Which explanations are still compatible with the observation?',
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def phrase(node, key, label, limit=360):
    value = node.get(key)
    require(isinstance(value, str) and 3 <= len(value.strip()) <= limit,
            f'{label}.{key}: supply a specific phrase (3–{limit} characters)')
    return value.strip()


def norm(value):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', value).casefold())


def paper_info(data):
    """Keep paper identifiers out of the experimental claims on the opening card."""
    limits = dict(name=90, institution=36, venue=36, year=4)
    require(isinstance(data, dict) and 'name' in data and set(data) <= set(limits),
            'paper needs name, optionally institution, venue and year. Put credits in sources.')
    info = {}
    for key, value in data.items():
        if key == 'year' and type(value) is int:
            value = str(value)
        require(isinstance(value, str) and 0 < len(value.strip()) <= limits[key] and
                not re.search(r'[\r\n;；。！？]|https?://|10\.\d{4,}/|\d{4}\.\d{4,5}|\d\s*(?:[%％]|/\s*\d)', value, re.I),
                f'paper.{key}: use a short label, no links, identifiers or results')
        info[key] = ' '.join(value.split())
    require(not re.search(r'[,，、|]', info.get('institution', '')), 'Use one lead institution.')
    require('year' not in info or re.fullmatch(r'[12][0-9]{3}', info['year']), 'Use a four-digit paper.year.')
    require(not re.search(r'\b[12][0-9]{3}\b', info.get('venue', '')), 'Keep paper.year separate from venue.')
    return info


def plan(packet, logic):
    require(isinstance(logic, dict) and logic.get('sha256') == packet['sha256'],
            'Logic does not match the original PDF.')
    kind, minutes = logic.get('kind'), logic.get('minutes')
    require(kind in KINDS, 'Choose kind: ' + ', '.join(KINDS))
    require(type(minutes) is int and 3 <= minutes <= 60, 'Plan a 3–60 minute journal club.')
    phrase(logic, 'audience', 'logic')
    language = logic.get('language', 'zh-CN')
    require(isinstance(language, str) and language in ('zh-CN', 'en'), 'Use zh-CN or en.')
    ids = {r['id'] for r in packet['evidence']}
    seen, leads = set(), set()

    def beat(node, key, role, fields, weight):
        require(isinstance(node, dict), f'Missing {key}')
        title = phrase(node, 'title', key, 75)
        require(any(c.isalnum() for c in title) and norm(title) not in seen, f'{key}: use a distinct title')
        seen.add(norm(title))
        lead = '' if key == 'opening' else phrase(node, 'lead', key, 160)
        require(norm(lead) not in leads, f'{key}: ask a different question to link these pages')
        leads.add(norm(lead))
        refs = node.get('refs')
        require(isinstance(refs, list) and 1 <= len(refs) <= 5 and
                all(isinstance(x, str) and x in ids for x in refs), f'{key}.refs: cite 1–5 evidence IDs')
        values = [phrase(node, k, key) for k in fields.split()]
        require(len(set(map(norm, values))) == len(values), f'{key}: distinguish {fields}')
        return dict(id=key, role=role, title=title, refs=list(refs), weight=weight,
                    lead=lead, body='', notes='', cue='')

    cards = [beat(logic.get('opening'), 'opening', 'question', 'example', 6),
             beat(logic.get('gap'), 'gap', 'question', 'prior obstacle', 12),
             beat(logic.get('idea'), 'idea', 'method', 'insight', 10)]
    if 'paper' in logic:
        paper_info(logic['paper'])
    methods, tests = logic.get('methods'), logic.get('tests')
    require(isinstance(methods, list) and 1 <= len(methods) <= 6, 'Supply 1–6 methods')
    require(isinstance(tests, list) and 1 <= len(tests) <= 16, 'Supply 1–16 candidate tests')
    for i, step in enumerate(methods):
        cards.append(beat(step, f'methods[{i}]', 'method', 'why how', 12))

    # Pick the main test, then prefer tests answering different questions.
    groups, held = {}, []
    for i, test in enumerate(tests):
        card = beat(test, f'tests[{i}]', 'finding', 'contrast result limit', 11)
        purpose = test.get('purpose')
        require(purpose in ('main', 'mechanism', 'transfer', 'alternative', 'extra'),
                f'tests[{i}].purpose is missing or invalid')
        if purpose == 'extra' or purpose in groups:
            held.append(dict(id=card['id'], reason='extra' if purpose == 'extra' else 'same purpose'))
        else:
            groups[purpose] = card
    require('main' in groups, 'Identify one main test of the opening question')
    cap = min(4, max(1, minutes // 3))
    chosen = ['main'] + [p for p in groups if p != 'main'][:cap-1]
    for purpose, card in groups.items():
        if purpose in chosen:
            cards.append(card)
        else:
            held.append(dict(id=card['id'], reason='time budget'))
    cards.append(beat(logic.get('close'), 'close', 'boundary', 'answer limit', 11))

    if logic.get('visual') or 'contributions' in logic:
        from teaching import assignments
        assignments(packet, logic, cards)

    # Cumulative rounding keeps the exact requested duration.
    total = sum(c['weight'] for c in cards)
    elapsed = weight = 0
    for c, nxt in zip(cards, cards[1:] + [{}]):
        weight += c.pop('weight')
        end = round(weight * minutes * 60 / total)
        c.update(duration=end-elapsed, bridge=nxt.get('lead', ''))
        elapsed = end
    return dict(sha256=packet['sha256'], language=language, minutes=minutes,
                logic=logic, cards=cards, deferred=held, lens=LENSES[kind])


def check_plan(packet, draft, audit):
    """Bind a draft to the plan. Leave semantic judgments to a separate reading."""
    expected = plan(packet, draft['logic'])
    cards = draft['cards']
    require(len(cards) == len(expected['cards']) and draft.get('minutes') == expected['minutes']
            and draft.get('language') == expected['language'], 'Plan changed. Rebuild it with --plan.')
    outline = []
    for i, (card, want) in enumerate(zip(cards, expected['cards']), 1):
        label = f'Card {i} ({want["id"]})'
        require(isinstance(card, dict), label + ': expected a card')
        for field in ('id', 'role', 'title', 'duration', 'bridge', 'lead'):
            require(card.get(field) == want[field], label + ': restore ' + field + ' or replan')
        require(isinstance(card.get('refs'), list) and all(r in card['refs'] for r in want['refs']),
                label + ': retain planned evidence')
        cue = phrase(card, 'cue', label, 90)
        visible = [card.get(k) for k in ('title', 'body')]
        require(sum(c.isalnum() for c in cue) >= 3 and any(isinstance(s, str) and norm(cue) in norm(s) for s in visible),
                label + ': cue must be an exact short phrase visible in title or body')
        outline.append({k: card[k] for k in ('id', 'title', 'cue', 'bridge', 'duration')})
    if audit is not None:
        audit['narrative'] = dict(audience=draft['logic']['audience'], kind=draft['logic']['kind'],
                                  pages=outline, deferred=expected['deferred'], review=expected['lens'])

