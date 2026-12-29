'use strict';
const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { compilePlan } = require('./core.cjs');
const { checkReview, measure } = require('./evidence.cjs');
const { projectArchive } = require('./project.cjs');
const { detailText } = require('./paper.cjs');
const zip = require('../vendor/office.cjs').zip();
const { PNG } = require('../vendor/images.cjs').png();
const img = {
  data: 'data:image/png;base64,' + PNG.sync.write(new PNG({ width: 2, height: 2 })).toString('base64'),
  width: 920,
  height: 600,
};
const fonts = { preferred: 'Arial', measure: require('./typography.cjs').estimate, status: () => [] };
const compile = (s, theme = 'atlas', optimize = true) =>
  compilePlan(
    { version: 2, language: 'zh-CN', title: '组会', density: 'talk', theme, optimize, slides: [s] },
    { images: () => img, fonts }
  );
const cover = {
  type: 'cover',
  title: 'YOLO 如何一次找出图中的多个物体？',
  subtitle: '初代实时检测器',
  author: 'Redmon 等',
};
test('Three themes retain exact source title in two editable runs', () => {
  for (const key of ['atlas', 'folio', 'orbit']) {
    const { pages, report } = compile(cover, key);
    assert.deepEqual(report.pages[0].cover, { lines: 2, split: true });
    assert.equal(report.pages[0].title, cover.title);
    assert.equal(
      pages[0].items
        .slice(0, 2)
        .map((x) => x.value)
        .join(' '),
      cover.title
    );
    assert.equal(pages[0].items[2].value, cover.subtitle);
  }
});
test('Author artwork, lock, manual variant and original mode take precedence', () => {
  for (const fields of [
    { locked: true },
    { variant: 'balanced' },
    { title: '模型如何定位物体？' },
    { image: 'sample.png', alt: '来源图', placement: 'split' },
  ]) {
    const p = compile({ ...cover, ...fields }).report.pages[0];
    assert.ok(!p.cover.split);
    if (fields.image) assert.equal(p.pictures.length, 1);
  }
  assert.equal(compile(cover, 'folio', false).report.pages[0].cover.split, false);
});
const q = {
  slot: 0,
  kind: 'raster',
  sourcePage: 3,
  bounds: [0, 0, 1, 1],
  layers: [{ zoom: 1.4, native: [300, 400], shown: [420, 560] }],
  measuredWidth: 420,
  worstZoom: 1.4,
  warnings: ['bitmap-upscale', 'raster-source-limited'],
  textCount: 0,
  rasterAudit: { status: 'limited' },
};
const fig = {
  type: 'figure',
  title: '示例',
  image: 'a.png',
  alt: '实验照片',
  sources: ['文献'],
  figureReview: [{ ...q, worstZoom: 1, warnings: [] }],
};
test('Locator survives project renaming and can be reopened without a PDF', async () => {
  const slide = {
    ...fig,
    locator: 'context.png',
    figureReview: [
      {
        ...q,
        detail: true,
        context: { axis: 'y', mode: 'connector', rect: [0, 0, 1, 0.6], edges: ['bottom'], crossings: 2 },
      },
    ],
  };
  const blob = await projectArchive({ slides: [slide] }, () => img);
  const archive = await zip.loadAsync(blob);
  const [reopened] = JSON.parse(await archive.file('presentation.json').async('string')).slides;
  assert.ok(archive.file(reopened.locator));
  assert.notEqual(reopened.locator, slide.locator);
  const p = compile(reopened).report.pages[0];
  assert.equal(p.layout, 'figure-context');
  assert.equal(p.pictures.length, 2);
});
test('Invalid geometry is rejected, resolution alerts track final size', () => {
  assert.throws(() => checkReview([{ ...q, context: { rect: [1, 0, 0, 1] } }]), /context/);
  assert.throws(() => checkReview([{ ...q, grid: { columns: [1, 3, 2] } }]), /grid/);
  assert.deepEqual(measure(q, 210, 720).warnings, []);
  assert.ok(measure(q, 420, 720).warnings.includes('raster-source-limited'));
});
test('Sequential samples remain labelled without forecasting hidden pixels', () => {
  const g = { columns: [1, 5, 9, 12, 16, 20], row: 3, tile: 32, repeat: 5 };
  const d = detailText({ alt: '第二行展示另一组结果。第三行展示飞机。' }, q, { grid: g }, true, 1);
  assert.equal(d.summary, '第三行展示飞机。');
  assert.match(d.caption, /32 × 32/);
  assert.match(d.caption, /5 倍/);
  const en = detailText({}, q, { grid: g }, false, 1);
  assert.match(en.title, /Row 3/);
});

test('Final crop gain uses the resized overview and does not survive removal of that overview', () => {
  const { finalGains } = require('./evidence.cjs');
  const a = { ...q, sourceSha256: 'source', actualWidth: 625.8, detailCount: 2 };
  const b = { ...a, actualWidth: 850, detail: true, bounds: [0, 0, 1, 0.6], gain: 1.43 };
  const page = (n, analysis) => ({ page: n, pictures: [{ analysis }] });
  finalGains([page(2, a), page(3, b)]);
  assert.equal(b.gain, 1.36);
  assert.equal(b.overviewPage, 2);
  const other = { ...b, sourceSha256: 'other', overviewPage: undefined };
  finalGains([page(2, a), page(3, other)]);
  assert.equal(other.gain, undefined);
});
