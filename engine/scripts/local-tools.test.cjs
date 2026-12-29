'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { candidates, diagnose, runPython } = require('./local-tools.cjs');

function fixture(platform, env, available) {
  const check = file => available.includes(file) ? null : 'file not found';
  return kind => candidates(kind, { platform, env, check });
}
test('Windows accepts quoted PATH entries, py -3, python.exe and Program Files', () => {
  const dir = 'C:\\Tools With Spaces';
  const py = dir + '\\py.exe', exe = dir + '\\python.exe';
  const office = 'D:\\Apps\\LibreOffice\\program\\soffice.exe';
  const env = { Path: '".\\";"' + dir + '";C:\\Windows', ProgramFiles: 'D:\\Apps' };
  const get = fixture('win32', env, [py, exe, office, dir + '\\pdftoppm.exe']);
  assert.deepEqual(get('python').map(t => [t.path, t.args]), [[py,['-3']], [exe,[]]]);
  assert.equal(get('soffice')[0].path, office);
  assert.equal(get('pdftoppm')[0].path, dir + '\\pdftoppm.exe');
  assert.equal(fixture('win32', env, [exe])('python')[0].path, exe);
  env.RESEARCH_PPT_PYTHON = py;
  assert.deepEqual(get('python').map(t => t.args), [['-3']]);
  env.RESEARCH_PPT_PYTHON = '\\local\\py.exe';
  assert.match(get('python')[0].reason, /absolute/);
  env.RESEARCH_PPT_PYTHON = 'C:\\Python\\run.cmd';
  assert.match(get('python')[0].reason, /\.exe/);
});
test('Unix lookup preserves spaces, ignores implicit current directory and honors aliases', () => {
  const get = fixture('linux', { PATH: '.::bin:/my tools:/bin' },
    ['python3','bin/python3','/my tools/python','/bin/libreoffice','/bin/pdftoppm']);
  assert.equal(get('python')[0].path, '/my tools/python');
  assert.equal(get('soffice')[0].path, '/bin/libreoffice');
  assert.equal(get('pdftoppm')[0].path, '/bin/pdftoppm');
  const app = '/Applications/LibreOffice.app/Contents/MacOS/soffice';
  const mac = fixture('darwin', {}, [app, '/opt/homebrew/bin/pdftoppm']);
  assert.equal(mac('soffice')[0].path, app);
  assert.equal(mac('pdftoppm')[0].path, '/opt/homebrew/bin/pdftoppm');
});
test('Explicit overrides are single paths. Invalid settings do not silently choose a different tool', t => {
  for (const value of ['python3 -B', './script', '/missing/python']) {
    const get = fixture('linux', { PATH:'/bin', RESEARCH_PPT_PYTHON: value }, ['/bin/python3']);
    assert.equal(get('python').length, 1);
    assert.match(get('python')[0].reason, /RESEARCH_PPT_PYTHON.*(absolute|not found)/);
  }
  // Pass Windows' extension check so every platform tests the directory rejection.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ppt-path-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, 'python.exe');
  fs.mkdirSync(directory);
  const invalid = candidates('python', { env: { RESEARCH_PPT_PYTHON: directory } });
  assert.match(invalid[0].reason, /regular file/);
});

function temporary(t, env) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'research ppt fixture '));
  const previous = { ...process.env };
  t.after(() => {
    for (const key of Object.keys(env)) {
      if (key in previous) process.env[key] = previous[key];
      else delete process.env[key];
    }
    fs.rmSync(root, { recursive: true, force: true });
  });
  for (const key of Object.keys(env)) {
    const file = path.join(root, env[key] + (process.platform === 'win32' ? '.exe' : ''));
    fs.writeFileSync(file, '', { mode: 0o755 });
    process.env[key] = file;
  }
  return root;
}
test('Doctor and real calls select identical executables and keep paths as single arguments', async t => {
  const root = temporary(t, {
    RESEARCH_PPT_PYTHON: 'py', RESEARCH_PPT_SOFFICE: 'office', RESEARCH_PPT_PDFTOPPM: 'pdftoppm',
  });
  const calls = [];
  t.mock.method(cp, 'execFile', (bin, args, options, done) => {
    assert.ok(!options.shell);
    const version = args.includes('probe') ? 'Python 3.12 / PyMuPDF 1.26'
      : args.includes('--version') ? 'LibreOffice 25' : 'pdftoppm version 25';
    done(null, version, '');
  });
  const info = await diagnose();
  for (const tool of Object.values(info)) {
    assert.equal(tool.path, process.env[tool.source]);
    assert.ok(!tool.reason);
  }
  t.mock.method(cp, 'spawnSync', (bin, args, options) => {
    assert.ok(!options.shell);
    calls.push(bin);
    if (bin === info.python.path) {
      assert.deepEqual(args.slice(0, info.python.args.length), info.python.args);
      assert.ok(args.includes('proof'));
      assert.ok(args.includes(path.join(root, 'slide & proof.pdf')));
      return { status: 1, stdout: '{"issues":[{"page":1}]}', stderr: '' };
    }
    if (bin === info.soffice.path) fs.writeFileSync(path.join(args[args.indexOf('--outdir')+1], 'proof.pdf'), '');
    if (bin === info.pdftoppm.path) fs.writeFileSync(args.at(-1) + '-1.png', '');
    return { status: 0 };
  });
  const deck = { title:'Example', font:'Arial', heading:'Arial', pages:[{ title:'First' }] };
  const file = path.join(root, 'example.pptx');
  fs.writeFileSync(file, '');
  const proof = require('./preview.cjs').makePreview(file, path.join(root, 'proof gallery'), deck);
  assert.equal(proof.pages, 1);
  assert.equal(require('./refine.cjs').audit(file, path.join(root, 'slide & proof.pdf')).issues.length, 1);
  assert.deepEqual(calls, [info.soffice.path, info.pdftoppm.path, info.python.path]);
});
test('No failed user job is retried under a different interpreter', t => {
  temporary(t, { RESEARCH_PPT_PYTHON: 'python' });
  const mock = t.mock.method(cp, 'spawnSync', () => ({ status: 2, stderr: 'bad source' }));
  assert.equal(runPython('paper', []).status, 2);
  assert.equal(mock.mock.callCount(), 1);
  mock.mock.mockImplementation(() => ({ status: 86, stderr: 'PyMuPDF unavailable' }));
  assert.throws(() => runPython('paper', []), /PyMuPDF unavailable/);
});
test('Standalone CLI help and doctor retain the package command and useful optional diagnostics', () => {
  const env = { ...process.env, RESEARCH_PPT_PYTHON:'relative', RESEARCH_PPT_SOFFICE:'relative',
    RESEARCH_PPT_PDFTOPPM:'relative' };
  const invoke = arg => cp.execFileSync(process.execPath, ['-e',
    "require('../package.json').name='research-ppt-local';require('./render.cjs').run([" + JSON.stringify(arg) + "])"],
    { cwd: __dirname, encoding: 'utf8', env });
  const text = invoke('--help');
  assert.match(text, /research-ppt INPUT/);
  assert.doesNotMatch(text, /scripts\/render/);
  const result = JSON.parse(invoke('--doctor'));
  assert.equal(result.runtime, require('../package.json').runtime || 'source');
  assert.equal(result.recheck, 'research-ppt --doctor');
  for (const name of ['pdf','LibreOffice','Poppler']) {
    assert.equal(result.optional[name], false);
    assert.match(result.fixes[name], /RESEARCH_PPT_/);
  }
});
