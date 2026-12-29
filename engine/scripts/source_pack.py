"""Prepare selected pages and original figures of a local paper for the host.
Requires PyMuPDF. No external calls, OCR, content generation or citation guesses.
The page number is always the 1-based PDF page, not the printed journal folio.
"""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import re


def parse_selection(raw, count):
    if not raw:
        return list(range(1, count + 1))
    result = set()
    for value in raw.split(","):
        m = re.fullmatch(r"(\d+)(?:-(\d+))?", value.strip())
        if not m:
            raise ValueError("Use comma-separated pages, e.g. 1,3-5")
        left, right = int(m[1]), int(m[2] or m[1])
        if not 1 <= left <= right <= count:
            raise ValueError("Page selection exceeds this paper")
        result.update(range(left, right + 1))
    return sorted(result)


def parse_regions(crops, selection):
    regions = {}
    for spec in crops:
        try:
            number, coords = spec.split(":")
            n = int(number)
            x1, y1, x2, y2 = (float(s) for s in coords.split(","))
        except ValueError:
            raise ValueError("Use --figure PAGE:X0,Y0,X1,Y1 in fractions from the top left")
        if n not in selection or not (0 <= x1 < x2 <= 1 and 0 <= y1 < y2 <= 1):
            raise ValueError("Invalid region or page outside --pages selection")
        regions.setdefault(n, []).append((x1, y1, x2, y2))
    return regions


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("out", type=Path, help="new local directory")
    parser.add_argument("--pages", help="1,2-6")
    parser.add_argument("--images", action="store_true", help="extract original embedded JPEG and PNG assets")
    parser.add_argument("--figure", default=[], action="append", help="extract a vector or composite figure as PNG")
    parser.add_argument("--thumbnails", action="store_true", help="reference previews, long edge at most 1200 px")
    resolution = parser.add_mutually_exclusive_group()
    resolution.add_argument("--target-px", type=int, metavar="128-6000",
                            help="render vector figures to the requested long edge and preserve native bitmap detail")
    resolution.add_argument("--dpi", type=int, default=240, choices=range(96, 451), metavar="96-450")
    args = parser.parse_args()
    if args.target_px is not None:
        if not 128 <= args.target_px <= 6000 or not args.figure:
            parser.error("--target-px requires --figure and a long edge from 128 to 6000")
        from photo_pdf import inventory, region
    try:
        import pymupdf as fitz
    except ImportError:
        parser.error("This optional tool needs PyMuPDF. You can also read the paper with your host's PDF tools.")
    if args.pdf.suffix.lower() != ".pdf" or not args.pdf.is_file():
        parser.error("Provide a local PDF file")
    if args.out.exists() or args.out.is_symlink():
        parser.error("Use a new output directory")
    # Bind subsequent figure recovery to the exact paper and extracted
    # assets. Neither absolute paths nor PDF contents enter the sidecar.
    digest = hashlib.sha256()
    with args.pdf.open("rb") as stream:
        for chunk in iter(lambda: stream.read(128 * 1024), b""):
            digest.update(chunk)
    manifest = {"source": args.pdf.name, "sourceSha256": digest.hexdigest(),
                "numbering": "1-based PDF pages", "pages": []}
    with fitz.open(args.pdf) as pdf:
        if pdf.needs_pass:
            parser.error("Use a readable, unlocked source")
        try:
            pages = parse_selection(args.pages, len(pdf))
            crops = parse_regions(args.figure, pages)
        except ValueError as error:
            parser.error(str(error))
        if len(pages) > 200:
            parser.error("Select at most 200 relevant pages with --pages")
        out = args.out
        out.mkdir(parents=True, exist_ok=False)
        seen = {}
        total = 0
        for n in pages:
            p = pdf[n - 1]
            stem = "page-%03d" % n
            text = p.get_text("text", sort=True)
            (out / (stem + ".txt")).write_text(text, encoding="utf-8")
            row = {"page": n, "text": stem + ".txt", "images": [], "warnings": []}
            if len("".join(text.split())) < 70:
                row["warnings"].append("Sparse text. Inspect the page and use OCR if needed.")
            if args.thumbnails:
                scale = 1200 / max(p.rect.width, p.rect.height)
                p.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False).save(out / (stem + ".png"))
                row["thumbnail"] = stem + ".png"
            if args.images:
                for ref, mask, width, height, *_ in p.get_images():
                    if min(width, height) < 80 or width * height > 45000000:
                        continue
                    if ref in seen:
                        row["images"].append(seen[ref])
                        continue
                    if not ref or mask:
                        row["warnings"].append("Composite image. Use --figure to keep the complete panel.")
                        continue
                    data = pdf.extract_image(ref)
                    if not data or data["ext"] not in ("jpeg", "jpg", "png"):
                        row["warnings"].append("Unsupported or vector graphic. Use --figure for the complete panel.")
                        continue
                    size = len(data["image"])
                    if size > 24 * 1024 ** 2 or total + size > 160 * 1024 ** 2:
                        row["warnings"].append("Image budget reached. Extract only relevant regions.")
                        continue
                    total += size
                    name = stem + "-image-%d." % ref + data["ext"]
                    (out / name).write_bytes(data["image"])
                    spec = {"file": name, "kind": "embedded", "width": width, "height": height, "xref": ref,
                            "sha256": hashlib.sha256(data["image"]).hexdigest()}
                    seen[ref] = spec
                    row["images"].append(spec)
            if args.target_px and n in crops:
                stats = inventory(p)
            for i, coords in enumerate(crops.get(n, []), 1):
                x1, y1, x2, y2 = coords
                clip = fitz.Rect(x1*p.rect.width, y1*p.rect.height, x2*p.rect.width, y2*p.rect.height)
                if args.target_px:
                    try:
                        data, ext, details = region(p, clip, args.target_px, stats, fitz)
                    except ValueError as error:
                        parser.error(f"Page {n}, region {i}. {error}")
                else:
                    if clip.width*clip.height*(args.dpi / 72)**2 > 44000000:
                        parser.error("Requested figure is too large. Reduce --dpi or choose a smaller region.")
                    image = p.get_pixmap(dpi=args.dpi, clip=clip, alpha=False, annots=False)
                    data, ext = image.tobytes("png"), "png"
                    details = dict(width=image.width, height=image.height)
                if len(data) > 24 * 1024 ** 2 or total + len(data) > 160 * 1024 ** 2:
                    parser.error("Image budget exceeded. Reduce the resolution or select fewer images.")
                total += len(data)
                name = stem + "-figure-%02d." % i + ext
                (out / name).write_bytes(data)
                if args.target_px:
                    if details["sourceType"] == "mixed":
                        row["warnings"].append(f"{name} includes bitmap layers. Higher sampling refines PDF text and vectors only.")
                    if details["sourceType"] == "raster" and max(details["width"], details["height"]) < args.target_px:
                        row["warnings"].append(f"{name} kept at available bitmap detail. Use a smaller layout or higher quality source.")
                row["images"].append({"file": name, "kind": "page-region", "bounds": coords,
                                      "sha256": hashlib.sha256(data).hexdigest(), **details})
            manifest["pages"].append(row)
    (out / "source.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("%d PDF pages prepared in %s. Verify picture labels, units, permissions and source locations manually." %
          (len(pages), args.out))


if __name__ == "__main__":
    main()
