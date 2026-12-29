'use strict';
// Optional second pass through an independent office renderer. Convert a local
// generated file only. An isolated profile also allows a running GUI instance.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const tools = require('./local-tools.cjs');
const { locate } = require('./platform.cjs');
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
function binary(app) {
  const tool = tools.locate(app);
  return tool.reason ? null : tool.path;
}
function exec(bin, args, env) {
  const result = spawnSync(bin, args, {
    env,
    encoding: 'utf8',
    maxBuffer: 2e6,
    timeout: 240000,
    windowsHide: true,
  });
  if (result.error || result.status !== 0)
    throw Error(
      path.basename(bin) +
        ' failed. ' +
        (result.error?.message || result.stderr || result.stdout).slice(0, 450)
    );
}
function makePreview(file, directory, deck) {
  const office = tools.locate('soffice'),
    poppler = tools.locate('pdftoppm');
  if (office.reason)
    throw Error(
      office.reason + ' Install LibreOffice to use --preview, or omit --preview and use PowerPoint to check the file.'
    );
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'scholar-proof-'));
  const dir = path.resolve(directory);
  try {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.mkdirSync(dir);
    const env = { ...process.env };
    if (process.platform === 'darwin' && !env.FONTCONFIG_FILE) {
      const dirs = ['/System/Library/Fonts', '/Library/Fonts', path.join(os.homedir(), 'Library/Fonts')];
      for (const f of [deck.font, deck.heading]) {
        const found = locate(f, false);
        if (found) dirs.push(path.dirname(found));
      }
      const config =
        '<fontconfig>' +
        [...new Set(dirs)].map((d) => '<dir>' + esc(d) + '</dir>').join('') +
        '<cachedir>' +
        esc(temp) +
        '</cachedir></fontconfig>';
      env.FONTCONFIG_FILE = path.join(temp, 'fonts.conf');
      fs.writeFileSync(env.FONTCONFIG_FILE, config);
    }
    const local = path.join(temp, 'proof.pptx');
    fs.copyFileSync(file, local);
    exec(
      office.path,
      [
        '-env:UserInstallation=' + pathToFileURL(path.join(temp, 'profile')).href,
        '--headless',
        '--convert-to',
        'pdf',
        '--outdir',
        temp,
        local,
      ],
      env
    );
    const pdf = path.join(dir, 'proof.pdf');
    fs.copyFileSync(path.join(temp, 'proof.pdf'), pdf, fs.constants.COPYFILE_EXCL);
    const pages = deck.pages.length;
    const result = { renderer: 'LibreOffice', pdf: 'proof.pdf', expected: pages };
    if (poppler.reason) {
      result.note = poppler.reason + ' Install Poppler for the gallery. Check the PDF manually.';
      return result;
    }
    exec(poppler.path, ['-r', '96', '-png', pdf, path.join(dir, 'slide')], env);
    const images = fs
      .readdirSync(dir)
      .filter((name) => /^slide-\d+\.png$/.test(name))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    if (images.length !== pages)
      throw Error('Preview page count is ' + images.length + ', expected ' + pages);
    const html =
      '<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';style-src 'unsafe-inline';img-src 'self' file:\">" +
      '<title>' +
      esc(deck.title) +
      '</title><style>body{margin:3vw;background:#eff2f5;font:16px system-ui;color:#1a3442}header{display:flex;align-items:center;justify-content:space-between}h1{font-size:1.6em}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(490px,100%),1fr));gap:2.4vw}img{display:block;width:100%;box-shadow:0 4px 20px #0925450a}figure{margin:0}figcaption{margin:.7rem 0 0}a{color:#00568a}</style><header><h1>' +
      esc(deck.title) +
      '</h1><a href="proof.pdf">PDF</a></header><main>' +
      images
        .map(
          (im, i) =>
            '<figure><a href="' +
            im +
            '"><img loading="lazy" alt="' +
            esc(deck.pages[i].title) +
            '" src="' +
            im +
            '"></a><figcaption>' +
            (i + 1) +
            ' / ' +
            pages +
            '　' +
            esc(deck.pages[i].title) +
            '</figcaption></figure>'
        )
        .join('') +
      '</main></html>';
    fs.writeFileSync(path.join(dir, 'index.html'), html, { flag: 'wx' });
    return { ...result, pages: images.length, gallery: 'index.html' };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
module.exports = { makePreview, binary };
