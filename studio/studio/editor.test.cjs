'use strict';
// Local DOM unit tests. No browser, file URLs, external resources or network.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { test } = require('node:test');
const { JSDOM } = require('jsdom');
const fromEngine = require('./engine.cjs');
const { createCanvas, loadImage } = fromEngine('@napi-rs/canvas');
const Zip = fromEngine('jszip');
const sleep = (t) => new Promise((r) => setTimeout(r, t));
async function until(fn, what, ms = 6000) {
  const stop = Date.now() + ms;
  while (!fn() && Date.now() < stop) await sleep(22);
  assert.ok(fn(), what);
}
function setup(w, errors, downloads, loaded) {
  const append = w.HTMLHeadElement.prototype.appendChild;
  w.HTMLHeadElement.prototype.appendChild = function (node) {
    const element = append.call(this, node);
    if (node.tagName === 'SCRIPT') loaded.push(...Object.keys(node.exports || {}));
    return element;
  };
  // jsdom omits MessageEvent.source on self-posted events. Use the Node
  // scheduler for JSZip instead of its browser postMessage polyfill.
  Object.assign(w, {
    structuredClone,
    TextEncoder,
    setImmediate,
    clearImmediate,
    ResizeObserver: class {
      observe() {}
    },
    IntersectionObserver: class {
      observe() {}
      disconnect() {}
    },
    Blob,
  });
  w.FileReader = class {
    async readAsDataURL(file) {
      this.result =
        'data:' + file.type + ';base64,' + Buffer.from(await file.arrayBuffer()).toString('base64');
      this.onload();
    }
  };
  Object.defineProperty(w.navigator, 'platform', {
    value: process.platform === 'darwin' ? 'MacIntel' : 'Linux',
  });
  w.addEventListener('error', (e) => errors.push(e.error?.message));
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  w.Element.prototype.scrollIntoView = function () {};
  Object.defineProperty(w.HTMLElement.prototype, 'clientWidth', {
    get() {
      return this.className === 'mini' ? 155 : parseInt(this.style.width) || 820;
    },
  });
  Object.defineProperty(w.HTMLElement.prototype, 'clientHeight', {
    get() {
      return parseInt(this.style.height) || 480;
    },
  });
  const urls = new Map();
  w.URL.createObjectURL = function (blob) {
    const id = 'blob:unit-' + urls.size;
    urls.set(id, blob);
    return id;
  };
  w.URL.revokeObjectURL = (id) => urls.delete(id);
  w.HTMLAnchorElement.prototype.click = function () {
    downloads.push({ name: this.download, blob: urls.get(this.href) });
  };
  w.HTMLImageElement.prototype.decode = async function () {
    this.bitmap = await loadImage(this.src);
    Object.defineProperty(this, 'naturalWidth', { value: this.bitmap.width });
    Object.defineProperty(this, 'naturalHeight', { value: this.bitmap.height });
  };
  w.HTMLCanvasElement.prototype.getContext = function () {
    if (this.ctx) return this.ctx;
    this.bmp = createCanvas(this.width, this.height);
    const ctx = this.bmp.getContext('2d'),
      elem = this;
    this.ctx = new Proxy(ctx, {
      get(t, k) {
        if (k === 'canvas') return elem;
        if (k === 'drawImage') return (image, ...args) => t.drawImage(image.bitmap || image, ...args);
        return typeof t[k] === 'function' ? t[k].bind(t) : t[k];
      },
      set(t, k, v) {
        t[k] = v;
        return true;
      },
    });
    return this.ctx;
  };
  w.HTMLCanvasElement.prototype.toDataURL = function () {
    return this.bmp.toDataURL('image/png');
  };
}
async function start(t) {
  const source = fs.readFileSync(path.resolve(__dirname, '../Research-PPT-Studio.html'), 'utf8');
  const errors = [],
    downloads = [],
    loaded = [];
  // Run only this package's trusted build. Real inline script insertion is
  // important here: a mocked require would hide loader and currentScript bugs.
  const { window: w } = new JSDOM(source, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse: (w) => setup(w, errors, downloads, loaded),
  });
  t.after(() => w.close());
  const doc = w.document,
    $ = (id) => doc.getElementById(id);
  await until(() => $('thumbs').childElementCount || $('modal').open, 'load');
  assert.equal($('modal').open, false, $('modalcontent').textContent);
  const type = (node, v) => {
    node.value = v;
    node.dispatchEvent(new w.Event('input', { bubbles: true }));
  };
  const choose = (target, v) => {
    target.value = v;
    target.dispatchEvent(new w.Event('change', { bubbles: true }));
  };
  const clickText = (box, txt) => {
    const b = [...box.querySelectorAll('button')].find((b) => b.textContent.includes(txt));
    assert.ok(b, txt);
    b.click();
  };
  t.after(() => assert.deepEqual(errors, []));
  return { w, doc, $, downloads, type, choose, clickText, loaded };
}
test('Studio rejects an incompatible engine before writing the editor', (t) => {
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'studio version '));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const wrong = { name: 'claude-scholar-research-ppt', version: '0.0.0' };
  fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify(wrong));
  const output = path.join(tmp, 'editor.html');
  const result = require('node:child_process').spawnSync(
    process.execPath,
    [path.join(__dirname, 'build.cjs'), output],
    { encoding: 'utf8', env: { ...process.env, RESEARCH_PPT_ENGINE: tmp } }
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /requires the matching engine/);
  assert.ok(!fs.existsSync(output));
});
test('Studio boots with editable content and no external script or style dependencies', async (t) => {
  const { w, doc, $, type, choose, loaded } = await start(t);
  assert.deepEqual(loaded, []);
  assert.equal(w.require, undefined);
  assert.equal(doc.querySelector('script[data-modules]'), null);
  const { version } = require('../package.json');
  assert.ok(doc.title.includes(version));
  assert.equal(doc.querySelector('.brand small').textContent, version);
  const { notices } = JSON.parse($('baked').textContent);
  assert.equal(notices.match(/^MathJax /gm)?.length, 1);
  assert.ok(notices.includes('END OF TERMS AND CONDITIONS'));
  assert.equal(doc.querySelectorAll('script[src],link,iframe').length, 0);
  assert.ok($('thumbs').children.length >= 4);
  const title = doc.querySelector('#inspector textarea');
  type(title, '更新后的封面');
  await sleep(210);
  assert.ok($('stage').textContent.includes('更新后的封面'));
  $('undo').click();
  assert.ok(!$('stage').textContent.includes('更新后的封面'));
  $('redo').click();
  assert.ok($('stage').textContent.includes('更新后的封面'));
  for (const theme of ['atlas', 'folio', 'orbit']) {
    doc.querySelector('[data-theme="' + theme + '"]').click();
    for (const density of ['talk', 'standard']) {
      choose($('density'), density);
      assert.equal($('alert').hidden, true, $('alert').textContent);
    }
  }
  $('play').click();
  assert.equal($('focus').hidden, false);
  $('nextplay').click();
  assert.ok($('playnum').textContent.startsWith('2 /'));
  $('stopplay').click();
  assert.equal($('focus').hidden, true);
});

test('Pasting a spreadsheet, changing a chart and downloading an editable workbook', async (t) => {
  const { doc, $, downloads, type, clickText, loaded } = await start(t);
  const night = $('thumbs').children.length === 9;
  if (night && process.env.SCHOLAR_TEST_DIR) {
    $('export').click();
    await until(() => downloads.length || $('modal').open, 'demo export');
    assert.equal($('modal').open, false, $('modalcontent').textContent);
    fs.writeFileSync(
      path.join(process.env.SCHOLAR_TEST_DIR, 'studio.pptx'),
      Buffer.from(await downloads.pop().blob.arrayBuffer())
    );
  }
  $('thumbs').children[night ? 3 : 1].click();
  clickText($('inspector'), '粘贴数据');
  type(doc.querySelector('#modalcontent textarea'), '指标\t增长\n甲\t2.2%\n乙\t1.8%\n丙\t2.2%');
  clickText($('modalcontent'), '替换当前数据');
  assert.equal($('alert').hidden, true, $('alert').textContent);
  assert.match($('stage').textContent, /2\.2%/);
  $('export').click();
  await until(() => downloads.length === 1 || $('modal').open, 'export');
  assert.equal($('modal').open, false, $('modalcontent').textContent);
  const out = downloads.pop();
  const archive = await Zip.loadAsync(await out.blob.arrayBuffer(), { checkCRC32: true });
  assert.ok(archive.file('ppt/presentation.xml'));
  const xlsx = Object.keys(archive.files).find((f) => f.endsWith('.xlsx'));
  const sheet = await Zip.loadAsync(await archive.file(xlsx).async('nodebuffer'));
  const values = await sheet.file('xl/worksheets/sheet1.xml').async('string');
  assert.ok(values.includes('<v>0.022</v>') && values.includes('<v>0.018</v>'), values.slice(-400));
  assert.ok(out.name.endsWith('.pptx'));
  assert.deepEqual(loaded.sort(), ['jszip', 'pptxgenjs']);
});
test('ZIP project round-trip keeps media, edits, sources and slide order', async (t) => {
  const { doc, $, type, downloads, w } = await start(t);
  const n = $('thumbs').children.length;
  const title = doc.querySelector('#inspector textarea');
  type(title, '读书会改稿');
  $('next').click();
  $('down').click();
  const expected = $('stage').textContent;
  $('save').click();
  await until(() => downloads.length || $('modal').open, 'save');
  assert.equal($('modal').open, false, $('modalcontent').textContent);
  const out = downloads.pop();
  const bytes = await out.blob.arrayBuffer();
  const zip = await Zip.loadAsync(bytes);
  const plan = JSON.parse(await zip.file('presentation.json').async('string'));
  assert.equal(plan.slides[0].title, '读书会改稿');
  assert.ok(plan.slides[2].sources.length);
  if (n === 9) assert.equal(Object.keys(zip.files).filter((f) => /\.(?:png|jpe?g)$/i.test(f)).length, 6);
  const file = {
    size: bytes.byteLength,
    name: '研究项目.zip',
    arrayBuffer: async () => new w.Uint8Array(new Uint8Array(bytes)).buffer,
  };
  Object.defineProperty($('importer'), 'files', { value: [file] });
  $('importer').dispatchEvent(new w.Event('change', { bubbles: true }));
  await until(() => $('now').textContent.startsWith('1 /') || $('modal').open, 'reopen');
  assert.equal($('modal').open, false, $('modalcontent').textContent);
  assert.ok($('stage').textContent.includes('读书会改稿'));
  $('thumbs').children[2].click();
  assert.equal($('stage').textContent, expected);
  assert.equal($('thumbs').children.length, n);
});
test('New slides require sources and errors can be repaired without losing edits', async (t) => {
  const { doc, $, clickText, type } = await start(t);
  const n = $('thumbs').children.length;
  $('add').click();
  clickText($('modalcontent'), '关键数字');
  assert.ok($('export').disabled);
  type($('sources'), '实验 3');
  await sleep(210);
  assert.ok(!$('export').disabled);
  assert.equal($('thumbs').children.length, n + 1);
  $('copy').click();
  assert.equal($('thumbs').children.length, n + 2);
  $('delete').click();
  assert.equal($('thumbs').children.length, n + 1);
  $('undo').click();
  assert.equal($('thumbs').children.length, n + 2);
  type(doc.querySelector('#inspector textarea'), '很长'.repeat(800));
  await sleep(240);
  assert.equal($('export').disabled, true);
  type(doc.querySelector('#inspector textarea'), '改好后重新排版');
  await sleep(240);
  assert.equal($('alert').hidden, true, $('alert').textContent);
  doc.querySelector('[data-tab="report"]').click();
  assert.equal(doc.querySelectorAll('.audit').length, n + 2);
});
test('Markdown starts a new deck and treats angle brackets as text', async (t) => {
  const { doc, $, type, clickText } = await start(t);
  $('begin').click();
  clickText($('modalcontent'), '粘贴 Markdown');
  type(
    doc.querySelector('#modalcontent textarea'),
    '# 测试提纲\n说明\n\n## & <img>\n内容示例\n> 来源：论文 3\n> 备注：欢迎\n\n## 讨论'
  );
  clickText($('modalcontent'), '生成预览');
  await sleep(80);
  assert.equal($('thumbs').childElementCount, 3);
  $('next').click();
  assert.equal($('speech').value, '欢迎');
  assert.equal($('stage').querySelectorAll('img').length, 0);
  assert.match($('stage').textContent, /<img>/);
});

test('Project text cannot replace a deferred module or trigger a script', async (t) => {
  const { w, doc, $, type, downloads, loaded } = await start(t);
  const markup = '<script data-modules="jszip">window.changed = 1</script>';
  type(doc.querySelector('#inspector textarea'), markup);
  await sleep(210);
  assert.match($('stage').textContent, /<script/, $('alert').textContent);
  assert.equal($('stage').querySelector('script'), null);
  assert.deepEqual(loaded, []);
  $('save').click();
  await until(() => downloads.length || $('modal').open, 'save');
  assert.equal(w.changed, undefined);
  assert.deepEqual(loaded.sort(), ['jszip', 'pptxgenjs']);
  const zip = await Zip.loadAsync(await downloads[0].blob.arrayBuffer());
  const data = JSON.parse(await zip.file('presentation.json').async('string'));
  assert.equal(data.slides[0].title, markup);
});

test('An incomplete citation can be saved as a draft but never becomes a real source', async (t) => {
  const { doc, $, clickText, type, downloads, w } = await start(t);
  $('add').click();
  clickText($('modalcontent'), '关键数字');
  assert.ok($('export').disabled);
  $('check').click();
  clickText($('inspector'), '下载逐页报告');
  const report = JSON.parse(await downloads.pop().blob.text());
  assert.equal(report.pages[1].sources, 0);
  assert.ok(report.pages[1].warnings.includes('source-required'));
  $('save').click();
  await until(() => downloads.length || $('modal').open, 'save draft');
  assert.equal($('modal').open, false, $('modalcontent').textContent);
  const bytes = await downloads.pop().blob.arrayBuffer();
  const zip = await Zip.loadAsync(bytes);
  const data = await zip.file('presentation.json').async('string');
  assert.ok(!data.includes('待核对'));
  const file = {
    size: bytes.byteLength,
    name: '草稿.zip',
    arrayBuffer: async () => new w.Uint8Array(new Uint8Array(bytes)).buffer,
  };
  Object.defineProperty($('importer'), 'files', { value: [file] });
  $('importer').dispatchEvent(new w.Event('change'));
  await until(() => $('now').textContent.startsWith('1 /') || $('modal').open, 'reopen draft');
  assert.ok($('export').disabled);
  $('check').click();
  clickText($('inspector'), '前往问题内容');
  type($('sources'), '本地笔记，实验 1');
  await sleep(220);
  assert.equal($('export').disabled, false);
  assert.equal(doc.querySelector('#sources').value, '本地笔记，实验 1');
});
test('Pasting counts over percentages clears formatting and mixed units need correction', async (t) => {
  const { doc, $, clickText, type, downloads } = await start(t);
  $('thumbs').children[$('thumbs').children.length === 9 ? 3 : 1].click();
  const paste = (txt) => {
    type(doc.querySelector('#modalcontent textarea'), txt);
    clickText($('modalcontent'), '替换当前数据');
  };
  clickText($('inspector'), '粘贴数据');
  paste('组\t变化\n甲\t1.8%\n乙\t2.2');
  assert.ok($('modal').open);
  assert.match($('modalcontent').textContent, /混用了/);
  paste('组\t变化\n甲\t1.85%\n乙\t2.2%');
  assert.equal($('modal').open, false);
  assert.match($('stage').textContent, /1\.85%/);
  clickText($('inspector'), '粘贴数据');
  paste('组\t样本数\n甲\t1,123\n乙\t225');
  assert.equal($('modal').open, false);
  $('save').click();
  await until(() => downloads.length || $('modal').open, 'save unit test');
  const zip = await Zip.loadAsync(await downloads.pop().blob.arrayBuffer());
  const { chart } = JSON.parse(await zip.file('presentation.json').async('string')).slides.find(
    (a) => a.type === 'chart'
  );
  assert.deepEqual(chart.series[0].values, [1123, 225]);
  assert.equal(chart.format, 'General');
});

test('Guided starters create editable, unsourced drafts with the selected timing and no fictitious data', async (t) => {
  const { doc, $, type, clickText, downloads } = await start(t);
  for (const [name, count] of [
    ['论文精读', 8],
    ['实验复盘', 6],
    ['学位答辩', 12],
  ]) {
    $('begin').click();
    clickText($('modalcontent'), name);
    clickText($('modalcontent'), '开始起稿');
    assert.match($('modalcontent').textContent, /请先填写/);
    const fields = $('modalcontent').querySelectorAll('input');
    type(fields[0], '本周的研究问题');
    type(fields[1], '10');
    clickText($('modalcontent'), '开始起稿');
    await until(
      () => $('thumbs').children.length === count && $('stage').textContent.includes('本周的研究问题'),
      'starter ' + name
    );
    assert.equal($('export').disabled, true);
    if (name === '论文精读') {
      const input = $('inspector').querySelector('input[data-prompt]');
      assert.ok(input);
      type(input, 'Vision');
      await until(() => $('stage').textContent.includes('Vision'), 'paper identity');
    }
    assert.equal(doc.querySelectorAll('.thumb[data-incomplete]').length, count - 1);
    $('check').click();
    clickText($('inspector'), '前往问题内容');
    assert.ok(doc.querySelector('[data-prompt]'));
    assert.match($('now').textContent, /^2 /);
    assert.equal($('sources').value, '');
    $('save').click();
    await until(() => downloads.length || $('modal').open, 'save starter');
    const archive = await Zip.loadAsync(await downloads.pop().blob.arrayBuffer());
    const plan = JSON.parse(await archive.file('presentation.json').async('string'));
    assert.equal(plan.minutes, 10);
    assert.ok(plan.slides.slice(1).every((p) => !p.sources && JSON.stringify(p).includes('〔待填')));
  }
});
test('Design comparison can optimize, preview both options and undo', async (t) => {
  const { doc, $ } = await start(t);
  doc.querySelector('[data-tab="design"]').click();
  $('optimize').click();
  assert.match($('optimize').textContent, /已启用/);
  $('variants').click();
  assert.equal($('modalcontent').querySelectorAll('.slide').length, 2);
  $('close').click();
  $('undo').click();
  assert.match($('optimize').textContent, /优化整份/);
});
test('A typed fraction exports real Office Math plus a compatibility PNG', async (t) => {
  const { $, clickText, type, downloads, loaded } = await start(t);
  $('add').click();
  clickText($('modalcontent'), '数学公式');
  type($('latex'), 'N=\\frac{224\\times224}{16^2}=196');
  type($('sources'), 'Question 2');
  await sleep(350);
  assert.ok(!$('export').disabled, $('alert').textContent);
  assert.match($('stage').querySelector('img').src, /^data:image\/svg/);
  assert.ok(loaded.includes('mathjax-full/js/mathjax.js'));
  assert.ok(!loaded.includes('pptxgenjs'));
  $('export').click();
  await until(() => downloads.length || $('modal').open, 'download');
  assert.ok(downloads.length, $('modalcontent').textContent);
  const zip = await Zip.loadAsync(await downloads[0].blob.arrayBuffer());
  const m = await zip.file('ppt/slides/slide2.xml').async('string');
  assert.match(m, /<m:f>/);
  assert.match(m, /<mc:Fallback><p:pic>/);
  assert.ok(loaded.includes('pptxgenjs'));
  assert.equal(new Set(loaded).size, loaded.length);
});

test('Numbered formulas reopened from a version 2 ZIP keep all native Office sizes', async (t) => {
  const { w, $, downloads } = await start(t);
  const paper = {
    version: 2,
    language: 'zh-CN',
    theme: 'atlas',
    optimize: true,
    density: 'talk',
    slides: [
      {
        type: 'equation',
        title: '注意力与缩放因子',
        eqNumber: '1',
        sources: ['Vaswani et al. (2017), Eq. 1'],
        mathMode: 'native',
        latex: String.raw`\operatorname{Attention}(Q,K,V)=\operatorname{softmax}\left(\frac{QK^T}{\sqrt{d_k}}\right)V`,
      },
    ],
  };
  const { bytes } = await fromEngine('claude-scholar-research-ppt').render(paper);
  const archive = new Zip().file('presentation.json', JSON.stringify(paper));
  const data = await archive.generateAsync({ type: 'nodebuffer' });
  const project = {
    size: data.length,
    name: 'numbered.zip',
    arrayBuffer: async () => new w.Uint8Array(data).buffer,
  };
  Object.defineProperty($('importer'), 'files', { value: [project] });
  $('importer').dispatchEvent(new w.Event('change', { bubbles: true }));
  await until(() => $('thumbs').childElementCount === 1 || $('modal').open, 'open a v2 project');
  assert.equal($('modal').open, false, $('modalcontent').textContent);
  $('export').click();
  await until(() => downloads.length || $('modal').open, 'download native formula');
  assert.equal($('modal').open, false, $('modalcontent').textContent);
  const native = async (pptx) => {
    const zip = await Zip.loadAsync(pptx, { checkCRC32: true });
    const slide = await zip.file('ppt/slides/slide1.xml').async('string');
    const math = slide.match(/<a14:m>[\s\S]*?<\/a14:m>/);
    assert.ok(math);
    assert.match(math[0], /<a:rPr\b[^>]* sz="3825"/);
    return math[0];
  };
  assert.equal(await native(await downloads[0].blob.arrayBuffer()), await native(bytes));
});

test('Editable diagram fields and native marks survive Studio export',async t=>{
  const { $,type,clickText,downloads }=await start(t);
  $('add').click();
  clickText($('modalcontent'),'科研图解');
  type($('sources'),'Section 3');
  const cell=[...$('inspector').querySelectorAll('textarea')].find(a=>a.value==='原方案');
  type(cell,'短窗口');
  await until(()=>$('stage').textContent.includes('短窗口'),'diagram preview');
  assert.ok($('stage').querySelector('.shape'));
  $('export').click();
  await until(()=>downloads.length || $('modal').open,'diagram export');
  const zip=await Zip.loadAsync(await downloads[0].blob.arrayBuffer());
  const xml=await zip.file('ppt/slides/slide2.xml').async('string');
  assert.match(xml,/短窗口/);
  assert.match(xml,/prst="rightArrow"/);
});

test('A legacy cover can switch to paper fields, undo and save attribution in the notes', async t => {
  const { $, type, clickText, downloads } = await start(t);
  const input = hint => $('inspector').querySelector('[placeholder="' + hint + '"]');
  type(input('选填'), 'Full task and experiment details');
  await sleep(230);
  const convert = () => clickText($('inspector'),'改用论文封面');
  convert();
  assert.ok(input('首要单位的常用简称'));
  $('undo').click();
  assert.equal(input('选填').value,'Full task and experiment details');
  convert();
  type($('inspector').querySelector('input[data-prompt]'), 'TraceNet');
  type(input('首要单位的常用简称'), 'MIT');
  type(input('如 ICLR，未核实可留空'), 'ICLR');
  type(input('如 2026'), '2026');
  await until(() => $('stage').textContent.includes('ICLR 2026'), 'paper preview');
  assert.ok(!$('stage').textContent.includes('Full task'));
  $('save').click();
  await until(() => downloads.length, 'paper project');
  const zip = await Zip.loadAsync(await downloads.pop().blob.arrayBuffer());
  const slide = JSON.parse(await zip.file('presentation.json').async('string')).slides[0];
  assert.deepEqual(slide.paper, {name:'TraceNet',institution:'MIT',venue:'ICLR',year:'2026'});
  assert.equal(slide.subtitle, undefined);
  assert.match(slide.notes,/Full task and experiment details/);
});

test('Paper cover selector updates preview and preserves the new style in the project and PPTX', async t => {
  const { $, type, choose, clickText, downloads } = await start(t);
  clickText($('inspector'), '改用论文封面');
  type($('inspector').querySelector('input[data-prompt]'), 'TraceNet');
  type($('inspector').querySelector('[placeholder="首要单位的常用简称"]'), 'MIT');
  await until(() => $('stage').textContent.includes('MIT'), 'paper identity');
  const menu = () => [...$('inspector').querySelectorAll('select')]
    .find(s => s.textContent.includes('经典 · 深色'));
  const canvas = () => $('stage').querySelector('.slide').style.backgroundColor;
  const shade = canvas();
  assert.equal(menu().value, 'auto');
  assert.equal($('stage').querySelector('strong').textContent, 'TraceNet');
  choose(menu(), 'classic');
  await until(() => canvas() !== shade, 'legacy palette');
  assert.equal($('stage').querySelector('strong'), null);
  choose(menu(), 'banner');
  await until(() => canvas() === shade, 'light palette');
  assert.equal($('stage').querySelector('.text').style.textAlign, 'left');
  $('save').click();
  await until(() => downloads.length, 'save layout');
  const project = await Zip.loadAsync(await downloads.pop().blob.arrayBuffer());
  const s = JSON.parse(await project.file('presentation.json').async('string')).slides[0];
  assert.equal(s.coverStyle, 'banner');
  $('export').click();
  await until(() => downloads.length || $('modal').open, 'export paper cover');
  assert.ok(downloads.length, $('modalcontent').textContent);
  const deck = await Zip.loadAsync(await downloads.pop().blob.arrayBuffer());
  const xml = await deck.file('ppt/slides/slide1.xml').async('string');
  assert.match(xml, /<a:t>TraceNet<\/a:t>.*MIT/);
});
