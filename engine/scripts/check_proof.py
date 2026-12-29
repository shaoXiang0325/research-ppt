"""Compare rendered PDF text with native objects in a Research PPT file.

Run on your local export. Requires PyMuPDF. Coordinates are checked by glyph
center, so ascenders/descenders and ordinary whitespace are not false alarms.
Text stored as paths, complex ligatures or a different layout need human review.
"""
from __future__ import annotations
import argparse
from collections import Counter
import json
from pathlib import Path
import posixpath
import re
import unicodedata
from xml.etree import ElementTree as ET
from zipfile import ZipFile

NS = dict(a="http://schemas.openxmlformats.org/drawingml/2006/main",
          p="http://schemas.openxmlformats.org/presentationml/2006/main",
          r="http://schemas.openxmlformats.org/officeDocument/2006/relationships",
          c="http://schemas.openxmlformats.org/drawingml/2006/chart")


# PowerPoint's PDF text layer may use a CJK radical for the same displayed
# whole character. Keep this small whitelist separate from source text and
# report every accepted match. Do not equate traditional/simplified words.
RADICALS = dict(zip("⻅⻉⻋⻓⻔⻙⻚⻛⻜⻝⻢⻥⻦⻧⻨⻩⻬⻮⻰", "见贝车长门韦页风飞食马鱼鸟卤麦黄齐齿龙"))


def canon(s):
    # Preserve subscripts and superscripts. Plain 'i' is not a proof of 'ᵢ'.
    def normalize(ch):
        if unicodedata.decomposition(ch).startswith(("<sub>", "<super>")):
            return ch
        return unicodedata.normalize("NFKC", ch)
    text = "".join(normalize(c) for c in unicodedata.normalize("NFC", s or ""))
    return "".join(text.split()).replace("−", "-").replace("\u00ad", "")


def compare(want, visible):
    expected, found = Counter(canon(want)), Counter(canon(visible))
    missing, spare = expected - found, found - expected
    equivalents = []
    for radical, char in RADICALS.items():
        n = min(missing[char], spare[radical])
        if n:
            missing[char] -= n
            equivalents.append(dict(source=char, extracted=radical, count=n))
    return +missing, equivalents


def xml(z, name):
    if z.getinfo(name).file_size > 32 * 1024 * 1024:
        raise ValueError("Unexpectedly large document part")
    data = z.read(name)
    if b"<!DOCTYPE" in data or b"<!ENTITY" in data:
        raise ValueError("Unsupported XML declaration in document")
    return ET.fromstring(data)


def content(e):
    return "".join(i.text or "" for i in e.findall(".//a:t", NS))


def rect(shape, width, height):
    t = shape.find(".//a:xfrm", NS)
    if t is None:
        t = shape.find("p:xfrm", NS)
    off = t.find("a:off", NS)
    size = t.find("a:ext", NS)
    return [int(off.get("x")) / width, int(off.get("y")) / height,
            int(size.get("cx")) / width, int(size.get("cy")) / height]


def regions(z, i, width, height):
    slide = xml(z, "ppt/slides/slide%d.xml" % i)
    rels = xml(z, "ppt/slides/_rels/slide%d.xml.rels" % i)
    for sp in slide.findall(".//p:sp", NS):
        name = sp.find(".//p:cNvPr", NS).get("name")
        yield name, rect(sp, width, height), content(sp)
    for frame in slide.findall(".//p:graphicFrame", NS):
        x, y, w, h = rect(frame, width, height)
        tbl = frame.find(".//a:tbl", NS)
        if tbl is not None:
            widths = [int(c.get("w")) / width for c in tbl.findall(".//a:gridCol", NS)]
            top = y
            for ri, row in enumerate(tbl.findall("a:tr", NS)):
                left = x
                rh = int(row.get("h")) / height
                for ci, cell in enumerate(row.findall("a:tc", NS)):
                    yield "cell %d,%d" % (ri + 1, ci + 1), (left, top, widths[ci], rh), content(cell)
                    left += widths[ci]
                top += rh
        chart = frame.find(".//c:chart", NS)
        if chart is not None:
            rid = chart.get("{%s}id" % NS["r"])
            target = next(link.get("Target") for link in rels if link.get("Id") == rid)
            data = xml(z, posixpath.normpath(posixpath.join("ppt/slides", target)).lstrip("/"))
            series = data.findall(".//c:ser", NS)
            labels = series[0].findall(".//c:cat//c:pt/c:v", NS)
            step = data.find(".//c:tickLblSkip", NS)
            stride = int(step.get("val")) if step is not None else 1
            expected = "".join(e.text or "" for e in labels[::stride])
            if len(series) > 1:
                expected += "".join(e.findtext(".//c:tx//c:v", "", NS) for e in series)
            yield "chart labels", (x, y, w, h), expected


def check(pptx, proof):
    try:
        import pymupdf as fitz
    except ImportError:
        import fitz
    report = {"source": pptx.name, "proof": proof.name, "issues": [], "regions": 0, "pages": 0}
    with ZipFile(pptx) as z, fitz.open(proof) as doc:
        size = xml(z, "ppt/presentation.xml").find("p:sldSz", NS)
        width, height = int(size.get("cx")), int(size.get("cy"))
        expected = len([n for n in z.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)])
        report["pages"] = len(doc)
        if len(doc) != expected:
            report["issues"].append({"expectedPages": expected, "actualPages": len(doc)})
            return report
        for i, page in enumerate(doc, 1):
            chars = []
            for block in page.get_text("rawdict", flags=0)["blocks"]:
                for line in block.get("lines", []):
                    for span in line["spans"]:
                        for c in span["chars"]:
                            x0, y0, x1, y1 = c["bbox"]
                            chars.append(((x0 + x1) / 2, (y0 + y1) / 2, c["c"]))
            for key, coords, want in regions(z, i, width, height):
                if not canon(want):
                    continue
                report["regions"] += 1
                x, y, w, h = coords
                left, right = x * page.rect.width - 2, (x + w) * page.rect.width + 2
                top, bottom = y * page.rect.height - 3, (y + h) * page.rect.height + 3
                visible = "".join(v for cx, cy, v in chars if left <= cx <= right and top <= cy <= bottom)
                missing, aliases = compare(want, visible)
                if aliases:
                    report.setdefault("equivalents", []).append(dict(page=i, object=key, matches=aliases))
                if missing:
                    report["issues"].append(dict(page=i, object=key, missing="".join(missing.elements())[:60]))
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("presentation", type=Path)
    parser.add_argument("proof", type=Path)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    try:
        result = check(args.presentation, args.proof)
    except ImportError:
        parser.error("Install PyMuPDF in a local environment or inspect the PDF manually.")
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print("%d pages, %d text regions, %d regions to review." %
              (result["pages"], result["regions"], len(result["issues"])))
        for issue in result["issues"][:20]:
            print(issue)
    return int(bool(result["issues"]))


if __name__ == "__main__":
    raise SystemExit(main())
