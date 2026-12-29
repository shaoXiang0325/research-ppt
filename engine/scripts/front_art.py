"""Find unused, captioned examples in a verified paper. No image generation.
Always preserve the complete selected panel. Keep the precise page, figure
number, subfigure, normalized bounds and the original author caption.
"""
import re
import pymupdf as fitz
from photo_pdf import image_index, inventory

_CAPTION = re.compile(r"^(?:Figure|Fig\.)\s*([0-9]{1,3}[a-z]?)\s*[.:]\s*(.*)", re.I)
_SAMPLE = re.compile(r"^(?:qualitative (?:results|examples)|(?:random |generated |unconditional |example )?(?:samples |generated images |sample images ))", re.I)
_AVOID = re.compile(r"\b(?:ablation|failure|incorrect|adversarial attack|cherry-picked|precision|loss curves?|accuracy|violence|nudity)\b",re.I)


def overlaps(a,b):
    x=fitz.Rect(a) & fitz.Rect(b)
    return not x.is_empty and x.width*x.height>1


def find_front(pdf, plan, rows, out, screen, lookup=None):
    first=plan['slides'][0]
    if (first.get('type')!='cover' or first.get('image') or first.get('locked') or
        first.get('variant') or first.get('coverStyle','auto') not in ('auto','plate') or
        not plan.get('language','zh').startswith('zh') or
        not re.fullmatch(r'[a-zA-Z][a-zA-Z0-9.+-]{1,17}\s+[\u3400-\u9fff].{4,}[?？]',first['title'])):
        return None
    # Never infer that an unverified or missing source and a candidate differ.
    relevant=[q for q in rows if q.get('image')]
    if not relevant or any(not q.get('sourcePage') for q in relevant):
        return None
    # Xrefs are document-local. A supplementary edition can assign one
    # of its tile IDs to an unrelated picture in this primary edition.
    lookup = lookup or image_index(pdf)
    used=set()
    blocked={}
    for q in relevant:
        p=pdf[q['sourcePage']-1]
        rect=fitz.Rect([a*b for a,b in zip(q['bounds'],(p.rect.width,p.rect.height)*2)])
        blocked.setdefault(q['sourcePage'],[]).append(rect)
        used.update(v.get('xref') for v in lookup(p.number) if overlaps(v['bbox'],rect))
    # Only an intact, captioned exemplar. Never pick a panel of an arbitrary
    # experimental comparison or a masked, clipped or overprinted photo.
    for n in range(min(72,len(pdf))):
        page=pdf[n]
        # Inline images have no reusable xref. Don't extract caption text
        # from pages without any image resources to match against.
        if page.rotation or not page.get_images():continue
        blocks=page.get_text('blocks',flags=0)
        for block in blocks:
            caption=' '.join(block[4].split())[:420]
            match=_CAPTION.match(caption)
            if not match or not _SAMPLE.match(match[2]) or _AVOID.search(caption):continue
            imgs=lookup(n)
            row=sorted([v for v in imgs if 0<=block[1]-v['bbox'][3]<40 and v['bbox'][2]-v['bbox'][0]>60],key=lambda im:im['bbox'][0])
            if not row or len(row)>6:continue
            im=row[0]
            r=fitz.Rect(im['bbox'])
            if not page.rect.contains(r) or im.get('xref',0) in used or not im.get('xref'):continue
            if any(overlaps(r,b) for b in blocked.get(n+1,[])):continue
            ratio=r.width/r.height
            if not (.82<ratio<1.40 or 2.1<ratio<2.85):continue
            if abs(ratio*im['height']/im['width']-1)>.01:continue
            if min(im['width'],im['height'])<455 or im['width']*im['height']>14_000_000:continue
            if not (.94<ratio<1.06) and ratio<2.1:continue
            if im['width']< (930 if ratio>2 else 420)*screen/720/1.18:continue
            tag=''
            if '(left)' in caption.lower():
                tag='left'
            elif len(row)>1:
                panel=next((b[4].splitlines()[0] for b in blocks if 0<=b[1]-r.y1<16 and b[4].startswith('(a)')),None)
                if not panel or len(panel)>80 or not re.search(r'\b(?:latent|samples?|images?)\b',panel,re.I):continue
                tag=panel
            elif r.width<.28*page.rect.width:continue
            stats=inventory(page, lookup)
            paints=[ty for ty,b,*_ in stats[1] if overlaps(r,b)]
            if (im['xref'] in stats[3] or im.get('has-mask') or not paints or
                    paints[-1]!='fill-image' or any(v not in ('fill-image','fill-path') for v in paints)):continue
            if sum(overlaps(r,v['bbox']) for v in imgs)!=1:continue
            info = out.save(page, r, 2200, stats, 'cover-art')
            info.update(page=n+1, figure=match[1], part=tag, caption=caption, xref=im['xref'])
            return info
    return None
