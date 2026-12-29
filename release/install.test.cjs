'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { root, pkg, inventory } = require('./files.cjs');
function temporary(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'课题 PPT ')));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  function run(ok,...args) {
    const out = spawnSync(process.execPath,args,{cwd:base,encoding:'utf8',timeout:60000,
      env:{ ...process.env, HOME:base, USERPROFILE:base, RESEARCH_PPT_ENGINE:'', npm_config_offline:'true'}});
    assert.ifError(out.error);
    const message = out.stdout + out.stderr;
    assert.equal(out.status,ok ? 0 : 1,message);
    return message.trim();
  }
  const apply = (ok,...flags)=>run(ok,path.join(root,'install.cjs'),'both',base,...flags);
  const file = name=>path.join(base,name);
  const skill = host=>file(host+'/skills/research-ppt');
  const cli = host=>path.join(skill(host),'scripts/render.cjs');
  const id = output=>output.match(/Backup ID: (\S+)/)[1];
  return { apply,file,skill,cli,run,id,base };
}
test('Dry run leaves both hosts untouched',t=>{
  const {base,apply}=temporary(t);
  assert.equal(JSON.parse(apply(true,'--basic','--dry-run')).dryRun,true);
  assert.match(apply(false,'--rollback','../other'),/Invalid backup/);
  assert.deepEqual(fs.readdirSync(base),[]);
});
test('Project mode stages one .agents skill for Codex and Antigravity, even through rollback',t=>{
  const {base,run,id,skill,file}=temporary(t);
  const install=path.join(root,'install.cjs');
  const all=(...flags)=>run(true,install,'all',base,...flags);
  const undo=id(all('--basic'));
  const {adapters}=JSON.parse(all('--status'));
  assert.deepEqual(adapters.map(a=>a.host),['claude','codex','antigravity']);
  assert.deepEqual(adapters.map(a=>a.skill),[skill('.claude'),skill('.agents'),skill('.agents')]);
  assert.ok(!fs.existsSync(file('.gemini')));
  assert.ok(fs.existsSync(path.join(skill('.agents'),'agents/openai.yaml')));
  assert.match(run(true,install,'antigravity',base,'--basic','--upgrade'),/No change/);
  const redo=id(all('--rollback',undo));
  assert.ok(!fs.existsSync(skill('.agents')));
  all('--rollback',redo);
  assert.deepEqual(JSON.parse(all('--status')).adapters,adapters);
});
test('All user adapters share the engine and can roll back one upgrade together',t=>{
  const {base,run,skill,id,file}=temporary(t);
  assert.equal(run(true,'-p',"require('node:os').homedir()"),base);
  const install=path.join(root,'install.cjs');
  const all=(...flags)=>run(true,install,'all','--user',...flags);
  run(true,install,'both','--user','--basic');
  const prior=inventory(file('.agents'));
  const undo=id(all('--basic','--upgrade'));
  const adapters=JSON.parse(all('--status')).adapters;
  assert.equal(new Set(adapters.map(a=>a.engine)).size,1);
  assert.deepEqual(adapters.map(a=>fs.existsSync(path.join(a.skill,'agents/openai.yaml'))),[false,true,false]);
  assert.ok(fs.existsSync(skill('.gemini/config')));
  all('--rollback',undo);
  assert.deepEqual(inventory(file('.agents')),prior);
  assert.ok(!fs.existsSync(skill('.gemini/config')));
});
test('Antigravity user install is independent, reversible and bound to the chosen scope',t=>{
  const {base,run,id,cli,skill}=temporary(t);
  const install=path.join(root,'install.cjs');
  assert.equal(run(true,'-p',"require('node:os').homedir()"),base);
  const agy=(...flags)=>run(true,install,'antigravity','--user',...flags);
  const undo=id(agy('--basic'));
  assert.equal(run(true,cli('.gemini/config'),'--version'),pkg.version);
  assert.ok(!fs.existsSync(skill('.agents')));
  assert.match(run(false,install,'antigravity',base,'--rollback',undo),/scope/);
  agy('--rollback',undo);
  assert.ok(!fs.existsSync(skill('.gemini/config')));
});
test('A single shared engine supports upgrade, repeat activation, rollback and redo',t=>{
  const {apply,file,cli,skill,run,id}=temporary(t);
  const command = file('.claude/commands/ppt.md');
  fs.mkdirSync(path.dirname(command),{recursive:true});
  fs.writeFileSync(command,'legacy research-ppt');
  fs.mkdirSync(path.dirname(cli('.claude')),{recursive:true});
  fs.writeFileSync(cli('.claude'),"const version = '0.8.0';");
  fs.writeFileSync(path.join(skill('.claude'),'SKILL.md'),'name: research-ppt\n');
  const legacy = inventory(file('.claude'));
  assert.match(apply(false,'--basic'),/Existing installation/);
  const undo = id(apply(true,'--upgrade','--basic'));
  const adapters = JSON.parse(apply(true,'--status')).adapters;
  assert.deepEqual(adapters.map(a=>a.enginePresent),[true,true]);
  for(const host of ['.claude','.agents']) {
    assert.equal(run(true,cli(host),'--engine-dir'),adapters[0].engine);
    assert.equal(run(true,cli(host),'--version'),pkg.version);
    assert.match(run(false,cli(host),'--studio-path'),/complete release/);
  }
  assert.match(apply(true,'--basic','--upgrade'),/No change/);
  const redo = id(apply(true,'--rollback',undo));
  assert.deepEqual(inventory(file('.claude')),legacy);
  assert.ok(!fs.existsSync(skill('.agents')));
  apply(true,'--rollback',redo);
  assert.equal(run(true,cli('.agents'),'--version'),pkg.version);
  fs.appendFileSync(command,' local edit');
  assert.match(apply(false,'--rollback',undo),/files changed/);
  assert.ok(fs.readFileSync(command,'utf8').endsWith('local edit'));
  fs.appendFileSync(path.join(adapters[0].engine,'scripts/render.cjs'),'\n');
  assert.match(apply(false,'--upgrade','--basic'),/engine has changed/);
});
test('Do not overwrite unrelated commands or follow directory links',t=>{
  const {apply,file}=temporary(t);
  fs.mkdirSync(file('.claude/commands'),{recursive:true});
  fs.writeFileSync(file('.claude/commands/ppt.md'),'other');
  assert.match(apply(false,'--upgrade','--basic'),/Unrecognized command/);
  assert.ok(!fs.existsSync(file('.research-ppt')));
  fs.symlinkSync(file('.claude'),file('.agents'),process.platform==='win32'?'junction':'dir');
  assert.match(apply(false,'--upgrade','--basic'),/plain directory/);
});
test('Damaged release files fail verification before changing a host',t=>{
  const {file,run}=temporary(t);
  const target = file('kit');
  const { files }=require('./files.cjs').verify();
  for (const name of [...Object.keys(files),'RELEASE.json']) {
    fs.mkdirSync(path.dirname(path.join(target,name)),{recursive:true});
    fs.copyFileSync(path.join(root,name),path.join(target,name));
  }
  fs.appendFileSync(path.join(target,'adapter/commands/ppt.md'),'x');
  assert.match(run(false,path.join(target,'install.cjs'),'both','.','--basic'),/integrity mismatch/);
  assert.ok(!fs.existsSync(file('.research-ppt')));
});
