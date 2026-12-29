"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { compile } = require("./layout.cjs"),
  { exportDeck } = require("./pptx.cjs"),
  { compilePlan } = require("./core.cjs"),
  { projectArchive } = require("./project.cjs"),
  { improve } = require("./refine.cjs"),
  { parseArgs } = require("./render.cjs");
const { PNG } = require('../vendor/images.cjs').png(),
  Zip = require('../vendor/office.cjs').zip();
const base = {
  version: 2,
  optimize: true,
  density: "talk",
  language: "en",
  title: "Test",
};
const eq = {
  type: "equation",
  title: "Patches",
  sources: ["Eq. 1"],
  eqNumber: "1",
  latex: String.raw`N=\frac{H W}{P^2}`,
};
const image = {
  width: 400,
  height: 180,
  data:
    "data:image/png;base64," +
    PNG.sync.write(new PNG({ width: 400, height: 180 })).toString("base64"),
};
const mix = (s) =>
  compilePlan(
    { ...base, slides: [s] },
    {
      fonts: {
        preferred: "Arial",
        measure: require("./typography.cjs").estimate,
        status: () => [],
      },
      images: () => image,
    },
  );
test("Equation gets a real native expression, one compatibility picture, notes and a stable identifier", async () => {
  const deck = mix(eq);
  const z = await Zip.loadAsync(await exportDeck(deck));
  const xml = await z.file("ppt/slides/slide1.xml").async("string");
  assert.match(xml, /<a14:m>/);
  assert.match(xml, /<m:f>/);
  assert.match(xml, /<m:sSup>/);
  assert.match(xml, /<mc:Fallback><p:pic>/);
  assert.ok(
    (await z.file("ppt/notesSlides/notesSlide1.xml").async("string")).includes(
      eq.latex,
    ),
  );
  const z2 = await Zip.loadAsync(
    await exportDeck(mix({ ...eq, mathMode: "image" })),
  );
  assert.doesNotMatch(
    await z2.file("ppt/slides/slide1.xml").async("string"),
    /<a14:m>/,
  );
});
test("An unverified source crop is never silently typeset; ZIP contains the review asset", async () => {
  const draft = {
    ...eq,
    sourceCrop: "eq.png",
    latex: "unknown",
    image: "fig.png",
    alt: "figure",
  };
  const d = mix(draft);
  assert.equal(d.report.pages[0].formula.mode, "original");
  assert.throws(() => mix({ ...draft, mathMode: "native" }), /Confirm/);
  assert.equal(
    mix({ ...draft, latex: "\\invalid", verified: true }).pages[0].formula.mode,
    "original",
  );
  const z = await Zip.loadAsync(
    await projectArchive({ ...base, slides: [draft] }, () => image),
  );
  const p = JSON.parse(await z.file("presentation.json").async("string"))
    .slides[0];
  assert.notEqual(p.sourceCrop, p.image);
  assert.ok(z.file(p.sourceCrop) && z.file(p.image));
});
test("Long equalities break at a complete top-level expression; no lost terms", () => {
  const latex = "f(x)=" + "x+".repeat(11) + "x=" + "y+".repeat(11) + "y";
  const d = mix({ ...eq, latex });
  const pieces = d.pages[0].items
    .filter((i) => i.math)
    .map((i) => i.math.latex);
  assert.equal(pieces.join(""), latex);
  assert.ok(pieces.length > 1);
});
test("Target dimensions, lock and studio switches round-trip and are validated", () => {
  assert.deepEqual(
    parseArgs(["p.json", "--check", "--screen", "1080", "--optimize"])
      .overrides,
    { screen: 1080, optimize: true },
  );
  assert.throws(
    () => compile({ ...base, screen: 686, slides: [eq] }),
    /screen/,
  );
  const d = mix({
    title: "Same",
    type: "metric",
    value: "12%",
    label: "Gain",
    locked: true,
    sources: ["Example"],
  });
  assert.equal(d.report.pages[0].visual, undefined);
  assert.equal(d.report.pages[0].locked, true);
});
test("Proof repair touches only the flagged, unlocked page with a valid alternative", () => {
  const slide = {
    type: "text",
    title: "What changed",
    paragraphs: ["The same measurements."],
    sources: ["Test"],
  };
  const plan = { ...base, slides: [slide, { ...slide, locked: true }] };
  const d = compile(plan);
  const mode = d.pages[0].visual.candidates.find(
    (c) => c.id !== d.pages[0].visual.selected && c.score !== null,
  ).id;
  const updated = improve(plan, d, [{ page: 1 }, { page: 2 }], mode);
  assert.equal(updated.slides[0].variant, mode);
  assert.ok(!updated.slides[1].variant && !plan.slides[0].variant);
});
