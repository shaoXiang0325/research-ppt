"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const Zip = require('../vendor/office.cjs').zip();
const { compilePlan } = require("./core.cjs");
const { exportDeck } = require("./pptx.cjs");
const { sourceRows, opportunities, wrapRows } = require("./formula-flow.cjs");
const { compileMath } = require("./math.cjs");
const raw = String.raw;
const ctx = {
  fonts: {
    preferred: "Arial",
    measure: require("./typography.cjs").estimate,
    status: () => [],
  },
  images: () => ({
    width: 300,
    height: 90,
    data: "data:image/png;base64,local",
  }),
};
const plan = (latex, slide = {}, root = {}) => ({
  version: 2,
  density: "talk",
  optimize: true,
  language: "en",
  slides: [
    {
      type: "equation",
      title: "A five-term objective",
      latex,
      eqNumber: "3",
      duration: 47,
      sources: ["Test source, p. 12"],
      sourcePage: 12,
      notes: "Read each term aloud.",
      mathMode: "native",
      ...slide,
    },
  ],
  ...root,
});
const aligned = (rows) =>
  "\\begin{aligned}" + rows.join("\\\\\n") + "\\end{aligned}";
const bigTerms = Array.from(
  { length: 5 },
  (_, i) =>
    raw`&` +
    (i ? "+" : "") +
    raw`\sum_{i=0}^{S^2}\sum_{j=0}^B\mathbf{1}_{ij}^{(` +
    i +
    raw`)}\left[(a_i-\hat{a}_i)^2+(b_i-\hat{b}_i)^2\right]`,
);
const objective = aligned(bigTerms);

test("Tall aligned objectives split at original row boundaries with editable terms, speaker sources and common numbering", async () => {
  const d = compilePlan(
    plan(objective, {
      body: "The first two terms track position. The next two track confidence.",
    }),
    ctx,
  );
  assert.equal(d.pages.length, 2);
  assert.equal(d.report.timingSeconds, 47);
  assert.deepEqual(
    d.pages.flatMap((p) => p.formula.flow.fragments),
    bigTerms.map((s) => s.slice(1)),
  );
  assert.deepEqual(
    d.pages.flatMap((p) => p.formula.flow.rows),
    [1, 2, 3, 4, 5],
  );
  assert.equal(
    d.pages.flatMap((p) => p.items).filter((i) => i.role === "body").length,
    1,
  );
  const z = await Zip.loadAsync(await exportDeck(d));
  for (const [i, page] of d.pages.entries()) {
    assert.ok(page.warnings.includes("math-auto-split"));
    assert.equal(page.formula.number, "3");
    assert.equal(page.formula.sourcePage, 12);
    assert.equal(page.formula.flow.part, i + 1);
    assert.ok(page.formula.points >= 24);
    assert.ok(page.notes.includes(objective));
    assert.ok(page.notes.includes("Test source"));
    assert.ok(
      page.items.some((a) => a.role === "caption" && a.value === "(3)"),
    );
    const xml = await z
      .file("ppt/slides/slide" + (i + 1) + ".xml")
      .async("string");
    assert.equal((xml.match(/<m:oMath /g) || []).length, page.formula.lines);
    assert.equal(
      (xml.match(/<mc:Fallback>/g) || []).length,
      page.formula.lines,
    );
  }
});

test("A wide bound wraps at the outer addition, retaining the sampling definition and conditional bar", () => {
  const rows = [
    raw`\mathcal{L}(\theta,\phi;\mathbf{x}^{(i)})&\simeq\frac{1}{2}\sum_{j=1}^J\left(1+\log((\sigma_j^{(i)})^2)-(\mu_j^{(i)})^2-(\sigma_j^{(i)})^2\right)+\frac{1}{L}\sum_{l=1}^L\log p_\theta(\mathbf{x}^{(i)}|\mathbf{z}^{(i,l)})`,
    raw`\mathbf{z}^{(i,l)}&=\boldsymbol{\mu}^{(i)}+\boldsymbol{\sigma}^{(i)}\odot\boldsymbol{\epsilon}^{(l)},\quad\boldsymbol{\epsilon}^{(l)}\sim\mathcal{N}(0,\mathbf{I})`,
  ];
  const d = compilePlan(
    plan(aligned(rows), {
      body: "The first term regularizes the latent distribution.",
    }),
    ctx,
  );
  assert.equal(d.pages.length, 1);
  const p = d.pages[0],
    flow = p.formula.flow;
  assert.ok(p.warnings.includes("math-auto-wrap"));
  assert.deepEqual(flow.breaks, ["start", "operator", "row"]);
  assert.deepEqual(flow.rows, [1, 1, 2]);
  assert.ok(flow.fragments[1].startsWith("+\\frac"));
  assert.equal(flow.fragments.join(""), rows.join("").replaceAll("&", ""));
  assert.ok(p.items.filter((i) => i.math).every((i) => i.math.native));
});

test("Boundaries respect delimiters, scripts, matrix cells, text and unary signs", () => {
  const nested = raw`X=\frac{a+b}{c-d}+\left(a+\sqrt{x-y}\right)+\begin{pmatrix}x+y&z\\u&v\end{pmatrix}-|x-y|+\text{a+b}+v_{i+1}+A^-`;
  assert.deepEqual(
    opportunities(nested).map((t) => t.t),
    ["=", "+", "+", "-", "+", "+", "+"],
  );
  assert.deepEqual(
    opportunities(raw`x=-y+a\cdot -b+z^-`).map((t) => t.t),
    ["+", "+"],
  );
  assert.equal(sourceRows(aligned(["a&=b&c&=d", "x&y"])), null);
  assert.deepEqual(
    sourceRows(aligned([raw`A&=\begin{pmatrix}x&y\\u&v\end{pmatrix}`, "b&=c"])),
    [raw`A=\begin{pmatrix}x&y\\u&v\end{pmatrix}`, "b=c"],
  );
  assert.equal(
    wrapRows(raw`\left(` + "x+".repeat(50) + raw`y\right)`, 15, compileMath),
    null,
  );
});

test("Long simple series keep signs and exact order with or without native output", () => {
  const series = Array.from({ length: 41 }, (_, i) => "z_{" + i + "}").join(
    "+",
  );
  const d = compilePlan(plan("$$" + series + "$$", { mathMode: "image" }), ctx);
  const pieces = d.pages.flatMap((q) => q.items).filter((i) => i.math);
  assert.equal(pieces.map((i) => i.math.latex).join(""), series);
  assert.ok(pieces.length > 1 && pieces.every((i) => !i.math.native));
  assert.ok(pieces.slice(1).every((i) => i.math.latex.startsWith("+")));
});

test("Locked layouts, exact page counts, unverified sources and indivisible expressions retain their safeguards", () => {
  assert.throws(
    () => compilePlan(plan(objective, { locked: true }), ctx),
    /exceeds/,
  );
  assert.throws(
    () => compilePlan(plan(objective, {}, { optimize: false }), ctx),
    /exceeds/,
  );
  assert.throws(
    () => compilePlan(plan(objective, {}, { slideCount: 1 }), ctx),
    /Slide count/,
  );
  assert.throws(
    () => compilePlan(plan(raw`\frac{` + "a+".repeat(50) + "b}{x}"), ctx),
    /exceeds/,
  );
  const d = compilePlan(
    plan(objective, {
      verified: false,
      mathMode: "auto",
      sourceCrop: "fig.png",
    }),
    ctx,
  );
  assert.equal(d.pages.length, 1);
  assert.equal(d.report.pages[0].formula.mode, "original");
  assert.equal(d.report.pages[0].formula.flow, undefined);
});

test("If splitting changes the native operand tree, reflow fails closed", () => {
  const series = "a+".repeat(34) + "b";
  const compile = (tex) => {
    const m = compileMath(tex);
    if (tex !== series) m.omml = m.omml.replace("<m:t>a</m:t>", "<m:t>b</m:t>");
    return m;
  };
  assert.equal(wrapRows(series, 20, compile), null);
  assert.deepEqual(
    opportunities("1.23e-4+2e+7").map((t) => t.t),
    ["+"],
  );
  assert.deepEqual(opportunities(raw`\scriptstyle x+y+z`), []);
});

test('Equation reuse stays bounded and keeps distinct theme colors across layout passes', () => {
  const equations = new Map(), env = { ...ctx, equations };
  const a = compilePlan(plan('x=y'), env);
  assert.equal(equations.size, 1);
  assert.deepEqual(compilePlan(plan('x=y'), env).report, a.report);
  assert.equal(equations.size, 1);
  compilePlan(plan('x=y', {}, { accent: '882233' }), env);
  assert.equal(equations.size, 2);
  for (let i = 0; i < 34; i++) compilePlan(plan('x=' + i), env);
  assert.equal(equations.size, 32);
  assert.throws(() => compilePlan(plan('\\unknownformula'), env));
  assert.equal(equations.size, 32);
});

test("Equation numbers keep the same formula box across font measurement adapters", () => {
  const { estimate } = require("./typography.cjs");
  const latex = raw`\operatorname{Attention}(Q,K,V)=\operatorname{softmax}\left(\frac{QK^T}{\sqrt{d_k}}\right)V`;
  for (const eqNumber of [undefined, "1", "2", "14", "111111", "S.2a", "附录 A"]) {
    const input = plan(latex, { eqNumber });
    const layout = (factor) => {
      const measure = (s, face, bold) =>
        estimate(s, bold) * (s === "(" + eqNumber + ")" ? factor : 1);
      const deck = compilePlan(input, { ...ctx, fonts: { ...ctx.fonts, measure } });
      const { items, formula } = deck.pages[0];
      const { x, y, w, h, math } = items.find((a) => a.role === "formula");
      assert.equal(formula.points, math.points);
      assert.equal(math.latex, latex);
      if (eqNumber) {
        const number = items.find((item) => item.role === "caption");
        assert.equal(number.value, "(" + eqNumber + ")");
        assert.ok(number.x >= x + w);
      }
      return { x, y, w, h, points: math.points, omml: math.omml };
    };
    assert.deepEqual(layout(0.63), layout(1.02));
  }
});
