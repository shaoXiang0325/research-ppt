'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compilePlan } = require('./core.cjs');
const { estimate, makeType } = require('./typography.cjs');
const { chooseLayout } = require('./visual.cjs');
const { chooseTheme } = require('./style.cjs');
const { comparisonPage } = require('./composition.cjs');
const fonts = { preferred: 'Demo', measure: (t, f, b) => estimate(t, b), status: () => [] };
const source = {
  sources: ['An experiment, Table I'],
  notes: 'Keep note.',
  credit: 'Table I',
  title: '同一组重复实验',
};
const render = (slides, opts = {}) =>
  compilePlan(
    { version: 2, optimize: true, slides, density: 'talk', ...opts },
    { fonts, images: () => ({ data: 'a', width: 1700, height: 1200 }) }
  );
const values = [-1.38, 1.18, 2.97];
const graph = {
  ...source,
  type: 'chart',
  summary: '百分比差值',
  caption: '原表中的同一组数据',
  chart: {
    labels: ['ImageNet', 'ImageNet-21k', 'JFT-300M'],
    format: '0.00',
    kind: 'column',
    series: [{ name: '模型差值', values }],
    highlight: 3,
    showValues: true,
  },
};
const comparison = {
  ...source,
  type: 'comparison',
  left: { heading: '基础版', body: '12 层\n每块 16 × 16 像素' },
  right: { heading: '大型版', body: '24 层\n每块 16 × 16 像素' },
};
const data = (p, t) => p.items.find((a) => a.type === t);
test('Visual optimizer keeps dimensions, percentages and units intact in EN and ZH', () => {
  const t = makeType(fonts, 'Demo', 'Demo');
  for (const token of [
    '224 × 224 像素',
    '2.15 个百分点',
    '1,024 × 768 px',
    '2.15 percentage points',
    '8.5 ± 0.3%',
  ]) {
    const sentence = '这里是实验结果 ' + token + ' 的示例。';
    const size = 27;
    const width = ((t.width(token) + 0.6) * size) / 0.945;
    const rows = t.lines(sentence, width, size, { science: true, balance: true });
    assert.ok(
      rows.some((row) => row.includes(token)),
      JSON.stringify(rows)
    );
    assert.equal(rows.join('').replace(/\s/g, ''), sentence.replace(/\s/g, ''));
  }
});
test('Signed data labels get clearance while chart data and format remain unchanged', () => {
  const old = data(render([graph], { optimize: false }).pages[0], 'chart');
  const result = render([graph]);
  const p = result.pages[0],
    chart = data(p, 'chart');
  assert.equal(old.scale.low, -2);
  assert.equal(chart.scale.low, -3);
  assert.equal(chart.scale.high, 4);
  assert.deepEqual(chart.series[0].values, values);
  for (const name of ['kind', 'highlight', 'showValues', 'format', 'labels'])
    assert.deepEqual(chart[name], old[name]);
  assert.equal(p.visual.candidates.length, 5);
  assert.equal(p.visual.score, Math.max(...p.visual.candidates.map((v) => v.score)));
  assert.deepEqual(p.visual, result.report.pages[0].visual);
  assert.equal(p.items.filter((a) => a.role === 'folio').length, 1);
  assert.equal(p.items.filter((a) => a.role === 'credit').length, 1);
  assert.equal(p.notes.split('Keep note.').length, 2);
});
test('Manual scale, locked composition, and forced variant are honored', () => {
  const fixed = { ...graph, chart: { ...graph.chart, axisMin: -2, axisMax: 4 } };
  const [a, b, c] = render([
    fixed,
    { ...graph, locked: true },
    { ...comparison, variant: 'airy' },
  ]).pages;
  const scale = data(a, 'chart').scale;
  assert.equal(scale.low, -2);
  assert.equal(scale.high, 4);
  assert.equal(b.visual, undefined);
  assert.deepEqual(data(b, 'chart'), data(render([graph], { optimize: false }).pages[0], 'chart'));
  assert.equal(c.visual.selected, 'airy');
});
test('Comparisons are deterministic, retain all data, and use a common baseline', () => {
  const inputs = [
    comparison,
    { ...source, type: 'metric', label: '平均值', value: '88.55%', body: '汇总三次微调的结果。' },
    {
      ...source,
      type: 'figure',
      image: 'example.png',
      alt: 'Diagram',
      side: 'left',
      body: '224 × 224 像素的原图。',
    },
    { ...source, type: 'text', paragraphs: ['实验概要', '每组 24 个数据点，单位保持不变。'] },
  ];
  const original = JSON.stringify(inputs);
  const out = render(inputs, { slideCount: 4 }),
    baseline = render(inputs, { optimize: false });
  assert.deepEqual(out, render(inputs, { slideCount: 4 }));
  assert.equal(original, JSON.stringify(inputs));
  const runs = (p) => p.items.map((a) => [a.role, a.value?.replace(/\s/g, ''), a.alt]);
  for (const [idx, p] of out.pages.entries()) {
    assert.deepEqual(runs(p), runs(baseline.pages[idx]));
    assert.ok(p.visual.score >= 0 && p.visual.score <= 100);
    assert.ok(p.minBodyPt >= 24);
  }
  const [l, r] = out.pages[0].items.filter((a) => a.role === 'comparison-body');
  assert.equal(l.y, r.y);
});
test('Table and bar chart continuations keep original pagination, row order and shared axes', () => {
  const labels = Array.from({ length: 17 }, (_, i) => 'Trial ' + (i + 1));
  const rows = [['Trial', 'Count', 'Result'], ...labels.map((x, i) => [x, '' + (i + 2), String(i - 7)])];
  const table = { ...source, type: 'table', rows, highlightRow: 13 };
  const bar = {
    ...graph,
    chart: {
      ...graph.chart,
      kind: 'bar',
      labels,
      series: [{ name: 'Gain', values: labels.map((_, i) => i - 7) }],
    },
  };
  const input = [table, bar],
    old = render(input, { optimize: false });
  const out = render(input, { slideCount: old.pages.length });
  const charts = out.pages.filter((p) => p.type === 'chart').map((p) => data(p, 'chart'));
  assert.ok(charts.length > 1);
  for (const c of charts) assert.deepEqual(c.scale, charts[0].scale);
  assert.deepEqual(
    charts.flatMap((c) => c.labels),
    labels
  );
  const tables = out.pages.filter((p) => p.type === 'table').map((p) => data(p, 'table'));
  assert.deepEqual(
    tables.flatMap((t) => t.values.slice(1)),
    rows.slice(1)
  );
  assert.deepEqual(
    tables.filter((t) => t.highlight).map((t) => t.values[t.highlight]),
    [rows[13]]
  );
  assert.ok(out.pages.every((p) => p.items.filter((a) => a.role === 'folio').length === 1));
});
test('A candidate with overlap, changed content or an extra page is never selected', () => {
  const ctx = {
    theme: chooseTheme('atlas'),
    bodyMin: 32,
    plan: { optimize: true, slides: [comparison] },
    zh: true,
    index: 0,
    type: makeType(fonts, 'Demo', 'Demo'),
  };
  const p = chooseLayout(ctx, comparison, (c, s) => {
    const list = comparisonPage(c, s);
    if (c.visual?.id === 'focus') list[0].items[0].y = 900;
    if (c.visual?.id === 'airy') list.push(comparisonPage(c, s)[0]);
    if (c.visual?.id === 'compact') list[0].notes = 'new note';
    return list;
  })[0];
  assert.ok(['balanced', 'original'].includes(p.visual.selected));
  assert.equal(p.visual.candidates.filter((v) => v.score === null).length, 3);
  assert.equal(p.items.filter((v) => v.role === 'folio').length, 0);
  assert.equal(p.notes, comparison.notes);
});
