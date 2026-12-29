const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');
const Zip = require('../vendor/office.cjs').zip();
const { compile } = require('./layout.cjs');
const { exportDeck } = require('./render.cjs');
const example = require('../references/example.json');
const single = (slide) => ({ slides: [slide] });
const testRoot = (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), 'scholar-ppt-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
};
const zipText = (z, name) => z.file(name).async('string');

test('Native chart, workbook, table, text and sources survive packaging', async () => {
  const zip = await Zip.loadAsync(await exportDeck(compile(example, __dirname)));
  const chart = await zipText(
    zip,
    Object.keys(zip.files).find((n) => n.startsWith('ppt/charts/chart') && n.endsWith('.xml'))
  );
  const xlsx = Object.keys(zip.files).find((n) => n.endsWith('.xlsx'));
  const workbook = await Zip.loadAsync(await zip.file(xlsx).async('nodebuffer'));
  const sheet = await zipText(workbook, 'xl/worksheets/sheet1.xml');
  example.slides[1].chart.series[0].values.forEach((v, i) => {
    assert.ok(sheet.includes('<c r="B' + (i + 2) + '"><v>' + v + '</v>'));
    assert.ok(chart.includes('<c:pt idx="' + i + '"><c:v>' + v + '</c:v>'));
  });
  assert.match(await zipText(zip, 'ppt/slides/slide3.xml'), /<a:tbl>/);
  assert.match(await zipText(zip, 'ppt/slides/slide4.xml'), /写进综述/);
  for (const [i, page] of example.slides.entries()) {
    const notes = await zipText(zip, 'ppt/notesSlides/notesSlide' + (i + 1) + '.xml');
    assert.ok(notes.includes(page.notes));
    for (const source of page.sources) assert.ok(notes.includes(source));
  }
  const types = await zipText(zip, '[Content_Types].xml');
  for (const part of types.matchAll(/PartName="\/([^"]+)"/g)) assert.ok(zip.file(part[1]), part[1]);
});

test('Multi-series lines preserve decimals, sign, chart format and source escaping', async () => {
  const slide = {
    type: 'chart',
    title: 'Test & control',
    sources: ['p. 4, figs. 1 & 2'],
    chart: {
      kind: 'line',
      labels: ['A', 'B'],
      format: '0.0%',
      series: [
        { name: 'Model', values: [0.15, 0.21] },
        { name: 'Baseline', values: [-0.02, 0] },
      ],
    },
  };
  const zip = await Zip.loadAsync(
    await exportDeck(compile({ language: 'en', ...single(slide) }, __dirname))
  );
  const chart = await zipText(
    zip,
    Object.keys(zip.files).find((n) => n.startsWith('ppt/charts/chart') && n.endsWith('.xml'))
  );
  assert.match(chart, /<c:lineChart>/);
  assert.ok(chart.includes('<c:v>-0.02</c:v>') && chart.includes('0.0%'));
  assert.ok((await zipText(zip, 'ppt/notesSlides/notesSlide1.xml')).includes('1 &amp; 2'));
});

test('Local figures are embedded with their original aspect ratio', async (t) => {
  const dir = testRoot(t);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  );
  fs.writeFileSync(join(dir, 'sample.png'), png);
  const fig = {
    type: 'figure',
    title: 'Test image',
    image: 'sample.png',
    alt: 'square',
    sources: ['test fixture'],
  };
  const deck = compile(single(fig), dir);
  const pic = deck.pages[0].items.find((x) => x.type === 'image');
  assert.equal(pic.w, pic.h);
  const z = await Zip.loadAsync(await exportDeck(deck));
  const media = Object.keys(z.files).find((p) => p.startsWith('ppt/media/') && p.endsWith('.png'));
  assert.deepEqual(await z.file(media).async('nodebuffer'), png);
  fs.mkdirSync(join(dir, 'child'));
  assert.throws(
    () => compile(single({ ...fig, image: '../sample.png' }), join(dir, 'child')),
    /escapes/
  );
  assert.throws(() => compile(single({ ...fig, image: 'https://example.org/p.png' }), dir), /local/);
});

test('Missing evidence and inconsistent inputs produce a slide number', () => {
  const [cover, chart, table, text] = example.slides;
  for (const bad of [
    { ...text, sources: [] },
    { ...text, paragraphs: ['过长'.repeat(5500)] },
    { ...chart, chart: { ...chart.chart, series: [{ name: 'A', values: [1] }] } },
    { ...table, rows: [['a', 'b'], [1]] },
    { ...table, rowz: [] },
  ])
    assert.throws(() => compile({ slides: [cover, bad] }, __dirname), /Slide 2:/);
});

test('Check-only and exclusive creation work with spaces and Chinese paths', (t) => {
  const dir = testRoot(t);
  const file = join(dir, '输入 1.json');
  const out = join(dir, '报告 1.pptx');
  fs.writeFileSync(file, JSON.stringify(example));
  const call = (arg) =>
    spawnSync(process.execPath, [join(__dirname, 'render.cjs'), file, arg], {
      encoding: 'utf8',
      cwd: dir,
    });
  assert.equal(call('--check').status, 0);
  assert.deepEqual(fs.readdirSync(dir), ['输入 1.json']);
  assert.equal(call(out).status, 0);
  const before = fs.readFileSync(out);
  assert.equal(call(out).status, 1);
  assert.deepEqual(fs.readFileSync(out), before);
});
