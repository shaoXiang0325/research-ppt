'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { join, basename, dirname } = require('node:path');
const fs = require('node:fs');
const { npm, pack } = require('./pack-cli.cjs');
const { version } = require('../engine/package.json');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const name = 'research-ppt-local';
const windows = process.platform === 'win32';
const env = { ...process.env, NODE_PATH: '', PYTHONDONTWRITEBYTECODE: '1' };

function install(archive, label, flags) {
  const base = join(dirname(archive), label);
  fs.mkdirSync(base);
  const prefix = join(base, '本地 CLI');
  npm(base, ['install', '-g', '--prefix', prefix, archive, ...flags], env);
  const dir = join(prefix, windows ? '' : 'lib', 'node_modules', name);
  const bin = join(prefix, windows ? 'research-ppt.cmd' : 'bin/research-ppt');
  assert.ok(fs.statSync(bin).isFile());
  // Do not start a shell to interpret .cmd files or user-provided paths.
  const run = (...args) => {
    const options = { cwd: base, env, encoding: 'utf8', timeout: 30000 };
    return windows ? execFileSync(process.execPath, [join(dir, 'scripts/render.cjs'), ...args], options)
      : execFileSync(bin, args, options);
  };
  assert.equal(run('--version').trim(), version);
  assert.match(run('--help'), /research-ppt INPUT/);
  const doctor = JSON.parse(run('--doctor'));
  assert.equal(doctor.engine, version);
  assert.deepEqual(doctor.missingDependencies, []);
  return { dir, base, run, doctor, Zip: require(join(dir, 'vendor/office.cjs')).zip() };
}

test('Private CLI release installs from a local tarball into temporary npm prefixes', async t => {
  const work = fs.mkdtempSync(join(require('node:os').tmpdir(), 'research ppt '));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const archive = pack(work);
  assert.equal(basename(archive), name + '-' + version + '.tgz');
  await t.test('Repeatable packing leaves existing files untouched', () => {
    const prior = fs.readFileSync(archive);
    assert.throws(() => pack(work), { code: 'EEXIST' });
    assert.deepEqual(fs.readFileSync(archive), prior);
    assert.deepEqual(fs.readFileSync(pack(join(work, 'second'))), prior);
  });

  await t.test('Damaged runtime files fail before npm pack', () => {
    const fixture = join(work, 'broken');
    for (const file of ['release/pack-cli.cjs', 'engine/package.json', 'runtime/package.json',
      'runtime/package-lock.json', 'runtime/integrity.json']) {
      fs.mkdirSync(join(fixture, dirname(file)), {recursive:true});
      fs.copyFileSync(join(__dirname, '..', file), join(fixture, file));
    }
    fs.writeFileSync(join(fixture, 'runtime/fonts.cjs'), 'incomplete');
    const out = join(fixture, 'output');
    assert.throws(() => require(join(fixture, 'release/pack-cli.cjs')).pack(out), /integrity mismatch/);
    assert.deepEqual(fs.readdirSync(out), []);
  });

  await t.test('Full offline install from a prepared platform cache exports editable math', async () => {
    const { dir, base, run, doctor, Zip } = install(archive, 'native', ['--include=optional']);
    const pkg = read(join(dir, 'package.json'));
    assert.equal(pkg.private, true);
    assert.equal(pkg.scripts, undefined);
    assert.equal(pkg.name, name);
    const lock = read(join(dir, 'npm-shrinkwrap.json'));
    assert.equal(lock.packages[''].name, name);
    const pinned = pkg.optionalDependencies['@napi-rs/canvas'];
    for (const os of ['darwin', 'linux', 'win32'])
      assert.ok(Object.values(lock.packages).some(p => p.os?.includes(os) && p.version === pinned && p.integrity));
    assert.deepEqual(fs.readdirSync(join(dir, 'vendor')).sort(), ['fonts.cjs', 'images.cjs', 'office.cjs', 'tex.cjs']);
    assert.ok(fs.readdirSync(join(dir,'scripts')).every(n => !/test|fixture|cache|\.pyc/.test(n)));
    for (const file of ['source_pack.py', 'figure_review.py', 'check_proof.py', 'legend_vision.swift', 'pdf_tool.py'])
      assert.ok(fs.statSync(join(dir, 'scripts', file)).isFile());
    assert.ok(doctor.optional.equations, 'Prepare the npm cache with Canvas and the host platform binary.');
    const equation = { type: 'equation', title: 'Patches', sources: ['Eq. 1'], latex: 'N=\\frac{HW}{P^2}' };
    fs.writeFileSync(join(base, 'math.json'), JSON.stringify({language:'en', slides: [equation]}));
    run('math.json', 'math.pptx');
    const zip = await Zip.loadAsync(fs.readFileSync(join(base,'math.pptx')), {checkCRC32:true});
    const slide = await zip.file('ppt/slides/slide1.xml').async('string');
    assert.match(slide, /<m:f>/);
    assert.match(slide, /<mc:Fallback><p:pic>/);
  });

  // npm target flags validate dependency selection only. The host executes the CLI.
  for (const os of ['linux','win32']) {
    await t.test('Empty cache and --omit=optional with npm target ' + os + '/x64', async () => {
      const {dir, run, base, doctor, Zip} = install(archive, os, [
        '--os='+os, '--cpu=x64', '--omit=optional', '--cache', join(work, os, 'empty-cache')
      ]);
      assert.equal(doctor.optional.equations, false);
      run(join(dir,'references/example.json'), 'talk.pptx', '--project','project.zip','--report','report.json');
      assert.equal(read(join(base,'report.json')).slideCount, 4);
      const ppt = await Zip.loadAsync(fs.readFileSync(join(base,'talk.pptx')), {checkCRC32:true});
      assert.ok(ppt.file('ppt/charts/chart1.xml'));
      const project = await Zip.loadAsync(fs.readFileSync(join(base,'project.zip')), {checkCRC32:true});
      assert.ok(project.file('presentation.json'));
    });
  }
});
