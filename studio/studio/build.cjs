'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const fromEngine = require('./engine.cjs');
const demo = path.join(root, 'examples', 'night-lights');
const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');
const example = fromEngine('./references/example.json');
const samples = {
  scholar: { plan: example },
  notices:
    read('../THIRD-PARTY-NOTICES.txt') +
    fs.readFileSync(fromEngine.resolve('./references/math-notices.txt'), 'utf8'),
};
if (fs.existsSync(path.join(demo, 'presentation.json'))) {
  const plan = require(path.join(demo, 'presentation.json'));
  const images = {};
  for (const s of plan.slides)
    for (const f of s.image ? [s] : s.figures || []) {
      const mime = f.image.endsWith('png') ? 'png' : 'jpeg';
      images[f.image] =
        'data:image/' + mime + ';base64,' + fs.readFileSync(path.join(demo, f.image)).toString('base64');
    }
  samples.night = { plan, images };
}
const options = {
  bundle: true,
  minify: true,
  write: false,
  target: ['chrome100', 'safari15.4', 'firefox100'],
  platform: 'browser',
  format: 'iife',
  legalComments: 'inline',
  define: { 'process.env.NODE_ENV': '"production"' },
  charset: 'utf8',
};
const script = (build) => build.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const build = esbuild.buildSync({
  ...options,
  entryPoints: [path.join(__dirname, 'app.js')],
  alias: {
    '@napi-rs/canvas': path.join(__dirname, 'browser.cjs'),
    'claude-scholar-research-ppt/browser': fromEngine.resolve('claude-scholar-research-ppt/browser'),
  },
  external: ['mathjax-full/*', 'pptxgenjs', 'jszip'],
  metafile: true,
  banner: { js: '(function(){\n' + read('loader.js') },
  footer: { js: '})();' },
});
// Derive the TeX entry points from the engine's actual imports. Each group
// shares one module graph (notably the same JSZip inside and outside PptxGenJS).
const imports = Object.values(build.metafile.outputs)[0].imports;
const pending = new Set(imports.map((item) => item.path));
function chunk(ids) {
  if (!ids.length || !ids.every((id) => /^[\w./-]+$/.test(id) && pending.delete(id)))
    throw Error('Unexpected Studio modules: ' + ids);
  const exports = ids.map((id) => `"${id}":require("${id}")`);
  const output = esbuild.buildSync({
    ...options,
    alias: { jszip: fromEngine.resolve('jszip/dist/jszip.min.js') },
    stdin: {
      resolveDir: path.dirname(fromEngine.resolve('./package.json')),
      contents: `document.currentScript.exports={${exports.join(',')}}`,
    },
  });
  return `<script type="application/x-studio" data-modules="${ids.join(' ')}">${script(output)}</script>`;
}
const chunks = [
  chunk([...pending].filter((id) => id.startsWith('mathjax-full/'))),
  chunk(['jszip', 'pptxgenjs']),
];
if (pending.size) throw Error('Unbundled Studio modules: ' + [...pending]);
const payload = JSON.stringify(samples).replace(/</g, '\\u003c');
const html = read('index.html')
  .replaceAll('/*VERSION*/', require('../package.json').version)
  .replace('/*CSS*/', () => read('style.css'))
  .replace('/*EXAMPLES*/', () => payload)
  .replace('<!-- CHUNKS -->', () => chunks.join('\n'))
  .replace('/*SCRIPT*/', () => script(build));
const dst = path.resolve(process.argv[2] || path.join(root, 'Research-PPT-Studio.html'));
fs.writeFileSync(dst, html);
console.log(path.basename(dst), Math.round(Buffer.byteLength(html) / 1024) + ' KiB');
