"""Inspect a PDF region before choosing raster size. Requires the same PyMuPDF as source_pack."""

from functools import lru_cache
from math import hypot


def touches(a, b):
    # Include zero-thickness strokes so fine axes do not vanish in classification.
    return a.x0 <= b[2] and b[0] <= a.x1 and a.y0 <= b[3] and b[1] <= a.y1


def image_index(pdf):
    """Reuse only image metadata from recent pages of one read-only PDF."""
    @lru_cache(maxsize=4)
    def lookup(index):
        return pdf[index].get_image_info(xrefs=True)
    return lookup


def inventory(page, lookup=None):
    images = lookup(page.number) if lookup else page.get_image_info(xrefs=True)
    return (images, page.get_bboxlog(), page.get_text("words"),
            {item[0] for item in page.get_images() if item[1]})


def region(page, clip, target, stats, fitz):
    """Return bytes, extension and provenance. The long edge is a target, never a resolution claim."""
    images, paints, words, masks = stats
    selected = clip * page.derotation_matrix
    raster = [im for im in images if touches(selected, im["bbox"])]
    single = raster[0] if len(raster) == 1 else None
    exact = single and all(abs(a - b) < 0.25 for a, b in zip(selected, single["bbox"]))
    text = any(touches(selected, w) for w in words)
    draws = [kind for kind, bounds, *_ in paints
             if touches(selected, bounds) and kind not in ("ignore-text", "fill-text", "stroke-text")]
    # An opaque raster occupying the complete requested frame may have a white
    # page-fill behind it. Any overlaid label, arrow or tick keeps the full stack.
    mask = single and (single["xref"] in masks or single.get("has-mask"))
    vector = text or any(kind != "fill-image" for kind in draws)
    if exact and not text and not mask and draws and draws[-1] == "fill-image":
        vector = False
    if not raster and not draws and not text:
        raise ValueError("Empty figure. Check the supplied PDF page and bounds.")
    info = {"targetLongEdge": target,
            "sourceType": ("mixed" if raster else "vector") if vector else "raster",
            "bitmapCount": len(raster)}
    # Raw extraction is allowed only when the selected frame matches a single
    # opaque, unrotated, non-mirrored bitmap. Never lose overprinted PDF text.
    if single:
        ref = single["xref"]
        a, b, c, d, _, _ = single["transform"]
        pixels = single["width"] * single["height"]
        info["bitmapSize"] = [single["width"], single["height"]]
        if (exact and not vector and not mask and not page.rotation and ref and
                pixels <= 45000000 and single.get("colorspace") in (1, 3)
                and a > 0 and d > 0 and not b and not c and
                abs(a / d * single["height"] / single["width"] - 1) < 0.005):
            raw = page.parent.extract_image(ref)
            if raw and raw["ext"] in ("png", "jpg", "jpeg") and not raw.get("smask"):
                info.update(method="embedded", xref=ref, width=raw["width"], height=raw["height"])
                return raw["image"], raw["ext"], info

    if not vector and raster:
        # For a cropped bitmap or a group of bitmaps the highest native
        # density is enough. More pixels cannot restore missing information.
        density = max(min(im["width"] / max(0.001, hypot(*im["transform"][:2])),
                          im["height"] / max(0.001, hypot(*im["transform"][2:4])))
                      for im in raster)
        zoom = min(target / max(clip.width, clip.height), density)
        info.update(method="raster-region")
    else:
        zoom = target / max(clip.width, clip.height)
        info.update(method="pdf-render")
    if zoom <= 0 or zoom > 100 or clip.width * clip.height * zoom * zoom > 44000000:
        raise ValueError("Requested figure is too large. Reduce --target-px or inspect the figure bounds.")
    bitmap = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=clip, alpha=False, annots=False)
    info.update(width=bitmap.width, height=bitmap.height, renderDpi=round(zoom * 72, 2))
    return bitmap.tobytes("png"), "png", info
