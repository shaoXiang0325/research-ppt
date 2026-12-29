'use strict';
// Only optional PDF workflows load this module. Executable paths and argument
// vectors always stay separate, including Windows' py.exe -3 launcher.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const variables = {
  python: 'RESEARCH_PPT_PYTHON',
  soffice: 'RESEARCH_PPT_SOFFICE',
  pdftoppm: 'RESEARCH_PPT_PDFTOPPM',
};
const helper = path.join(__dirname, 'pdf_tool.py');
function executable(file) {
  try {
    if (!fs.statSync(file).isFile()) return 'not a regular file';
    fs.accessSync(file, fs.constants.X_OK);
    return null;
  } catch (e) {
    return e.code === 'ENOENT' ? 'file not found' : e.code === 'EACCES' ? 'permission denied' : e.code;
  }
}

function candidates(tool, { env = process.env, platform = process.platform, check = executable } = {}) {
  const win = platform === 'win32';
  const p = win ? path.win32 : path.posix;
  const variable = variables[tool];
  const absolute = file => p.isAbsolute(file) && (!win || /^(?:[a-z]:|[\\/]{2})/i.test(file));
  const describe = (file, source, reason) => ({
    path: file, args: win && tool === 'python' && /^py\.exe$/i.test(p.basename(file)) ? ['-3'] : [],
    source, ...(reason && { reason }),
  });
  const override = env[variable];
  if (override) {
    const reason = !absolute(override) ? 'expected an absolute path to an executable'
      : win && !/\.(exe|com)$/i.test(override) ? 'expected an .exe or .com file' : check(override);
    return [describe(override, variable, reason && variable + ': ' + reason + ' (' + override + ')')];
  }
  const names = tool === 'python' ? (win ? ['py','python','python3'] : ['python3','python'])
    : tool === 'soffice' ? ['soffice','libreoffice'] : [tool];
  const dirs = (env.PATH || (win && env.Path) || '').split(p.delimiter)
    .map(d => win ? d.replace(/^"(.*)"$/, '$1') : d).filter(absolute);
  const paths = new Map();
  for (const name of names)
    for (const dir of dirs) paths.set(p.join(dir, name + (win ? '.exe' : '')), 'PATH');
  if (tool === 'soffice' && win)
    for (const root of [env.ProgramFiles || 'C:\\Program Files', env['ProgramFiles(x86)']])
      if (root && absolute(root)) {
        const file = p.join(root, 'LibreOffice', 'program', 'soffice.exe');
        if (!paths.has(file)) paths.set(file, 'ProgramFiles');
      }
  if (platform === 'darwin') {
    if (tool === 'soffice') paths.set('/Applications/LibreOffice.app/Contents/MacOS/soffice', 'Applications');
    for (const dir of ['/opt/homebrew/bin', '/usr/local/bin']) {
      const file = p.join(dir, names[0]);
      if (!paths.has(file)) paths.set(file, 'macOS');
    }
  }
  const found = [];
  let blocked;
  for (const [file, source] of paths) {
    const reason = check(file);
    if (!reason) found.push(describe(file, source));
    else if (reason !== 'file not found') blocked ??= file + ': ' + reason;
  }
  if (found.length) return found;
  return [{ path: null, args: [], source: 'PATH', reason:
    (blocked || names.join(' / ') + ' not found on PATH') + '. Set ' + variable + ' to an absolute executable path.' }];
}

function locate(tool) {
  return candidates(tool)[0];
}

function failure(r) {
  return (r.error?.message || r.stderr?.trim() || r.stdout?.trim() ||
    'exit ' + (r.signal || r.status)).slice(-650);
}
function runPython(job, args, options = {}) {
  let last;
  for (const tool of candidates('python')) {
    if (tool.reason) throw Error(tool.reason);
    const result = cp.spawnSync(tool.path, [...tool.args, '-B', helper, job, ...args], {
      encoding: 'utf8', windowsHide: true, ...options,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });
    // Never replay a partially executed job. 86 is reserved for dependency
    // checks before any input is opened. 103 / 9009 are Windows launcher failures.
    if (![86,103,9009].includes(result.status) && !['ENOENT','EACCES'].includes(result.error?.code))
      return { ...result, tool };
    last = tool.path + ': ' + failure(result);
  }
  throw Error(last + '. Set ' + variables.python + ' to Python 3 with PyMuPDF.');
}

function probe(tool, args) {
  return new Promise(resolve => cp.execFile(tool.path, [...tool.args, ...args], {
    encoding: 'utf8', timeout: 8000, windowsHide: true, maxBuffer: 128 * 1024,
    cwd: __dirname, env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  }, (error, stdout, stderr) => {
    if (error) return resolve({ ...tool, reason: (stderr.trim() || error.message).slice(-450) });
    resolve({ ...tool, version: (stdout.trim() || stderr.trim()).split(/\r?\n/)[0].slice(0, 160) });
  }));
}
async function diagnose() {
  const result = { python: null, soffice: null, pdftoppm: null };
  const expected = { python: /^Python 3\..+PyMuPDF/i, soffice: /LibreOffice/i, pdftoppm: /pdftoppm/i };
  await Promise.all(Object.keys(variables).map(async name => {
    for (const tool of candidates(name)) {
      if (tool.reason) { result[name] = tool; break; }
      const args = name === 'python' ? ['-B', helper, 'probe'] : name === 'soffice' ? ['--headless','--version'] : ['-v'];
      result[name] = await probe(tool, args);
      if (!result[name].reason && !expected[name].test(result[name].version))
        result[name].reason = 'Unrecognized ' + name + ' version output. Check ' + variables[name] + '.';
      if (!result[name].reason || name !== 'python') break;
    }
  }));
  return result;
}
module.exports = { candidates, locate, runPython, failure, diagnose };
if (require.main === module) {
  try {
    const result = runPython('tests', [], { stdio: 'inherit' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
