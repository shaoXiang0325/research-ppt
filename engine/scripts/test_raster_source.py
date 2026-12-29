"""Offline regression tests for native rasters and visible grid samples."""
from __future__ import annotations

import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase, main

import pymupdf as fitz

from photo_pdf import inventory
from raster_source import audit_raster


def native(detail=5, n=1):
    """An image with fine checkerboard detail and an exact 2x or 4x thumbnail."""
    stride = 1 << n
    raw = bytes(32 + (x//stride*9+y//stride*3+c*35) % 180 + (-1)**(x+y)*detail
                for y in range(32*stride) for x in range(64*stride) for c in range(3))
    return fitz.Pixmap(fitz.csRGB, 64*stride, 32*stride, raw, False)


def thumbnail(pix, n=1):
    lo = fitz.Pixmap(pix, 0)
    lo.shrink(n)
    return lo


def grid(broken=False):
    w, h = 20*18-2, 4*18-2
    raw = bytearray(255 if x % 18 >= 16 or y % 18 >= 16 else (x*17+y*11+c*8) % 220
                    for y in range(h) for x in range(w) for c in range(3))
    if broken:
        raw[16*3] = 0
        raw[16*3+1] = 0
        raw[16*3+2] = 0
    return fitz.Pixmap(fitz.csRGB, w, h, bytes(raw), False)


class RasterTests(TestCase):
    def setUp(self):
        self.doc = fitz.open()
        self.addCleanup(self.doc.close)
        tmp = TemporaryDirectory(prefix="raster-review-")
        self.addCleanup(tmp.cleanup)
        self.out = SimpleNamespace(out=Path(tmp.name), total=0)
        self.count = 0

    def add(self, pix, cover=False, mask=None):
        page = self.doc.new_page(width=pix.width, height=pix.height)
        ref = page.insert_image(page.rect, stream=pix.tobytes("png"), mask=mask)
        if cover:
            page.draw_rect((1, 1, 15, 15), color=None, fill=(0, 0, 0))
        return ref

    def audit(self, text="", clip=None, zoom=2, screen=720):
        page = self.doc[0]
        clip = clip or page.rect
        stats = inventory(page)
        im = stats[0][0]
        native = [im["width"], im["height"]]
        layer = dict(xref=im["xref"], zoom=zoom, native=native, shown=[q*zoom for q in native])
        entry = dict(layers=[layer], kind="raster", bounds=[0, 0, 1, 1], textCount=0,
                     worstZoom=zoom, details=[], replacement=None,
                     warnings=["bitmap-upscale"] if zoom > 1.18 else [])
        self.count += 1
        audit_raster(page, clip, stats, entry, dict(alt=text), self.out, f"t{self.count}", screen)
        return entry

    def test_verified_same_pdf_replacement(self):
        hi = native()
        self.add(thumbnail(hi))
        self.add(native(detail=0))  # repetition alone is not an improvement
        ref = self.add(hi)
        entry = self.audit()
        self.assertEqual(entry["rasterAudit"]["status"], "recovered")
        self.assertEqual(entry["rasterAudit"]["matchedXref"], ref)
        self.assertEqual(entry["rasterAudit"]["matchedPage"], 3)
        self.assertEqual(entry["rasterAudit"]["checked"], 2)
        self.assertEqual(entry["layers"][0]["native"], [128, 64])
        self.assertEqual(entry["worstZoom"], 1)
        self.assertFalse(entry["warnings"])
        match = entry["replacement"]
        file = self.out.out / match["file"]
        self.assertEqual(hashlib.sha256(file.read_bytes()).hexdigest(), match["sha256"])
        self.assertEqual(fitz.Pixmap(str(file)).samples, hi.samples)
        # A higher resolution asset may still be too small at 4K.
        still = self.audit(zoom=6, screen=2160)
        self.assertEqual(still["worstZoom"], 3)
        self.assertIn("raster-source-limited", still["warnings"])

    def test_fourfold_verified(self):
        hi = native(n=2)
        self.add(thumbnail(hi, 2))
        self.add(hi)
        self.assertEqual(self.audit()["rasterAudit"]["reduction"], 4)

    def test_reject_different_duplicated_or_ambiguous_images(self):
        self.add(thumbnail(native()))
        self.add(native(detail=0))
        other = native()
        other.set_pixel(0, 0, (255, 0, 0))
        self.add(other)
        self.add(native(), cover=True)
        entry = self.audit()
        self.assertIsNone(entry["replacement"])
        self.assertEqual(entry["rasterAudit"]["reason"], "no-exact-match")
        self.assertIn("bitmap-upscale", entry["warnings"])
        self.add(native(detail=3))
        self.add(native(detail=4))
        entry = self.audit()
        self.assertEqual(entry["rasterAudit"]["reason"], "ambiguous-match")
        self.assertIsNone(entry["replacement"])

    def test_preserve_composite_and_native(self):
        self.add(thumbnail(native()), cover=True)
        self.add(native())
        self.assertEqual(self.audit()["rasterAudit"]["reason"], "preserve-composite")
        self.assertEqual(self.audit(zoom=1)["rasterAudit"]["status"], "native")

    def test_mask_is_not_dropped(self):
        channel = fitz.Pixmap(fitz.csGRAY, 64, 32, bytes([128]) * 2048, False)
        self.add(thumbnail(native()), mask=channel.tobytes("png"))
        self.add(native())
        self.assertIsNone(self.audit()["replacement"])

    def test_grid_endpoints_and_every_source_pixel(self):
        src = grid()
        ref = self.add(src)
        entry = self.audit("从左向右看第三行。")
        self.assertIn("raster-source-limited", entry["warnings"])
        self.assertIsNone(entry["replacement"])
        self.assertEqual(entry["rasterAudit"]["status"], "detail")
        panel, = entry["details"]
        self.assertIn("pixel-grid-detail", panel["warnings"])
        spec = panel["grid"]
        self.assertEqual(spec["columns"], [1, 5, 9, 12, 16, 20])
        self.assertEqual([spec[k] for k in ("row", "rows", "cols", "xref")], [3, 4, 20, ref])
        dst = fitz.Pixmap(str(self.out.out / panel["file"]))
        self.assertEqual(spec["outputBoxes"][-1][2], dst.width)
        data = dst.samples
        for j, x in enumerate(spec["columns"]):
            self.assertEqual(spec["boxes"][j], [18*(x-1), 36, 18*(x-1)+16, 52])
            left = spec["outputBoxes"][j][0]
            for y in range(16):
                row = b"".join(bytes(src.pixel(18*(x-1)+u, 36+y)) * spec["repeat"]
                               for u in range(16))
                for v in range(spec["repeat"]):
                    offset = (y*spec["repeat"]+v)*dst.stride+left*3
                    self.assertEqual(data[offset:offset+len(row)], row)

    def test_grid_needs_unambiguous_visible_row(self):
        self.add(grid())
        self.assertFalse(self.audit("从左向右看第一行和第二行")["details"])
        self.assertFalse(self.audit("第 3 行")["details"])
        clip = fitz.Rect(0, 0, 358, 41)
        self.assertFalse(self.audit("从左到右看第三行", clip=clip)["details"])
        entry = self.audit("Row 2, left to right", clip=clip, screen=1080)
        self.assertEqual(entry["details"][0]["grid"]["rows"], 2)
        self.assertEqual(entry["details"][0]["width"], 1704)

    def test_broken_gutter(self):
        self.add(grid(broken=True))
        self.assertFalse(self.audit("从左到右看第 2 行")["details"])


if __name__ == "__main__":
    main()
