"""Suggest contextual figure crops without changing a single stroke of the source.

The caller keeps the original overview, checks the native pixel budget and
renders both details with a locator. Bounds here are local to the *figure*,
not the page. Crossings count observed marks, never inferred network edges.
"""
from __future__ import annotations

import re

import pymupdf as fitz


FRAME = (850, 445)
MIN_GAIN = 1.2


def _runs(flags):
    start = None
    for i, active in enumerate(flags):
        if active and start is None:
            start = i
        if not active and start is not None:
            yield start, i
            start = None
    if start is not None:
        yield start, i + 1


def _strokes(page, clip, axis):
    """Thin stroke envelopes in displayed coordinates, including dashed paths."""
    matrix = page.rotation_matrix
    other = 1 - axis
    length = clip[axis + 2] - clip[axis]
    across = clip[other + 2] - clip[other]
    for path in page.get_cdrawings():
        if 's' not in path['type'] or not path.get('stroke_opacity', 1):
            continue
        box = fitz.Rect(path['rect']) * matrix
        start = (box[axis] - clip[axis]) / length
        end = (box[axis + 2] - clip[axis]) / length
        breadth = (box[other + 2] - box[other]) / across
        center = (box[other] - clip[other]) / across + breadth / 2
        if breadth < .018 and .01 < center < .99 and min(1, end) - max(0, start) > .045:
            dashed = bool(re.search(r'\[\s*[.\d]', path.get('dashes') or ''))
            yield start, end, center, dashed


def _pair(clip, scale, axis, low, high, counts, mode):
    """[0, high] and [low, 1] retain the common strip in both details."""
    if not 0 < low <= high < 1:
        return []
    labels = (('左侧局部', '右侧局部'), ('上部局部', '下部局部'))[axis]
    edges = (('right', 'left'), ('bottom', 'top'))[axis]
    result = []
    for i, cut in enumerate((high, low)):
        pos = axis + (2 if i == 0 else 0)
        bounds = list(clip)
        bounds[pos] = clip[axis] + cut * (clip[axis + 2] - clip[axis])
        box = fitz.Rect(bounds)
        if min(FRAME[0] / box.width, FRAME[1] / box.height) < scale * MIN_GAIN:
            return []
        rect = [0, 0, 1, 1]
        rect[pos] = round(cut, 7)
        context = dict(axis='xy'[axis], rect=rect, edges=[edges[i]],
                       mode=mode, crossings=counts[i])
        result.append((box, labels[i], context))
    return result


def _clear(spans, axis, point, margin):
    return all(point + margin < box[axis] or point - margin > box[axis + 2]
               for box, _, _ in spans)


def _dashed(page, clip, profile, spans, scale, segments):
    """An apparently white gutter can be the interval between two dashes."""
    first = segments[0][0]
    axis = 0 if first.x1 < clip.x1 else 1
    length = clip[axis + 2] - clip[axis]
    seam = (first[axis + 2] - clip[axis]) / length
    through = [(a, b) for a, b, _, dashed in _strokes(page, clip, axis)
               if dashed and a < seam < b]
    if not through:
        return []
    # Reuse only completely blank gaps in the nearby strip crossed by dashes.
    # Never extend a crop across another panel's frame or label.
    values = (profile.x, profile.y)[axis]
    across = (profile.h, profile.w)[axis]
    n = len(values)
    start = max(0, int(n * (seam - .09)))
    stop = min(n, int(n * (seam + .09)))
    allowed = max(3, int(across * .035))
    candidates = []
    for a, b in _runs(value == 0 for value in values):
        if not (start <= a < b <= stop and b - a >= max(4, .003*n)):
            continue
        point = ((a + b) / 2 + profile.origin[axis]) / profile.zoom
        cut = (point - clip[axis]) / length
        if (all(x < cut < y for x, y in through)
                and _clear(spans, axis, point, .001 * length)
                and max(values[min(a, int(n*seam)):max(b, int(n*seam)+1)]) <= allowed):
            candidates.append(cut)
    if not candidates:
        return None
    return _pair(clip, scale, axis, min(candidates), max(candidates),
                 [len(through)] * 2, 'dashed') or None


def _blocks(profile):
    """Find multiple stacked, wide, filled runs. A photograph is not enough."""
    w, h = profile.w, profile.h
    if not .045 < sum(profile.y) / (w*h) < .48:
        return []
    line = b'\x01' * max(1, int(.15*w))
    rows = (line in profile.data[i*w:(i+1)*w] for i in range(h))
    return [(a+b)/(2*h) for a, b in _runs(rows) if .012*h < b-a < .19*h]


def _channels(profile, clip, spans):
    """Require stable, isolated thin marks over a vertical neighborhood.

    Test more than the single emptiest scanline. Both ends of each narrow band
    must agree with its centre. Exclude even blank ascenders of PDF labels.
    """
    w, h = profile.w, profile.h
    margin = .0025 * clip.height
    def point(i):
        return (i + profile.origin[1]) / profile.zoom

    def marks(i):
        return list(_runs(profile.data[i*w:(i+1)*w]))

    eligible = (.25*h < i < .75*h and 0 < ink < .075*w
                and _clear(spans, 1, point(i), margin)
                for i, ink in enumerate(profile.y))
    for a, b in _runs(eligible):
        if b-a < max(7, .007*h):
            continue
        radius = max(1, int(.003*h))
        for k in ((a+b)//2, a+(b-a)//3, b-1-(b-a)//3):
            if k-radius < a or k+radius >= b:
                continue
            mid = marks(k)
            if not 1 <= len(mid) <= 10 or any(y-x > .018*w for x, y in mid):
                continue
            # Slanted branches and arrowheads are risky; allow only slight drift.
            ends = [marks(k+delta) for delta in (-radius, radius)]
            if any(len(row) != len(mid) or any(abs(x-u)+abs(y-v) > .009*w
                   for (x, y), (u, v) in zip(row, mid)) for row in ends):
                continue
            yield (point(k)-clip.y0) / clip.height, len(mid), (b-a)/h
            break


def focus_regions(page, clip, profile, spans, scale, source_type, segments, small_text):
    """Return two (PDF Rect, label, context) records, [] to defer, None to veto.

    Independent panels keep the original whitespace-only rule. For connected
    drawings, horizontal bands preserve long left-right paths and duplicate a
    shared row of nodes. If a dashed connector invalidates a proposed white
    gutter but no clear enlargement is possible, retain the overview alone.
    """
    if len(segments) == 2:
        return _dashed(page, clip, profile, spans, scale, segments)
    if segments or not profile or min(profile.w, profile.h) < 200:
        return []
    if clip.width * scale * MIN_GAIN > FRAME[0]:
        return []
    if source_type == 'vector' and small_text and 6 <= len(spans) <= 1500:
        rows = [y for a, b, y, _ in _strokes(page, clip, 0) if b-a > .18]
        if len(rows) < 2 or max(rows)-min(rows) < .16:
            return []
    elif source_type == 'raster' and not spans and clip.height > 1.08*clip.width:
        rows = _blocks(profile)
        if len(rows) < 4:
            return []
    else:
        return []
    channels = list(_channels(profile, clip, spans))
    options = []
    for low, n, width in channels:
        for high, m, height in channels:
            if not (.12 < high-low < .39 and low < .47 and high > .53):
                continue
            if not any(low+.025 < y < high-.025 for y in rows):
                continue
            pair = _pair(clip, scale, 1, low, high, (m, n), 'connector')
            if pair:
                # Prefer a few continuing lines to a cut across many outlines.
                merit = (min(.03, width) + min(.03, height) - abs(low+high-1)
                         - abs(high-low-.26)*.35 - .018*(n+m))
                options.append((merit, pair))
    return max(options, key=lambda item: item[0])[1] if options else []
