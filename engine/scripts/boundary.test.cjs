'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const loaded = () => Object.keys(require.cache)
  .filter((p) => path.dirname(p) === __dirname).map((p) => path.basename(p));
const absent = (...names) => {
  for (const name of names) assert.ok(!loaded().includes(name + '.cjs'), 'unexpected module ' + name);
};
test('Node export is headless and loads only requested feature families', async () => {
  const api = require('claude-scholar-research-ppt');
  assert.equal(api.version, require('../package.json').version);
  absent('core', 'pipeline', 'pptx', 'render');
  const plan = { slides: [{ type: 'text', title: 'Results', paragraphs: ['Measured.'], sources: ['p.1'] }] };
  const compiled = api.compile(plan);
  assert.equal(compiled.report.slideCount, 1);
  absent('pptx', 'visual', 'legend', 'equation', 'data', 'figures', 'evidence');
  const { report, bytes } = await api.render({ ...plan, optimize: true });
  assert.equal(report.engine, api.version);
  assert.equal(bytes.subarray(0, 2).toString(), 'PK');
  assert.ok(loaded().includes('visual.cjs'));
  absent('data', 'figures', 'equation', 'math', 'raster', 'paper', 'refine', 'preview', 'project', 'legend');
  assert.throws(() => require('claude-scholar-research-ppt/scripts/core.cjs'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
});
test('CLI help has no rendering dependencies', () => {
  const { execFileSync } = require('node:child_process');
  const result = execFileSync(process.execPath, ['-e',
    "require('./render.cjs').run(['--help']);console.log(Object.keys(require.cache).filter(p=>p.endsWith('.cjs')).length)"],
    { cwd: __dirname, encoding: 'utf8' });
  assert.equal(result.trim().split('\n').pop(), '1');
});

test('Text and data exports work without launching a child process or loading a photo or TeX library', () => {
  const { execFileSync } = require('node:child_process');
  execFileSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const cp = require('node:child_process');
    for (const k of ['exec', 'spawn', 'spawnSync', 'execFile']) cp[k] = () => assert.fail(k);
    const api = require('../');
    const src = require('node:fs').readFileSync('../references/outline.md','utf8');
    const deck = api.compile(api.parseDocument(src, 'outline.md'));
    const vendor = name => Object.keys(require.cache).some(f => f.endsWith(require('node:path').join('vendor',name+'.cjs')));
    assert.equal(vendor('office'),false);
    api.exportDeck(deck).then(bytes => {
      assert.ok(bytes.length > 5000);
      assert.equal(vendor('office'),true);
      assert.equal(vendor('tex'),false);
      assert.equal(vendor('images'),false);
      assert.ok(!Object.keys(require.cache).some(f => f.endsWith('photo.cjs')));
    });
  `], { cwd: __dirname });
});

test('A failed font lookup can recover after the file becomes readable', t => {
  const fs = require('node:fs');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ppt-font-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'custom.ttf');
  const vendor = require('../vendor/fonts.cjs');
  const loader = vendor.fontkit;
  t.after(() => { vendor.fontkit = loader; });
  vendor.fontkit = () => ({openSync(f) {
    const name = fs.readFileSync(f,'utf8');
    if (!name) throw Error('empty font');
    return { familyName: 'Test', postscriptName: name, subfamilyName: 'Regular' };
  }});
  const read = () => require('./platform.cjs').systemFonts([file]).resolve('Test',false).postscriptName;
  fs.writeFileSync(file,'');
  assert.throws(read,/Cannot read font/);
  fs.writeFileSync(file,'Test1');
  assert.equal(read(),'Test1');
  fs.writeFileSync(file,'Test22');
  assert.equal(read(),'Test22');
});
