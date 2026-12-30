const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');
const Zip = require('../vendor/office.cjs').zip();
const { compile } = require('./layout.cjs');
const { exportDeck } = require('./render.cjs');
const example = require('../references/example.json');
const single = (slide) => ({ slides: [slide] });
const testRoot = (t) => {
  const root = fs.mkdtempSync(join(tmpdir(), 'scholar-ppt-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
};
const zipText = (z, name) => z.file(name).async('string');

test('Native chart, workbook, table, text and sources survive packaging', async () => {
  const zip = await Zip.loadAsync(await exportDeck(compile(example, __dirname)));
  const chart = await zipText(
    zip,
    Object.keys(zip.files).find((n) => n.startsWith('ppt/charts/chart') && n.endsWith('.xml'))
  );
  const xlsx = Object.keys(zip.files).find((n) => n.endsWith('.xlsx'));
  const workbook = await Zip.loadAsync(await zip.file(xlsx).async('nodebuffer'));
  const sheet = await zipText(workbook, 'xl/worksheets/sheet1.xml');
  example.slides[1].chart.series[0].values.forEach((v, i) => {
    assert.ok(sheet.includes('<c r="B' + (i + 2) + '"><v>' + v + '</v>'));
    assert.ok(chart.includes('<c:pt idx="' + i + '"><c:v>' + v + '</c:v>'));
  });
  assert.match(await zipText(zip, 'ppt/slides/slide3.xml'), /<a:tbl>/);
  assert.match(await zipText(zip, 'ppt/slides/slide4.xml'), /写进综述/);
  for (const [i, page] of example.slides.entries()) {
    const notes = await zipText(zip, 'ppt/notesSlides/notesSlide' + (i + 1) + '.xml');
    assert.ok(notes.includes(page.notes));
    for (const source of page.sources) assert.ok(notes.includes(source));
  }
  const types = await zipText(zip, '[Content_Types].xml');
  for (const part of types.matchAll(/PartName="\/([^"]+)"/g)) assert.ok(zip.file(part[1]), part[1]);
});

test('Multi-series lines preserve decimals, sign, chart format and source escaping', async () => {
  const slide = {
    type: 'chart',
    title: 'Test & control',
    sources: ['p. 4, figs. 1 & 2'],
    chart: {
      kind: 'line',
      labels: ['A', 'B'],
      format: '0.0%',
      series: [
        { name: 'Model', values: [0.15, 0.21] },
        { name: 'Baseline', values: [-0.02, 0] },
      ],
    },
  };
  const zip = await Zip.loadAsync(
    await exportDeck(compile({ language: 'en', ...single(slide) }, __dirname))
  );
  const chart = await zipText(
    zip,
    Object.keys(zip.files).find((n) => n.startsWith('ppt/charts/chart') && n.endsWith('.xml'))
  );
  assert.match(chart, /<c:lineChart>/);
  assert.ok(chart.includes('<c:v>-0.02</c:v>') && chart.includes('0.0%'));
  assert.ok((await zipText(zip, 'ppt/notesSlides/notesSlide1.xml')).includes('1 &amp; 2'));
});

test('Local figures are embedded with their original aspect ratio', async (t) => {
  const dir = testRoot(t);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  );
  fs.writeFileSync(join(dir, 'sample.png'), png);
  const fig = {
    type: 'figure',
    title: 'Test image',
    image: 'sample.png',
    alt: 'square',
    sources: ['test fixture'],
  };
  const deck = compile(single(fig), dir);
  const pic = deck.pages[0].items.find((x) => x.type === 'image');
  assert.equal(pic.w, pic.h);
  const z = await Zip.loadAsync(await exportDeck(deck));
  const media = Object.keys(z.files).find((p) => p.startsWith('ppt/media/') && p.endsWith('.png'));
  assert.deepEqual(await z.file(media).async('nodebuffer'), png);
  fs.mkdirSync(join(dir, 'child'));
  assert.throws(
    () => compile(single({ ...fig, image: '../sample.png' }), join(dir, 'child')),
    /escapes/
  );
  assert.throws(() => compile(single({ ...fig, image: 'https://example.org/p.png' }), dir), /local/);
});

test('Missing evidence and inconsistent inputs produce a slide number', () => {
  const [cover, chart, table, text] = example.slides;
  for (const bad of [
    { ...text, sources: [] },
    { ...text, paragraphs: ['过长'.repeat(5500)] },
    { ...chart, chart: { ...chart.chart, series: [{ name: 'A', values: [1] }] } },
    { ...table, rows: [['a', 'b'], [1]] },
    { ...table, rowz: [] },
  ])
    assert.throws(() => compile({ slides: [cover, bad] }, __dirname), /Slide 2:/);
});

test('Check-only and exclusive creation work with spaces and Chinese paths', (t) => {
  const dir = testRoot(t);
  const file = join(dir, '输入 1.json');
  const out = join(dir, '报告 1.pptx');
  fs.writeFileSync(file, JSON.stringify(example));
  const call = (arg) =>
    spawnSync(process.execPath, [join(__dirname, 'render.cjs'), file, arg], {
      encoding: 'utf8',
      cwd: dir,
    });
  assert.equal(call('--check').status, 0);
  assert.deepEqual(fs.readdirSync(dir), ['输入 1.json']);
  assert.equal(call(out).status, 0);
  const before = fs.readFileSync(out);
  assert.equal(call(out).status, 1);
  assert.deepEqual(fs.readFileSync(out), before);
});

test('Narrative check uses projected content, preserves adjacency and blocks drift before export', async t => {
  const root = testRoot(t), audit = join(root, 'audit.json'), plan = join(root, 'plan.json');
  const target = join(root, 'out.pptx');
  const page = {id:'gap', title:'Why use words?', cue:'missing text', bridge:'Which words survive?', duration:50};
  const input = {language:'en', slides:[{type:'text',title:page.title, paragraphs:['Locate missing text.'],
    notes:'Talk about missing text. '+page.bridge, duration:50, sources:['source']}]};
  const { inspect } = require('./audience.cjs');
  const raw = {passed:true,sha256:'b'.repeat(64),narrative:{pages:[page]}};
  fs.writeFileSync(audit,JSON.stringify(raw));
  assert.deepEqual(inspect(compile(input), audit).errors,[]);
  assert.throws(() => inspect(compile(input),audit,audit),/another PDF/);
  input.slides[0].paragraphs=['No anchor.'];
  fs.writeFileSync(plan,JSON.stringify(input));
  await assert.rejects(require('./render.cjs').run([plan,target,'--narrative',audit]),/visible explanation/);
  assert.equal(fs.existsSync(target),false);
  Object.assign(input.slides[0],{notes:'Other content',duration:70,title:'Something else'});
  assert.equal(inspect(compile(input),audit).errors.length,4);
  fs.writeFileSync(audit, JSON.stringify({...raw,passed:false}));
  assert.throws(()=>inspect(compile(input),audit),/passed/);
});

test('Projected numbers and full evidence IDs survive enrichment', t => {
  const file = join(testRoot(t), 'audit.json'), sha256 = 'a'.repeat(64);
  const title = 'Change was −2.5%', cue = 'was −2.5%', duration = 30;
  fs.writeFileSync(file, JSON.stringify({passed:true, sha256, cards:[{refs:['p1-1']}],
    narrative:{pages:[{id:'gap', title, cue, bridge:'', duration}]}}));
  const slide = {type:'cover', title, notes:'Numbers.', duration, sources:['PDF p. 1 · p1-1 · SHA256 aaaaaaaaaaaa']};
  const errors = () => require('./audience.cjs').inspect(compile(single(slide)),file).errors;
  assert.deepEqual(errors(),[]);
  slide.title='Change was 25';
  slide.sources[0]=slide.sources[0].replace('p1-1','p1-10');
  assert.equal(errors().length,3);
});

const diagrams = [
  {kind:'flow', rows:[['定位','找到目标'],['选择','比较方案'],['执行','更新位置']]},
  {kind:'parallel', rows:[['旧方法','一次行动','没有反馈'],['新方法','分步控制','实时纠偏']]},
  {kind:'example', rows:[['失败','----','无差异'],['混合','-+--','有差异']]},
];
const illustrated = diagram => ({type:'diagram', title:'为何需要反馈？', diagram, duration:30,
  summary:'每次尝试包含新的观察', notes:'看一下两种方法的区别。', sources:['Appendix']});

test('Each diagram exports native editable marks with a visible example key',async () => {
  for (const theme of ['atlas','folio','orbit']) {
    const deck=compile({theme,density:'talk',optimize:true,slides:diagrams.map(illustrated)});
    const zip=await Zip.loadAsync(await exportDeck(deck));
    for(const i of [1,2,3]){
      const xml=await zipText(zip,'ppt/slides/slide'+i+'.xml');
      assert.match(xml,/prst="rightArrow"/);
      assert.doesNotMatch(xml,/<p:pic>/);
      assert.ok(deck.pages[i-1].minBodyPt>=24);
      if(i===3){
        assert.match(xml,/教学示意/);
        assert.equal(xml.match(/prst="diamond"/g).length,8);
        assert.equal(xml.match(/prst="ellipse"/g).length,2);
      }
    }
  }
});

test('No ragged rows, unsupported marks or silent clipping',()=>{
  for(const bad of [{kind:'flow',rows:[['x','y']]},{kind:'other',rows:[]},
                    {kind:'example',rows:[['x','01','a'],['y','+-','b']]},
                    {kind:'parallel',rows:[['x','y','z'],['z','b']]}])
    assert.throws(()=>compile(single(illustrated(bad))));
  const long=structuredClone(diagrams[0]);
  long.rows[1][1]='长'.repeat(98);
  assert.throws(()=>compile(single(illustrated(long))),/Shorten/);
});

test('Post-layout review binds actual labels, first use, contributions and example outcomes',t=>{
  const file=join(testRoot(t),'audit.json');
  const slide={...illustrated(structuredClone(diagrams[2])),caption:'INDEX — 索引',summary:'LQI（局部索引）结合 VLM'};
  const page={id:'idea',title:slide.title,duration:30,bridge:'',cue:'结合 VLM',diagram:slide.diagram,caption:slide.caption};
  const narrative={visual:true,pages:[page],terms:[{name:'LQI',page:1,text:'LQI（局部索引）'}],
    contributions:[{at:'idea',name:'INDEX',meaning:'索引'}]};
  fs.writeFileSync(file,JSON.stringify({passed:true,sha256:'a'.repeat(64),narrative}));
  const check=()=>require('./audience.cjs').inspect(compile(single(slide)),file);
  assert.deepEqual(check().errors,[]);
  assert.deepEqual(check().checks,[]);
  assert.equal(check().definitions.length,1);
  slide.diagram.rows[1][1]='++--';
  slide.summary='LQI 结合 VLM';
  slide.credit=slide.caption;
  delete slide.caption;
  const errors=check().errors.join('\n');
  for(const pattern of [/diagram relations/,/first-use/,/visible contribution/])assert.match(errors,pattern);
});

test('Paper covers keep one identity line, balanced clauses and native editable text across themes', async () => {
  const title = '只在仿真中训练，推理模型能操控真实机械臂吗？';
  const paper = { name:'TraceNet', institution:'MIT', venue:'ICLR', year:2026, keyLine:'用一次操作检验迁移能力。' };
  const slide = { type:'cover', title, paper, notes:'Credit goes here', sources:['Original author list'] };
  for (const theme of ['atlas','orbit','folio']) {
    const deck = compile({ theme, language:'zh-CN', optimize:true, slides:[slide] });
    const text = role => deck.pages[0].items.find(i => i.role === role);
    assert.deepEqual(text('title').lines, ['只在仿真中训练，','推理模型能操控真实机械臂吗？']);
    assert.deepEqual(text('subtitle').lines.map(s => s.replace(/\s+/g,' ')), ['TraceNet · MIT · ICLR 2026']);
    assert.deepEqual(text('keyline').lines, [paper.keyLine]);
    assert.equal(deck.report.pages[0].cover.identityLines,1);
    assert.equal(deck.report.pages[0].cover.keyLines,1);
    const file = await Zip.loadAsync(await exportDeck(deck));
    const xml = await zipText(file,'ppt/slides/slide1.xml');
    assert.match(xml,/TraceNet.*MIT.*ICLR 2026/);
    assert.doesNotMatch(xml,/Original author list|Credit goes here/);
    assert.match(await zipText(file,'ppt/notesSlides/notesSlide1.xml'),/Original author list/);
  }
});

test('Paper cover omits unknown labels and duplicate names, keeps old covers and rejects a second abstract', () => {
  const cover = (paper, other={}) => compile(single({type:'cover',title:'TraceNet：片段匹配',paper,...other})).pages[0];
  const subtitle = page => page.items.find(i => i.role==='subtitle')?.value;
  assert.equal(subtitle(cover({name:'TraceNet'})),undefined);
  assert.equal(subtitle(cover({name:'TraceNet',institution:'MIT'})),'MIT');
  assert.equal(subtitle(cover({name:'Trace'})),'Trace');
  assert.equal(subtitle(cover(undefined,{subtitle:'Existing subtitle'})),'Existing subtitle');
  for (const item of [{institution:'MIT、CMU'}, {year:'202X'}, {venue:'ICLR 2026'},
                      {keyLine:'第一句。第二句。'}, {keyLine:'任务成功 6/10'}, {keyLine:'TraceNet'}])
    assert.throws(() => cover({name:'TraceNet',...item}));
  for (const other of [{author:'A, B, C'}, {subtitle:'Abstract'}])
    assert.throws(() => cover({name:'TraceNet'},other),/Paper cover/);
});

test('Narrative inspection detects paper metadata drift after slide enrichment', t => {
  const file = join(testRoot(t),'audit.json');
  const title = 'How do pieces match?', paper = {name:'TraceNet',venue:'ICLR',year:'2026'};
  const page = {title, id:'opening', cue:'pieces match', duration:33, bridge:''};
  fs.writeFileSync(file,JSON.stringify({passed:true,sha256:'a'.repeat(64),narrative:{paper,pages:[page]}}));
  const inspect = p => require('./audience.cjs').inspect(compile(single({
    type:'cover',title,duration:33,notes:'One short example.',paper:p
  })), file).errors;
  assert.deepEqual(inspect(paper),[]);
  assert.match(inspect({...paper,venue:'ICML'}).join(' '),/identification/);
});
