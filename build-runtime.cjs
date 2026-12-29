#!/usr/bin/env node
'use strict';
// Release-time step. Keep each family behind the same synchronous loader used in source.
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('./studio/node_modules/esbuild');
const source = path.join(__dirname,'engine'), out = path.join(__dirname,'runtime');
const pkg = require('./engine/package.json'), lock = require('./engine/package-lock.json');
const write = (f, data) => fs.writeFileSync(path.join(out, f), typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');
fs.mkdirSync(out, { recursive: true });
const libraries = new Set();
const files = {};
for (const name of ['fonts','images','office','tex']) {
  const file = name + '.cjs';
  const meta = buildSync({
    absWorkingDir:source, entryPoints:['vendor/'+file], bundle:true,
    platform:'node', format:'cjs', target:'node18', keepNames:true,
    minify:true, legalComments:'inline', metafile:true, outfile:path.join(out,file)
  }).metafile;
  const output = Object.values(meta.outputs)[0];
  console.log(name, output.bytes, Object.keys(meta.inputs).length);
  for(const x of output.imports)
    if(!require('node:module').isBuiltin(x.path)) throw Error('Unbundled dependency: '+x.path);
  for(const key of Object.keys(meta.inputs)) {
    const item = key.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/);
    if (item) libraries.add(item[1]);
  }
  files[file] = require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(out,file))).digest('hex');
}
// The prebuilt distribution only needs the platform's native PNG renderer from npm.
// Use the exact integrity, OS and CPU fields from the original, portable npm lock.
const native = '@napi-rs/canvas';
const runtime = { ...pkg, dependencies:{}, optionalDependencies:{[native]:pkg.optionalDependencies[native]}, runtime:'full' };
const packages = { '':{...lock.packages[''], dependencies:{}, optionalDependencies:runtime.optionalDependencies} };
for (const [k, v] of Object.entries(lock.packages))
  if (k === 'node_modules/'+native || k.startsWith('node_modules/'+native+'-')) packages[k] = v;
write('package.json',runtime);
write('package-lock.json',{...lock,packages});
write('integrity.json',{version:pkg.version,files});
let notices = 'Research PPT runtime — bundled and minified JavaScript.\nFor MathJax see references/math-notices.txt.\n';
for(const id of [...libraries].sort()) {
  if (id==='mathjax-full') continue;
  const dir=path.join(source,'node_modules',id);
  const { version, license, author }=JSON.parse(fs.readFileSync(path.join(dir,'package.json')));
  const read=f=>fs.readFileSync(path.join(dir,f),'utf8');
  const docs=fs.readdirSync(dir).filter(n=>/^(license|licence|notice|copying)(\.|$)/i.test(n));
  let terms=docs.map(read).join('\n');
  if (id==='isarray' && !terms) terms=read('README.md').split('## License').pop();
  if (!terms && license==='MIT' && ['fontkit','dfa','brotli'].includes(id)) {
    const attribution = 'Copyright (c) '+author+(id==='brotli'?'\nCopyright 2013 Google Inc. All Rights Reserved.':'');
    terms=attribution+'\n\n'+fs.readFileSync(path.join(source,'LICENSE'),'utf8').split('Permission is hereby')[1].replace(/^/,'Permission is hereby');
  }
  if (id==='brotli') terms+='\n\nThe bundled Google Brotli decoder files are also covered by the Apache License 2.0.\nSee the full Apache License in references/math-notices.txt.\n'+read('dec/bit_reader.js').split('Bit reading helpers')[0].slice(3).trim();
  if(!terms) throw Error('Missing third-party terms for '+id);
  notices+='\n'+id+' '+version+' ('+license+')\n'+terms.trim()+'\n';
}
write('THIRD-PARTY-NOTICES.txt',notices.replace(/[ \t]+$/gm,''));
