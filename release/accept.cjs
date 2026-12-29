#!/usr/bin/env node
'use strict';
// This probe also runs from a freshly unpacked release, before a source npm ci.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { root, pkg, sha } = require('./files.cjs');
const { join } = path;
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const env = { ...process.env, NODE_PATH: '', RESEARCH_PPT_ENGINE: '', PYTHONDONTWRITEBYTECODE: '1' };
const report = {
  ok: false, step: 'verify', version: pkg.version, node: process.version, arch: process.arch,
  startedAt: new Date().toISOString(),
  platform: process.platform, system: os.type(), kernel: os.release().match(/^[\d.]+/)?.[0], hosts: {}
};
const labels = ['2', '4', '6'], values = [3, 6, 9];
const plan = {version: 2, language: 'en', slides: [
  { type: 'cover', title: 'Linear scaling', notes: 'We will multiply three inputs by one and a half.' },
  { type: 'equation', title: 'The rule', eqNumber: '1', latex: 'y=\\frac{3x}{2}', mathMode: 'native',
    notes: 'Multiply by three before dividing by two.' },
  { type: 'table', title: 'Three examples', rows: [['Input', 'Output'], ...labels.map((v,i) => [v, String(values[i])])],
    notes: 'At input four the output is six.' },
  { type: 'chart', title: 'Equal steps', chart: { kind: 'column', labels, series: [{ name: 'Output', values }] },
    notes: 'Each two unit increase adds three to the output.' }
].map(s => ({...s, sources:['Arithmetic example using y = 3x / 2']}))};

async function inspect(Zip, file) {
  const unzip = data => Zip.loadAsync(data, { checkCRC32: true });
  const zip = await unzip(fs.readFileSync(file+'.pptx'));
  const project = await unzip(fs.readFileSync(file+'.zip'));
  const saved = JSON.parse(await project.file('presentation.json').async('string'));
  const meta = read(file+'.json');
  assert.equal(meta.engine, pkg.version);
  assert.equal(meta.slideCount, 4);
  assert.equal(saved.version, plan.version);
  assert.equal(saved.slides.length, 4);
  assert.equal(zip.file(/^ppt\/slides\/slide\d+\.xml$/).length, 4);
  const xml = name => zip.file(name+'.xml').async('string');
  const slides = [];
  for(const [i,s] of plan.slides.entries()) {
    const slide = await xml('ppt/slides/slide'+(i+1));
    assert.ok(slide.includes('<a:t>'+s.title+'</a:t>'), 'Missing editable title '+(i+1));
    assert.ok((await xml('ppt/notesSlides/notesSlide'+(i+1))).includes(s.notes), 'Incorrect speaker notes');
    for (const key of ['type','title','notes','latex','chart','rows']) assert.deepEqual(saved.slides[i][key], s[key]);
    slides.push(slide);
  }
  assert.match(slides[1], /<a14:m>[\s\S]*<m:f>[\s\S]*<\/a14:m>/);
  assert.match(slides[1], /<mc:Fallback><p:pic>/);
  const table = slides[2].match(/<a:tbl>[\s\S]*?<\/a:tbl>/)?.[0];
  assert.ok(table, 'Missing native table');
  const cells = [...table.matchAll(/<a:t>(.*?)<\/a:t>/g)].map(m=>m[1]);
  assert.deepEqual(cells, plan.slides[2].rows.flat());
  assert.match(slides[3], /<c:chart\b/);
  const chart = await xml('ppt/charts/chart1');
  assert.match(chart, /<c:externalData\b/);
  const books = zip.file(/^ppt\/embeddings\/.*\.xlsx$/);
  assert.equal(books.length, 1);
  const book = await unzip(await books[0].async('nodebuffer'));
  const sheet = await book.file('xl/worksheets/sheet1.xml').async('string');
  const nums = chart.match(/<c:val>[\s\S]*?<\/c:val>/)?.[0];
  assert.ok(nums, 'Missing chart data');
  const data = [...nums.matchAll(/<c:v>(.*?)<\/c:v>/g)].map(m=>Number(m[1]));
  assert.deepEqual(data, values);
  for(const [i,v] of values.entries()) assert.ok(sheet.includes('<c r="B'+(i+2)+'"><v>'+v+'</v>'), 'Workbook data mismatch');
  const text = slides.join('');
  const objects = {
    notes: zip.file(/^ppt\/notesSlides\/notesSlide\d+\.xml$/).length,
    equations: (text.match(/<m:oMath\b/g)||[]).length,
    tables: (text.match(/<a:tbl>/g)||[]).length,
    charts: (text.match(/<c:chart\b/g)||[]).length
  };
  assert.deepEqual(objects,{notes:4,equations:1,tables:1,charts:1});
  return {slides:slides.length, ...objects, tableCells:cells.length,
    workbooks:books.length, chartValues:data.length, projectVersion:saved.version};
}

async function run(project) {
  const installer = join(root,'install.cjs');
  // Exercise the three distinct personal adapters without touching the caller's home.
  env.HOME=env.USERPROFILE=project;
  function node(...args) {
    const r = spawnSync(process.execPath,args,{cwd:project,env,encoding:'utf8',timeout:300000,windowsHide:true});
    if (r.error || r.status !== 0) throw r.error || Error((r.stderr || r.stdout || 'Exit '+r.status).slice(-1800));
    return r.stdout.trim();
  }
  assert.equal(node(installer,'--verify'),'Verified '+pkg.version);
  report.releaseSha256 = sha(fs.readFileSync(join(root,'RELEASE.json')));
  report.step = 'install';
  assert.equal(node('-p',"require('node:os').homedir()"),project);
  node(installer,'all','--user');
  const status = JSON.parse(node(installer,'all','--user','--status'));
  assert.equal(status.available,pkg.version);
  const roots={claude:'.claude',codex:'.agents',antigravity:'.gemini/config'};
  assert.deepEqual(status.adapters.map(a=>a.host), Object.keys(roots));
  const engine = join(project,'.research-ppt','versions',pkg.version,'full');
  const Zip = require(join(engine,'vendor/office.cjs')).zip();
  for (const a of status.adapters) {
    report.step = a.host+' adapter';
    assert.ok(a.enginePresent && a.edition==='full' && a.version===pkg.version);
    assert.equal(a.skill,join(project,roots[a.host],'skills/research-ppt'));
    const cli=join(a.skill,'scripts/render.cjs');
    assert.equal(a.engine,engine);
    assert.equal(node(cli,'--engine-dir'),engine);
    assert.equal(node(cli,'--version'),pkg.version);
    const studio = node(cli,'--studio-path');
    assert.equal(studio,join(engine,'studio/Research-PPT-Studio.html'));
    assert.equal(sha(fs.readFileSync(studio)),sha(fs.readFileSync(join(root,'studio/Research-PPT-Studio.html'))));
    const doctor=JSON.parse(node(cli,'--doctor'));
    assert.ok(doctor.engine===pkg.version && doctor.runtime==='full' && doctor.optional.equations);
    assert.equal(doctor.platform,process.platform);
    assert.deepEqual(doctor.missingDependencies,[]);
    if (process.platform==='win32') {
      assert.equal(node(cli.replaceAll('\\','/'),'--version'),pkg.version);
      const r = spawnSync(process.execPath,[cli,'--version'],{cwd:project,encoding:'utf8',
        env:{...env, RESEARCH_PPT_ENGINE:'C:relative'},windowsHide:true});
      assert.equal(r.status,1);
      assert.match(r.stderr,/absolute directory/);
      report.windows = {forwardSlashes:true,driveRelativeRejected:true};
    }
    report.step = a.host+' export';
    const file = join(project,a.host+' 验收 (A & B)');
    fs.writeFileSync(file+'.input.json',JSON.stringify(plan));
    node(cli,file+'.input.json',file+'.pptx','--report',file+'.json','--project',file+'.zip');
    report.step = a.host+' objects';
    report.hosts[a.host] = {version:a.version, edition:a.edition, ...await inspect(Zip,file)};
  }
  assert.deepEqual(report.hosts.claude,report.hosts.codex);
  assert.deepEqual(report.hosts.claude,report.hosts.antigravity);
  report.sharedEngine=true;
}

function outside(dir) {
  const actual = fs.realpathSync(dir);
  const rel = path.relative(fs.realpathSync(root),actual);
  if (!(path.isAbsolute(rel) || rel==='..' || rel.startsWith('..'+path.sep)))
    throw Error('Choose a temporary directory and report destination outside the release.');
  return actual;
}
async function main(output) {
  if (!output || !output.endsWith('.json')) throw Error('Usage: node release/accept.cjs OUTPUT.json');
  const target = join(outside(path.dirname(output)),path.basename(output));
  if(fs.existsSync(target))throw Error('Choose a new report filename.');
  const project = fs.mkdtempSync(join(outside(os.tmpdir()),'研究 PPT '));
  try {
    await run(project);
    report.step='cleanup';
  } finally {
    try {
      fs.rmSync(project,{recursive:true,force:true,maxRetries:3});
      if(report.step==='cleanup') {report.ok=true;report.step='complete';}
    } finally {
      // Keep machine paths, environment variables and diagnostic logs out of CI artifacts.
      fs.writeFileSync(target, JSON.stringify(report,null,2)+'\n', {flag:'wx'});
    }
  }
  console.log('Verified',pkg.version,process.platform,process.arch,process.version,'Claude, Codex and Antigravity adapters');
}
main(process.argv[2]).catch(e=>{console.error('Acceptance failed at '+report.step+': '+e.message);process.exitCode=1;});
