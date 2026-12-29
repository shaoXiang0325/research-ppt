"""Optional local second edition of the same paper, for flattened photo mosaics.

No network or filesystem discovery. This is a similarity check between *lossy*
editions, not proof of identical pixels. Refuse overlays, position changes,
ambiguous or weak matches, and never substitute guessed experimental samples.
"""
from __future__ import annotations

from hashlib import sha256
from math import sqrt, ceil
from operator import mul, sub
from pathlib import Path
import re
import unicodedata

import pymupdf as fitz

from photo_pdf import image_index, inventory, touches
from raster_source import MB, ZOOM_LIMIT, _save, _visible, SPACES

MAX_BYTES = 160 * MB
MAX_TILES = 64
MAX_ORIGINAL = 2_000_000
MAX_COMPOSITE = 12_000_000


def _clean(text):
    return ' '.join(unicodedata.normalize('NFKC', text).casefold().split())


def _identity(pdf):
    # A metadata title is optional, often stale, and insufficient by itself.
    text = pdf[0].get_text('text', flags=0)
    lines = [_clean(s) for s in text.splitlines() if _clean(s)]
    if len(lines) < 2 or len(lines[0]) < 8:
        return None
    return lines[0], tuple(lines[1:6])


def _caption(page, box):
    # Require the complete printed caption line and figure number immediately
    # beneath this specific graphic. Two adjacent figures must not cross-match.
    clip = fitz.Rect(box.x0, box.y1, box.x1, min(box.y1+42, page.rect.height))
    rows = page.get_text('text', clip=clip, flags=0).splitlines()
    text = _clean(' '.join(rows))
    if re.match(r'^(?:fig(?:ure)?\.?|图)\s*\d+', text) and len(text) >= 12:
        return text
    return None


def _same(a, b, tol=.01):
    return all(abs(x-y) <= tol for x, y in zip(a, b))


def _plain(page, item, masks):
    a, b, c, d, *_ = item["transform"]
    return (not page.rotation and item["xref"] and item["xref"] not in masks
            and not item.get('has-mask') and item.get('bpc') == 8
            and item.get("colorspace") == 3 and item.get("cs-name") in
            SPACES + ('ICCBased(RGB,sRGB IEC61966-2.1)',)
            and not b and not c and a > 0 and d > 0
            and abs(a / d * item["height"] / item["width"] - 1) < .001)


def _unmarked(page, clip, stats):
    _, paints, words, _ = stats
    # A background under opaque, complete tile coverage is harmless. A
    # stroke, an annotation printed as page content, or masking fill isn't.
    if any(touches(clip, w) for w in words):
        return False
    painted = False
    for kind, bounds, *_ in paints:
        if not touches(clip, bounds):
            continue
        if kind == 'fill-image':
            painted = True
        elif painted or kind != 'fill-path':
            return False
    return painted


def _errors(a, b):
    n = len(a)
    if n != len(b) or n < 3:
        raise ValueError('different sample dimensions')
    # All inputs are byte strings. Accumulate exact integers, avoiding a
    # Python loop per channel while retaining every pixel in the comparison.
    ma, mb = sum(a), sum(b)
    aa, bb, ab = sum(map(mul, a, a)), sum(map(mul, b, b)), sum(map(mul, a, b))
    e = sum(map(abs, map(sub, a, b)))
    s = aa + bb - 2*ab
    power = (n*aa-ma*ma)*(n*bb-mb*mb)
    correlation = (n*ab-ma*mb)/sqrt(power) if power > 0 else 0.
    return (e/n, sqrt(s/n), correlation)


def _dist(a, b):
    return sum(abs(x-y) for x, y in zip(a, b))/len(a)


def _probe(px):
    return fitz.Pixmap(px, 16., 16.).samples


def _coverage(page, old, crop, stats, source):
    selected = [i for i in stats[0] if touches(crop, i['bbox'])]
    if not 2 <= len(selected) <= MAX_TILES:
        return None
    if (sum(i['width']*i['height'] for i in selected) > MAX_COMPOSITE
            or not _unmarked(page, crop, stats)):
        return None
    items = []
    for im in selected:
        if not _plain(page, im, stats[3]):
            return None
        box = fitz.Rect(im['bbox'])
        pos = [source.width*(v-a)/old.width for v,a in zip(box, [old.x0,old.y0]*2)]
        bounds = fitz.IRect(*map(round,pos))
        if (not _same(pos,bounds,.025) or min(bounds.width,bounds.height) < 32
                or not fitz.IRect(source.irect).contains(bounds)
                or any(bounds.intersects(b) for _,b,_ in items)):
            return None
        n = im['width']/bounds.width
        if n not in (1,2,4,8) or n*bounds.height != im['height']:
            return None
        items.append((im,bounds,int(n)))
    if (sum(b.width*b.height for _,b,_ in items) != source.width*source.height
            or not any(n > 1 for _,_,n in items)):
        return None
    return sorted(items, key=lambda row:(row[1].y0,row[1].x0))


def _visible_inside(page, item, pixmap):
    # Adjacent tiles sometimes overpaint the outermost edge after PDF point
    # rounding. Check all interior bytes exactly, then render the final crop
    # through the page so that no hidden edge ever becomes visible.
    box = fitz.Rect(item['bbox'])
    w, h = pixmap.width, pixmap.height
    matrix = fitz.Matrix(w / box.width, h / box.height).pretranslate(-box.x0, -box.y0)
    actual = page.get_pixmap(matrix=matrix, clip=box, colorspace=pixmap.colorspace,
                             annots=False, alpha=False)
    if (actual.x, actual.y, actual.width, actual.height) != (0, 0, w, h):
        return False
    a, b = actual.samples, pixmap.samples
    if a == b:
        return True
    stride = pixmap.stride
    return all(a[pos+3:pos+stride-3] == b[pos+3:pos+stride-3]
               for pos in range(stride, (h-1)*stride, stride))


def _compare(source, page, items):
    checks = []
    probes = []
    for im, bounds, factor in items:
        a = fitz.Pixmap(fitz.csRGB,bounds,False)
        a.copy(source,bounds)
        b = fitz.Pixmap(page.parent, im['xref'])
        if b.n != 3 or b.alpha or (b.width,b.height)!=(im['width'],im['height']):
            return None
        if not _visible_inside(page, im, b):
            return None
        sample = fitz.Pixmap(b,float(a.width),float(a.height)) if factor > 1 else b
        mae, rmse, r = _errors(a.samples,sample.samples)
        # Same-size JPEG re-encodes must be particularly close. At reduced
        # sizes allow antialiasing differences, but not a displaced tile.
        if factor == 1 and (mae > 2.0 or rmse > 3.5 or r < .993):
            return None
        if mae > 7.5 or rmse > 12.0 or r < .98:
            return None
        if factor > 1:
            buf = b.samples
            # A larger pixel-repeat is not a better original.
            if all(buf[y*b.stride:(y+1)*b.stride] == buf[(y+1)*b.stride:(y+2)*b.stride]
                   for y in range(0,b.height,factor)):
                return None
        probes.append((_probe(a),_probe(b)))
        checks.append(dict(xref=im['xref'],native=[b.width,b.height],
                           originalBox=list(bounds),factor=factor,
                           mae=round(mae,4),rmse=round(rmse,4),correlation=round(r,6)))
    for i,(a,b) in enumerate(probes):
        margin=min(_dist(a,c) for j,(_,c) in enumerate(probes) if j!=i)-_dist(a,b)
        if margin < 8:
            return None
        checks[i]['nextMatchMargin']=round(margin,3)
    return checks


class AlternateSource:
    def __init__(self,path=None):
        self.path = Path(path) if path else None
        self.pdf = None
        self.sha = None
        self.identity = None

    def __enter__(self):
        if self.path is None:
            return None
        p=self.path
        if p.suffix.lower() != '.pdf' or not p.is_file() or not 0 < p.stat().st_size <= MAX_BYTES:
            raise ValueError('Choose a readable local second-edition PDF (160 MiB maximum)')
        digest=sha256()
        with p.open('rb') as f:
            for chunk in iter(lambda:f.read(1024*1024),b''):
                digest.update(chunk)
        self.sha=digest.hexdigest()
        doc=fitz.open(p)
        try:
            if not doc.is_pdf or doc.needs_pass or not 0 < len(doc) <= 500:
                raise ValueError('Second edition must be an unlocked PDF of 1 to 500 pages')
            self.identity=_identity(doc)
            self.pdf=doc
            self.lookup=image_index(doc)
        except Exception:
            doc.close()
            raise
        return self

    def __exit__(self,*args):
        if self.pdf is not None:
            self.lookup.cache_clear()
            self.pdf.close()

    def apply(self,pg,clip,stats,entry,out,prefix,scale):
        """Return true only after all checks and a separate, successful save."""
        if self.pdf is None:
            return False
        audit=dict(status='rejected',reason='unverified',sha256=self.sha,page=pg.number+1)
        entry['alternateSource']=audit
        try:
            return self._check(pg,clip,stats,entry,out,prefix,scale,audit)
        except (AttributeError,ValueError,RuntimeError,OSError,OverflowError,TypeError,IndexError,KeyError,ZeroDivisionError):
            audit.update(status='unavailable',reason='source-check-failed')
            return False

    def _check(self,pg,clip,stats,entry,out,prefix,scale,audit):
        def reject(reason):
            audit['reason']=reason
            return False
        if not self.identity or self.identity != _identity(pg.parent):
            return reject('title-or-author-mismatch')
        if (entry.get('sourceSha256')==self.sha or pg.number>=len(self.pdf)
                or entry.get('details') or entry.get('kind')!='raster'
                or entry.get('rasterAudit',{}).get('status')=='recovered'):
            return reject('not-eligible')
        peer=self.pdf[pg.number]
        if peer.rotation or not _same(pg.rect,peer.rect):
            return reject('page-geometry-mismatch')
        candidates=[im for im in stats[0] if touches(clip,im['bbox'])]
        if len(candidates)!=1 or not _unmarked(pg,clip,stats):
            return reject('ambiguous-original')
        im=candidates[0]
        box=fitz.Rect(im['bbox'])
        if (not _plain(pg,im,stats[3]) or not clip.contains(box)
                or im['width']*im['height']>MAX_ORIGINAL):
            return reject('cropped-or-masked-original')
        audit.update(originalXref=im['xref'],originalNative=[im['width'],im['height']])
        caption=_caption(pg,box)
        if not caption or caption!=_caption(peer,box):
            return reject('different-caption')
        raw=fitz.Pixmap(pg.parent,im['xref'])
        if raw.alpha or raw.n!=3 or not _visible(pg,box,raw,raw.height):
            return reject('hidden-original')
        items=_coverage(peer,box,clip,inventory(peer,self.lookup),raw)
        if not items:
            return reject('ambiguous-coverage')
        checks=_compare(raw,peer,items)
        if not checks:
            return reject('tile-disagreement')
        # Render the visible alternate page, never the potentially hidden part
        # of an image XObject. The requested PDF bounds are unchanged.
        density=max(t[2] for t in items)*raw.width/box.width
        if density>100 or ceil(clip.width*density+2)*ceil(clip.height*density+2)>MAX_COMPOSITE:
            return reject('composite-budget')
        result=peer.get_pixmap(matrix=fitz.Matrix(density,density),clip=clip,annots=False,alpha=False)
        layers=[]
        for q,_,_ in items:
            b=fitz.Rect(q['bbox'])
            w,h=b.width*scale,b.height*scale
            layers.append(dict(xref=q['xref'],native=[q['width'],q['height']],shown=[round(w,2),round(h,2)],
                               zoom=round(max(w/q['width'],h/q['height']),3),visibleFraction=1.0))
        worst=max(r['zoom'] for r in layers)
        backup=_save(out,prefix+'-alternate',result,method='verified-mosaic',
                     bounds=entry.get('bounds'),targetLongEdge=max(result.width,result.height))
        improved=sum(t[2]>1 for t in items)
        audit.update(status='accepted',reason='matching-mosaic',tiles=len(items),
                     improvedTiles=improved,unchangedTiles=len(items)-improved,
                     pixelMatch='lossy-similarity',checks=checks,assetSha256=backup['sha256'])
        entry.update(replacement=backup,layers=layers,worstZoom=worst)
        if worst<=ZOOM_LIMIT:
            entry['warnings']=[s for s in entry['warnings'] if s not in ('bitmap-upscale','raster-source-limited')]
        return True
