#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { pkg, sha, inventory, verify } = require('./release/files.cjs');
const { stageEngine, stageSkill, verifyEngine, read, write, copy } = require('./release/deploy.cjs');

const usage = [
  'node install.cjs HOST <--user|PROJECT> [--basic] [--upgrade] [--dry-run]',
  'node install.cjs HOST <--user|PROJECT> --status',
  'node install.cjs HOST <--user|PROJECT> --rollback ID [--dry-run]',
  'HOST: claude | codex | antigravity | all | both (Claude and Codex)',
  'Project installs share .agents/skills between Codex and Antigravity.',
  'node install.cjs --verify | --version'
].join('\n');
const stat = f => fs.lstatSync(f,{throwIfNoEntry:false});
const text = f => fs.readFileSync(f,'utf8');
function directory(dir,create=false) {
  const info=stat(dir);
  if (info && !info.isDirectory()) throw Error('Expected a plain directory: '+dir);
  if (!info && create) fs.mkdirSync(dir);
}
// Restore only the plain files and directories accepted by fingerprint().
// Keep recursive copy out of the Windows Node 22 rollback path.
function stageBackup(from,to) {
  const info=fs.lstatSync(from);
  if (info.isFile()) return fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL);
  if (!info.isDirectory()) throw Error('Unexpected backup entry: '+from);
  fs.mkdirSync(to);
  for(const name of fs.readdirSync(from))
    stageBackup(path.join(from,name),path.join(to,name));
}
function fingerprint(file,kind) {
  const info=stat(file);
  if (!info) return null;
  if (kind==='ppt.md') {
    if (!info.isFile() || !text(file).includes('research-ppt')) throw Error('Unrecognized command: '+file);
    return sha(fs.readFileSync(file));
  }
  const doc=path.join(file,'SKILL.md');
  if (!info.isDirectory() || !stat(doc)?.isFile() || !/^name: research-ppt\r?$/m.test(text(doc)))
    throw Error('Unrecognized skill: '+file);
  return sha(JSON.stringify(inventory(file,'',true)));
}
function current(file) {
  const manifest=path.join(file,'installation.json');
  if (stat(manifest)?.isFile()) {
    const m=read(manifest);
    if (m.name!=='research-ppt' || !/^\d+\.\d+\.\d+$/.test(m.version) || !['basic','full'].includes(m.edition))
      throw Error('Invalid installation metadata at '+file);
    return m;
  }
  const cli=path.join(file,'scripts/render.cjs');
  const version=stat(cli)?.isFile() && text(cli).match(/const version = '(\d+\.\d+\.\d+)'/)?.[1];
  return { version:version||'unknown',edition:'legacy' };
}
function transaction(selection,project,opts) {
  const user=project==='--user';
  const base=fs.realpathSync(user?os.homedir():project);
  const store=path.join(base,'.research-ppt');
  const history=path.join(store,'backups');
  const hosts=selection==='all'?['claude','codex','antigravity']:selection==='both'?['claude','codex']:[selection];
  const dirs=[store,history], targets=[], skills=new Map();
  for(const host of hosts) {
    const gemini=user && host==='antigravity';
    if (gemini) dirs.push(path.join(base,'.gemini'));
    const home=path.join(base,gemini?'.gemini/config':host==='claude'?'.claude':'.agents');
    const skill=path.join(home,'skills','research-ppt');
    skills.set(host,skill);
    // Two tools can discover the same project skill. Stage and back it up only once.
    if (targets.some(([,dest])=>dest===skill)) continue;
    dirs.push(home,path.join(home,'skills'));
    targets.push([host,skill]);
    if(host==='claude') {
      dirs.push(path.join(home,'commands'));
      targets.push(['ppt.md',path.join(home,'commands','ppt.md')]);
    }
  }
  const edition=opts.basic?'basic':'full';
  const versions=path.join(store,'versions'), versionDir=path.join(versions,pkg.version);
  const engine=path.join(versionDir,edition);
  dirs.push(versions,versionDir);
  dirs.forEach(d=>directory(d));
  directory(engine);
  const before=targets.map(([kind,file])=>fingerprint(file,kind));
  const status=Array.from(skills,([host,file])=>{
    const m=stat(file)?current(file):null;
    const local=m && (m.edition==='legacy'?path.join(path.dirname(path.dirname(file)),'research-ppt',m.version)
                         :path.join(versions,m.version,m.edition));
    return {host,skill:file,version:m?.version||null,edition:m?.edition||null,engine:local,
      enginePresent:!!local && stat(path.join(local,'scripts/render.cjs'))?.isFile()===true};
  });
  if(opts.status) return console.log(JSON.stringify({available:pkg.version,adapters:status,
    override:process.env.RESEARCH_PPT_ENGINE||null},null,2));
  let saved,prior;
  if(opts.rollback) {
    prior=path.join(history,opts.rollback);
    directory(prior);
    const journal=path.join(prior,'transaction.json');
    if (!stat(journal)?.isFile()) throw Error('Unknown backup ID.');
    saved=read(journal);
    if(saved.selection!==selection || saved.version!==pkg.version || saved.user!==user)
      throw Error('Use the original host selection, scope and release.');
    for(const [i,[kind]] of targets.entries()) {
      if (before[i]!==saved.after[i] || fingerprint(path.join(prior,kind),kind)!==saved.before[i])
        throw Error('Active or backup files changed. Keep them and inspect manually.');
    }
  }
  const release=opts.rollback?null:verify();
  const reuse=!!stat(engine);
  if (!opts.rollback && reuse) verifyEngine(engine,edition,release);
  if (!opts.rollback && !opts.upgrade && !opts.dry && before.some(Boolean))
    throw Error('Existing installation. Use --upgrade after reviewing --dry-run.');
  console.log(JSON.stringify({action:opts.rollback?'restore':opts.upgrade?'upgrade':'install',hosts,
    current:status.map(s=>s.version),target:opts.rollback||engine,edition:opts.rollback?undefined:edition,dryRun:opts.dry}));
  if(opts.dry) return;
  directory(store,true);
  const lock=path.join(store,'.install-lock');
  try { fs.mkdirSync(lock); } catch { throw Error('Installation lock unavailable: '+lock); }
  let stage,clean=true;
  const undo=[];
  function move(from,to) {
    if (stat(to)) throw Error('Unexpected existing destination: '+to);
    fs.renameSync(from,to);
    undo.push(()=>fs.renameSync(to,from));
  }
  try {
    dirs.forEach(d=>directory(d,true));
    stage=fs.mkdtempSync(path.join(store,'.stage-'));
    if (!opts.rollback && !reuse) stageEngine(path.join(stage,'engine'),edition,release);
    const ready=targets.map(([kind],i)=>{
      const to=path.join(stage,kind);
      if(opts.rollback) {
        const from=path.join(prior,kind);
        if(stat(from)) stageBackup(from,to);
        if(fingerprint(to,kind)!==saved.before[i]) throw Error('Backup changed during restore.');
        return saved.before[i];
      } else if(kind==='ppt.md') copy('adapter/commands/ppt.md',to);
      else stageSkill(to,edition,release,kind==='codex' || (kind==='antigravity' && !user));
      return fingerprint(to,kind);
    });
    if(!opts.rollback && reuse && ready.every((v,i)=>v===before[i])) {
      console.log('Already installed. No change.'); return;
    }
    const backup=fs.mkdtempSync(path.join(history,Date.now()+'-'));
    const id=path.basename(backup);
    const state={selection,user,version:pkg.version,before,after:ready};
    write(path.join(backup,'transaction.json'),state);
    if (!opts.rollback && !reuse) move(path.join(stage,'engine'),engine);
    for(const [i,[kind,file]] of targets.entries()) {
      if(fingerprint(file,kind)!==before[i]) throw Error('Installation changed during staging.');
      if(before[i]) move(file,path.join(backup,kind));
      if(ready[i]) move(path.join(stage,kind),file);
    }
    for(const [i,[kind,file]] of targets.entries()) {
      if (fingerprint(file,kind)!==ready[i]) throw Error('Verification failed: '+file);
      if (kind==='ppt.md' || !ready[i] || opts.rollback) continue;
      const cli=path.join(file,'scripts/render.cjs');
      const probe = arg=>execFileSync(process.execPath,[cli,arg],{encoding:'utf8',env:{...process.env,RESEARCH_PPT_ENGINE:''}}).trim();
      if (probe('--engine-dir')!==engine || probe('--version')!==pkg.version) throw Error('Wrong engine: '+kind);
      if (!opts.basic && probe('--studio-path')!==path.join(engine,'studio','Research-PPT-Studio.html'))
        throw Error('Missing Studio.');
    }
    console.log('Backup ID:',id);
    if(process.env.RESEARCH_PPT_ENGINE) console.warn('RESEARCH_PPT_ENGINE overrides the installed renderer.');
    const commands={claude:'/ppt',codex:'$research-ppt',antigravity:'/research-ppt'};
    console.log(opts.rollback?'Restored.':'Ready: '+hosts.map(h=>commands[h]).join(' · '));
  } catch(error) {
    for(const restore of undo.reverse()) try { restore(); } catch(err) { clean=false; console.error('Recovery needed:',stage,err.message); }
    throw error;
  } finally {
    if (stage && clean) fs.rmSync(stage,{recursive:true,force:true});
    fs.rmdirSync(lock);
  }
}
function install([selection, project, ...flags]) {
  if (!selection || ['--help','-h'].includes(selection)) return console.log(usage);
  if (selection==='--version') return console.log(pkg.version);
  if (selection==='--verify') return console.log('Verified',verify().version);
  const [major,minor]=process.versions.node.split('.').map(Number);
  if (major<18 || (major===18 && minor<18)) throw Error('Requires Node.js 18.18+');
  if (!['all','both','claude','codex','antigravity'].includes(selection) || !project) throw Error(usage);
  const opts={};
  while(flags.length) {
    const f=flags.shift();
    if(f==='--rollback') {
      const id=flags.shift();
      if(!/^\d{13}-[A-Za-z0-9]{6}$/.test(id||'')) throw Error('Invalid backup ID.');
      opts.rollback=id;
    } else if(f==='--dry-run') opts.dry=true;
    else if(['--basic','--upgrade','--status'].includes(f)) opts[f.slice(2)]=true;
    else throw Error(usage);
  }
  if ((opts.status && Object.keys(opts).length>1) || (opts.rollback&&(opts.basic||opts.upgrade))) throw Error(usage);
  transaction(selection,project,opts);
}
try { install(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode=1; }
