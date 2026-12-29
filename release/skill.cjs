#!/usr/bin/env node
'use strict';
const {verify,root,sha}=require('./files.cjs');
const fs=require('node:fs'),path=require('node:path');
const Zip=require('../engine/node_modules/jszip');
async function build(out) {
  const {version,files}=verify();
  const prefix='adapter/skills/research-ppt/';
  const zip=new Zip();
  const put=(f,data)=>zip.file('research-ppt/'+f,data,{date:new Date(Date.UTC(2000,0,1)),createFolders:false});
  for (const [f,hash] of Object.entries(files)) {
    if(!f.startsWith(prefix))continue;
    const data=fs.readFileSync(path.join(root,f));
    if(sha(data)!==hash)throw Error('Changed skill file: '+f);
    put(f.slice(prefix.length),data);
  }
  put('LICENSE',fs.readFileSync(path.join(root,'LICENSE')));
  const filename='research-ppt-local-'+version+'.tgz';
  const engine=fs.readFileSync(path.join(out,filename));
  const pin=require('../adapter/skills/research-ppt/scripts/package-pin.json');
  if(pin.version!==version||pin.sha256!==sha(require('node:zlib').gunzipSync(engine))) throw Error('Archive mismatch');
  for (const kind of ['Skill','Offline']) {
    if(kind==='Offline')put('assets/'+filename,engine);
    const data=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
    const name='Research-PPT-'+kind+'-'+version+'.zip';
    fs.writeFileSync(path.join(out,name),data,{flag:'wx'});
    console.log(sha(data),name);
  }
}
build(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1;});
