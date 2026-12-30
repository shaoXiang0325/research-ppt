"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { spawnSync } = require("node:child_process");
const Zip = require('../vendor/office.cjs').zip();
const { compile } = require("./layout.cjs");
const { compilePlan } = require("./core.cjs");
const { formatNumber, chartScale } = require("./data.cjs");
const { exportDeck } = require("./pptx.cjs");
const { makeType, estimate } = require("./typography.cjs");
const { parseOutline } = require("./outline.cjs");
const { known } = require("./schema.cjs");
const { chooseTheme, contrast } = require("./style.cjs");
const { rectsOverlap } = require("./frame.cjs");
const { parseArgs } = require("./render.cjs");
const example = require("../references/example.json");
const [cover, originalChart, originalTable, originalText] = example.slides;
const stubFonts = {
  preferred: "Fixture Sans",
  measure: estimate,
  status: () => [],
};
const compileMock = (slides, extra = {}, sample = () => [0, 4, 18, 255]) =>
  compilePlan(
    { ...extra, slides },
    {
      fonts: stubFonts,
      images: (name) => ({
        width: name === "tall" ? 700 : 1600,
        height: name === "tall" ? 1000 : 900,
        data: "fixture",
        sample,
      }),
    },
  );
const item = (page, type) => page.items.find((a) => a.type === type);
const group = (deck) => deck.pages.map((p) => item(p, "table"));
const src = ["Table 1, p. 3"];
const dataset = Array.from({ length: 13 }, (_, i) => [
  "第 " + (i + 1) + " 组",
  "条件 " + (i + 1),
  String(100 + i),
]);
const longTable = {
  type: "table",
  title: "各组指标",
  rows: [["分组", "条件", "指标"], ...dataset],
  highlightRow: 8,
  sources: src,
};
const longText = {
  ...originalText,
  paragraphs: Array.from(
    { length: 6 },
    (_, k) =>
      "第 " +
      (k + 1) +
      " 段。" +
      "我们把同一受试者的数据放入同一个分组，评估与训练使用不同的分组。".repeat(
        2,
      ),
  ),
};
const chart = (
  kind,
  n = 12,
  labels = Array.from({ length: n }, (_, i) => i + 1 + "月"),
) => ({
  type: "chart",
  title: "Monthly values",
  sources: src,
  chart: {
    kind,
    labels,
    series: [{ name: "Value", values: labels.map((_, i) => i - 3) }],
    format: "0",
  },
});
const steps = {
  type: "steps",
  title: "流程",
  sources: src,
  steps: Array.from({ length: 12 }, (_, i) => ({
    heading: "阶段 " + i,
    body: "核实研究条件和指标。",
  })),
};
const image = { image: "wide", alt: "Photograph" };

test("Legacy five page kinds use the unchanged input contract", () => {
  const page = { type: "figure", title: "Image", ...image, sources: src };
  const d = compileMock([...example.slides, page]);
  assert.equal(d.pages.length, 5);
  assert.equal(d.pages[0].type, "cover");
  assert.equal(d.report.pages.at(-1).sources, 1);
  assert.ok(d.pages[2].notes.includes("[1] "));
});
test("Two-line headings preserve their explicit break", () => {
  const title = "不同数据划分下，\n模型还有效吗？";
  assert.equal(
    compileMock([{ ...originalText, title }]).pages[0].items[0].value,
    title,
  );
});
test("Keep units, decimal percentages and Chinese punctuation together", () => {
  const t = makeType(stubFonts, "Foo", "Foo");
  for (const w of [176, 240, 275, 342]) {
    const rows = t.lines("实验采用 500 nm 光源，测得增幅为 2.2%。", w, 25);
    assert.ok(rows.some((x) => x.includes("500 nm")));
    assert.ok(rows.some((x) => x.includes("2.2%")));
    assert.ok(rows.every((x) => !/^[，。%）]/.test(x) && !/[（《]$/.test(x)));
  }
});
test("Six paragraphs auto-paginate without losing or reordering words", () => {
  const d = compileMock([longText]);
  assert.ok(d.pages.length >= 2);
  const actual = d.pages.flatMap((p) =>
    p.items
      .filter((a) => ["body", "lead"].includes(a.role))
      .map((a) => a.value),
  );
  const strip = (a) => a.join("").replace(/\s/g, "");
  assert.equal(strip(actual), strip(longText.paragraphs));
  assert.ok(d.pages.every((p) => p.notes.includes(originalText.notes)));
});
test("Extremely long paragraph breaks on lines instead of disappearing", () => {
  const body = "一段连续文字包含标点和数字 2026。".repeat(55);
  const pages = compileMock([{ ...originalText, paragraphs: [body] }]).pages;
  assert.ok(pages.length > 3);
  const got = pages
    .flatMap((p) =>
      p.items.filter((a) => a.role === "lead").map((a) => a.value),
    )
    .join("");
  assert.equal(got.replace(/\s/g, ""), body.replace(/\s/g, ""));
});
test("Long tables repeat headers and retain all rows and one highlight", () => {
  const pages = group(compileMock([longTable]));
  assert.ok(pages.length > 1);
  assert.ok(
    pages.every(
      (a) => JSON.stringify(a.values[0]) === JSON.stringify(longTable.rows[0]),
    ),
  );
  assert.deepEqual(
    pages.flatMap((a) => a.values.slice(1)),
    dataset,
  );
  assert.deepEqual(
    pages.filter((a) => a.highlight).map((a) => a.values[a.highlight]),
    [dataset[7]],
  );
  assert.ok(pages.every((a) => a.align.at(-1) === "right"));
});
test("Column widths respond to content and explicit relative weights", () => {
  const t = {
    ...longTable,
    highlightRow: 1,
    rows: [
      ["名称", "条件", "差值"],
      ["A", "使用来自其他城市的独立测试集，并保持相同采样方式。", "0.10"],
    ],
  };
  const [table] = group(compileMock([t]));
  assert.ok(table.widths[1] > 4 * table.widths[0]);
  const [forced] = group(compileMock([{ ...t, widths: [2, 6, 2] }]));
  assert.ok(Math.abs(forced.widths[1] / forced.widths[0] - 3) < 0.1);
  assert.throws(() => compileMock([{ ...t, widths: [1, 0, 1] }]), /widths/);
});
test("Column breaks and squashed numeric cells are rejected instead of silently rounded", () => {
  assert.throws(
    () =>
      compileMock([
        {
          ...longTable,
          rows: [
            ["名称", "值"],
            ["a", "9".repeat(150)],
          ],
          highlightRow: 1,
        },
      ]),
    /table/i,
  );
});
test("Steps run in order with continuous numbering", () => {
  const pages = compileMock([steps]).pages;
  assert.ok(pages.length >= 3);
  assert.deepEqual(
    pages.flatMap((p) =>
      p.items
        .filter((a) => a.role === "step-index")
        .map((a) => Number(a.value)),
    ),
    steps.steps.map((_, i) => i + 1),
  );
});
test("Page count limits explain the input which split", () => {
  assert.throws(
    () => compileMock([longTable], { slideCount: 1 }),
    /Split inputs: #1/,
  );
  assert.throws(
    () => compileMock([cover, longText], { maxSlides: 2 }),
    /at most 2/,
  );
  assert.throws(() => compileMock([cover], { slideCount: 4 }), /exactly 4/);
  assert.equal(compileMock([cover], { slideCount: 1 }).pages.length, 1);
});
test("Timing suggestions honor fixed pages and total seconds", () => {
  const d = compileMock(
    [{ ...cover, duration: 13 }, longText, { ...longTable, duration: 75 }],
    {
      minutes: 5,
    },
  );
  assert.equal(d.report.timingSeconds, 300);
  assert.equal(d.pages[0].duration, 13);
  assert.equal(
    d.pages
      .filter((p) => p.sourceIndex === 2)
      .reduce((v, a) => v + a.duration, 0),
    75,
  );
  assert.ok(
    compileMock([{ ...cover, duration: 100 }], {
      minutes: 1,
    }).report.warnings.includes("over-time-budget"),
  );
});
test("Monthly data and dense line charts retain every point", () => {
  for (const n of [12, 36, 160]) {
    const c = chart("line", n);
    const a = item(compileMock([c]).pages[0], "chart");
    assert.deepEqual(a.labels, c.chart.labels);
    assert.deepEqual(a.series[0].values, c.chart.series[0].values);
    if (n > 36) assert.ok(a.step > 1);
  }
});
test("Long categories become bars. Split charts retain order, scale, labels and sign", () => {
  const labels = Array.from(
    { length: 21 },
    (_, i) => "Category with long label " + (i + 1),
  );
  const c = chart("column", labels.length, labels);
  c.chart.highlight = 12;
  const bars = compileMock([c]).pages.map((p) => item(p, "chart"));
  assert.ok(bars.length > 1);
  assert.ok(bars.every((a) => a.kind === "bar"));
  assert.deepEqual(
    bars.flatMap((a) => a.labels),
    labels,
  );
  assert.deepEqual(
    bars.flatMap((a) => a.series[0].values),
    c.chart.series[0].values,
  );
  assert.deepEqual(
    bars.filter((a) => a.highlight).map((a) => a.labels[a.highlight - 1]),
    [labels[11]],
  );
  for (const a of bars) {
    assert.deepEqual(a.scale, bars[0].scale);
    assert.ok(a.scale.low < 0 && a.scale.high >= 17);
  }
});
test("Bar axes include zero and all data. A line with an offset axis gets a review note", () => {
  const c = chart("bar", 3);
  c.chart.series[0].values = [1, 3, 5];
  c.chart.axisMin = 0.5;
  assert.throws(() => compileMock([c]), /baseline/);
  c.chart.kind = "line";
  assert.ok(compileMock([c]).pages[0].warnings.includes("nonzero-line-axis"));
  c.chart.axisMax = 3;
  assert.throws(() => compileMock([c]), /excludes/);
  const zero = chartScale("column", [0, 0], { format: "0" }, true);
  assert.ok(zero.high > zero.low);
  assert.equal(formatNumber(0.022, "0.0%"), "2.2%");
});
test("Highlight colors and horizontal bar origin survive the native chart writer", async () => {
  const c = chart("bar", 5);
  c.chart.highlight = 3;
  const d = compileMock([c], { theme: "orbit" });
  const z = await Zip.loadAsync(await exportDeck(d));
  const xml = await z.file("ppt/charts/chart1.xml").async("string");
  assert.match(xml, /<c:barDir val="bar"/);
  assert.match(xml, /<c:catAx>[\s\S]*?<c:crosses val="autoZero"/);
  const points = xml.match(/<c:dPt>[\s\S]*?<\/c:dPt>/g);
  assert.ok(
    points[2].includes(d.theme.plot[0]) && !points[0].includes(d.theme.plot[0]),
  );
  assert.match(
    await z.file("ppt/slides/slide1.xml").async("string"),
    /<p:ph type="title"/,
  );
});

test("All page kinds use readable text across themes and densities", () => {
  const block = { heading: "条件", body: "同一时间、同一地点。" };
  const slides = [
    cover,
    originalText,
    originalTable,
    originalChart,
    { type: "section", title: "First result" },
    { type: "closing", title: "Conclusion", subtitle: "One implication." },
    {
      type: "figure",
      title: "Figure",
      body: "保留图片纵横比。",
      ...image,
      sources: src,
    },
    {
      type: "metric",
      title: "面积变化",
      value: "2.2%",
      label: "每年平均增幅",
      ...image,
      sources: src,
    },
    {
      type: "comparison",
      title: "比较",
      left: block,
      right: block,
      sources: src,
    },
    {
      type: "pair",
      title: "对照",
      figures: [
        { ...image, label: "前" },
        { ...image, image: "tall", label: "后" },
      ],
      sources: src,
    },
    steps,
    { type: "diagram", title: "两种方式", sources: src,
      diagram: {kind: "parallel", rows: [["方案甲","局部","快"],["方案乙","全局","慢"]]} },
    {
      type: "equation",
      title: "Projection",
      latex: "x^2 + y^2 = 1",
      sources: src,
    },
  ];
  assert.deepEqual(new Set(slides.map((s) => s.type)), new Set(known));
  for (const theme of ["atlas", "folio", "orbit"])
    for (const density of ["standard", "talk"]) {
      const d = compileMock(slides, { theme, density });
      for (const p of d.pages) {
        if (p.minBodyPt)
          assert.ok(p.minBodyPt >= (density === "talk" ? 24 : 18), p.layout);
        for (const [i, a] of p.items.entries()) {
          assert.ok(
            a.x >= 0 && a.y >= 0 && a.x + a.w <= 1280.1 && a.y + a.h <= 720.1,
            p.layout + " " + a.role,
          );
          for (const b of p.items.slice(0, i)) assert.ok(!rectsOverlap(a, b));
          if (a.type === "image")
            assert.ok(
              Math.abs(a.w / a.h - a.pixelWidth / a.pixelHeight) < 0.002,
            );
        }
      }
    }
});
test("Cover contrast sampling falls back to split rather than washing out the heading", () => {
  const hero = { ...cover, ...image, title: "夜晚的城市" };
  const dark = compileMock([hero]).pages[0];
  const bright = compileMock([hero], {}, () => [255, 255, 255, 255]).pages[0];
  assert.equal(dark.layout, "cover-photo");
  assert.ok(dark.photo.contrast >= 4.5);
  assert.equal(bright.layout, "cover-split");
  assert.ok(bright.warnings.includes("split-cover-for-contrast"));
  assert.equal(
    compileMock([{ ...hero, placement: "split" }]).pages[0].layout,
    "cover-split",
  );
});
test("Custom color on a similar background is corrected for text contrast", () => {
  for (const key of ["atlas", "folio", "orbit"]) {
    const t = chooseTheme(key, chooseTheme(key).paper);
    assert.ok(contrast(t.accent, t.paper) >= 4.5);
    assert.ok(contrast(t.bright, t.dark) >= 4.5);
  }
  assert.throws(() => chooseTheme("__proto__"), /Unknown theme/);
  assert.throws(() => chooseTheme("atlas", "x00000"), /RGB/);
});
test("Missing font files fail explicitly, unknown installed family reports estimated widths", () => {
  const f = "Missing Font Family 30976201";
  assert.throws(
    () =>
      compile({ slides: [cover] }, ".", {
        fonts: ["nonexistent-30976201.ttf"],
      }),
    /not found/,
  );
  const d = compile({ slides: [cover], font: f });
  assert.ok(d.report.warnings.includes("font-fallback-estimate"));
});
test("No silent truncation for oversized tables, invalid data or unknown properties", () => {
  const malformed = [
    { ...cover, notAField: true },
    { ...cover, notes: "hidden\u0000" },
    { ...originalText, sources: [] },
    { ...longTable, align: ["center"] },
    { ...longTable, highlightRow: 100 },
    {
      ...chart("column"),
      chart: {
        kind: "column",
        labels: ["A", "B"],
        series: [{ name: "n", values: [NaN, 3] }],
      },
    },
    { ...chart("line"), chart: { ...chart("line").chart, highlight: 1 } },
  ];
  for (const bad of malformed)
    assert.throws(() => compileMock([cover, bad]), /Slide 2:/);
  assert.throws(() => compileMock([cover], { version: 15 }), /version/);
  assert.throws(
    () => compileMock([cover], { font: "Arial; display:none" }),
    /font/,
  );
});
test("Markdown resolves headings, paragraphs, notes, methods, pipe tables and terminal slide", () => {
  const outline = [
    "# 论文",
    "作者",
    "## 发现",
    "- 第一段",
    "- 第二段",
    "> 来源：图 2",
    "> 备注：讲稿",
    "## 过程",
    "1. 观察：读图",
    "2. 计算：复算",
    "## 数字",
    "| 名称 | 分数 |",
    "| --- | ---: |",
    "| 模型 A | 0.22 |",
    "## 结论",
  ].join("\r\n");
  const p = parseOutline(outline);
  assert.deepEqual(
    p.slides.map((a) => a.type),
    ["cover", "text", "steps", "table", "closing"],
  );
  assert.equal(p.slides[1].notes, "讲稿");
  assert.deepEqual(p.slides[1].sources, ["图 2"]);
  assert.equal(p.slides[1].paragraphs.length, 2);
  assert.deepEqual(p.slides[3].rows[1], ["模型 A", "0.22"]);
  assert.equal(compileMock(p.slides).pages.length, 5);
  assert.throws(() => parseOutline("## no cover"), /# Title/);
});
test("Reports omit note and image payloads, retain per-page object geometry and source counts", () => {
  const d = compileMock([cover, originalTable]);
  assert.equal(d.report.pages[1].sources, 2);
  assert.ok(
    d.report.pages[1].elements.find((a) => a.type === "table").rows === 3,
  );
  assert.ok(!JSON.stringify(d.report).includes(originalTable.notes));
  assert.equal(d.report.inputCount, 2);
});
test("CLI rejects incompatible options and writes a UTF-8 report in check-only mode", (t) => {
  assert.throws(
    () => parseArgs(["foo.json", "--check", "--preview", "proof"]),
    /needs/,
  );
  assert.throws(
    () => parseArgs(["foo.json", "bar", ".junk"]),
    /Usage|Research PPT/,
  );
  assert.throws(() => parseArgs(["x", "--anything"]), /Unknown/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scholar 套件 "));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, "提纲.md"),
    report = path.join(dir, "检查.json");
  fs.writeFileSync(input, "# Start here\nSubtitle\n\n## Final message");
  const argv = [
    path.join(__dirname, "render.cjs"),
    input,
    "--check",
    "--theme",
    "orbit",
    "--report",
    report,
    "--slides",
    "2",
    "--minutes",
    "4",
  ];
  const run = () => spawnSync(process.execPath, argv, { encoding: "utf8" });
  const done = run();
  assert.equal(done.status, 0, done.stderr);
  const result = JSON.parse(fs.readFileSync(report, "utf8"));
  assert.equal(result.theme, "orbit");
  assert.equal(result.slideCount, 2);
  assert.equal(result.timingSeconds, 240);
  assert.equal(run().status, 1);
});
test("Validation refuses outbound image paths, traversal and oversized numeric axes", () => {
  const figure = { type: "figure", title: "Fig", alt: "Test", sources: src };
  for (const path of [
    "https://invalid.example/img.jpg",
    "/tmp/other.jpg",
    "file:///tmp/x.png",
    "C:\\Users\\user.jpg",
  ]) {
    assert.throws(
      () => compile({ slides: [{ ...figure, image: path }] }),
      /local/,
    );
  }
  const c = chart("column");
  c.chart.axisMax = 1e302;
  assert.throws(() => compileMock([c]), /axis/);
});
test("A multi-paragraph note and source retain their literal special characters after export", async () => {
  const d = compileMock([
    {
      ...cover,
      title: "A & B < C",
      notes: "All A & B\n\nC < D",
      sources: ["S > 2"],
    },
  ]);
  const zip = await Zip.loadAsync(await exportDeck(d, "uint8array"));
  const n = await zip.file("ppt/notesSlides/notesSlide1.xml").async("string");
  assert.ok(
    n.includes("A &amp; B") && n.includes("C &lt; D") && n.includes("S &gt; 2"),
  );
  assert.ok(!n.includes("&amp;amp;"));
});

test("Studio project archives use canonical relative image paths and keep the input immutable", async () => {
  const { projectArchive } = require("./project.cjs");
  const input = {
    slides: [
      { ...cover, image: "images/photo.jpg", alt: "sky" },
      {
        type: "figure",
        title: "Comparison",
        sources: src,
        image: "images/photo.jpg",
        alt: "sky",
      },
    ],
  };
  const bytes = await projectArchive(input, () => ({
    data: "data:image/jpeg;base64,/9j/",
  }));
  const z = await Zip.loadAsync(bytes),
    json = JSON.parse(await z.file("presentation.json").async("string"));
  assert.equal(input.slides[0].image, "images/photo.jpg");
  assert.equal(json.slides[0].image, json.slides[1].image);
  assert.equal(
    Object.keys(z.files).filter((p) => p.endsWith(".jpg")).length,
    1,
  );
  assert.ok(z.file(json.slides[1].image));
  await assert.rejects(
    projectArchive(input, () => null),
    /Missing local image/,
  );
});

test("Draft sources are optional only on explicit editor validation", () => {
  const { validate } = require("./schema.cjs");
  const plan = { slides: [{ ...longTable, sources: [] }] };
  assert.equal(
    validate(plan, { allowMissingSources: true }).slides[0].sources.length,
    0,
  );
  assert.throws(() => compileMock(plan.slides), /sources/);
  for (const change of [{ theme: "unknown" }, { accent: 34 }, { theme: {} }]) {
    assert.throws(
      () => validate({ ...plan, ...change }, { allowMissingSources: true }),
      /theme|accent/,
    );
  }
});
test("A duration smaller than the number of continuation pages is flagged", () => {
  const d = compileMock([{ ...longTable, duration: 1 }]);
  assert.ok(d.pages.length > 1);
  assert.equal(d.report.timingSeconds, 1);
  assert.ok(d.report.warnings.includes("insufficient-time-budget"));
});
test("A Markdown table keeps escaped pipes, including at the end of a cell", () => {
  const p = parseOutline(
    "# Demo\n\n## Matrix\n| X | Y |\n| --- | --- |\n| A\\|B | C\\|",
  );
  assert.deepEqual(p.slides[1].rows, [
    ["X", "Y"],
    ["A|B", "C|"],
  ]);
});

test("Editor drafts retain missing fields but cannot enter an exported PowerPoint", async () => {
  const draft = {
    type: "text",
    title: "研究问题",
    paragraphs: ["〔待填·关键发现〕"],
    sources: src,
  };
  const d = compilePlan(
    { slides: [draft, { ...originalTable, sources: [] }] },
    { fonts: stubFonts, editing: true },
  );
  assert.ok(d.pages[0].warnings.includes("unfinished-starter"));
  assert.ok(d.pages[1].warnings.includes("source-required"));
  assert.equal(d.report.pages[1].sources, 0);
  assert.throws(() => compileMock([draft]), /待填/);
  await assert.rejects(exportDeck(d), /draft/);
  const complete = { ...draft, paragraphs: ["测试条件保持一致。"] };
  assert.ok((await exportDeck(compileMock([complete]))).length > 1000);
});

const lecture = (slide) =>
  compilePlan(
    {
      theme: "folio",
      language: "en-US",
      density: "talk",
      footer: "Paper",
      slides: [slide],
    },
    {
      fonts: {
        ...stubFonts,
        measure: (s, face, bold) => estimate(s, bold) * 0.95,
      },
      images: () => ({ width: 700, height: 1000, data: "fixture" }),
    },
  );
test("A metric adjusts its text column for a portrait and a longer English explanation", () => {
  const d = lecture({
    type: "metric",
    title: "Outdoor lighting covered more land each year",
    value: "2.2%",
    label: "Annual growth of the lit area worldwide",
    body: "The red roads indicate lighting added between the two surveys.",
    image: "tall",
    alt: "Night lighting map",
    sources: src,
  });
  const p = d.pages[0],
    img = item(p, "image");
  const annotation = p.items.find((v) => v.role === "body");
  assert.equal(d.pages.length, 1);
  assert.ok(annotation.w > 504);
  assert.ok(annotation.size >= 32);
  assert.ok(!rectsOverlap(img, annotation));
  assert.ok(Math.abs(img.w / img.h - 0.7) < 0.001);
});
test("Compact padding prevents an unnecessary page and keeps English table headings intact", () => {
  const table = {
    type: "table",
    title: "Economic growth and the growth of light were weakly correlated",
    summary: "Spearman rank correlations for 134 countries",
    rows: [
      ["Time period", "Lighting measure", "Economic measure", "Correlation"],
      ["2016", "Total radiance", "GDP", "0.85"],
      ["2016", "Radiance per person", "GDP per person", "0.76"],
      ["2012–2016", "Growth in lit area", "GDP growth", "0.24"],
      ["2012–2016", "Growth in radiance", "GDP growth", "0.17"],
    ],
    highlightRow: 4,
    sources: src,
  };
  const d = lecture(table);
  const [grid] = group(d);
  assert.equal(d.pages.length, 1);
  assert.ok(grid.size >= 32 && grid.pad < 15);
  assert.equal(grid.values[0][3], "Correlation");
  assert.equal(grid.values.length, 5);
});
