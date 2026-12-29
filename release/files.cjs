'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const pkg = require('../engine/package.json');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const skip = new Set(['.DS_Store','.git','node_modules','__pycache__','examples','RELEASE.json']);
function inventory(dir, prefix='', deployed=false) {
  const entries = {};
  for (const name of fs.readdirSync(dir).sort()) {
    if (name === '.DS_Store' || name === '__pycache__' || /\.pyc$/i.test(name)) continue;
    if (!deployed && (skip.has(name) || /\.(pptx|tgz|zip|log)$/i.test(name))) continue;
    const file = path.join(dir,name), key = prefix + name, stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) throw Error('Link is not a release file: ' + key);
    if (stat.isDirectory()) Object.assign(entries, inventory(file,key+'/',deployed));
    else if (stat.isFile()) entries[key] = sha(fs.readFileSync(file));
    else throw Error('Unsupported item: ' + key);
  }
  return entries;
}
function catalog() {
  for (const dir of ['runtime','studio']) {
    if (require('../'+dir+'/package.json').version !== pkg.version) throw Error('Version mismatch: '+dir);
  }
  const files = inventory(root);
  const read = f=>fs.readFileSync(path.join(root,f),'utf8');
  if (!read('studio/Research-PPT-Studio.html').includes('Studio '+pkg.version) &&
      !read('studio/Research-PPT-Studio.html').includes('<small>'+pkg.version+'</small>'))
    throw Error('Rebuild Studio for '+pkg.version);
  if (!read('adapter/skills/research-ppt/scripts/render.cjs').includes("const version = '"+pkg.version+"'"))
    throw Error('Adapter version mismatch.');
  const integrity = require('../runtime/integrity.json');
  if (integrity.version !== pkg.version || Object.entries(integrity.files).some(([k,v])=>files['runtime/'+k]!==v))
    throw Error('Rebuild the release modules.');
  return {name:'research-ppt',version:pkg.version,files};
}
function verify() {
  const manifest = path.join(root,'RELEASE.json');
  if (!fs.existsSync(manifest)) throw Error('Missing RELEASE.json. For a source build run node release/files.cjs.');
  const wanted = JSON.parse(fs.readFileSync(manifest,'utf8'));
  const actual = catalog();
  if (wanted.name!==actual.name || wanted.version!==actual.version) throw Error('Incompatible release.');
  for (const key of new Set([...Object.keys(wanted.files), ...Object.keys(actual.files)]))
    if(wanted.files[key]!==actual.files[key]) throw Error('Release integrity mismatch: '+key);
  return actual;
}
if (require.main === module) {
  // Stamp a fresh Studio built against this engine, including its current metadata.
  require('node:child_process').execFileSync(process.execPath, [path.join(root,'studio/studio/build.cjs')], {
    cwd: path.join(root,'studio'), stdio:'inherit', env:{...process.env, RESEARCH_PPT_ENGINE:path.join(root,'engine')}
  });
  // Bind the standalone skill to exactly the CLI release we built, independent of gzip metadata.
  const stage=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ppt-package-'));
  try {
    const file=require('./pack-cli.cjs').pack(stage);
    const tar=require('node:zlib').gunzipSync(fs.readFileSync(file));
    fs.writeFileSync(path.join(root,'adapter/skills/research-ppt/scripts/package-pin.json'),
      JSON.stringify({version:pkg.version,sha256:sha(tar)},null,2)+'\n');
  } finally {fs.rmSync(stage,{recursive:true,force:true});}
  const data = catalog();
  fs.writeFileSync(path.join(root,'RELEASE.json'),JSON.stringify(data,null,2)+'\n');
  console.log('Research PPT',pkg.version, Object.keys(data.files).length,'release files');
}
module.exports = { root, pkg, sha, inventory, verify };
