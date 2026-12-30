'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),{join}=require('node:path'),{spawnSync}=require('node:child_process');
const {root,pkg,verify,sha}=require('./files.cjs');
const {copy}=require('./deploy.cjs');
const {pack}=require('./pack-cli.cjs');
test('Portable skill works at arbitrary depth with only the pinned package',t=>{
  const base=fs.realpathSync(fs.mkdtempSync(join(require('node:os').tmpdir(),'研究 test ')));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const dest=join(base,'unknown','cache','research-ppt');
  // Reproduce the lightweight ZIP by copying only catalogued Skill files.
  const prefix='adapter/skills/research-ppt/';
  for (const [name,digest] of Object.entries(verify().files)) {
    if(!name.startsWith(prefix))continue;
    const target=join(dest,name.slice(prefix.length));
    copy(name,target);
    assert.equal(sha(fs.readFileSync(target)),digest,name);
  }
  const cli=join(dest,'scripts/render.cjs');
  const run=(ok,...args)=>{
    const p=spawnSync(process.execPath,[cli,...args],{cwd:base,encoding:'utf8',timeout:35000,
      env:{...process.env,HOME:base,USERPROFILE:base,RESEARCH_PPT_ENGINE:'',RESEARCH_PPT_PACKAGE:'',
           NODE_PATH:'',npm_config_cache:join(base,'empty'),npm_config_offline:'true'}});
    assert.ifError(p.error);
    assert.equal(p.status,ok?0:1,p.stdout+p.stderr);
    if(args[0]==='--probe')assert.ok(p.stdout.trim(),p.stderr||'Probe returned no JSON');
    return (ok||args[0]==='--probe'?p.stdout:p.stderr).trim();
  };
  assert.equal(JSON.parse(run(false,'--probe')).ready,false);
  assert.match(run(false,'--setup','--offline'),/Missing local/);
  assert.match(run(false,'--setup',join(base,'absent.tgz')),/Missing local/);
  assert.match(run(false,'--setup','https://invalid.test/engine'),/ABSOLUTE/);
  const archive=pack(base);
  const fake=join(base,'altered.tgz');
  fs.writeFileSync(fake,require('node:zlib').gzipSync('changed'));
  assert.match(run(false,'--setup',fake),/integrity/);
  assert.ok(!fs.existsSync(join(base,'.research-ppt')));
  const assets=join(dest,'assets');
  fs.mkdirSync(assets);
  fs.copyFileSync(archive,join(assets,require('node:path').basename(archive)));
  const info=JSON.parse(run(true,'--setup'));
  assert.ok(info.ready&&info.packageAvailable);
  assert.deepEqual(JSON.parse(run(true,'--setup',archive)),info);
  assert.equal(run(true,'--version'),pkg.version);
  assert.equal(run(true,'--engine-dir'),info.engine);
  const ppt=join(base,'结果.pptx');
  run(true,join(info.engine,'references/outline.md'),ppt,'--slides','5');
  assert.ok(fs.statSync(ppt).size>1000);
});

test('Only explicit setup retrieves a pinned GitHub release and checks it before installation',async t=>{
  const base=fs.realpathSync(fs.mkdtempSync(join(require('node:os').tmpdir(),'ppt-setup-')));
  const env={...process.env}, https=require('node:https'), saved=https.get;
  const {Readable}=require('node:stream'),{EventEmitter}=require('node:events');
  const reply=(statusCode,headers={},chunks=[])=>Object.assign(Readable.from(chunks),{statusCode,headers});
  const fail=code=>Object.assign(Error('sensitive transport text'),{code});
  t.after(()=>{
    https.get=saved;
    for(const key of ['RESEARCH_PPT_PACKAGE','npm_config_cache','npm_config_offline'])
      if(env[key]===undefined)delete process.env[key];else process.env[key]=env[key];
    fs.rmSync(base,{recursive:true,force:true});
  });
  delete process.env.RESEARCH_PPT_PACKAGE;
  process.env.npm_config_cache=join(base,'empty');
  process.env.npm_config_offline='true';
  const setup=require('../adapter/skills/research-ppt/scripts/setup.cjs');
  const version=pkg.version, archive=join(base,'not-bundled.tgz'), portable=join(base,'portable');
  const pkgdir=(dir,mode)=>join(dir,mode,'node_modules','research-ppt-local');
  const run=(...args)=>setup(args,{version,archive,portable,pkgdir});
  const expected='https://github.com/shaoXiang0325/research-ppt/releases/download/v'+version+'/research-ppt-local-'+version+'.tgz';
  const calls=[];
  let respond;
  https.get=(url,options,callback)=>{
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.autoSelectFamily,true);
    assert.ok(options.autoSelectFamilyAttemptTimeout>0);
    assert.equal(options.auth,undefined);
    assert.equal(options.headers,undefined);
    calls.push(url.href);
    const emitter=new EventEmitter();
    const response=respond(url,calls.length);
    queueMicrotask(()=>response instanceof Error?emitter.emit('error',response):callback(response));
    return emitter;
  };
  await assert.rejects(run('--offline'),/Missing local/);
  await assert.rejects(run(archive),/Missing local/);
  assert.deepEqual(calls,[]);
  for(const location of ['https://example.org/asset','http://github.com/asset','https://x:y@github.com/a',
                         'https://github.com:8080/a','https://[invalid']) {
    respond=()=>reply(302,{location});
    await assert.rejects(run(),/Unexpected release redirect/);
    assert.deepEqual(calls.splice(0),[expected]);
  }
  respond=()=>reply(302,{location:expected});
  await assert.rejects(run(),/Too many release redirects/);
  assert.equal(calls.splice(0).length,5);
  for(const status of [401,403,404,429,503]) {
    respond=()=>reply(status,{'retry-after':'120'});
    await assert.rejects(run(),new RegExp('HTTP '+status));
    assert.deepEqual(calls.splice(0),[expected]);
  }
  respond=()=>fail('CERT_HAS_EXPIRED');
  await assert.rejects(run(),/CERT_HAS_EXPIRED/);
  assert.deepEqual(calls.splice(0),[expected]);
  respond=()=>reply(200,{},[require('node:zlib').gzipSync('different package')]);
  await assert.rejects(run(),/integrity/);
  assert.deepEqual(calls.splice(0),[expected]);
  respond=()=>reply(200,{},[Buffer.alloc(16*1024*1024),Buffer.alloc(1)]);
  await assert.rejects(run(),/too large/);
  assert.deepEqual(calls.splice(0),[expected]);
  const target='https://release-assets.githubusercontent.com/asset?secret=do-not-log';
  const redirect=()=>reply(302,{location:target});
  respond=u=>u.href===expected?redirect():fail('ETIMEDOUT');
  await assert.rejects(run(),err=>{
    assert.match(err.message,/release-assets.*ETIMEDOUT.*3\/3/);
    assert.doesNotMatch(err.message,/secret|sensitive/);
    return true;
  });
  assert.deepEqual(calls.splice(0),[expected,target,target,target]);
  assert.ok(!fs.existsSync(portable));
  const bytes=fs.readFileSync(pack(base));
  async function* interrupted(){yield Buffer.from('discard me');throw fail('ECONNRESET');}
  respond=(u,n)=>{
    if(n===1)return reply(503);
    if(n===2)return redirect();
    if(n===3)return fail('ETIMEDOUT');
    if(n===4)return reply(200,{},interrupted());
    return reply(200,{},[bytes]);
  };
  await run();
  assert.deepEqual(calls.splice(0),[expected,expected,target,target,target]);
  assert.ok(fs.existsSync(join(pkgdir(portable,'basic'),'scripts','render.cjs')));
  respond=()=>{throw Error('unnecessary network access');};
  await run();
  await run('--offline');
  assert.deepEqual(calls,[]);
});
