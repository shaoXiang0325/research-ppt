'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { compilePlan } = require('./core.cjs');
const { estimate } = require('./typography.cjs');
const { checkReview } = require('./evidence.cjs');
const { detailText } = require('./paper.cjs');
const base = { title: '测量结果', sources: ['quoted table'] };
const chart = (names) => ({
  ...base,
  type: 'chart',
  summary: '两组数据',
  chart: {
    kind: 'column',
    labels: ['X', 'Y'],
    series: names.map((name) => ({ name, values: [12, 24] })),
  },
});
const render = (slides, extra = {}) =>
  compilePlan(
    { version: 2, optimize: true, slides, ...extra },
    {
      fonts: { preferred: 'Demo', measure: (t, f, b) => estimate(t, b), status: () => [] },
      images: () => ({ data: 'demo', width: 1800, height: 430 }),
    }
  );
const colors = (p) => p.items.find((a) => a.type === 'chart').colors;
test('Repeated series retain colors across reordered charts; source cues bind by name', () => {
  const notes = '蓝线、绿线、橙线分别对应零个、一个和六十四个示例。';
  const g = chart(['零样本', '单样本', '少样本']);
  const a = render([{ ...g, notes }, chart(['少样本', '单样本'])], { theme: 'orbit' });
  assert.deepEqual(colors(a.pages[0]), ['78B9FF', '64DEA3', 'FFAF53']);
  assert.deepEqual(colors(a.pages[1]), ['FFAF53', '64DEA3']);
  const b = render([{ ...g, notes }], {
    theme: 'orbit',
    seriesColors: [{ name: '单样本', color: 'FA66FF' }],
  });
  assert.equal(colors(b.pages[0])[1], 'FA66FF');
  assert.throws(() => render([g], { seriesColors: [{ name: 'a', color: 'blue' }] }), /RGB/);
  assert.deepEqual(render([{ ...g, locked: true }]).report.direction.series, []);
});
test('A single metric remains visible with an existing subtitle', () => {
  const slide = render([chart(['BLEU'])]).pages[0];
  assert.ok(slide.items.some((a) => a.value?.includes('BLEU')));
});
const q = {
  slot: 0,
  kind: 'mixed',
  measuredWidth: 1120,
  medianPx: 9,
  smallPx: 7,
  textCount: 23,
  worstZoom: 1.52,
  layers: [{ native: [174, 118], shown: [265, 180], zoom: 1.52 }],
  warnings: ['small-figure-text', 'bitmap-upscale'],
};
const figure = { ...base, type: 'figure', image: 'a.png', alt: 'chart', figureReview: [q] };
test('Measurements persist inside a project, screen zoom changes independently from angular legibility', () => {
  const a = render([figure]),
    b = render([figure], { screen: 1080 });
  assert.ok(a.report.warnings.includes('bitmap-upscale'));
  assert.ok(b.report.warnings.includes('small-figure-text'));
  assert.deepEqual(b.report.optimization.readabilityReviewPages, [1]);
  assert.equal(a.report.pages[0].visual.reviewRequired, true);
  assert.ok(a.report.pages[0].visual.score < 90);
  assert.ok(b.report.pages[0].pictures[0].analysis.worstZoom > 2);
  assert.throws(() => checkReview([{ ...q, measuredWidth: 0 }]), /measurements/);
});
test('Pixel-limited layers adjust presentation size, never discard an image or shrink a locked slide', () => {
  const f = { ...figure, figureReview: [{ ...q, warnings: ['bitmap-upscale'], medianPx: 20 }] };
  const a = render([f]),
    b = render([{ ...f, locked: true }]);
  assert.ok(a.report.warnings.includes('fitted-bitmap-layer'));
  assert.ok(!b.report.warnings.includes('fitted-bitmap-layer'));
  assert.equal(a.pages[0].items.find((a) => a.type === 'image').data, 'demo');
  assert.ok(a.report.pages[0].pictures[0].analysis.worstZoom < 1.18);
});
test('Only explicit panel references provide localized detail labels', () => {
  const s = { body: '左图中，第一组更高。右图中，两者相当。' };
  assert.equal(detailText(s, q, { label: '右侧局部' }, true, 2).title, '两者相当');
  assert.equal(
    detailText({ ...s, body: '有一组更高。' }, { ...q, sourcePage: 5 }, { label: '左侧局部' }, true, 2)
      .title,
    '原文第 5 页 · 左侧局部'
  );
});
const checked = {
  ...q, sourcePage: 3, sourceSha256: 'b'.repeat(64), bounds: [.1,.1,.9,.4],
  layers: [], worstZoom: 0, warnings: ['small-figure-text'],
};
test('Full-width evidence gains real pixels, preserving the small raster tick warning', () => {
  const review = { ...checked, textCount: 4, medianPx: 28, smallPx: 28, tickPx: 4.8 };
  const slide = { ...figure, figureReview: [review], summary: '四组并排展示', caption: '图中颜色对应权重。' };
  const auto = render([slide], { theme: 'folio', density: 'talk' });
  const page = auto.report.pages[0];
  assert.equal(page.imageLayout.reason, 'enlarge-labels');
  const image = page.pictures[0];
  assert.ok(image.shown[0] > 1120);
  assert.equal(image.analysis.tickPx, +(4.8 * image.shown[0] / 1120).toFixed(2));
  assert.ok(page.warnings.includes('small-figure-text'));
  assert.equal(auto.pages[0].items.find(a => a.type === 'image').data, 'demo');
  for (const opt of [{ locked: true }, { variant: 'original' }, { figureReview: [{ ...review, sourcePage: null }] }]) {
    const p = render([{ ...slide, ...opt }], { theme: 'folio', density: 'talk' }).report.pages[0];
    assert.equal(p.pictures[0].shown[0], 1120);
  }
});
test('Full-height diagrams reflow prose without changing title, source, notes, or pagination', () => {
  const slide = { ...figure, title:'跳跃连接把位置细节送回解码端', side:'right', notes:'Keep these notes.',
    body:'左侧逐层扩大视野。右侧恢复分辨率时，拼接左侧同一尺度的细节，帮助定位边界。',
    caption:'灰色箭头表示复制并裁剪特征图。', credit:'p. 2',
    figureReview: [{ ...checked, kind:'vector', measuredWidth:593.6, medianPx:9.2, smallPx:9.2 }] };
  const result = compilePlan({ version:2, optimize:true, slides:[slide], density:'talk', theme:'folio' }, {
    fonts: { preferred:'Demo', measure:(t,f,b)=>estimate(t,b), status:()=>[] },
    images: () => ({ data:'diagram', width:1800, height:1226 }),
  });
  assert.equal(result.pages.length, 1);
  const [p] = result.pages;
  assert.equal(p.layout, 'figure-column-right');
  assert.deepEqual(p.sources, slide.sources);
  assert.equal(p.title, slide.title);
  assert.equal(p.speech, slide.notes);
  assert.equal(p.items.find(a=>a.role==='body').lines.join(''), slide.body);
  const [img] = result.report.pages[0].pictures;
  assert.ok(img.analysis.medianPx > 12);
  assert.ok(Math.abs(img.shown[0] / img.shown[1] - 1800/1226) < .001);
  assert.ok(!img.analysis.warnings.includes('small-figure-text'));
});
