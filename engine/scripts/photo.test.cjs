'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compilePlan } = require('./core.cjs');
const { estimate } = require('./typography.cjs');
const { enhance } = require('./photo_enhance.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { PNG } = require('../vendor/images.cjs').png();
function scene(slides, extra = {}, width = 299, height = 299) {
  return compilePlan(
    { optimize: true, slides, ...extra },
    {
      fonts: { preferred: 'Fixture', measure: estimate, status: () => [] },
      images: (name) => ({ width, height, data: name, sample: () => [1, 2, 8, 255] }),
    }
  );
}
const cover = {
  type: 'cover',
  title: '图像分类',
  image: 'photo.png',
  alt: 'Source photo',
  placement: 'split',
};
const pair = {
  type: 'pair',
  title: '同尺度对照',
  figures: [
    { image: 'photo.png', alt: 'source', label: '原图' },
    { image: 'result.png', alt: 'result', label: '注意力图' },
  ],
  sources: ['Fig 6'],
};
const pics = (p) => p.items.filter((a) => a.type === 'image');
test('Small originals are preserved in responsive covers and matched comparisons', () => {
  const end = { ...cover, type: 'closing' };
  const deck = scene([cover, pair, end], { screen: 720 });
  const first = pics(deck.pages[0])[0],
    last = pics(deck.pages[2])[0];
  assert.ok(first.x > last.x);
  assert.equal(first.fit, 'contain');
  assert.equal(last.fit, 'contain');
  assert.equal(first.w, first.h);
  assert.equal(first.data, 'photo.png');
  assert.ok(first.w <= 299 * 1.13);
  assert.equal(deck.pages[0].imageLayout.scale, 1.12);
  const [a, b] = pics(deck.pages[1]);
  assert.equal(a.w, b.w);
  assert.equal(a.h, b.h);
  assert.equal(a.y, b.y);
  assert.equal(a.w, 299);
  assert.equal(b.w, 299);
  assert.equal(a.data, 'photo.png');
  assert.equal(b.data, 'result.png');
  assert.ok(deck.pages.every((p) => !p.warnings.includes('low-image-resolution')));
});
test('Unresolvable images stay visible and retain a resolution warning at 4K', () => {
  const figure = {
    type: 'figure',
    title: '投影',
    sources: ['Paper'],
    image: 'a',
    alt: 'Original chart',
  };
  const metric = {
    type: 'metric',
    title: '占比',
    value: '2.3%',
    label: '测量结果',
    sources: ['Paper'],
    image: 'b',
    alt: 'Chart',
  };
  const deck = scene([cover, pair, figure, metric], { screen: 2160 });
  for (const p of deck.pages) {
    assert.ok(p.imageLayout.scale > 1.18);
    assert.ok(p.warnings.includes('low-image-resolution'));
    for (const a of pics(p)) assert.equal(a.fit, 'contain');
  }
});
test('Locked pages preserve baseline behavior. Evidence is never promoted to a backdrop.', () => {
  const baseline = scene([cover], { optimize: false }).pages[0];
  const locked = scene([{ ...cover, locked: true }]).pages[0];
  assert.deepEqual(locked.items, baseline.items);
  assert.equal(locked.layout, 'cover-split');
  const page = { ...cover, placement: 'full' };
  assert.equal(pics(scene([page], {}, 3000, 1500).pages[0])[0].fit, 'contain');
  assert.equal(
    scene([{ ...page, imageUse: 'decorative' }], {}, 3000, 1500).pages[0].layout,
    'cover-photo'
  );
});
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'research-ppt-photo-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const width = 64,
    height = 48;
  const sample = new PNG({ width, height });
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      sample.data.fill(x < 33 ? 70 : 188, i, i + 3);
      sample.data[i + 3] = 255;
    }
  const source = PNG.sync.write(sample, { colorType: 2 });
  fs.writeFileSync(path.join(root, 'photo.png'), source);
  return { root, source, sample };
}
test('Optional enhancement requires an explicitly decorative cover and rejects shared evidence', (t) => {
  const { root, source, sample } = fixture(t);
  const plan = path.join(root, 'presentation.json'),
    out = path.join(root, 'new');
  const save = (slides) => fs.writeFileSync(plan, JSON.stringify({ slides }));
  save([cover]);
  assert.throws(() => enhance(plan, out, 1), /decorative/);
  const deco = { ...cover, imageUse: 'decorative' };
  save([deco, pair]);
  assert.throws(() => enhance(plan, out, 1), /evidence/);
  assert.ok(!fs.existsSync(out));
  save([deco]);
  const report = enhance(plan, out, 1);
  assert.deepEqual(fs.readFileSync(path.join(out, report.original)), source);
  assert.deepEqual(fs.readFileSync(path.join(root, 'photo.png')), source);
  const processed = PNG.sync.read(fs.readFileSync(path.join(out, report.processed)));
  assert.equal(processed.width, sample.width);
  assert.equal(processed.height, sample.height);
  assert.notDeepEqual(processed.data, sample.data);
  for (const [i, v] of sample.data.entries()) assert.ok(Math.abs(v - processed.data[i]) <= 7);
  assert.throws(() => enhance(plan, out, 1), /EEXIST/);
});
test('PDF auto extraction retains bitmap dimensions, respects overlays and resamples vectors', (t) => {
  let python;
  try {
    python = require('./local-tools.cjs').runPython('probe', [], { timeout: 8000 }).tool;
  } catch (e) {
    return t.skip(e.message);
  }
  const { root, source } = fixture(t);
  const prepare = spawnSync(
    python.path,
    [
      ...python.args,
      '-B',
      '-c',
      [
        'import pymupdf as fitz',
        'doc=fitz.open()',
        'for n in range(4):',
        ' p=doc.new_page(width=128,height=96)',
        ' if n!=2:p.insert_image(p.rect,filename="photo.png")',
        ' if n==1:p.insert_text((10,40),"2.15",fontsize=14)',
        ' if n in (2,3):p.draw_line((0,60),(125,60))',
        'doc.save("paper.pdf")',
      ].join('\n'),
    ],
    { cwd: root, encoding: 'utf8' }
  );
  assert.equal(prepare.status, 0, prepare.stderr);
  const run = spawnSync(
    python.path,
    [
      ...python.args,
      '-B',
      path.join(__dirname, 'source_pack.py'),
      'paper.pdf',
      'extract',
      '--target-px',
      '600',
      ...[1, 2, 3, 4].flatMap((n) => ['--figure', n + ':0,0,1,1']),
      '--figure',
      '1:0,0,0.5,0.5',
    ],
    { cwd: root, encoding: 'utf8' }
  );
  assert.equal(run.status, 0, run.stderr);
  const pages = JSON.parse(fs.readFileSync(path.join(root, 'extract/source.json'))).pages;
  const [bitmap, overlay, vector, arrow] = pages.map((p) => p.images[0]);
  assert.equal(bitmap.width, 64);
  assert.equal(bitmap.method, 'embedded');
  assert.deepEqual(
    PNG.sync.read(fs.readFileSync(path.join(root, 'extract', bitmap.file))).data,
    PNG.sync.read(source).data
  );
  assert.equal(overlay.sourceType, 'mixed');
  assert.equal(arrow.sourceType, 'mixed');
  assert.equal(vector.sourceType, 'vector');
  assert.equal(vector.width, 600);
  assert.equal(pages[0].images[1].width, 32);
});
test('Aspect and screen regression grid: 60 layout/size combinations at each of three targets', () => {
  const figure = {
    type: 'figure',
    title: '分类模型',
    body: '图像切分为图块。',
    sources: ['Paper'],
    image: 'figure',
    alt: 'Figure',
  };
  const slides = [cover, figure, pair, { ...cover, type: 'closing' }];
  for (const screen of [720, 1080, 2160]) {
    for (const edge of [90, 186, 299, 840, 2400]) {
      for (const ratio of [0.55, 1, 1.67]) {
        const deck = scene(slides, { screen, density: 'talk' }, Math.round(edge * ratio), edge);
        for (const page of deck.pages) {
          const images = pics(page);
          assert.ok(images.length > 0);
          for (const a of images) {
            assert.equal(a.fit, 'contain');
            assert.ok(Math.abs(a.w / a.h - a.pixelWidth / a.pixelHeight) < 0.001);
          }
          const zoom = Math.max(
            ...images.map((a) => (Math.max(a.w / a.pixelWidth, a.h / a.pixelHeight) * screen) / 720)
          );
          assert.equal(page.warnings.includes('low-image-resolution'), zoom > 1 / 0.85);
        }
      }
    }
  }
});
