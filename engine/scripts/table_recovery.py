"""Recover a categorical comparison from two independently checked PDF tables.

Only the PDF's native table strings become values. A plotted marker can veto a
match, never supply or repair a missing number. Retain the source figure: this
comparison uses equally spaced model names instead of a numeric x-axis.
"""
from __future__ import annotations

import math
import re
import unicodedata
from decimal import Decimal

import pymupdf as fitz


def _norm(text):
    text = unicodedata.normalize("NFKC", text).strip().casefold()
    return re.sub("[‐‑‒–—−]", "-", text)


def _shot(text):
    match = re.fullmatch(
        r"(zero[ -]?shot|零样本|one[ -]?shot|单样本|一样本|few[ -]?shot|少样本)"
        r"(?:\s*\(\s*k\s*=\s*(\d{1,6})\s*\))?", _norm(text))
    if not match:
        return None
    label, k = match.groups()
    group = 0 if label.startswith(("zero", "零")) else 2 if label.startswith(("few", "少")) else 1
    if k and min(int(k), 2) != group:
        return None
    return group, int(k) if k else None


def _keys(legend):
    if (legend.get("status") != "detected" or legend.get("method") in (None, "none")
            or len(legend["entries"]) != 3):
        return
    keys = {}
    for key in legend["entries"]:
        shot = _shot(key["label"])
        if not shot or key["confidence"] < .85 or not re.fullmatch("[A-Fa-f0-9]{6}", key["color"]):
            return
        keys[shot[0]] = key
    if len(keys) == 3 and len({k["color"].upper() for k in keys.values()}) == 3:
        if _shot(keys[2]["label"])[1] is not None:
            return keys


def _rows(words):
    """Group by physical baseline; ignore the PDF content stream order."""
    rows = []
    for x, y, r, b, text, *_ in sorted(words, key=lambda w: w[1]+w[3]):
        cy = (y+b)/2
        if not rows or cy - rows[-1][0][1] > .28 * (b-y):
            rows.append([])
        rows[-1].append(((x+r)/2, cy, text))
    return [sorted(row) for row in rows]


def _texts(row):
    return [w[2] for w in row]


def _caption(row, kind):
    return re.match(kind + r"\s+([A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*)\s*[:.]", " ".join(_texts(row)), re.I)


def _targets(page, clip, slide, plan, k):
    if page.rotation:
        return
    nearby = [w for w in page.get_text("words") if clip.y1-1 <= w[1] <= clip.y1+28]
    rows = _rows(nearby)
    if not rows or not (caption := _caption(rows[0], "Figure")):
        return
    words = {_norm(w.strip(",.:()")) for w in _texts(rows[0])}
    for number, s in enumerate(plan.get("slides", []), 1):
        if s.get("type") != "chart" or s.get("locked"):
            continue
        chart = s["chart"]
        labels = chart["labels"]
        if (not chart.get("format", "").endswith("%") or len(chart["series"]) != 3
                or len({_norm(x) for x in labels}) != len(labels)):
            continue
        for i, topic in enumerate(labels):
            name = _norm(topic)
            if not (re.fullmatch(r"[a-z0-9][a-z0-9_-]{1,45}", name) and name in words
                    and re.search(r"(?<![a-z0-9_-])"+re.escape(name)+r"(?![a-z0-9_-])",
                                  _norm(slide["title"]))):
                continue
            names, ends = {}, {}
            for line in chart["series"]:
                shot = _shot(line["name"])
                if not shot or (shot[0] == 2 and shot[1] not in (None, k)):
                    break
                names[shot[0]] = line["name"]
                ends[shot[0]] = Decimal(str(line["values"][i])) * 100
            if len(ends) == 3:
                yield dict(topic=topic, names=names, ends=ends, chartInput=number,
                           figure=caption.group(1), labels={_norm(x) for x in labels})


def _number(s):
    if re.fullmatch(r"\d{1,3}(?:\.\d{1,6})?", s) and Decimal(s) <= 100:
        return Decimal(s)
    raise ValueError("Invalid percentage cell")


def _aligned(row, header):
    """Require each value to fall in its own column, without empty cells."""
    for i, (cell, label) in enumerate(zip(row, header)):
        if i and cell[0] <= (label[0]+header[i-1][0])/2:
            return False
        if i+1 < len(header) and cell[0] >= (label[0]+header[i+1][0])/2:
            return False
    return True


def _grouped(rows, target, k):
    """A repeated, identical model header is required under each setting."""
    for i, hdr in enumerate(rows):
        names = _texts(hdr)
        if [_norm(s) for s in names[:5]] != ["name", "metric", "split", "sota", "k"]:
            continue
        tail = names[5:]
        server = tail[-2:] == ["(test", "server)"]
        if server:
            tail = tail[:-2]
        n = len(tail)//3
        if not 4 <= n <= 16 or len(set(tail[:n])) != n or tail != tail[:n]*3:
            continue
        shot_rows = [r for r in rows[max(0, i-4):i] if len(r) == 3 and all(_shot(s) for s in _texts(r))]
        if len(shot_rows) != 1:
            continue
        settings = shot_rows[0]
        qualifiers = [_shot(s) for s in _texts(settings)]
        if any(g == 2 and count not in (None, k) for g, count in qualifiers):
            continue
        groups = [g for g, _ in qualifiers]
        if len(set(groups)) != 3 or not all(hdr[5+j*n][0] < w[0] < hdr[4+(j+1)*n][0]
                                             for j, w in enumerate(settings)):
            continue
        for row in rows[i+1:]:
            if _caption(row, "Table"):
                break
            fields = _texts(row)
            if (_norm(fields[0]) != _norm(target["topic"]) or len(fields) < 5
                    or _norm(fields[1]) not in ("acc", "accuracy")
                    or _norm(fields[2]) not in ("dev", "test", "valid", "validation")
                    or fields[4] != str(k)):
                continue
            size = 5+3*n
            if (len(fields) not in (size, size+int(server))
                    or not _aligned(row[3:size], hdr[3:size])):
                continue
            baseline = _number(fields[3])
            cells = fields[5:size]
            values = [_number(x) for x in cells]
            # A separate test-server column must not replace any model cell.
            if len(fields) > size and _number(fields[-1]) != values[(groups.index(2)+1)*n-1]:
                continue
            if any(values[(j+1)*n-1] != target["ends"][g] for j, g in enumerate(groups)):
                continue
            yield dict(raw=[cells[j*n:(j+1)*n] for j in range(3)], groups=groups,
                       settings=_texts(settings), metric=fields[1], split=fields[2],
                       rawBaseline=fields[3], baseline=float(baseline/100), labels=tail[:n],
                       rowY=round(row[0][1], 2))


def _ends(rows, target):
    """Independently locate each endpoint under the task's own column."""
    for i, header in enumerate(rows):
        fields = [_norm(t) for t in _texts(header)]
        if not target["labels"].issubset(fields) or fields.count(_norm(target["topic"])) != 1:
            continue
        col = fields.index(_norm(target["topic"]))
        if not col:
            continue
        found = {}
        for row in rows[i+1:i+16]:
            if _caption(row, "Table"):
                break
            count = len(header)-1
            if len(row) <= count:
                continue
            shot = _shot(row[-count-1][2])
            if not shot or not _aligned(row[-count:], header[1:]):
                continue
            if shot[0] in found:
                found = {}
                break
            found[shot[0]] = row[-count+col-1][2]
        if len(found) == 3 and all(_number(t) == target["ends"][g] for g, t in found.items()):
            yield found


def _tables(doc, target, k):
    if len(doc) > 300:
        return
    accumulated = 0
    for page in doc:
        words = page.get_text("words")
        accumulated += len(words)
        if accumulated > 500_000:
            raise ValueError("Table search budget exceeded")
        tokens = {_norm(w[4]) for w in words}
        if _norm(target["topic"]) not in tokens or "table" not in tokens:
            continue
        rows = _rows(words)
        start = 0
        for i, row in enumerate(rows):
            caption = _caption(row, "Table")
            if not caption:
                continue
            block = rows[start:i]
            start = i+1
            for test, kind in ((_grouped(block, target, k), "grouped"), (_ends(block, target), "ends")):
                for result in test:
                    yield kind, page.number+1, caption.group(1), result


def _markers(pix, raw, color, box):
    """Use only the tall cores of interior data markers, excluding the key."""
    w, h = pix.width, pix.height
    needle = bytes.fromhex(color)
    x0, y0, x1, y1 = (v*d for v, d in zip(box, (w, h, w, h)))
    col = {}
    pos, hits = raw.find(needle), 0
    while pos >= 0:
        hits += 1
        if hits > min(150_000, .08*w*h):
            raise ValueError("Large color field, not a curve")
        if pos % 3 == 0:
            y, x = divmod(pos//3, w)
            if not (x0-2 <= x < x1+2 and y0-2 <= y < y1+2):
                col.setdefault(x, []).append(y)
        pos = raw.find(needle, pos+1)
    if not col or max(col)-min(col) < w*.5:
        raise ValueError("Insufficient visible curve")
    spans = []
    for x, ys in sorted(col.items()):
        if len(ys) < max(4, .008*h) or max(ys)-min(ys)+1 != len(ys):
            continue
        if not spans or x != spans[-1][-1][0]+1:
            spans.append([])
        spans[-1].append((x, (min(ys)+max(ys))/2))
    points = [((a[0][0]+a[-1][0])/2, sum(p[1] for p in a)/len(a)) for a in spans if len(a) >= 2]
    return min(col), max(col), points


def _check_plot(file, keys, result):
    """Reject wrong rows/permutations even if all their endpoints agree."""
    pix = fitz.Pixmap(str(file))
    if pix.alpha or pix.n != 3 or pix.width*pix.height > 4_000_000:
        return None
    # Pixmap.samples copies the complete buffer. Share one immutable buffer
    # across the three color searches for this verified plot only.
    samples = pix.samples
    raw = [_markers(pix, samples, keys[g]["color"], keys[g]["markerBox"]) for g in result["groups"]]
    # At an overlapping endpoint one marker can completely obscure another.
    lo = min(a for a, _, _ in raw)+.018*pix.width
    hi = max(b for _, b, _ in raw)-.018*pix.width
    tracks = [[p for p in points if lo < p[0] < hi] for _, _, points in raw]
    if any(len(points) != len(result["labels"])-2 for points in tracks):
        return None
    if any(max(p[0] for p in step)-min(p[0] for p in step) > .005*pix.width for step in zip(*tracks)):
        return None
    pairs = [(float(value), point[1]) for row, points in zip(result["raw"], tracks)
             for value, point in zip(row[1:-1], points)]
    av = sum(v for v, _ in pairs)/len(pairs)
    ay = sum(y for _, y in pairs)/len(pairs)
    slope = sum((v-av)*(y-ay) for v, y in pairs)/sum((v-av)**2 for v, _ in pairs)
    error = max(abs(y-ay-slope*(v-av)) for v, y in pairs)
    if slope >= 0 or error > max(1.5, pix.height*.003):
        return None
    # Look for independent endpoint support in the color traces. One trace
    # may be hidden only when another endpoint falls at the same location.
    visible = 0
    radius = max(3, round(.007*pix.height))
    for endpoint, x in ((0, min(a for a, _, _ in raw)), (-1, max(b for _, b, _ in raw))):
        ys = [ay+slope*(float(row[endpoint])-av) for row in result["raw"]]
        found = []
        for y, group in zip(ys, result["groups"]):
            rgb = tuple(bytes.fromhex(keys[group]["color"]))
            found.append(any(pix.pixel(i, j) == rgb
                             for i in range(max(0, x-radius), min(pix.width, x+radius+1))
                             for j in range(max(0, round(y)-radius), min(pix.height, round(y)+radius+1))))
        visible += sum(found)
        if any(not ok and not any(seen and abs(z-y) <= 1.5 for z, seen in zip(ys, found))
               for y, ok in zip(ys, found)):
            return None
    return dict(interiorMarkers=len(pairs), maxResidualPx=round(error, 3),
                visibleEndpoints=visible, overlappingEndpoints=6-visible)


def recover_table(page, clip, file, entry, slide, plan):
    """Return a proposal only after a unique match. The caller verifies the crop."""
    try:
        if (slide.get("locked") or slide.get("type") != "figure" or
                page.number+1 != entry.get("sourcePage") or
                not re.fullmatch("[0-9a-f]{64}", entry.get("sourceSha256", ""))):
            return None
        legend = entry.get("legend") or {}
        keys = _keys(legend)
        if not keys:
            return None
        k = _shot(keys[2]["label"])[1]
        target, = _targets(page, clip, slide, plan, k)
        matches = list(_tables(page.parent, target, k))
        (_, number, table, data), = [q for q in matches if q[0] == "grouped"]
        (_, ref_page, ref_table, endpoints), = [q for q in matches if q[0] == "ends"]
        check = _check_plot(file, keys, data)
        if not check:
            return None
        groups = data["groups"]
        series = [dict(name=target["names"][g], values=[float(Decimal(v)/100) for v in row])
                  for g, row in zip(groups, data["raw"])]
        peak = max([data["baseline"]]+[max(line["values"]) for line in series])
        chart = dict(kind="line", labels=data["labels"], series=series, format="0.0%",
                     showValues=False, axisMin=0, axisMax=min(1, max(.1, math.ceil(peak*10)/10)))
        evidence = dict(figurePage=page.number+1, figure=target["figure"], rowY=data["rowY"],
                        settings=data["settings"], legend=[keys[g]["label"] for g in groups],
                        method=legend["method"], rawBaseline=data["rawBaseline"],
                        endpointPage=ref_page, endpointTable=ref_table, chartInput=target["chartInput"],
                        endpointValues=[endpoints[g] for g in groups], **check)
        return dict(chart=chart, topic=target["topic"], metric=data["metric"], split=data["split"],
                    k=k, baseline=data["baseline"], sourcePage=number, table=table, axis="category",
                    raw=data["raw"], evidence=evidence, sourceSha256=entry["sourceSha256"])
    except (ValueError, KeyError, IndexError, AttributeError, TypeError, ArithmeticError,
            RuntimeError, OSError):
        return None
