"""Local legend measurements, taken only after figure_review verifies a crop.

Look for aligned colored keys or labels attached to open vector curves.
Never infer semantic order from curve position. Coordinates are [left, top,
right, bottom], fractions of the verified image with a top-left origin.
"""
from __future__ import annotations

from collections import Counter
import math
import os
import re
import statistics
import unicodedata

import pymupdf as fitz


_MAX_KEYS = 40
_MIN_SCORE = .85


def _result(method, status, entries=None):
    return dict(method=method, status=status, entries=entries or [])


def _pdf_lines(page, clip):
    data = page.get_text("dict", clip=clip, flags=0)
    for block in data["blocks"]:
        for line in block.get("lines", ()):
            if line["dir"][0] < .99:
                continue
            x, y, r, b = line["bbox"]
            box = [(x-clip.x0)/clip.width, (y-clip.y0)/clip.height,
                   (r-clip.x0)/clip.width, (b-clip.y0)/clip.height]
            yield dict(text="".join(s["text"] for s in line["spans"]), confidence=1., box=box)


def _normal_box(coords, width, height):
    return [round(max(0., min(v/d, 1.)), 6) for v, d in zip(coords, (width, height)*2)]


def _candidate(pix, line, left_limit=0):
    text = unicodedata.normalize("NFKC", line["text"]).strip()
    label = re.sub(r'^[•●·—–‒\s]+', '', text)
    if (len(label) > 120 or not any(t.isalpha() for t in label) or
            not label.isprintable() or not (_MIN_SCORE <= line['confidence'] <= 1)):
        return None
    width, height = pix.width, pix.height
    box = _normal_box(line['box'], 1, 1)
    x, y, right, bottom = (a*b for a, b in zip(box, (width, height)*2))
    h = bottom - y
    if not (6 <= h <= min(180, height*.25)) or right - x < .25*h:
        return None
    # OCR may include the swatch itself as a bullet. In that case the
    # reported text rectangle starts inside the key rather than beside it.
    bullet = label != text
    left = max(0, round(x-5*h), left_limit)
    end = min(width, round(x+(2.7*h if bullet else 0)))
    top, base = max(0, round(y-.03*h)), min(height, round(bottom+.03*h))
    hits = []
    rgb = pix.samples_mv
    for j in range(top, base):
        for i in range(left, end):
            p = (j*width+i)*3
            c = (rgb[p], rgb[p+1], rgb[p+2])
            chroma = max(c)-min(c)
            if chroma >= 42:
                hits.append((i, j, c, chroma))
    if len(hits) < max(5, h*.5):
        return None
    # Keep the saturated core, avoiding the white anti-aliased boundary.
    cutoff = .80 * max(t[3] for t in hits)
    core = [t[2] for t in hits if t[3] >= cutoff]
    color, count = Counter(core).most_common(1)[0]
    if count < len(core)*.12:
        color = tuple(round(statistics.median(channel)) for channel in zip(*core))
    # Compare chroma direction (unchanged by mixing white into an RGB color).
    def signature(c):
        spread = max(c) - min(c)
        return tuple((channel-min(c))/spread for channel in c) if spread else (0, 0, 0)
    base_sig = signature(color)
    pixels = [(i, j) for i, j, c, _ in hits if math.dist(signature(c), base_sig) < .25]
    purity = len(pixels) / len(hits)
    if purity < .9:
        return None
    xs = sorted({i for i, j in pixels})
    ys = [j for i, j in pixels]
    x0, x1, y0, y1 = xs[0], xs[-1]+1, min(ys), max(ys)+1
    if (x0 <= left or x1 >= end or (not bullet and x-x1 > h*1.8) or
            not .42*h <= x1-x0 <= 4*h or y1-y0 > h or
            abs((y1+y0-y-bottom)/2) > h*.31 or len(xs) < .35*(x1-x0)):
        return None
    # A repeated key must have a visible interior gap to count as dashed.
    dashed = any(b-a-1 >= max(2, .1*h) for a, b in zip(xs, xs[1:]))
    key = dict(label=label, color=bytes(color).hex().upper(), labelBox=box,
               markerBox=_normal_box((x0, y0, x1, y1), width, height),
               style='dashed' if dashed else 'solid', verification='pixels',
               confidence=round(min(line['confidence'], purity, .98), 3))
    return key, (x0+x1)/2, (y0+y1)/2, h, x1-x0


def _strokes(page, clip, pix):
    """Separate short keys from long, unbroken left-to-right paths."""
    short, curves = [], []
    def project(p):
        return ((p[0]-clip.x0)*pix.width/clip.width,
                (p[1]-clip.y0)*pix.height/clip.height)
    drawings = page.get_cdrawings()
    if len(drawings) > 30000:
        return short, curves
    for path in drawings:
        rgb, cmds = path.get('color'), path['items']
        if (path['type'] != 's' or not rgb or len(rgb) != 3 or max(rgb)-min(rgb) < .16
                or path.get('stroke_opacity', 1) < .9 or path.get('closePath')
                or not 1 <= len(cmds) <= 6000 or not all(cmd[0] == 'l' for cmd in cmds)):
            continue
        color = tuple(max(0, min(int(c*255), 255)) for c in rgb)
        dash = re.search(r'\[([^\]]*)\]', path.get('dashes') or '[]')
        if not dash:
            continue
        style = 'dashed' if dash[1].strip() else 'solid'
        x0, y0 = project(cmds[0][1])
        x1, y1 = project(cmds[-1][2])
        if not (0 < x1 < pix.width and 0 < y1 < pix.height):
            continue
        if len(cmds) == 1 and abs(y1-y0) <= 1.5:
            short.append((min(x0,x1), max(x0,x1), y1, color, style))
        elif (len(cmds) >= 3 and x1-x0 >= pix.width*.1 and
              all(cmd[2][0] >= cmd[1][0] for cmd in cmds) and
              all(math.dist(a[2], b[1]) < .01 for a,b in zip(cmds, cmds[1:]))):
            curves.append((x0, x1, y1, color, style))
        if len(curves) > 200 or len(short) > 2000:
            return [], []
    return short, curves


def _endpoints(pix, lines, curves):
    """Require two uniquely labelled endpoints aligned in one panel.

    A PDF can contain clipped, occluded or invisible paths. Check actual
    terminal pixels as well as geometry before trusting a curve.
    """
    if len(curves) < 2:
        return []
    w, h = pix.width, pix.height
    pairs = []
    for line in lines[:500]:
        label = unicodedata.normalize('NFKC', line['text']).strip()
        if not (1 <= len(label) <= 120 and label.isprintable() and any(c.isalpha() for c in label)):
            continue
        box = _normal_box(line['box'], 1, 1)
        left, top, right, bottom = (a*b for a, b in zip(box, (w, h)*2))
        size = bottom-top
        if not 6 <= size <= min(h*.25, 180) or right-left < size*.5:
            continue
        nearby = []
        for i, (start, x, y, color, style) in enumerate(curves):
            if x-start < size*3:
                continue
            above = abs(right-x) < .65*size and -.1*size <= y-bottom <= .7*size
            beside = 0 < left-x <= size and abs(y-(top+bottom)/2) <= .5*size
            if above or beside:
                nearby.append(i)
        if len(nearby) == 1:
            pairs.append((nearby[0], label, size, box))
    matches = []
    counts = Counter(p[0] for p in pairs)
    for i, label, size, box in pairs:
        if counts[i] != 1:
            continue
        _, x, y, color, style = curves[i]
        # Exclude close/crossing endpoints even when one label is unreadable.
        if any(j != i and math.dist((x, y), (u, v)) < size*.9
               for j, (_, u, v, _, _) in enumerate(curves)):
            continue
        a, b = max(0, int(x-.65*size)), max(0, int(y-.3*size))
        c, d = min(w, round(x+2)), min(h, round(y+.3*size))
        swatch = Counter(pix.pixel(col, row) for row in range(b, d) for col in range(a, c))
        dark = [(n, rgb) for rgb, n in swatch.items() if max(rgb)-min(rgb) >= 42]
        if not dark:
            continue
        n, rgb = max(dark)
        if n < max(3, size*.25) or math.dist(rgb, color) > 15:
            continue
        key = dict(label=label, color=bytes(rgb).hex().upper(), style=style,
                   labelBox=box, markerBox=_normal_box((a,b,c,d), w, h),
                   layout='endpoint', verification='pdf-stroke', confidence=.95)
        matches.append((key, x, y, size))
    return [k for k,x,y,size in matches if any(
        other['label'].casefold() != k['label'].casefold()
        and (other['color'],other['style']) != (k['color'],k['style'])
        and abs(u-x) <= size*.6 and abs(v-y) >= size and .6 <= size/s <= 1.7
        for other,u,v,s in matches)]


def _keys(pix, lines, short=()):
    # Prevent the preceding label or key from bleeding into this search.
    lines = lines[:500]
    candidates = []
    for t in lines:
        l, top, _, bottom = t['box']
        limit = max((prev['box'][2] for prev in lines
                     if prev['box'][2] < l and prev['box'][1] < (top+bottom)/2 < prev['box'][3]),
                    default=0)
        candidate = _candidate(pix, t, int(limit*pix.width))
        if candidate:
            candidates.append(candidate)
    keys = []
    for entry, x, y, h, length in candidates:
        vertical, horizontal = False, False
        for peer, px, py, ph, extent in candidates:
            if (entry['label'].casefold() == peer['label'].casefold()
                    or not .55 <= h/ph <= 1.8 or not .5 <= length/extent <= 2):
                continue
            scale = max(h, ph)
            if abs(px-x) <= .5*scale and .7 <= abs(py-y)/scale <= 3.2:
                vertical = True
            if abs(py-y) <= .28*scale:
                first, second = (entry, peer) if x < px else (peer, entry)
                gap = (second['markerBox'][0]-first['labelBox'][2])*pix.width
                if .15*scale <= gap <= 10*scale:
                    horizontal = True
        if not (vertical or horizontal):
            continue
        entry['layout'] = 'grid' if vertical and horizontal else 'column' if vertical else 'row'
        nearby = [(rgb,style) for a,b,cy,rgb,style in short if
                  abs((a+b)/2-x) <= h*.2 and abs(cy-y) <= h*.15 and abs(b-a-length) <= h*.5]
        if nearby:
            rgb, style = nearby[0]
            if len(nearby) != 1 or math.dist(rgb, bytes.fromhex(entry['color'])) > 18:
                continue
            entry.update(style=style, verification='pdf-stroke')
        keys.append(entry)
    return keys if 2 <= len(keys) <= _MAX_KEYS else []


def _likely_plot(pix):
    # Automatic OCR only. Avoid scanning photo mosaics without a flat
    # background, or greyscale images without any measurable colored key.
    samples = pix.samples_mv
    stride = max(1, pix.width*pix.height//12000)
    palette = Counter()
    colored = 0
    for i in range(0, len(samples), stride*3):
        r, g, b = samples[i:i+3]
        palette[r//16, g//16, b//16] += 1
        colored += max(r, g, b)-min(r, g, b) >= 42
    return colored >= 2 and max(palette.values()) >= .15*sum(palette.values())


def detect_legend(page, clip, file):
    """An unavailable recognizer or malformed image cannot fail a paper run."""
    try:
        lines = list(_pdf_lines(page, clip))
        mode = os.getenv('SCHOLAR_LEGEND_OCR', 'auto').strip().lower()
        use_ocr = len(lines) < 2 and any(
            clip.intersects(row['bbox']) for row in page.get_image_info())
        if use_ocr and mode == 'off':
            return _result('none', 'disabled')
        pix = fitz.Pixmap(str(file))
        if pix.width*pix.height > 16_000_000 or pix.colorspace is None or pix.colorspace.n == 1:
            return _result('none', 'no-match')
        if pix.colorspace.n != 3:
            pix = fitz.Pixmap(fitz.csRGB, pix)
        if pix.alpha:
            pix = fitz.Pixmap(pix, 0)
        method = 'pdf-text'
        if use_ocr:
            if mode == 'auto' and not _likely_plot(pix):
                return _result('none', 'no-match')
            from legend_ocr import recognize
            method, lines = recognize(file, pix.width, pix.height, mode)
            if method == 'none':
                return _result('none', 'unavailable')
        short, curves = _strokes(page, clip, pix) if method == 'pdf-text' else ([], [])
        keys = _keys(pix, lines, short)
        if not keys:
            keys = _endpoints(pix, lines, curves)
        if len(keys) > _MAX_KEYS:
            keys = []
        return _result(method, 'detected' if keys else 'no-match', keys)
    except (OSError, RuntimeError, ValueError, IndexError, TypeError, AttributeError, KeyError):
        return _result('none', 'unavailable')
