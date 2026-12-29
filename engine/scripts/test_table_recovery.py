"""Local fixtures for table-backed category comparisons. No OCR required."""
import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main

import pymupdf as fitz

from table_recovery import recover_table


COLORS = ["2875B4", "168542", "EA6F1D"]
NAMES = ["Zero-Shot", "One-Shot", "Few-Shot"]
DATA = [[8, 14, 24, 36], [18, 22, 32, 44], [24, 36, 47, 52]]
LABELS = ["S", "M", "L", "XL"]


def write_row(page, columns, y):
    for x, text in columns:
        page.insert_text((x, y), str(text), fontsize=8)


class TableTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory(prefix="source-rows-")
        self.addCleanup(tmp.cleanup)
        self.file = Path(tmp.name) / "plot.png"
        self.slide = dict(type="figure", title="Accuracy on DatasetB")
        self.plan = dict(slides=[self.slide, dict(type="chart", chart=dict(
            labels=["DatasetA", "DatasetB"], format="0.0%",
            series=[dict(name=NAMES[i], values=[.05, DATA[i][-1]/100]) for i in (2, 0, 1)]))])
        self.keys = [dict(label=name if i != 2 else name+" (K=12)", color=COLORS[i],
                          confidence=.97, markerBox=[.01, .01, .04, .04])
                     for i, name in enumerate(NAMES)]
        self.legend = dict(status="detected", method="vision", entries=self.keys)
        self.pixels = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 420, 200), False)
        self.pixels.clear_with(255)
        for color, values in zip(COLORS, DATA):
            for x, value in zip([30, 133, 216, 385], values):
                y = 180-3*value
                self.pixels.set_rect(fitz.IRect(x-3, y-3, x+4, y+4), tuple(bytes.fromhex(color)))

    def proposal(self, duplicate=False, k=12, caption="DatasetB", raw=None, metric="acc",
                 mixed_header=False, end=None, skew=False, wrong_group=False):
        pic = self.pixels.tobytes("png")
        self.file.write_bytes(pic)
        with fitz.open() as doc:
            page = doc.new_page(width=640, height=300)
            clip = fitz.Rect(30, 12, 450, 212)
            page.insert_image(clip, stream=pic)
            write_row(page, [(20, f"Figure 4.1: {caption} accuracy")], 228)
            summary = doc.new_page(width=640, height=300)
            write_row(summary, [(20, "Setting"), (150, "DatasetA"), (230, "DatasetB")], 50)
            for i in range(3):
                last = end if end is not None and i == 1 else DATA[i][-1]
                write_row(summary, [(20, NAMES[i]), (155, "5.0"), (235, last)], 70+14*i)
            write_row(summary, [(10, "Table 2.4: Summary")], 120)
            detail = doc.new_page(width=640, height=300)
            labels = LABELS * 3
            if mixed_header:
                labels[7] = "XX"
            names = NAMES[::-1] if wrong_group else NAMES
            write_row(detail, [(238+i*120, name) for i, name in enumerate(names)], 32)
            props = [20, 75, 115, 145, 180]
            xs = [205+30*i for i in range(12)]
            write_row(detail, zip(props+xs, ["Name", "Metric", "Split", "SOTA", "K"]+labels), 50)
            if skew:
                xs[3] -= 21
            for j in range(1+int(duplicate)):
                cells = raw if raw is not None else sum(DATA, [])
                write_row(detail, zip(props+xs, ["DatasetB", metric, "dev", "50.0", k]+cells), 69+j*13)
            write_row(detail, [(10, "Table B.2: Scores")], 112)
            entry = dict(sourcePage=1, legend=self.legend,
                         sourceSha256=hashlib.sha256(doc.tobytes()).hexdigest())
            return recover_table(doc[0], clip, self.file, entry, self.slide, self.plan)

    def test_reordered_reference_and_raw_strings(self):
        result = self.proposal()
        self.assertEqual(result["sourcePage"], 3)
        self.assertEqual(result["table"], "B.2")
        self.assertEqual(result["axis"], "category")
        self.assertEqual(result["baseline"], .50)
        self.assertEqual(result["k"], 12)
        self.assertEqual(result["raw"], [[str(v) for v in row] for row in DATA])
        self.assertEqual(result["chart"]["labels"], LABELS)
        self.assertEqual(result["chart"]["series"][0]["values"], [.08, .14, .24, .36])
        self.assertEqual([s["name"] for s in result["chart"]["series"]], NAMES)
        self.assertEqual(result["evidence"]["endpointPage"], 2)
        self.assertEqual(result["evidence"]["interiorMarkers"], 6)
        self.assertEqual(result["evidence"]["visibleEndpoints"], 6)

    def test_reject_ambiguous_table_and_misaligned_header(self):
        for args in [dict(duplicate=True), dict(mixed_header=True), dict(skew=True),
                     dict(wrong_group=True), dict(metric="loss"), dict(caption="Other")]:
            with self.subTest(args=args):
                self.assertIsNone(self.proposal(**args))

    def test_reject_wrong_counts_missing_and_inferred_values(self):
        self.assertIsNone(self.proposal(k=9))
        self.assertIsNone(self.proposal(raw=sum(DATA, [])[:-1]))
        self.assertIsNone(self.proposal(raw=["-"]+sum(DATA, [])[1:]))
        self.assertIsNone(self.proposal(end=43))

    def test_reject_changed_markers_with_same_endpoints(self):
        for idx in (0, 1, 6):
            altered = sum(DATA, [])
            altered[idx] = 61
            self.assertIsNone(self.proposal(raw=altered))
        self.keys[0]["color"], self.keys[2]["color"] = self.keys[2]["color"], self.keys[0]["color"]
        self.assertIsNone(self.proposal())

    def test_reject_missing_ocr_and_uncertain_keys(self):
        self.keys[1]["confidence"] = .6
        self.assertIsNone(self.proposal())
        self.keys[1]["confidence"] = .98
        self.legend["method"] = "none"
        self.assertIsNone(self.proposal())
        self.legend = {}
        self.assertIsNone(self.proposal())

    def test_do_not_override_plan(self):
        self.slide["locked"] = True
        self.assertIsNone(self.proposal())
        del self.slide["locked"]
        self.plan["slides"][1]["chart"]["series"][0]["values"][-1] = .55
        self.assertIsNone(self.proposal())


if __name__ == "__main__":
    main()
