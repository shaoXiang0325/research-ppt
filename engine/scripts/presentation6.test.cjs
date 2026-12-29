'use strict';
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { compilePlan } = require('./core.cjs');
const { checkReview } = require('./evidence.cjs');
const { parseArgs } = require('./render.cjs');
const { styleGuide, tableSlide } = require('./source_detail.cjs');
const { pairScale } = require('./photo.cjs');
const fonts = { preferred: 'Arial', measure: require('./typography.cjs').estimate, status: () => [] };
const cover = {
  type: 'cover',
  title: 'A100 如何让模型学会识别图像？',
  subtitle: '数据和实验',
  author: 'Chen',
};
const render = (slide, ar = 1) =>
  compilePlan(
    {
      version: 2,
      title: slide.title,
      language: 'zh-CN',
      density: 'talk',
      optimize: true,
      slides: [slide],
    },
    { fonts, images: () => ({ width: 1000 * ar, height: 1000, data: 'source' }) }
  );
const auto = {
  ...cover,
  image: 'x.png',
  alt: 'caption',
  coverAsset: { page: 1, part: 'left', figure: '3', sha256: 'f'.repeat(64) },
};
test('Switch among measured cover arrangements without losing the title or consent to use an image', () => {
  const layouts = new Set();
  for (const coverStyle of ['center', 'banner', 'classic', 'columns', 'plate']) {
    const { report, pages } = render({ ...auto, coverStyle });
    const p = report.pages[0];
    assert.equal(p.title, auto.title);
    assert.ok(p.cover.lines <= 3);
    assert.equal(p.pictures.length, coverStyle === 'plate' ? 1 : 0);
    assert.equal(pages[0].items.find((t) => t.role === 'subtitle').value, cover.subtitle);
    assert.equal(pages[0].items.find((t) => t.role === 'byline').value, cover.author);
    layouts.add(p.layout);
  }
  assert.equal(layouts.size, 5);
  assert.equal(render(auto, 2.4).pages[0].layout, 'cover-panorama');
});
test('A supplied image stays on the cover. A malformed source panel fails validation.', () => {
  const p = render({
    ...cover,
    image: 'author.jpg',
    alt: 'a',
    coverStyle: 'columns',
    placement: 'split',
  }).report.pages[0];
  assert.equal(p.pictures.length, 1);
  assert.throws(() => render({ ...auto, coverAsset: { page: '3' } }), /source cover/);
  assert.throws(() => render({ ...cover, coverStyle: 'invented' }), /coverStyle/);
});
test('An unverified local file cannot be used as the only paper source', () => {
  assert.throws(() => parseArgs(['x.json', '--check', '--source-pdf', 'other.pdf']), /requires --paper/);
  const cmd = parseArgs(['x.json', '--check', '--source-pdf', 'other.pdf', '--paper', 'original.pdf']);
  assert.equal(cmd.options['source-pdf'], 'other.pdf');
});
test('Only fully aligned pairs can introduce train/test dash explanations', () => {
  const entries = ['M', 'N'].flatMap((n) =>
    ['train', 'test'].map((t) => ({
      verification: 'pdf-stroke',
      confidence: 0.96,
      color: n === 'M' ? '00AD52' : '000FFF',
      label: n + ' (' + t + ')',
      style: t === 'train' ? 'solid' : 'dashed',
    }))
  );
  assert.match(styleGuide({ entries }, true), /虚线表示测试/);
  entries[1].style = 'solid';
  assert.equal(styleGuide({ entries }, true), '');
  entries[1].style = 'dashed';
  entries[0].verification = 'pixels';
  assert.equal(styleGuide({ entries }, true), '');
});
test('The supplemental chart is labelled as a category plot, does not change the source and rejects inconsistent rows', () => {
  const raw = [
    ['7', '12'],
    ['9', '14'],
    ['12', '22'],
  ];
  const r = {
    axis: 'category',
    table: 'A.1',
    sourcePage: 8,
    k: 5,
    topic: 'QA',
    split: 'dev',
    metric: 'acc',
    raw,
    evidence: { endpointTable: '2', endpointPage: 5, rawBaseline: '20' },
    chart: {
      labels: ['S', 'L'],
      series: raw.map((row, j) => ({ name: 'S' + j, values: row.map((x) => Number(x) / 100) })),
    },
  };
  const input = { sources: ['a'] },
    s = tableSlide(r, input, {});
  assert.match(s.caption, /等距/);
  assert.match(s.notes, /12%/);
  assert.equal(s.sources.length, 3);
  assert.deepEqual(input.sources, ['a']);
  for (const metric of ['Accuracy', 'accuracy', 'ACC'])
    assert.deepEqual(tableSlide({ ...r, metric }, input, {}), s);
  assert.ok(!tableSlide({ ...r, metric: 'loss' }, input, {}));
  assert.ok(!tableSlide(r, { locked: true }, {}));
  r.chart.series[1].values[0] = 0;
  assert.ok(!tableSlide(r, input, {}));
});
test('A larger alternate mosaic must not increase magnification of its weakest tile', () => {
  const p = { warnings: [] },
    ctx = { plan: { screen: 2160, optimize: true } };
  const meta = [0, 1].map((slot) => ({
    slot,
    worstZoom: 1.54,
    measuredWidth: 1190,
    alternateSource: { status: 'accepted' },
  }));
  const ratio = pairScale(
    ctx,
    { figureReview: meta },
    p,
    [0, 1].map(() => ({ width: 3100, height: 2080 })),
    549,
    368
  );
  assert.ok(ratio < 0.8 && ratio >= 0.7);
  assert.ok(p.warnings.includes('fitted-bitmap-layer'));
  assert.ok(!p.warnings.includes('low-image-resolution'));
});
test('Reject inconsistent alternate-source and table evidence', () => {
  const q = { slot: 0, kind: 'raster', layers: [], textCount: 0, measuredWidth: 300, warnings: [] };
  assert.throws(
    () =>
      checkReview([
        {
          ...q,
          alternateSource: {
            status: 'accepted',
            sha256: '0'.repeat(64),
            page: 2,
            tiles: 4,
            improvedTiles: 2,
            unchangedTiles: 3,
          },
        },
      ]),
    /Invalid alternate/
  );
  assert.throws(() => checkReview([{ ...q, tableRecovery: {} }]), /Invalid source table/);
});

test('Bound the effective zoom when a 720p cover is reopened for 4K', () => {
  for (const [width, height] of [
    [1164, 1163],
    [2307, 950],
  ]) {
    const { report } = compilePlan(
      {
        version: 2,
        title: auto.title,
        language: 'zh-CN',
        density: 'talk',
        optimize: true,
        screen: 2160,
        slides: [{ ...auto, coverStyle: 'plate' }],
      },
      { fonts, images: () => ({ width, height, data: 'source' }) }
    );
    const z = report.pages[0].pictures[0].zoom;
    assert.ok(z > 1.1 && z <= 1.15, '4K image scale ' + z);
  }
});
