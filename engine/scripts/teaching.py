"""Project the host's teaching choices. Keep diagram data and evidence paired."""
import copy
import re
import unicodedata


def simple(s):
    return unicodedata.normalize('NFKC', s).casefold()


def mention(name):
    return re.compile(r'(?<![A-Za-z0-9])' + re.escape(name) + r'(?![A-Za-z0-9])', re.I)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def assignments(packet, logic, cards):
    """Choose visual opportunities before writing prose. Names must be attested."""
    rows = {e['id']: e['text'] for e in packet['evidence']}
    by_id = {c['id']: c for c in cards}
    used = set()
    for key, minimum, maximum in [('contributions', 1, 4), ('terms', 0, 8)]:
        entries = logic.get(key, [])
        require(isinstance(entries, list) and minimum <= len(entries) <= maximum,
                f'Visual plan needs {minimum}–{maximum} {key}. See references/story.md.')
        for entry in entries:
            require(isinstance(entry, dict), f'Invalid {key} entry')
            name, meaning = entry.get('name'), entry.get('meaning')
            require(isinstance(name, str) and 2 <= len(name.strip()) <= 60 and
                    isinstance(meaning, str) and 2 <= len(meaning.strip()) <= 90 and
                    simple(name) not in used and simple(name.strip()) != simple(meaning.strip()),
                    f'{key}: use distinct names and short explanations')
            used.add(simple(name))
            if key == 'terms':
                continue
            ref, at = entry.get('ref'), entry.get('at')
            require(isinstance(ref, str) and ref in rows and mention(simple(name)).search(simple(rows[ref])),
                    f'{name}: cite an evidence ID that explicitly names this contribution')
            require(isinstance(at, str) and at in by_id and by_id[at]['role'] == 'method',
                    f'{name}: place contribution at idea or methods[i]')
            refs = by_id[at]['refs']
            if ref not in refs:
                require(len(refs) < 5, f'{at}: make room for contribution reference {ref}')
                refs.append(ref)
    for card in cards:
        if card['id'] == 'gap' or card['role'] == 'method':
            card['visual'] = None
            card['suggest'] = 'parallel' if card['id'] in ('gap', 'idea') else 'flow or example'


def diagram(raw, label):
    require(isinstance(raw, dict) and set(raw) == {'kind', 'rows'}, label + ': visual needs kind and rows')
    kind, rows = raw['kind'], raw['rows']
    require(kind in ('parallel', 'flow', 'example'), label + ': unknown diagram kind')
    lo, hi, cols = (3, 4, 2) if kind == 'flow' else (2, 3, 3)
    require(isinstance(rows, list) and lo <= len(rows) <= hi and all(
        isinstance(row, list) and len(row) == cols and all(
            isinstance(x, str) and x.strip() and len(x) <= 100 for x in row) for row in rows),
        f'{label}: {kind} needs {lo}–{hi} rows of {cols} short strings')
    if kind == 'example':
        require(all(re.fullmatch('[+-]{2,12}', r[1]) and len(r[1]) == len(rows[0][1]) for r in rows),
                label + ': examples need equal-length strings of 2–12 + and - marks')
    return copy.deepcopy(raw)


def project(draft, audit):
    """Return copies. Do not change a draft or its reusable logic on disk or in memory."""
    logic = draft['logic']
    cards = copy.deepcopy(draft['cards'])
    terms = {t['name']: t['meaning'] for t in logic.get('terms', [])}
    kinds, roles, explained = set(), set(), []
    for i, card in enumerate(cards, 1):
        key, role = card['id'], card['role']
        visual = card.get('visual')
        if visual is not None:
            require(key == 'gap' or role == 'method', key + ': reserve visual for the gap, idea or methods')
            visual = diagram(visual, key)
            kinds.add(visual['kind'])
            roles.add('setup' if key in ('gap', 'idea') else 'operation')
        targets = [x for x in logic['contributions'] if x['at'] == key]
        caption = '   ·   '.join(x['name'] + ' — ' + x['meaning'] for x in targets)
        card['caption'] = caption
        # Put the explanation beside the first printed occurrence, never in notes alone.
        slots = [(card, 'title'), (card, 'body')]
        if visual:
            slots.extend((row, j) for row in visual['rows'] for j in range(len(row))
                         if not (visual['kind'] == 'example' and j == 1))
        slots.append((card, 'caption'))
        for field, j in slots:
            if not isinstance(field[j], str):
                raise ValueError(f'{key}: invalid text in visual draft')
            for name in list(terms):
                pattern = mention(name)
                match = pattern.search(field[j])
                if not match:
                    continue
                meaning = terms.pop(name)
                suffix = '（' + meaning + '）' if draft['language'] == 'zh-CN' else ' (' + meaning + ')'
                annotated = match[0] + suffix
                if not simple(field[j][match.start():]).startswith(simple(annotated)):
                    field[j] = field[j][:match.end()] + suffix + field[j][match.end():]
                    if field is card and j in ('title', 'body') and pattern.search(card['cue']):
                        modified = pattern.sub(lambda m: m[0] + suffix, card['cue'], count=1)
                        if modified in field[j]:
                            card['cue'] = modified
                explained.append(dict(page=i, name=name, text=annotated))
        if audit is not None:
            item = audit['narrative']['pages'][i-1]
            item.update(title=card['title'], cue=card['cue'], diagram=visual, caption=card['caption'])
    require(roles == {'setup', 'operation'} and len(kinds) >= 2,
            'Use at least two different visual kinds, covering gap or idea AND a methods[i] card.')
    if audit is not None:
        audit['narrative'].update(contributions=logic['contributions'], terms=explained,
                                  unusedTerms=list(terms), visual=True)
    return cards
