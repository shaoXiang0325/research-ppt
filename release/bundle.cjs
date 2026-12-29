#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { root, verify, sha } = require('./files.cjs');
const JSZip = require('../engine/node_modules/jszip');

async function bundle(output) {
  if (!output) throw Error('Usage: node release/bundle.cjs OUT_DIR');
  const out = path.resolve(output);
  if (fs.existsSync(path.join(root,'studio/examples/night-lights')))
    throw Error('Build a clean Studio without the local teaching materials.');
  const { version, files } = verify();
  const name = 'Research-PPT-' + version;
  const archive = new JSZip();
  for (const file of [...Object.keys(files),'RELEASE.json'].sort()) {
    const data = fs.readFileSync(path.join(root,file));
    if (file!=='RELEASE.json' && sha(data)!==files[file]) throw Error('Changed during packaging: '+file);
    archive.file(name+'/'+file,data,{
      date:new Date(Date.UTC(2000,0,1)),createFolders:false,
      unixPermissions: file.endsWith('scripts/render.cjs') ? 0o100755 : 0o100644
    });
  }
  const bytes = await archive.generateAsync({type:'nodebuffer',platform:'UNIX',compression:'DEFLATE',compressionOptions:{level:9}});
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,name+'.zip'),bytes,{flag:'wx'});
  console.log(sha(bytes), name+'.zip');
}
bundle(process.argv[2]).catch(e=>{ console.error(e.message); process.exitCode=1; });
