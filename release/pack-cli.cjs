#!/usr/bin/env node
'use strict';
// Assemble only local source and verified release files. No install or publish step.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const name = 'research-ppt-local';
const load = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

function npm(cwd, args, env = process.env) {
  // Invoke npm-cli.js directly on Windows. No shell or interpolation of user paths.
  let exe = 'npm';
  if (process.platform === 'win32') {
    const dirs = [path.dirname(process.execPath), ...(env.PATH || env.Path || '').split(path.delimiter)];
    const cli = dirs.filter(path.isAbsolute).map(dir => path.join(dir, 'node_modules/npm/bin/npm-cli.js'))
      .find(file => fs.existsSync(file));
    if (!cli) throw Error('Cannot locate npm-cli.js. Install Node.js with npm on PATH.');
    exe = process.execPath;
    args = [cli, ...args];
  }
  return execFileSync(exe, [...args, '--offline', '--ignore-scripts', '--no-audit', '--no-fund'],
    { cwd, env, encoding: 'utf8', windowsHide: true });
}

function assemble(stage) {
  const source = load('engine/package.json');
  const pkg = load('runtime/package.json');
  const integrity = load('runtime/integrity.json');
  const lock = load('runtime/package-lock.json');
  const { version, description, engines, license, bin, main, exports, optionalDependencies, runtime } = pkg;
  if (!/^\d+\.\d+\.\d+$/.test(version) || runtime !== 'full' ||
      [source, integrity, lock, lock.packages['']].some(item => item.version !== version))
    throw Error('Runtime version mismatch. Rebuild the release first.');
  const native = '@napi-rs/canvas';
  const pinned = optionalDependencies[native];
  const bindings = lock.packages['node_modules/' + native];
  if (!/^\d+\.\d+\.\d+$/.test(pinned) || Object.keys(optionalDependencies).length !== 1 ||
      source.optionalDependencies[native] !== pinned ||
      lock.packages[''].optionalDependencies[native] !== pinned ||
      bindings.version !== pinned || !bindings.integrity ||
      Object.entries(bindings.optionalDependencies).some(([id, required]) => {
        const item = lock.packages['node_modules/' + id];
        return required !== pinned || item?.version !== required || !item.integrity;
      }))
    throw Error('Canvas must be pinned consistently in the source and runtime.');
  const manifest = { name, version, private: true, description, engines, license, bin,
    main, exports, optionalDependencies, runtime };
  lock.name = lock.packages[''].name = name;
  const json = (file, contents) => fs.writeFileSync(path.join(stage, file), JSON.stringify(contents, null, 2) + '\n');
  json('package.json', manifest);
  // npm pack excludes package-lock.json. A shrinkwrap travels with the tarball.
  json('npm-shrinkwrap.json', lock);

  function copy(file, dest) {
    const src = path.join(root, file), target = path.join(stage, dest);
    if (!fs.lstatSync(src).isFile()) throw Error('Expected a regular release file: ' + src);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(src, target, fs.constants.COPYFILE_EXCL);
    return target;
  }
  for (const file of ['fonts.cjs', 'images.cjs', 'office.cjs', 'tex.cjs']) {
    const dest = copy('runtime/' + file, 'vendor/' + file);
    if (createHash('sha256').update(fs.readFileSync(dest)).digest('hex') !== integrity.files[file])
      throw Error('Runtime integrity mismatch: ' + file);
  }
  copy('runtime/THIRD-PARTY-NOTICES.txt', 'THIRD-PARTY-NOTICES.txt');
  copy('release/cli.md', 'README.md');
  for (const file of ['LICENSE', 'index.cjs', 'browser.cjs', 'references/example.json',
    'references/format.md', 'references/story.md', 'references/outline.md', 'references/unet.md', 'references/math-notices.txt', 'references/local-tools.md', 'references/upgrade.md'])
    copy('engine/' + file, file);
  for (const file of fs.readdirSync(path.join(root, 'engine/scripts'))) {
    if (/^(?!tests?[-_.])[-\w]+\.(cjs|py|swift)$/.test(file) && !file.endsWith('-fixtures.cjs'))
      copy('engine/scripts/' + file, 'scripts/' + file);
  }
  fs.chmodSync(path.join(stage, 'scripts/render.cjs'), 0o755);
  return name + '-' + version + '.tgz';
}

function pack(dir) {
  const out = path.resolve(dir);
  fs.mkdirSync(out, { recursive: true });
  const stage = fs.mkdtempSync(path.join(out, '.pack-'));
  try {
    const filename = assemble(stage);
    const [result] = JSON.parse(npm(stage, ['pack', '--pack-destination=.', '--json']));
    if (result.filename !== filename) throw Error('Unexpected npm artifact: ' + result.filename);
    const target = path.join(out, filename);
    fs.copyFileSync(path.join(stage, filename), target, fs.constants.COPYFILE_EXCL);
    return target;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

if (require.main === module) {
  try {
    if (process.argv.length !== 3 || process.argv[2].startsWith('-'))
      throw Error('Usage: node release/pack-cli.cjs OUT_DIR');
    console.log(pack(process.argv[2]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { npm, pack };
