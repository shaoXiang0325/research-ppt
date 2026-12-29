"""Review local PDF figures using the renderer's actual projected rectangles.

python3 figure_review.py plan.json report.json paper.pdf new-directory

Open new-directory/review.json. Generated files are optional replacements
and additional detail panels, never destructive edits. Optional local legend OCR. No network, image
synthesis or generic raster sharpening. Requires PyMuPDF, as does source_pack.
"""
from __future__ import annotations

import argparse
from contextlib import nullcontext
import hashlib
import json
import math
import re
import statistics
from pathlib import Path

try:
    import pymupdf as fitz
except ImportError:
    fitz = None

from photo_pdf import image_index, inventory, region


def locator(out, src, rect, stem):
    """Generate a separate navigational inset. Never mark up the evidence itself."""
    w,h = src.width,src.height
    x,y,u,v = (round(t*d) for t,d in zip(rect,(w,h,w,h)))
    # Muted outside bands with a dark outline for monochrome projectors.
    with fitz.open() as doc:
        canvas=doc.new_page(width=w+16,height=h+16)
        canvas.insert_image((8,8,w+8,h+8),pixmap=src)
        for band in [(0,0,x,h),(u,0,w,h),(x,0,u,y),(x,v,u,h)]:
            if not fitz.Rect(band).is_empty:
                canvas.draw_rect(fitz.Rect(band)+(8,8,8,8),color=None,fill=(1,1,1),fill_opacity=.78)
        canvas.draw_rect((8+x,8+y,8+u,8+v),color=(.75,.23,.05),width=12)
        data=canvas.get_pixmap().tobytes('png')
    if out.total+len(data)>160*MB:
        raise ValueError('Locator image budget exceeded')
    out.total+=len(data)
    name=stem+'-locator.png'
    with (out.out/name).open('xb') as f:
        f.write(data)
    return name

MB = 1024 ** 2
TEXT_LIMIT = 12  # em height in the logical 1280 x 720 frame
ZOOM_LIMIT = 1.18


def read_json(file, limit=16 * MB):
    if not file.is_file() or file.stat().st_size > limit:
        raise ValueError("Invalid JSON input or size limit exceeded")
    return json.loads(file.read_text(encoding="utf-8"))


def sha256(file):
    digest = hashlib.sha256()
    with file.open('rb') as stream:
        for chunk in iter(lambda: stream.read(128 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def intersect(a, b):
    return max(0, min(a.x1, b.x1) - max(a.x0, b.x0)) * max(0, min(a.y1, b.y1) - max(a.y0, b.y0))


def pixel_pair(x, y):
    return [round(x, 2), round(y, 2)]


def centered(box, clip):
    return ((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2) in clip


def pdf_text(page, clip, scale):
    """Measure spans by center, excluding the surrounding paper and captions."""
    spans = []
    rotation = page.rotation_matrix
    for block in page.get_text("dict", flags=0)["blocks"]:
        for line in block.get("lines", []):
            for span in line["spans"]:
                string = span["text"].strip()
                if not string:
                    continue
                box = fitz.Rect(span["bbox"]) * rotation
                if centered(box, clip):
                    spans.append((box, span["size"] * scale, string))
    return spans


def bitmap_layers(page, clip, scale, images):
    """Preserve native axes, even for rotated, clipped or stretched images."""
    layers = []
    for image in images:
        bbox = fitz.Rect(image["bbox"]) * page.rotation_matrix
        visible = intersect(bbox, clip)
        if visible * scale * scale < 4 or min(image["width"], image["height"]) <= 0:
            continue
        a, b, c, d, _, _ = image["transform"]
        w, h = math.hypot(a, b) * scale, math.hypot(c, d) * scale
        zoom = max(w / image["width"], h / image["height"])
        layers.append(dict(native=[image["width"], image["height"]], shown=pixel_pair(w, h),
                           zoom=round(zoom, 3), xref=image.get("xref", 0),
                           visibleFraction=round(visible / max(0.001, bbox.width * bbox.height), 4)))
    return layers


def intervals(values):
    start = None
    for i, active in enumerate(values):
        if active and start is None:
            start = i
        elif not active and start is not None:
            yield start, i
            start = None
    if start is not None:
        yield start, i + 1


class Projection:
    """Screen for unbroken white gutters and tiny rows of tick marks.

    Grayscale projections are used strictly to locate evidence, never exported.
    The high sampling rate reduces the chance of losing very thin plot strokes.
    """
    def __init__(self, page, clip):
        self.zoom = min(2000 / max(clip.width, clip.height), 48)
        p = page.get_pixmap(matrix=fitz.Matrix(self.zoom, self.zoom), clip=clip,
                            alpha=False, colorspace=fitz.csGRAY, annots=False)
        self.w, self.h = p.width, p.height
        self.origin = p.x, p.y
        # Map dark pixels to 1, background to 0.
        self.data = p.samples.translate(bytes([1] * 243 + [0] * 13))
        self.x = [self.data[i::self.w].count(1) for i in range(self.w)]
        self.y = [self.data[i:i+self.w].count(1) for i in range(0, len(self.data), self.w)]

    def ticks(self, scale):
        """Recognize a repeated edge-label pattern, without reading any text."""
        for side in [1, -1]:
            xs = self.x[::side]
            limit = min(self.w // 5, 250)
            edge = next((k for k in range(limit) if xs[k] > self.h * .45), None)
            if not edge or edge < 4:
                continue
            cols = [i for i in range(edge) if xs[i]]
            if not cols or len(cols) > self.h * .24:
                continue
            # Strip antialias bleed adjacent to a frame or color bar.
            if cols[-1] == edge - 1:
                cols.pop()
            if not cols:
                continue
            x0, x1 = (cols[0], cols[-1]+1) if side == 1 else (self.w-1-cols[-1], self.w-cols[0])
            lines = list(intervals(1 in self.data[i+x0:i+x1]
                                   for i in range(0, self.w * self.h, self.w)))
            if len(lines) < 5:
                continue
            sizes = [b-a for a, b in lines]
            steps = [c-a for (a, b), (c, d) in zip(lines, lines[1:])]
            size, step = statistics.median(sizes), statistics.median(steps)
            if (size >= 3 and step >= 1.4 * size
                    and sum(abs(s-size) <= size * .35 for s in sizes) >= .8 * len(sizes)
                    and sum(abs(s-step) < step * .23 for s in steps) >= .8 * len(steps)):
                return round(size * scale / self.zoom, 1)
        return None

    def split(self, clip, spans, scale):
        """Only cut through a blank corridor. Reject cuts through label boxes.

        Prefer two balanced groups. A panel letter or standalone axis title in
        the gap stays with its parent panel. Splitting at a connecting line or
        simply halving a complex network drawing is deliberately unsupported.
        """
        eligible = []
        for axis, values in enumerate((self.x, self.y)):
            n = len(values)
            for left, right in intervals(x == 0 for x in values):
                gap, middle = right-left, (left+right)/2
                if gap < max(4, n*.003) or not .30 <= middle/n <= .70:
                    continue
                # Both pieces need actual content, beyond white space.
                weight = sum(values[:left]) / max(1, sum(values))
                if not .12 < weight < .88:
                    continue
                # The bbox of a PDF glyph includes some blank ascent. Stay
                # inside the verified blank strip, clear of the text itself.
                candidates = ((middle + k * gap + self.origin[axis]) / self.zoom
                              for k in (0, -.2, .2, -.35, .35, -.40, .40))
                coord = next((pt for pt in candidates if all(
                    pt <= box[axis]+.25 or pt >= box[axis+2]-.25 for box, *_ in spans
                )), None)
                if coord is None:
                    continue
                near = .035 * (clip.width if not axis else clip.height)
                # Keep leading a/b/c/d markers on top of their own images.
                if axis == 0 and any(0 <= coord-box.x1 < near and box.y0 < clip.y0+.24*clip.height
                                     and re.fullmatch(r"[\[(]?[A-Za-z][.)\]]?", txt)
                                     for box, _, txt in spans):
                    continue
                # Do not detach an axis label from the row it annotates.
                if axis == 1 and sum(box.width for box, *_ in spans
                                     if 0 <= box.y0-coord < .04*clip.height
                                     and box.x1 < clip.x0 + clip.width*.35) > clip.width*.15:
                    continue
                first, second = list(clip), list(clip)
                first[axis+2] = second[axis] = coord
                pieces = (fitz.Rect(first), fitz.Rect(second))
                gain = min(min(1120 / p.width, 430 / p.height) / scale for p in pieces)
                if gain < 1.15:
                    continue
                merit = min(2.2, gain) + min(.20, 3*gap/n) - abs(.5-middle/n)
                eligible.append((merit, axis, pieces))
        if not eligible:
            return []
        _, axis, (first, second) = max(eligible, key=lambda x: x[0])
        return [(first, ("左侧局部", "上排")[axis]), (second, ("右侧局部", "下排")[axis])]


class FileBudget:
    def __init__(self, out):
        self.out, self.total = out, 0

    def save(self, page, box, target, stats, stem, label=None, minimum=0):
        data, ext, info = region(page, box, target, stats, fitz)
        if max(info["width"], info["height"]) < minimum:
            return None
        if len(data) > 24 * MB or self.total + len(data) > 160 * MB:
            raise ValueError("Re-extraction image budget exceeded")
        self.total += len(data)
        path = self.out / (stem + "." + ext)
        with path.open("xb") as stream:
            stream.write(data)
        bounds = [round(v / dim, 8) for v, dim in zip(box, [page.rect.width, page.rect.height]*2)]
        return dict(file=path.name, label=label, bounds=bounds, sha256=hashlib.sha256(data).hexdigest(),
                    **info)


def source_meta(base, key):
    if not isinstance(key, str) or not key or Path(key).is_absolute():
        return None
    file = (base / key).resolve()
    manifest = file.with_name("source.json").resolve()
    if (base not in file.parents or base not in manifest.parents or not file.is_file()
            or not manifest.is_file() or file.stat().st_size > 24 * MB):
        return None
    meta = read_json(manifest)
    for row in meta["pages"]:
        for asset in row["images"]:
            if asset.get("file") == file.name and asset.get("bounds"):
                return file, meta, row["page"], asset
    return None


def verify(file, meta, asset, pdf_sha, page, box, stats):
    """Reject stale mappings. Legacy manifests can be matched by exact replay."""
    if meta.get("sourceSha256") and meta["sourceSha256"] != pdf_sha:
        return False
    if asset.get("sha256") and meta.get("sourceSha256"):
        return sha256(file) == asset["sha256"]
    target = asset.get("targetLongEdge")
    if target:
        if not 128 <= target <= 6000:
            return False
        data, *_ = region(page, box, target, stats, fitz)
    else:
        # Legacy --dpi exports have no targetLongEdge or DPI field. Infer the
        # integer DPI from the longer side and verify identical PDF pixels.
        long_edge = max(asset['width'], asset['height'])
        estimate = round(long_edge * 72 / max(box.width, box.height))
        expected = sha256(file)
        for dpi in range(max(96, estimate-2), min(450, estimate+2)+1):
            if box.width * box.height * (dpi/72)**2 > 44_000_000:
                continue
            data = page.get_pixmap(dpi=dpi, clip=box, alpha=False, annots=False).tobytes("png")
            if hashlib.sha256(data).hexdigest() == expected:
                return True
        return False
    return hashlib.sha256(data).hexdigest() == sha256(file)


def inspect(out, pdf, pdf_sha, base, entry, frame, screen, allow, slide=None, plan=None, alternate=None,
            lookup=None):
    meta = source_meta(base, entry["image"])
    warnings = entry['warnings']
    if not meta:
        warnings.append('figure-source-unavailable')
        return
    file, manifest, number, asset = meta
    bounds = asset["bounds"]
    if (not 1 <= number <= len(pdf) or len(bounds) != 4 or
            not (0 <= bounds[0] < bounds[2] <= 1 and 0 <= bounds[1] < bounds[3] <= 1)):
        raise ValueError("Invalid figure coordinates in source.json")
    pg = pdf[number-1]
    clip = fitz.Rect(*[s*d for s, d in zip(bounds, [pg.rect.width, pg.rect.height]*2)])
    stats = inventory(pg, lookup)
    if not verify(file, manifest, asset, pdf_sha, pg, clip, stats):
        warnings.append("figure-source-mismatch")
        return
    ratio = screen / 720
    logical_scale = min(frame[0] / clip.width, frame[1] / clip.height)
    scale = logical_scale * ratio
    layers = bitmap_layers(pg, clip, scale, stats[0])
    # Keep unscaled PDF coordinates and sizes. All later panel rectangles
    # are subsets of this clip and use the same center-in-box rule.
    spans = pdf_text(pg, clip, 1)
    sizes = sorted(span[1]*scale for span in spans)
    median = round(statistics.median(sizes), 1) if sizes else None
    small = round(sizes[(len(sizes)-1)//10], 1) if sizes else None
    worst = max((layer["zoom"] for layer in layers), default=0)
    source_type = asset.get("sourceType")
    if not source_type:
        _, _, details = region(pg, clip, 300, stats, fitz)
        source_type = details["sourceType"]
    profile = Projection(pg, clip) if layers else None
    tick = profile.ticks(scale) if profile else None
    entry.update(sourcePage=number, bounds=bounds, kind=source_type, layers=layers,
                 textCount=len(sizes), medianPx=median, smallPx=small, tickPx=tick,
                 worstZoom=worst, sourceSha256=pdf_sha)
    small_text = ((median is not None and median < TEXT_LIMIT*ratio)
                  or (tick is not None and tick < 8*ratio)
                  or (len(sizes) > 10 and sum(i < 8*ratio for i in sizes) > len(sizes)/4))
    if small_text:
        warnings.append("small-figure-text")
    if worst > ZOOM_LIMIT:
        warnings.append("bitmap-upscale")
    if not sizes or (layers and len(sizes) <= 4):
        warnings.append('figure-text-unverified')
    if not allow:
        return
    from legend import detect_legend
    try:
        entry['legend']=detect_legend(pg,clip,file)
    except (ValueError, TypeError, KeyError, AttributeError, IndexError, OSError, RuntimeError, OverflowError, ZeroDivisionError):
        entry['warnings'].append('legend-analysis-failed')
    if (slide and slide.get('type') == 'figure' and entry.get('legend', {}).get('status') == 'detected'
            and plan and any(s.get('type') == 'chart' for s in plan['slides'])):
        from table_recovery import recover_table
        table = recover_table(pg, clip, file, entry, slide, plan)
        if table:
            entry['tableRecovery'] = table
    prefix = "p%03d-%02d" % (entry['page'], entry['slot']+1)
    # Reserve headroom for a restored full-width image if the current engine
    # already reduced the frame. Native pixels are still capped by region().
    original = max(asset["width"], asset["height"])
    target = min(6000, math.ceil(max(entry["shown"]) * 1.25))
    if target > original * 1.02:
        replacement = out.save(pg, clip, target, stats, prefix+'-source', minimum=original*1.02)
        if replacement:
            entry['replacement'] = replacement
    if layers:
        from raster_source import audit_raster
        audit_raster(pg,clip,stats,entry,slide or {},out,prefix,screen)
        if alternate and alternate.apply(pg, clip, stats, entry, out, prefix, scale):
            return
    if entry['details']:
        return
    if not profile:
        if not small_text:
            return
        profile = Projection(pg, clip)
    from structure import focus_regions
    segments = profile.split(clip, spans, logical_scale) if small_text else []
    focus = focus_regions(pg, clip, profile, spans, logical_scale, source_type, segments, small_text)
    if focus is None:
        return
    if focus:
        segments = [(box,label) for box,label,context in focus]
    # A long row of plots may still be unreadable by itself. Split that
    # row again only if the second level has completely clear gutters.
    groups = []
    for box, label in segments:
        if label in ("上排", "下排") and box.width > 3*box.height:
            new_spans = [span for span in spans if centered(span[0], box)]
            if len(new_spans) >= 20:
                sub = Projection(pg, box).split(box, new_spans, min(1120/box.width, 430/box.height))
                if len(sub) == 2 and sub[0][1] == "左侧局部":
                    groups.extend((b, label + title) for b, title in sub)
                    continue
        groups.append((box, label))
    panels = []
    overview = None
    for j, (box, label) in enumerate(groups):
        fw,fh=(850,445) if focus else (1120,430)
        detail_scale = min(fw / box.width, fh / box.height) * ratio
        new_layers = bitmap_layers(pg, box, detail_scale, stats[0])
        if not focus and any(layer['zoom'] > ZOOM_LIMIT for layer in new_layers):
            warnings.append('detail-bitmap-limited')
            return
        panel = out.save(pg, box, min(6000, math.ceil(detail_scale*max(box.width, box.height)*1.5)),
                         stats, prefix+'-detail-%d'%(j+1), label)
        if focus:
            if overview is None:
                z = 1080 / max(clip.width, clip.height)
                overview = pg.get_pixmap(matrix=fitz.Matrix(z,z), clip=clip, alpha=False, annots=False)
            panel['context']=focus[j][2]
            panel['locator']=locator(out,overview,panel['context']['rect'],prefix+'-detail-%d'%(j+1))
            if new_layers and not spans:
                panel['warnings']=['figure-text-unverified']
        panel_sizes = sorted(size*detail_scale for rect, size, _ in spans if centered(rect, box))
        panel.update(medianPx=round(statistics.median(panel_sizes), 1) if panel_sizes else None,
                     smallPx=round(panel_sizes[(len(panel_sizes)-1)//10], 1) if panel_sizes else None,
                     tickPx=Projection(pg,box).ticks(detail_scale) if new_layers else None,
                     gain=round(detail_scale/scale, 2), textCount=len(panel_sizes), layers=new_layers,
                     worstZoom=max((layer['zoom'] for layer in new_layers), default=0),
                     measuredWidth=round(box.width*detail_scale, 2))
        panels.append(panel)
    entry["details"] = panels


def review(plan_path, report_path, pdf_path, directory, source_path=None):
    if fitz is None:
        raise RuntimeError("PDF review requires PyMuPDF. Install it in the Python environment used by "
                           "python3, or omit --paper to render the existing plan without source review.")
    plan = read_json(plan_path)
    report = read_json(report_path, 64*MB)
    screen = report.get('optimization', {}).get('screen', plan.get("screen", 720))
    if screen not in (720, 1080, 2160):
        raise ValueError("Expected screen height 720, 1080 or 2160")
    if pdf_path.suffix.lower() != '.pdf' or not pdf_path.is_file():
        raise ValueError("Please specify a local paper PDF")
    if len(plan["slides"]) > 250 or len(report["pages"]) > 250:
        raise ValueError("Too many slides")
    rows = []
    other = nullcontext()
    if source_path:
        from alternate_source import AlternateSource
        other = AlternateSource(source_path)
    with fitz.open(pdf_path) as pdf, other as alternate:
        if pdf.needs_pass:
            raise ValueError("A readable PDF is required")
        digest = sha256(pdf_path)
        lookup = image_index(pdf)
        directory.mkdir(parents=True, exist_ok=False)
        out = FileBudget(directory)
        for p in report['pages']:
            if not 1 <= p['input'] <= len(plan['slides']):
                raise ValueError("Report input does not match plan")
            slide = plan['slides'][p['input']-1]
            specs = slide.get("figures", []) if slide.get("type") == "pair" else [slide]
            for i, (item, picture) in enumerate(zip(specs, p.get('pictures', []))):
                if not item.get('image') or picture.get('use') == 'decorative':
                    continue
                frame = picture["shown"]
                if len(frame) != 2 or not all(0 < n <= 1280.1 for n in frame):
                    raise ValueError("Invalid projected dimensions")
                entry = dict(input=p['input'], page=p['page'], slot=i, image=item['image'],
                             sourcePage=None, bounds=None, kind="unknown", logicalShown=frame,
                             shown=pixel_pair(*(n*screen/720 for n in frame)), textCount=0,
                             medianPx=None, smallPx=None, tickPx=None, worstZoom=None, layers=[],
                             warnings=[], replacement=None, details=[])
                try:
                    inspect(out, pdf, digest, plan_path.resolve().parent, entry, frame, screen,
                            not slide.get("locked") and picture.get("fit","contain") == "contain",
                            slide, plan, alternate, lookup)
                except (ValueError, TypeError, KeyError, AttributeError, IndexError,
                        OSError, RuntimeError, OverflowError, ZeroDivisionError) as error:
                    entry['warnings'].append("figure-analysis-failed")
                    entry['reason'] = str(error)[:250]
                rows.append(entry)
        cover = None
        if rows and plan['slides'][0].get('type') == 'cover':
            from front_art import find_front
            try:
                cover = find_front(pdf, plan, rows, out, screen, lookup)
            except (ValueError, TypeError, KeyError, AttributeError, IndexError, OSError,
                    RuntimeError, OverflowError, ZeroDivisionError):
                pass
    result = dict(version=2, screen=screen, sourceSha256=digest, figures=rows,cover=cover)
    (directory / 'review.json').write_text(json.dumps(result, ensure_ascii=False, indent=2)+"\n",
                                          encoding='utf-8')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('plan', 'report', 'pdf', 'out'):
        parser.add_argument(name, type=Path)
    parser.add_argument('--source-pdf', type=Path)
    args = parser.parse_args()
    try:
        result = review(args.plan, args.report, args.pdf, args.out, args.source_pdf)
    except (OSError, ValueError, KeyError, TypeError, RuntimeError) as error:
        parser.error(str(error))
    print("Reviewed %d figures. Verify labels and panel boundaries in review.json."
          % len(result["figures"]))


if __name__ == "__main__":
    main()
