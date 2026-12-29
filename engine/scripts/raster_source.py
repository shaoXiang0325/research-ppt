"""Check native scientific rasters within one verified PDF.

Only an exact, unambiguous downsample match can replace an image. A grid
detail is a separate illustration made of whole pixels from *visible* tiles.
No network, external photo search, model inference or sharpening.
"""
from __future__ import annotations

import hashlib
import math
import re

import pymupdf as fitz

MB = 1024 ** 2
MAX_SOURCE = 4_000_000
MAX_CANDIDATE = 12_000_000
ZOOM_LIMIT = 1.18
SPACES = ("DeviceGray", "DeviceRGB", "ICCBased(Gray,Artifex Software sGray ICC Profile)",
          "ICCBased(RGB,Artifex Software sRGB ICC Profile)")


def _save(out, stem, pixmap, **values):
    data = pixmap.tobytes("png")
    if len(data) > 24 * MB or out.total + len(data) > 160 * MB:
        raise ValueError("Raster review image budget exceeded")
    path = out.out / (stem + ".png")
    with path.open("xb") as stream:
        stream.write(data)
    out.total += len(data)
    return dict(file=path.name, width=pixmap.width, height=pixmap.height,
                sourceType="raster", sha256=hashlib.sha256(data).hexdigest(), **values)


def _simple(page, image):
    a, b, c, d, _, _ = image["transform"]
    return (not page.rotation and image.get("xref") and not image.get("has-mask")
            and image.get("cs-name") in SPACES
            and image.get("bpc") == 8 and a > 0 and not b and not c and d > 0
            and abs(a / d * image["height"] / image["width"] - 1) < .001)


def _visible(page, box, pix, height):
    """Compare native pixels to the page itself, including Form XObject clips.

    An image bounding box alone can include pixels hidden by a clipping path.
    Require a complete match at native scale before showing any of them.
    """
    w, h = pix.width, pix.height
    if pix.alpha or pix.n not in (1, 3) or not 0 < height <= h:
        return False
    matrix = fitz.Matrix(w / box.width, h / box.height).pretranslate(-box.x0, -box.y0)
    clip = fitz.Rect(box.x0, box.y0, box.x1, box.y0 + box.height * height / h)
    preview = page.get_pixmap(matrix=matrix, clip=clip, colorspace=pix.colorspace,
                              alpha=False, annots=False)
    return ((preview.x, preview.y, preview.width, preview.height) == (0, 0, w, height)
            and preview.samples == pix.samples[:pix.stride * height])


def _candidates(doc, src):
    """Only inspect visible resources of the same PDF, once per xref."""
    valid = {(src.width << n, src.height << n): n for n in (1, 2, 3)}
    refs = {}
    if len(doc) > 500:
        return None
    for page_index in range(len(doc)):
        for ref, mask, width, height, bits, space, *_ in doc.get_page_images(page_index):
            n = valid.get((width, height))
            if (not n or not ref or mask or bits != 8 or space != src.colorspace.name.split("(")[0]
                    or width * height > MAX_CANDIDATE):
                continue
            refs.setdefault(ref, (page_index, n, width * height))
            if len(refs) > 16:
                return None
    if sum(pixels for _, _, pixels in refs.values()) > 24_000_000:
        return None
    return refs


def _replica(low, high, n):
    """Reject an exact pixel-repeat enlargement with no extra detail."""
    step = 1 << n
    a, b = low.samples, high.samples
    for y in range(high.height):
        i, j = (y >> n) * low.stride, y * high.stride
        for k in range(low.n):
            row = a[i+k:i+low.stride:low.n]
            for offset in range(step):
                if b[j+offset*low.n+k:j+high.stride:low.n*step] != row:
                    return False
    return True


def _recover(page, src, entry, audit, out, prefix):
    refs = _candidates(page.parent, src)
    if refs is None:
        audit["reason"] = "search-budget"
        return
    audit["candidates"] = len(refs)
    audit["reason"] = "no-exact-match" if refs else "no-larger-candidate"
    matches = {}
    for ref, (index, n, _) in refs.items():
        candidate_page = page.parent[index]
        occurrences = [im for im in candidate_page.get_image_info(xrefs=True)
                       if im.get("xref") == ref and _simple(candidate_page, im)]
        if not occurrences:
            continue
        high = fitz.Pixmap(page.parent, ref)
        if high.alpha or high.n != src.n or high.colorspace.name != src.colorspace.name:
            continue
        audit["checked"] += 1
        reduced = fitz.Pixmap(high, 0)
        reduced.shrink(n)
        if reduced.samples != src.samples or _replica(src, high, n):
            continue
        if not any(_visible(candidate_page, fitz.Rect(im["bbox"]), high, high.height)
                   for im in occurrences[:5]):
            continue
        key = hashlib.sha256(high.samples).hexdigest()
        matches[key] = (ref, index, n)
        if len(matches) > 1:
            audit["reason"] = "ambiguous-match"
            return
    if not matches:
        return
    ref, index, n = next(iter(matches.values()))
    high = fitz.Pixmap(page.parent, ref)
    entry["replacement"] = _save(out, prefix+"-matched", high, method="verified-downsample",
                                 xref=ref, bounds=entry["bounds"], matchedPage=index+1)
    layer = entry["layers"][0]
    zoom = round(max(layer["shown"][0]/high.width, layer["shown"][1]/high.height), 3)
    layer.update(native=[high.width, high.height], xref=ref, zoom=zoom)
    entry["worstZoom"] = zoom
    audit.update(status="recovered", reason="exact-downsample", matchedXref=ref,
                 matchedPage=index+1, matchedNative=layer["native"], reduction=1 << n,
                 sha256=entry["replacement"]["sha256"])
    if zoom <= ZOOM_LIMIT and "bitmap-upscale" in entry["warnings"]:
        entry["warnings"].remove("bitmap-upscale")


def _axis(lines):
    """Find equally sized square cells separated by full near-white gutters."""
    spans = []
    start = 0
    for i, pixels in enumerate(lines):
        white = min(pixels) >= 218 and sum(pixels) >= 248 * len(pixels)
        if white:
            if start < i:
                spans.append((start, i))
            start = i+1
    if start <= i:
        spans.append((start, i+1))
    if len(spans) < 2 or spans[0][0] or spans[-1][1] != i+1:
        return None
    tile = spans[0][1]
    pitch = spans[1][0]
    if (not 12 <= tile <= 96 or not 1 <= pitch - tile <= tile // 4
            or any((a, b) != (j*pitch, j*pitch+tile) for j, (a, b) in enumerate(spans))):
        return None
    return spans


def _focus_row(slide):
    """Do not infer a preferred example if the author does not name one."""
    text = " ".join(str(slide.get(field, "")) for field in
                    ("alt", "summary", "caption", "body", "notes"))
    if not re.search(r"从左(?:到|向|往)右|自左(?:至|向)右|left[ -]to[ -]right", text, re.I):
        return None
    digits = "〇一二三四五六七八九十"
    rows = {digits.index(s) if s in digits else int(s)
            for s in re.findall(r"第\s*([一二三四五六七八九十]|\d{1,2})\s*[行排]", text)}
    rows.update(int(s) for s in re.findall(r"\brow\s*(\d{1,2})\b", text, re.I))
    return rows.pop() if len(rows) == 1 else None


def _strip(src, grid, screen):
    """Copy a whole number of identical pixels, with blank space between tiles."""
    width = round(1136 * screen / 720)
    tile, boxes = grid["tile"], grid["boxes"]
    count = len(boxes)
    repeat = math.floor(width / ((count+1) * tile))
    if repeat < 2:
        return None
    h = repeat * tile
    lefts = [round(i * (width-h) / (count-1)) for i in range(count)]
    # Keep the first and last tiles flush to the edges. The mean spacing may
    # be fractional, so use outputBoxes for exact editable label positions.
    grid.update(repeat=repeat, gap=(width-count*h)/(count-1),
                outputBoxes=[[x, 0, x+h, h] for x in lefts])
    buf = bytearray(b"\xff" * (width * h * src.n))
    raw, n, stride = src.samples, src.n, width * src.n
    for x, (x0, y0, x1, y1) in zip(lefts, boxes):
        for y in range(y0, y1):
            a, b = y*src.stride + x0*n, y*src.stride + x1*n
            row = b"".join(raw[j:j+n] * repeat for j in range(a, b, n))
            for r in range(repeat):
                offset = ((y-y0)*repeat+r)*stride+x*n
                buf[offset:offset+len(row)] = row
    return fitz.Pixmap(src.colorspace, width, h, bytes(buf), False)


def _grid_detail(page, box, clip, src, row, entry, out, prefix, screen):
    # Only a top-aligned strip of complete rows, never an arbitrary cut.
    if clip.x0 > box.x0 or clip.y0 > box.y0 or clip.x1 < box.x1:
        return
    w, h = src.width, src.height
    gray = fitz.Pixmap(fitz.csGRAY, src).samples if src.n == 3 else src.samples
    xs = _axis(gray[i::w] for i in range(w))
    ys = _axis(gray[i*w:(i+1)*w] for i in range(h))
    if not xs or not ys or not 9 <= len(xs) <= 100 or xs[0][1] != ys[0][1]:
        return
    visible = math.floor(h * (min(box.y1, clip.y1)-box.y0) / box.height + .001)
    rows = sum(b <= visible for _, b in ys)
    if not 1 <= row <= rows or rows < 2:
        return
    bottom = ys[rows-1][1]
    if not _visible(page, box, src, bottom):
        return
    cols = [round(i * (len(xs)-1) / 5) + 1 for i in range(6)]
    y0, y1 = ys[row-1]
    boxes = [[xs[j-1][0], y0, xs[j-1][1], y1] for j in cols]
    # Project only visible cell centers, relative to the verified page clip.
    cx=[round((box.x0+box.width*(xs[col-1][0]+xs[col-1][1])/(2*w)-clip.x0)/clip.width,6) for col in cols]
    cy=round((box.y0+box.height*(y0+y1)/(2*h)-clip.y0)/clip.height,6)
    if not all(0<=v<=1 for v in cx+[cy]):
        return
    grid = dict(row=row, columns=cols, rows=rows, cols=len(xs), tile=y1-y0,
                centerY=cy, centers=cx,
                boxes=boxes, xref=entry["layers"][0]["xref"])
    strip = _strip(src, grid, screen)
    if strip is None:
        return
    bounds = [box.x0/page.rect.width, (box.y0+box.height*y0/h)/page.rect.height,
              box.x1/page.rect.width, (box.y0+box.height*y1/h)/page.rect.height]
    zoom = grid["repeat"]
    layer = dict(native=[grid["tile"]]*2, shown=[strip.height]*2, zoom=zoom, xref=grid["xref"])
    panel = _save(out, prefix+"-grid", strip, method="pixel-grid", grid=grid,
                  bounds=bounds, label=f"第 {row} 行的 6 个局部", measuredWidth=strip.width,
                  layers=[dict(layer, box=b) for b in boxes], worstZoom=zoom,
                  textCount=0, warnings=["pixel-grid-detail"])
    entry["details"] = [panel]
    entry["rasterAudit"].update(status="detail", grid=grid, detailSha256=panel["sha256"])


def audit_raster(page, clip, stats, entry, slide, out, prefix, screen):
    """Enrich a verified, unlocked figure_review entry. Never edit its PDF."""
    if not entry["layers"]:
        return
    limited = entry["worstZoom"] > ZOOM_LIMIT
    audit = dict(status="limited" if limited else "native", candidates=0, checked=0,
                 reason="projection-limit" if limited else "within-native-limit")
    entry["rasterAudit"] = audit
    if not limited:
        return
    # The existing PDF render preserves overlaid labels, masks and diagrams.
    images, paints, words, masks = stats
    selected = [im for im in images if clip.intersects(im["bbox"])]
    if (entry["kind"] != "raster" or len(entry["layers"]) != 1 or len(selected) != 1
            or entry["textCount"] or page.rotation
            or any(k != "fill-image" and clip.intersects(b) for k, b, *_ in paints)):
        audit["reason"] = "preserve-composite"
    else:
        im = selected[0]
        box = fitz.Rect(im["bbox"])
        audit.update(native=[im["width"], im["height"]], originalXref=im["xref"])
        if not _simple(page, im) or im["xref"] in masks:
            audit["reason"] = "unsupported-transform-or-mask"
        elif im["width"] * im["height"] > MAX_SOURCE:
            audit["reason"] = "source-budget"
        else:
            src = fitz.Pixmap(page.parent, im["xref"])
            if not src.alpha and src.n in (1, 3):
                if (all(abs(a-b) < .001 for a, b in zip(clip, box))
                        and _visible(page, box, src, src.height)):
                    _recover(page, src, entry, audit, out, prefix)
                else:
                    audit["reason"] = "preserve-crop"
                row = _focus_row(slide)
                if row and audit["status"] != "recovered" and not entry.get("details"):
                    _grid_detail(page, box, clip, src, row, entry, out, prefix, screen)
    if entry["worstZoom"] > ZOOM_LIMIT:
        entry["warnings"].append("raster-source-limited")
