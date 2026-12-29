'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { direct } = require('./direction.cjs');
const { checkLegend, resolveLabel } = require('./legend.cjs');
const { chooseTheme, contrast } = require('./style.cjs');

const rows = [
  ['Zero-Shot', '1F77B4'],
  ['One-Shot', '2CA02C'],
  ['Few-Shot (K=64)', 'FF7F0E'],
].map(([label, color], i) => ({
  label,
  color,
  confidence: 0.98,
  style: 'solid',
  markerBox: [0.1, i / 4 + 0.1, 0.2, i / 4 + 0.13],
  labelBox: [0.24, i / 4 + 0.05, 0.5, i / 4 + 0.2],
}));
const figure = (entries = rows) => ({
  type: 'figure',
  figureReview: [
    {
      slot: 0,
      bounds: [0.2, 0.1, 0.8, 0.4],
      sourcePage: 14,
      sourceSha256: 'a'.repeat(64),
      legend: { method: 'vision', status: 'detected', entries },
    },
  ],
});
const chart = (names = ['少样本', '零样本', '单样本']) => ({
  type: 'chart',
  chart: { series: names.map((name) => ({ name })) },
});
const run = (slides, extra = {}, theme = 'orbit') =>
  direct({ optimize: true, slides, ...extra }, chooseTheme(theme));

test('Measured keys bind reordered names, preserve exact RGB and provenance, without notes', () => {
  const result = run([figure(), chart()]);
  assert.deepEqual(result.colors(chart().chart), ['FF7F0E', '1F77B4', '2CA02C']);
  assert.equal(result.records.length, 3);
  for (const { evidence, reason, input } of result.records) {
    assert.equal(reason, 'legend');
    assert.equal(input, 1);
    assert.equal(evidence.sourcePage, 14);
    assert.equal(evidence.method, 'vision');
    assert.equal(evidence.sourceSha256, 'a'.repeat(64));
    assert.deepEqual(evidence.markerBox, rows.find((e) => e.color === evidence.color).markerBox);
  }
  const light = run([figure(), chart()], {}, 'atlas');
  for (const row of light.records) assert.ok(contrast(row.color, chooseTheme('atlas').paper) >= 3);
  assert.equal(light.records.find((r) => r.name === '少样本').evidence.color, 'FF7F0E');
});
test('Authored preferences win, conflicting sources abstain with a review warning', () => {
  const notes = '红线表示零样本。绿线表示单样本。';
  const v = { ...figure(), notes };
  const result = run([v, chart()]);
  assert.ok(result.warnings.includes('inconsistent-legend'));
  assert.equal(result.records.find((r) => r.name === '零样本').reason, 'deck');
  assert.equal(result.records.find((r) => r.name === '单样本').reason, 'legend');
  const explicit = run([v, chart()], { seriesColors: [{ name: '零样本', color: 'FFBBBB' }] });
  assert.equal(explicit.colors(chart().chart)[1], 'FFBBBB');
  assert.equal(explicit.records.find((r) => r.name === '零样本').reason, 'author');
  const other = figure([{ ...rows[0], color: 'FFDD00' }, ...rows.slice(1)]);
  assert.ok(run([figure(), other, chart()]).warnings.includes('inconsistent-legend'));
});
test('Unknown or weak matches, unverified pages, locked figures and disabled optimization never bind', () => {
  const weak = rows.map((e, i) => ({ ...e, confidence: i === 0 ? 1 : 0.7 }));
  const noHash = figure();
  delete noHash.figureReview[0].sourceSha256;
  for (const f of [noHash, figure(weak), { ...figure(), locked: true }]) {
    assert.ok(run([f, chart()]).records.every((r) => r.reason === 'deck'));
  }
  assert.deepEqual(run([figure(), chart()], { optimize: false }).records, []);
  assert.equal(resolveLabel('Wake-Sleep (train)', ['Wake-Sleep', 'Wake-Sleep (test)']), null);
  assert.equal(resolveLabel('few-shot (K=4)', ['少样本 (K=64)']), null);
  assert.equal(resolveLabel('few-shot (K=4)', ['少样本', '少样本 (K=4)']), null);
  assert.equal(resolveLabel('20-layer', ['普通网络', '残差网络']), null);
  assert.equal(resolveLabel('New Model', ['new   model']), 'new   model');
});
test('Style-only distinctions in one chart are not collapsed into identical series colors', () => {
  const a = { ...rows[0], label: 'AEVB (test)', style: 'dashed' };
  const b = { ...rows[1], label: 'AEVB (train)', color: a.color };
  const c = chart([a.label, b.label]);
  const result = run([figure([a, b]), c]);
  assert.equal(new Set(result.colors(c.chart)).size, 2);
  assert.ok(result.warnings.includes('indistinct-series-colors'));
});
test('Portable evidence validation rejects malformed coordinates, confidence, labels and swatches', () => {
  const item = figure().figureReview[0].legend;
  assert.equal(checkLegend(undefined), undefined);
  assert.equal(checkLegend(item), item);
  for (const patch of [
    { label: '' },
    { style: 'mystery' },
    { color: 'blue' },
    { confidence: 1.1 },
    { markerBox: [0, 1, 1, 1] },
    { labelBox: [0, 0, 1, -1] },
  ])
    assert.throws(
      () => checkLegend({ ...item, entries: [{ ...rows[0], ...patch }, rows[1]] }),
      /legend/
    );
  assert.throws(() => checkLegend({ ...item, method: 'none' }), /legend/);
  assert.throws(() => checkLegend({ ...item, entries: rows.slice(1, 2) }), /legend/);
});

const dual = () => {
  const a = {
    ...rows[0],
    label: 'AEVB (test)',
    style: 'dashed',
    color: 'FF0000',
    verification: 'pdf-stroke',
    layout: 'column',
  };
  const b = {
    ...rows[1],
    label: 'AEVB (train)',
    color: a.color,
    verification: 'pdf-stroke',
    layout: 'column',
  };
  const f = figure([a, b]);
  f.figureReview[0].legend.method = 'pdf-text';
  return f;
};
const lineChart = () => ({
  type: 'chart',
  title: 'Training and testing',
  sources: ['Sample 1'],
  chart: {
    kind: 'line',
    labels: ['A', 'B', 'C'],
    series: [
      { name: 'AEVB (train)', values: [12, 17, 19] },
      { name: 'AEVB (test)', values: [7, 9, 11] },
    ],
  },
});

test('Verified same-color keys keep distinct styles in reordered line charts only', () => {
  const f = dual(),
    c = lineChart();
  const result = run([f, c]);
  assert.deepEqual(result.colors(c.chart), ['FF0000', 'FF0000']);
  assert.deepEqual(result.lineStyles(c.chart), ['solid', 'dashed']);
  assert.deepEqual(result.lineStyles({ series: c.chart.series.slice().reverse() }), ['dashed', 'solid']);
  assert.equal(result.records.find((r) => r.name === 'AEVB (test)').lineStyle, 'dashed');
  assert.ok(!result.warnings.includes('indistinct-series-colors'));
  const bar = structuredClone(c);
  bar.chart.kind = 'column';
  assert.ok(run([f, bar]).records.every((r) => r.reason === 'deck'));
  f.figureReview[0].legend.entries[0].style = 'solid';
  assert.ok(run([f, c]).records.every((r) => r.reason === 'deck'));
});

test('Conflicting dash styles abstain and explicit user choices still take priority', () => {
  const a = dual(),
    b = dual(),
    c = lineChart();
  b.figureReview[0].legend.entries[0].style = 'solid';
  const result = run([a, b, c]);
  assert.ok(result.warnings.includes('inconsistent-legend'));
  assert.equal(result.records.find((r) => r.name === 'AEVB (test)').reason, 'deck');
  const explicit = run([a, c], { seriesColors: [{ name: 'AEVB (test)', color: 'FFDDAA' }] });
  assert.equal(explicit.colors(c.chart)[1], 'FFDDAA');
  assert.equal(explicit.records.find((r) => r.name === 'AEVB (test)').reason, 'author');
  const entry = dual().figureReview[0].legend;
  assert.throws(() => checkLegend({ ...entry, method: 'vision' }), /legend/);
  entry.entries[0].layout = 'unknown';
  assert.throws(() => checkLegend(entry), /legend/);
});

test('Depth and dataset qualifiers must agree, including translated labels', () => {
  assert.equal(resolveLabel('20-layer', ['20 层', '56 层']), '20 层');
  assert.equal(resolveLabel('20-layer', ['普通网络', '残差网络']), null);
  assert.equal(resolveLabel('20-layer', ['20 层', '20 层网络']), '20 层');
  assert.equal(resolveLabel('AEVB (test)', ['AEVB（测试集）', 'AEVB（训练集）']), 'AEVB（测试集）');
  assert.equal(resolveLabel('AEVB (test)', ['AEVB', 'AEVB (train)']), null);
  assert.equal(resolveLabel('Wake-Sleep (test)', ['AEVB（测试集）']), null);
});

test('Native per-series dashes survive multiple charts and leave workbook values intact', async () => {
  const { compilePlan } = require('./core.cjs');
  const { estimate } = require('./typography.cjs');
  const { exportDeck } = require('./pptx.cjs');
  const Zip = require('../vendor/office.cjs').zip();
  const f = { ...dual(), title: 'Source', sources: ['Sample 1'], image: 'f.png', alt: 'Chart keys' };
  Object.assign(f.figureReview[0], {
    kind: 'vector',
    measuredWidth: 650,
    textCount: 2,
    layers: [],
    warnings: [],
  });
  const a = lineChart(),
    b = lineChart();
  b.chart.series.reverse();
  const deck = compilePlan(
    { version: 2, language: 'en', optimize: true, slides: [f, a, b] },
    {
      fonts: { preferred: 'Sample', measure: estimate, status: () => [] },
      images: () => ({
        width: 1200,
        height: 600,
        data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      }),
    }
  );
  const z = await Zip.loadAsync(await exportDeck(deck));
  for (const n of [1, 2]) {
    const xml = await z.file('ppt/charts/chart' + n + '.xml').async('string');
    const rows = Array.from(xml.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g), (m) => m[1]);
    assert.equal(rows.length, 2);
    const style = rows.map((s) => s.match(/<a:prstDash val="([^"]+)"/)[1]);
    assert.deepEqual(style, n === 1 ? ['solid', 'dash'] : ['dash', 'solid']);
    const nested = z.file('ppt/embeddings/Microsoft_Excel_Worksheet' + n + '.xlsx');
    const workbook = await Zip.loadAsync(await nested.async('nodebuffer'));
    const sheet = await workbook.file('xl/worksheets/sheet1.xml').async('string');
    assert.ok(sheet.includes('<c r="B2"><v>' + (n === 1 ? 12 : 7) + '</v>'));
  }
});
