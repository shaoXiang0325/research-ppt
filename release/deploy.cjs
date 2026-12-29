'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { root, pkg, sha, inventory } = require('./files.cjs');
const write = (file,json) => fs.writeFileSync(file,JSON.stringify(json,null,2)+'\n');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const copy = (from,to) => {
  fs.mkdirSync(path.dirname(to),{recursive:true});
  fs.copyFileSync(path.join(root,from), to);
};
function npm(cwd) {
  const args = ['ci','--include=optional','--ignore-scripts','--no-fund','--no-audit'];
  const opt = { cwd, stdio:'inherit', shell:false };
  if (process.platform!=='win32') return execFileSync('npm',args,opt);
  const paths = [path.dirname(process.execPath),...(process.env.PATH||'').split(path.delimiter)];
  const cli = paths.filter(path.isAbsolute).map(dir=>path.join(dir,'node_modules/npm/bin/npm-cli.js')).find(f=>fs.existsSync(f));
  if (!cli) throw Error('Install npm with Node.js or use --basic.');
  execFileSync(process.execPath,[cli,...args],opt);
}
function stageEngine(dir,edition,release) {
  const basic = edition === 'basic';
  for (const key of Object.keys(release.files)) {
    if (!key.startsWith('engine/') || key.startsWith('engine/vendor/') || /^engine\/package(-lock)?\.json$/.test(key)) continue;
    copy(key,path.join(dir,key.slice(7)));
  }
  for (const family of basic?['images','office','fonts']:['images','office','fonts','tex'])
    copy('runtime/'+family+'.cjs',path.join(dir,'vendor',family+'.cjs'));
  copy('runtime/THIRD-PARTY-NOTICES.txt',path.join(dir,'THIRD-PARTY-NOTICES.txt'));
  const runtime = read(path.join(root,'runtime/package.json'));
  if(basic) {
    runtime.runtime='basic';
    runtime.optionalDependencies={};
    runtime.scripts.test='node --test scripts/boundary.test.cjs';
  } else {
    copy('runtime/package-lock.json',path.join(dir,'package-lock.json'));
    copy('studio/Research-PPT-Studio.html',path.join(dir,'studio/Research-PPT-Studio.html'));
  }
  write(path.join(dir,'package.json'),runtime);
  if (!basic) npm(dir);
  const run = args => execFileSync(process.execPath,args,{cwd:dir,stdio:'inherit'});
  const tests = basic ? ['scripts/boundary.test.cjs'] : ['scripts/tests.cjs', ...fs.readdirSync(path.join(dir,'scripts'))
    .filter(n=>n.endsWith('.test.cjs')).map(n=>'scripts/'+n)];
  run(['--test',...tests]);
  run(['scripts/render.cjs','references/outline.md',path.join(path.dirname(dir),'verify.pptx'),'--slides','5']);
  const files = inventory(dir,'',true);
  write(path.join(dir,'.receipt.json'),{version:pkg.version,edition,build:buildId(release,edition),digest:sha(JSON.stringify(files))});
}
function buildId(release,edition) {
  return sha(JSON.stringify(Object.entries(release.files).filter(([k])=>/^(engine|runtime)\//.test(k) ||
    (edition==='full' && k==='studio/Research-PPT-Studio.html'))));
}
function verifyEngine(dir,edition,release) {
  const receipt=read(path.join(dir,'.receipt.json'));
  if(receipt.version!==pkg.version || receipt.edition!==edition || receipt.build!==buildId(release,edition))
    throw Error('This version directory has a different build. Preserve it and install a distinct release.');
  const files=inventory(dir,'',true);
  delete files['.receipt.json'];
  if (receipt.digest!==sha(JSON.stringify(files))) throw Error('Installed engine has changed. Preserve it before reinstalling.');
}
function stageSkill(dir,edition,release,codex) {
  const prefix='adapter/skills/research-ppt/';
  for(const key of Object.keys(release.files))
    if(key.startsWith(prefix)) copy(key,path.join(dir,key.slice(prefix.length)));
  if(codex) copy('adapter/agents/openai.yaml',path.join(dir,'agents/openai.yaml'));
  fs.writeFileSync(path.join(dir,'edition'),edition+'\n');
  write(path.join(dir,'installation.json'), {name:'research-ppt',version:pkg.version,edition});
}
module.exports={stageEngine,stageSkill,verifyEngine,write,read,copy};
