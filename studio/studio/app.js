'use strict';
const { draw, compile, fitCanvas, preferred } = require('./preview.js');
const {
  readPalette,
  loadExample,
  decodeImage,
  importFiles,
  bundle,
  saveBlob,
  imagesUsed,
} = require('./io.js');
const {
  version,
  exportDeck,
  themes,
  parseOutline,
  validate,
} = require('claude-scholar-research-ppt/browser');
const { starters, createStarter } = require('./starters.js');
const names = {
  equation: '数学公式',
  cover: '封面',
  text: '正文',
  metric: '关键数字',
  chart: '图表',
  table: '表格',
  steps: '步骤',
  diagram: '科研图解',
  figure: '单图',
  pair: '双图对照',
  comparison: '观点对照',
  section: '章节',
  closing: '结论',
};
const layouts = {
  'diagram-parallel': '对照图',
  'diagram-flow': '流程图',
  'diagram-example': '二值教学示意',
  'equation-figure': '图解公式',
  equation: '公式讲解',
  'cover-author': '作者与标题',
  'cover-center': '居中封面',
  'closing-center': '居中结论',
  'cover-panorama': '原文宽幅题图',
  'cover-plate-left': '原文左图',
  'cover-plate-right': '原文右图',
  'cover-question': '大字起题',
  'cover-columns': '双栏标题',
  'cover-banner': '通栏标题',
  'cover-inset': '原幅题图',
  'closing-inset': '原幅结尾',
  'cover-photo': '全幅封面',
  'closing-photo': '全幅结论',
  'cover-split': '图文封面',
  'closing-split': '图文结论',
  'figure-left': '图左文右',
  'figure-right': '图右文左',
  'figure-wide': '通栏图片',
  prose: '分段正文',
  statement: '单句重点',
  'metric-figure': '数字与图',
  'chart-aside': '图表与解读',
};
const $ = (id) => document.getElementById(id);
const examples = JSON.parse($('baked').textContent);
const state = {
  plan: null,
  assets: new Map(),
  idx: 0,
  part: 1,
  tab: 'content',
  deck: null,
  bad: '',
  undo: [],
  redo: [],
  dirty: false,
};
const s = state;
const page = () => s.plan.slides[s.idx];
const pos = () => s.deck?.pages.findIndex((p) => p.sourceIndex === s.idx && p.part === s.part) ?? -1;
const current = () => s.deck?.pages[pos()];
const clone = structuredClone;
const label = (p) => layouts[p.layout] || names[p.type];
const clock = (t) => Math.floor(t / 60) + ' 分 ' + String(t % 60).padStart(2, '0') + ' 秒';
const set = (id, value) => {
  $(id).textContent = value;
};
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
const div = (cls) => el('div', undefined, cls);
const btn = (text, cb, cls) => {
  const b = el('button', text, cls);
  b.onclick = cb;
  return b;
};
function notify(message) {
  set('toast', message);
  $('toast').hidden = false;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => ($('toast').hidden = true), 3600);
}
function dialog(title) {
  set('dialogtitle', title);
  const box = $('modalcontent');
  box.replaceChildren();
  if (!$('modal').open) $('modal').showModal();
  return box;
}
function closeDialog() {
  $('modal').close();
}
$('close').onclick = closeDialog;
function message(title, detail) {
  const box = dialog(title);
  box.append(el('p', detail), btn('知道了', closeDialog, 'primary'));
}
function option(holder, title, hint, fn) {
  const b = btn('', fn);
  b.append(el('b', title), el('small', hint));
  holder.append(b);
}
function bookName() {
  return (s.plan.title || s.plan.slides[0]?.title || 'Research PPT')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
}
function resize() {
  const w = $('canvasBox').clientWidth,
    h = $('canvasBox').clientHeight;
  fitCanvas($('stage'), w, h);
  document.querySelector('.pager').style.width = $('stage').style.width;
  if (!$('focus').hidden) fitCanvas($('fullstage'), innerWidth, innerHeight);
  document.querySelectorAll('.mini>.slide').forEach((v) => {
    v.style.transform = 'scale(' + v.parentNode.clientWidth / 1280 + ')';
  });
}
const ro = new ResizeObserver(resize);
ro.observe($('canvasBox'));
window.addEventListener('resize', resize);
function shot() {
  return { plan: clone(s.plan), idx: s.idx, part: s.part };
}
function change(fn, redraw = true, group = null) {
  const coalesce = group && group === s.group && Date.now() - s.last < 1000;
  if (!coalesce) {
    s.undo.push(shot());
    if (s.undo.length > 45) s.undo.shift();
  }
  s.group = group;
  s.last = Date.now();
  s.redo.length = 0;
  s.dirty = true;
  fn();
  if (redraw) refresh(true);
  else {
    clearTimeout(s.timer);
    $('export').disabled = true;
    s.timer = setTimeout(() => refresh(false), 160);
  }
}
function undo(from, to) {
  if (!from.length) return;
  to.push(shot());
  Object.assign(s, from.pop());
  s.dirty = true;
  s.group = null;
  refresh(true, true);
}
const warnMsg = (w) =>
  ({
    'pixel-grid-detail': '按行列展示原图像素，未补画细节。',
    'raster-source-limited': '原始位图像素有限，未找到可验证的高清替代图。',
    'legend-analysis-failed': '未能检查图例，请人工核对系列配色。',
    'inconsistent-legend': '同一系列的配色说明有冲突，请在设计里指定。',
    'indistinct-series-colors': '两个系列使用同一颜色，请在设计里区分。',
    'series-contrast-adjusted': '为保证对比度，系列颜色已自动微调。',
    'series-in-legend': '为保留指标名，单系列图表仍显示图例。',
    'math-auto-wrap': '长公式在外层运算符处换行，请核对顺序。',
    'math-auto-split': '长公式按完整步骤分页，每页备注保留原式。',
    'glyph-fallback': '部分字符使用了替代字体，请确认字体可用。',
    'small-figure-text': '图内文字偏小，请查看局部或按子图拆页。',
    'bitmap-upscale': '部分子图放大后超过原生分辨率，请核对细节。',
    'fitted-bitmap-layer': '已按低清子图调整整图尺寸，请核对细节。',
    'detail-budget': '可另加局部页。若允许扩页，请重新从原文生成。',
    'detail-bitmap-limited': '局部放大会损失清晰度，已保留总览。',
    'figure-source-unavailable': '缺少裁图位置记录，无法核对论文图源。',
    'figure-source-mismatch': '图源与原始裁图不符，已保留原图。',
    'figure-analysis-failed': '图源检查未完成，请核对原图。',
    'figure-text-unverified': '请目检位图内的文字和坐标轴。',
    'math-unsupported-original': '当前语法不支持转换，已保留原式截图。',
    'math-review-original': '公式待核对，当前保留原文截图。',
    'math-svg-only': '此式以高清图导出，仍可修改源码。',
    'source-required': '缺少来源，可先保存项目。',
    'unfinished-starter': '还有待填内容，请替换或删除。',
    'auto-paginated': '已自动分页，内容与来源保留。',
    'horizontal-for-long-labels': '分类名称较长，已改为横向条形图。',
    'verbose-cover': '封面信息较多。可改用论文封面，将详情保存在备注里。',
    'low-image-resolution': '图片较小，放映时建议换用更高分辨率。',
    'split-cover-for-contrast': '为保证对比度，已将照片与文字分列。',
    'accent-adjusted-for-contrast': '强调色已调整，文字与背景对比度至少为 4.5∶1。',
    'percentage-over-100': '检测到超过 100% 的数字。若意为 2.2%，原始值应填 0.022。',
    'rounded-to-zero': '某些非零数据按当前小数位会显示为零，请调整格式。',
    'over-time-budget': '已指定的页时长超出目标。',
    'insufficient-time-budget': '剩余时间不足。',
    'nonzero-line-axis': '折线图纵轴从非零处开始，请确认。',
    'photo-measurement-unavailable': '无法测量照片背景，已分列。',
    'missing-glyphs': '字体中有字形缺失。',
  })[w] || (/^axis-label-stride/.test(w) ? '横轴按间隔显示标签。' : w);

function explain(msg) {
  const prefix = msg.match(/^Slide (\d+): /);
  const detail = msg.replace(/^Slide \d+: /, '');
  const rules = [
    [
      /needs non-empty text|needs .* entries|must be an object/,
      '请补全当前内容，检查是否有空白的标题、图注、表格或出处。',
    ],
    [/finite number per category/, '每个分类都需要一个有效数值，请核对表格中的空格和数字。'],
    [/Slide count/, '分页后的页数与要求不符。请调整内容或在设计面板修改页数限制。'],
    [/paper\.year|year separate/i, '请单独填写四位年份，会议或期刊名称中无需再写年份。'],
    [/lead institution/i, '请只保留一家主要单位，其余单位可写在备注里。'],
    [/paper cover|paper\./i, '封面只保留一行论文信息和一句可选提示。请精简名称，把其余内容放入备注。'],
    [/cover title|No room for title|Shorten the title/i, '标题过长，请缩短标题或将细节移到讲者备注。'],
    [
      /at the minimum size|dense|cannot place|too little space|shorten|no room|no readable/i,
      '版面空间不足，请精简文字、拆分内容或切回标准字号。',
    ],
    [/Image|image|local|PNG/, '请重新选择本地图片并填写图片说明。'],
    [/axisMin|axisMax/, '请检查坐标轴范围，柱形图需包含零点和全部数据。'],
    [/contrast/, '当前配色对比度不足，请更换强调色。'],
  ];
  const hint = rules.find(([re]) => re.test(detail))?.[1];
  return (prefix ? '第 ' + prefix[1] + ' 条内容　' : '') + (hint ? hint + '  ' + detail : detail);
}
function warningList() {
  return s.deck ? s.deck.report.warnings : [];
}
function compute() {
  s.bad = '';
  s.errorAt = -1;
  s.missing = [];
  try {
    s.deck = compile(s.plan, s.assets);
    const count = s.deck.pages.filter((p) => p.sourceIndex === s.idx).length;
    s.part = Math.max(1, Math.min(s.part, count));
    const issues = new Set();
    let hasPlaceholder = false,
      needsSource = false;
    for (const p of s.deck.pages) {
      if (p.warnings.includes('unfinished-starter')) {
        issues.add(p.sourceIndex);
        hasPlaceholder = true;
      }
      if (p.warnings.includes('source-required')) {
        issues.add(p.sourceIndex);
        needsSource = true;
      }
    }
    s.missing = [...issues];
    if (s.missing.length) {
      const where =
        s.missing.length > 5
          ? '共 ' + s.missing.length + ' 条内容'
          : '第 ' + s.missing.map((i) => i + 1).join('、') + ' 条内容';
      const what = [hasPlaceholder ? '替换待填项' : '', needsSource ? '补全出处' : '']
        .filter(Boolean)
        .join('、');
      s.bad = where + '需要' + what + '。可先保存草稿，在「检查」中逐项定位。';
    }
  } catch (error) {
    s.bad = explain(error.message);
    s.errorAt = Number(error.message.match(/^Slide (\d+)/)?.[1] || 0) - 1;
    s.deck = null;
    s.part = 1;
  }
}
function thumbList(scroll) {
  const holder = $('thumbs');
  const list =
    s.deck?.pages || s.plan.slides.map((a, i) => ({ sourceIndex: i, part: 1, title: a.title }));
  const selected = s.deck ? pos() : s.idx;
  const buttons = [];
  list.forEach((p, i) => {
    const b = btn('', () => go(p.sourceIndex, p.part));
    b.className = 'thumb';
    b.toggleAttribute('data-incomplete', s.missing.includes(p.sourceIndex));
    b.setAttribute('aria-current', String(selected === i));
    b.title = p.title;
    b.setAttribute('aria-label', '第 ' + (i + 1) + ' 页，' + p.title);
    b.append(el('b', i + 1));
    const preview = div('mini');
    if (!s.deck) preview.textContent = (s.errorAt === i ? '请调整' : '内容 ') + (i + 1);
    b.append(preview, el('span', p.title, 'short'));
    buttons.push(b);
  });
  holder.replaceChildren(...buttons);
  set('total', list.length);
  if (s.deck)
    for (const [i, p] of list.entries()) {
      const mini = buttons[i].querySelector('.mini');
      if (i === selected || list.length < 25 || Math.abs(selected - i) < 6) draw(mini, p, s.deck.theme);
      else {
        mini.textContent = label(p);
        const obs = new IntersectionObserver(
          (entries) => {
            if (entries[0].isIntersecting && mini.isConnected) {
              if (s.deck) draw(mini, p, s.deck.theme);
              obs.disconnect();
            }
          },
          { root: holder, rootMargin: '220px' }
        );
        obs.observe(mini);
        s.observers.push(obs);
      }
    }
  if (scroll) buttons[selected]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function refresh(form = false, scroll = false) {
  clearTimeout(s.timer);
  s.observers?.forEach((o) => o.disconnect());
  s.observers = [];
  compute();
  const valid = !!s.deck;
  if (document.activeElement !== $('docname')) $('docname').value = bookName();
  set('saved', s.dirty ? '有未保存修改' : s.origin || '本地文件');
  set('alert', s.bad);
  $('alert').hidden = !s.bad;
  $('density').value = s.plan.density || 'standard';
  document
    .querySelectorAll('[data-theme]')
    .forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.theme === (s.plan.theme || 'atlas')))
    );
  document
    .querySelectorAll('[data-tab]')
    .forEach((b) => b.setAttribute('aria-pressed', String(s.tab === b.dataset.tab)));
  $('export').disabled = !!s.bad || !!s.exporting;
  $('play').disabled = !valid;
  $('undo').disabled = !s.undo.length;
  $('redo').disabled = !s.redo.length;
  $('up').disabled = s.idx === 0;
  $('down').disabled = s.idx === s.plan.slides.length - 1;
  $('delete').disabled = s.plan.slides.length === 1;
  const i = valid ? pos() : s.idx;
  const n = valid ? s.deck.pages.length : s.plan.slides.length;
  $('prev').disabled = $('backplay').disabled = i === 0;
  $('next').disabled = $('nextplay').disabled = i === n - 1;
  const p = current();
  set('now', i + 1 + ' / ' + n);
  set('playnum', i + 1 + ' / ' + n);
  set(
    'pageMeta',
    p ? label(p) + (p.parts > 1 ? ' · 分段 ' + p.part + '/' + p.parts : '') : names[page().type]
  );
  const warnings = warningList().length;
  set('check', s.bad ? '待调整' : warnings ? warnings + ' 项提示' : '✓  版式通过');
  $('check').classList.toggle('warn', !!(s.bad || warnings));
  if (document.activeElement !== $('speech') || form) $('speech').value = page().notes || '';
  set('refs', (page().sources?.length || 0) + ' 条来源');
  set('duration', p?.duration ? '建议 ' + clock(p.duration) : '');
  if (valid) {
    draw($('stage'), p, s.deck.theme);
    if (!$('focus').hidden) draw($('fullstage'), p, s.deck.theme);
  } else {
    const note = el('p', '请先调整标注的内容。原稿仍在编辑器中。', 'muted');
    note.style.cssText = 'padding:24px;text-align:center';
    $('stage').replaceChildren(note);
  }
  thumbList(scroll);
  if (form || s.tab === 'report') inspector();
  markPrompts();
  resize();
}
function go(index, part = 1) {
  if (index < 0 || index >= s.plan.slides.length) return;
  s.idx = index;
  s.part = part;
  s.group = null;
  refresh(true, true);
}
function jump(delta) {
  if (!s.deck) return go(s.idx + delta);
  const p = s.deck.pages[pos() + delta];
  if (p) go(p.sourceIndex, p.part);
}
function play(on) {
  if (on && !s.deck) return;
  $('focus').hidden = !on;
  if (on) {
    draw($('fullstage'), current(), s.deck.theme);
    showNav();
    resize();
    $('stopplay').focus({ preventScroll: true });
    $('stopplay').blur();
    document.querySelector('main').inert = true;
    document.querySelector('header').inert = true;
  } else {
    document.querySelector('main').inert = false;
    document.querySelector('header').inert = false;
    $('play').focus({ preventScroll: true });
  }
}
function showNav() {
  const bar = document.querySelector('.transport');
  bar.classList.add('visible');
  clearTimeout(showNav.t);
  showNav.t = setTimeout(() => bar.classList.remove('visible'), 1700);
}
$('focus').onmousemove = showNav;
$('fullstage').onclick = (e) => jump(e.clientX < innerWidth * 0.27 ? -1 : 1);
$('stopplay').onclick = () => play(false);
$('play').onclick = () => play(true);
$('prev').onclick = $('backplay').onclick = () => jump(-1);
$('next').onclick = $('nextplay').onclick = () => jump(1);
function selectTab(key) {
  s.tab = key;
  document
    .querySelectorAll('[data-tab]')
    .forEach((b) => b.setAttribute('aria-pressed', String(key === b.dataset.tab)));
  inspector();
  markPrompts();
  if (innerWidth <= 790) document.querySelector('aside').scrollIntoView({ block: 'start' });
}
document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => selectTab(b.dataset.tab)));
$('check').onclick = () => selectTab('report');
$('refs').onclick = () => {
  selectTab('content');
  $('sources')?.focus();
};
$('speech').oninput = (e) => change(() => optional(page(), 'notes', e.target.value), false, e.target);
$('docname').oninput = (e) => change(() => optional(s.plan, 'title', e.target.value), false, e.target);
$('docname').onblur = () => {
  $('docname').value = bookName();
};
$('density').onchange = (e) => change(() => (s.plan.density = e.target.value));
document.querySelectorAll('[data-theme]').forEach(
  (b) =>
    (b.onclick = () =>
      change(() => {
        s.plan.theme = b.dataset.theme;
      }))
);
$('undo').onclick = () => undo(s.undo, s.redo);
$('redo').onclick = () => undo(s.redo, s.undo);
function move(n) {
  const i = s.idx;
  change(() => {
    s.plan.slides.splice(i + n, 0, s.plan.slides.splice(i, 1)[0]);
    s.idx = i + n;
  });
  go(i + n, s.part);
}
$('up').onclick = () => move(-1);
$('down').onclick = () => move(1);
$('copy').onclick = () => insert(clone(page()));
$('delete').onclick = () => {
  if (s.plan.slides.length <= 1) return;
  change(() => {
    s.plan.slides.splice(s.idx, 1);
    s.idx = Math.min(s.idx, s.plan.slides.length - 1);
    s.part = 1;
  });
  notify('已删除当前内容，可点“撤销”恢复。');
};
function insert(item) {
  if (s.plan.slides.length >= 250) return notify('已达到文稿页数上限。');
  change(() => {
    s.plan.slides.splice(++s.idx, 0, item);
    s.part = 1;
    s.tab = 'content';
  });
  go(s.idx);
}

function optional(obj, key, v) {
  if ((typeof v === 'string' && !v.trim()) || v == null) delete obj[key];
  else obj[key] = v;
}
function field(box, title, value, cb, opts = {}) {
  const wrap = el('label', undefined, 'field');
  wrap.append(el('span', title));
  const text = el(opts.rows ? 'textarea' : 'input');
  if (opts.id) text.id = opts.id;
  text.placeholder = opts.hint || '';
  if (opts.rows) text.rows = opts.rows;
  else text.type = opts.type || 'text';
  if (opts.type === 'number') {
    text.step = opts.step || 1;
    if (opts.min !== undefined) text.min = opts.min;
  }
  text.value = value ?? '';
  text.spellcheck = false;
  text.oninput = (e) => {
    if (!e.isComposing) change(() => cb(text.value), false, text);
  };
  text.oncompositionend = () => change(() => cb(text.value), false, text);
  wrap.append(text);
  box.append(wrap);
  return text;
}
function prop(box, who, k, title, rows, hint) {
  return field(box, title, who[k], (v) => optional(who, k, v), { rows, hint });
}
function number(box, obj, k, title, min = 1, step = 1) {
  return field(box, title, obj[k], (v) => optional(obj, k, v === '' ? null : Number(v)), {
    type: 'number',
    min,
    step,
  });
}
function select(box, title, value, choices, cb) {
  const wrap = el('label', undefined, 'field');
  wrap.append(el('span', title));
  const menu = el('select');
  for (const [v, name] of Object.entries(choices)) {
    const opt = el('option', name);
    opt.value = v;
    menu.append(opt);
  }
  menu.value = value;
  menu.onchange = () => change(() => cb(menu.value));
  wrap.append(menu);
  box.append(wrap);
}
function upload(accept, fn) {
  const input = el('input');
  input.type = 'file';
  input.accept = accept;
  input.onchange = async () => {
    try {
      if (input.files[0]) await fn(input.files[0]);
    } catch (e) {
      message('无法读取文件', e.message);
    }
  };
  input.click();
}
function imageField(box, who, required = false) {
  const row = div('pic');
  if (s.assets.has(who.image)) {
    const img = el('img');
    img.src = s.assets.get(who.image).data;
    img.alt = who.alt || '';
    row.append(img);
  }
  row.append(
    btn(who.image ? '替换图片' : '选择本地图片', () =>
      upload('image/png,image/jpeg', async (file) => {
        const pic = await decodeImage(file);
        const key =
          'images/' + crypto.randomUUID() + (pic.data.startsWith('data:image/png') ? '.png' : '.jpg');
        s.assets.set(key, pic);
        change(() => {
          delete page().figureReview;
          delete page().locator;
          delete page().coverAsset;
          if (page().coverStyle === 'plate') delete page().coverStyle;
          who.image = key;
          who.alt = file.name.replace(/\.[^.]+$/, '');
        });
      })
    )
  );
  if (!required && who.image)
    row.append(
      btn('移除', () =>
        change(() => {
          delete who.alt;
          delete page().figureReview;
          delete page().locator;
          delete page().coverAsset;
          if (page().coverStyle === 'plate') delete page().coverStyle;
          if (who.paper && who.coverStyle === 'columns') delete who.coverStyle;
          delete who.image;
          delete who.placement;
        })
      )
    );
  box.append(row);
  if (who.image) {
    prop(box, who, 'alt', '图片说明', 2, '简述图像内容，供读屏与无障碍阅读使用');
    if ((who.type === 'cover' && (!who.paper || who.imageUse === 'decorative')) || who.type === 'closing')
      select(
        box,
        '图片位置',
        who.placement || 'auto',
        { auto: '自动检查照片对比度', split: '左右分列', full: '优先全幅，必要时分列' },
        (v) => (who.placement = v)
      );
  }
}
function blockFields(box, block, title) {
  const card = div('panel'),
    top = div('row');
  top.append(el('strong', title));
  card.append(top);
  box.append(card);
  prop(card, block, 'heading', '小标题', 1);
  prop(card, block, 'body', '说明', 3);
  return top;
}
function blockGrid(box, slide) {
  const chart = slide.type === 'chart',
    c = slide.chart;
  const grid = div('sheet'),
    table = el('table');
  const rows = chart
    ? [
        ['类别', ...c.series.map((a) => a.name)],
        ...c.labels.map((l, i) => [l, ...c.series.map((a) => a.values[i])]),
      ]
    : slide.rows;
  for (const [i, row] of rows.entries()) {
    const tr = table.insertRow();
    for (const [j, v] of row.entries()) {
      const td = tr.insertCell();
      const input = el('input');
      input.value = v ?? '';
      input.title = String(v ?? '');
      input.setAttribute('aria-label', '第 ' + (i + 1) + ' 行第 ' + (j + 1) + ' 列');
      if (!i && !j && chart) input.readOnly = true;
      input.oninput = () =>
        change(
          () => {
            const val = input.value;
            if (!chart) slide.rows[i][j] = val;
            else if (!i && j) c.series[j - 1].name = val;
            else if (i && !j) c.labels[i - 1] = val;
            else if (j && i) c.series[j - 1].values[i - 1] = val.trim() ? Number(val) : null;
          },
          false,
          input
        );
      td.append(input);
    }
    if (i && rows.length > (chart ? 3 : 2)) {
      const b = btn('×', () =>
        change(() => {
          if (chart) {
            c.labels.splice(i - 1, 1);
            c.series.forEach((a) => a.values.splice(i - 1, 1));
            if (c.highlight === i) delete c.highlight;
            else if (c.highlight > i) c.highlight--;
          } else {
            slide.rows.splice(i, 1);
            if (slide.highlightRow === i) delete slide.highlightRow;
            else if (slide.highlightRow > i) slide.highlightRow--;
          }
        })
      );
      b.title = '删除该行';
      tr.insertCell().append(b);
    }
  }
  grid.append(table);
  box.append(grid);
  const bar = div('row');
  bar.append(
    btn('＋ 行', () =>
      change(() => {
        if (chart) {
          c.labels.push('类别 ' + (c.labels.length + 1));
          c.series.forEach((a) => a.values.push(0));
        } else slide.rows.push(slide.rows[0].map(() => '—'));
      })
    )
  );
  if (chart ? c.series.length < 4 : slide.rows[0].length < 14)
    bar.append(
      btn('＋ 列', () =>
        change(() => {
          if (chart) {
            c.series.push({ name: '系列 ' + (c.series.length + 1), values: c.labels.map(() => 0) });
            delete c.highlight;
          } else {
            slide.rows.forEach((r, i) => r.push(i ? '—' : '列名'));
            delete slide.widths;
            delete slide.align;
          }
        })
      )
    );
  if (rows[0].length > 2)
    bar.append(
      btn('删末列', () =>
        change(() => {
          if (chart) c.series.pop();
          else {
            slide.rows.forEach((r) => r.pop());
            delete slide.widths;
            delete slide.align;
          }
        })
      )
    );
  bar.append(btn('粘贴数据', () => pasteSheet(slide)));
  box.append(bar);
  if (!chart || (c.kind !== 'line' && c.series.length === 1)) {
    const data = chart ? c : slide,
      key = chart ? 'highlight' : 'highlightRow';
    const choices = { '': '无强调' };
    rows.slice(1).forEach((r, i) => (choices[i + 1] = i + 1 + '　' + String(r[0]).slice(0, 24)));
    select(box, '突出显示', data[key] || '', choices, (val) =>
      optional(data, key, val ? Number(val) : null)
    );
  }
}
function pasteSheet(slide) {
  const chart = slide.type === 'chart';
  const box = dialog('从表格粘贴数据');
  box.append(
    el(
      'p',
      '在 Excel 或其他表格中选中含表头的矩形区域并复制。每行用制表符分列。' +
        (chart
          ? '首列为类别，后续每列为一组纯数值。支持 2.2% 这样的百分数。整组粘贴时将重新推断单位，同时清除之前的坐标轴与强调设置。'
          : '')
    )
  );
  const ta = el('textarea');
  ta.rows = 8;
  ta.placeholder = '类别\t第一列\t第二列\nA\t10\t30\nB\t20\t40';
  const warning = el('p', '', 'warn');
  box.append(
    ta,
    warning,
    btn(
      '替换当前数据',
      () => {
        try {
          const rows = ta.value
            .trimEnd()
            .split(/\r?\n/)
            .map((x) => x.split('\t').map((t) => t.trim()));
          if (rows.length < 2 || rows.some((r) => r.length !== rows[0].length))
            throw Error('请检查每行列数。');
          const newSlide = clone(slide);
          if (chart) {
            const [head, ...data] = rows;
            const num = (x) => {
              if (!x) return null;
              if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?%?$/.test(x)) x = x.replace(/,/g, '');
              const parts = x.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:[eE]([+-]?\d+))?(%)?$/);
              if (!parts) throw Error('无法识别数值 ' + x + '，请检查单元格和单位。');
              return Number(parts[1] + 'e' + (Number(parts[2] || 0) - (parts[3] ? 2 : 0)));
            };
            const cells = data.flatMap((row) => row.slice(1));
            const isPct = cells.some((x) => x.endsWith('%'));
            if (isPct && !cells.every((x) => x.endsWith('%')))
              throw Error('数据中混用了百分数和普通数字，请统一单位后再粘贴。');
            const decimals = isPct
              ? Math.max(1, ...cells.map((x) => x.match(/\.(\d+)%$/)?.[1].length || 0))
              : 0;
            newSlide.chart = {
              kind: slide.chart.kind,
              labels: data.map((r) => r[0]),
              series: head.slice(1).map((name, i) => ({ name, values: data.map((r) => num(r[i + 1])) })),
              format: isPct ? '0.' + '0'.repeat(Math.min(8, decimals)) + '%' : 'General',
            };
          } else {
            newSlide.rows = rows;
            delete newSlide.widths;
            delete newSlide.align;
            delete newSlide.highlightRow;
          }
          validate({ slides: [{ ...newSlide, sources: ['本地表格'] }] });
          closeDialog();
          change(() => {
            s.plan.slides[s.idx] = newSlide;
          });
        } catch (error) {
          warning.textContent = explain(error.message);
        }
      },
      'primary'
    )
  );
  ta.focus();
}
function markPrompts() {
  for (const field of document.querySelectorAll('#inspector input,#inspector textarea')) {
    field.toggleAttribute('data-prompt', field.value.includes('〔待填'));
  }
}
function content(box) {
  const a = page(),
    t = a.type;
  const top = div('row');
  top.style.marginTop = 0;
  top.append(el('h3', names[t]), el('small', '内容 ' + (s.idx + 1) + ' / ' + s.plan.slides.length));
  box.append(top);
  if (current()?.parts > 1)
    box.append(el('p', '此内容分为 ' + current().parts + ' 页。修改将应用到全部分段。', 'extra'));
  prop(box, a, 'title', '标题', 2);
  const opening = ['cover', 'section', 'closing'].includes(t);
  if (opening) {
    if (a.paper) {
      const p = a.paper;
      const layouts = {
        auto: '自动 · 浅色',
        center: a.image ? '居中 · 原图在下' : '居中 · 纯文字',
        banner: '左对齐 · 通栏',
        ...(a.image ? { columns: '左右 · 原图在右' } : {}),
        classic: '经典 · 深色',
      };
      select(box, '论文封面', Object.hasOwn(layouts, a.coverStyle) ? a.coverStyle : 'auto',
        layouts, v => optional(a, 'coverStyle', v === 'auto' ? null : v));
      if (current()?.warnings?.includes('cover-layout-fallback'))
        box.append(el('p', '所选布局放不下完整标题或原图，已自动调整。', 'extra'));
      prop(box, p, 'name', '方法、模型或论文简称', 0, '选一个名称，无简称时用论文题名');
      prop(box, p, 'institution', '主要单位', 0, '首要单位的常用简称');
      prop(box, p, 'venue', '会议、期刊或预印本平台', 0, '如 ICLR，未核实可留空');
      prop(box, p, 'year', '年份', 0, '如 2026');
      prop(box, p, 'keyLine', '关键句（选填）', 1, '一句话，中文不超过 28 字');
      box.append(el('p', '论文信息排成一行。完整署名、论文编号和实验数据放在备注或出处中。', 'extra'));
    } else {
      prop(box, a, 'subtitle', '副标题', 2, '选填');
      if (t !== 'section') prop(box, a, 'author', '作者或演讲者', 1, '选填');
      if (t === 'cover') box.append(btn('改用论文封面', () => change(() => {
        optional(a, 'notes', [a.notes, a.subtitle, a.author].filter(Boolean).join('\n\n'));
        delete a.subtitle;
        delete a.author;
        delete a.coverStyle;
        a.paper = { name: '〔待填·方法或论文简称〕' };
      })), el('p', '原副标题和署名会移到备注，可撤销。', 'extra'));
    }
    if (t !== 'section') imageField(box, a);
  } else prop(box, a, 'summary', '引言', 2, '用一句话交代背景，选填');
  if (t === 'equation') {
    const source = s.assets.get(a.sourceCrop);
    if (source) {
      const im = el('img');
      im.src = source.data;
      im.alt = '原式截图';
      im.style.width = '100%';
      box.append(im);
      select(
        box,
        '公式核验',
        a.verified ? 'yes' : 'no',
        { no: '待核对 · 显示原式', yes: '已核对 · 采用源码' },
        (v) => (a.verified = v === 'yes')
      );
    }
    field(
      box,
      'LaTeX 公式',
      a.latex || '',
      (v) => {
        optional(a, 'latex', v);
        if (a.sourceCrop) {
          a.verified = false;
          if (a.mathMode === 'native') a.mathMode = 'auto';
        }
      },
      { id: 'latex', rows: 4, hint: '例如 \\frac{a}{b}' }
    );
    box.append(el('p', '分式、矩阵、求和和上下标均可预览。直接输入公式，不需要 $ 分隔符。', 'extra'));
    if (source)
      box.append(
        btn('核对完成，使用当前公式', () =>
          change(() => {
            a.verified = true;
          })
        )
      );
    prop(box, a, 'eqNumber', '式号（不含括号）', 1);
    prop(box, a, 'body', '符号或推导说明', 4);
    select(
      box,
      '公式导出方式',
      a.mathMode || 'auto',
      { auto: '优先 Office 原生公式', native: '要求原生可编辑', image: '高清预览图与源码' },
      (v) => (a.mathMode = v)
    );
    imageField(box, a);
  }
  if (t === 'text') {
    field(
      box,
      '正文 · 段落间空一行',
      a.paragraphs.join('\n\n'),
      (v) =>
        (a.paragraphs = v
          .split(/\n\s*\n/)
          .map((x) => x.trim())
          .filter(Boolean)),
      { rows: 9 }
    );
  }
  if (t === 'metric') {
    prop(box, a, 'value', '关键数字', 1);
    prop(box, a, 'label', '指标与单位', 2);
    prop(box, a, 'body', '解释', 3);
    imageField(box, a);
  }
  if (t === 'comparison') {
    blockFields(box, a.left, '左侧');
    blockFields(box, a.right, '右侧');
  }
  if (t === 'diagram') {
    const { kind, rows } = a.diagram;
    const labels = kind === 'flow' ? ['步骤', '操作说明']
      : ['条件', kind === 'parallel' ? '操作' : '成功 + 与失败 -（各行等长）', '结果'];
    rows.forEach((row, i) => row.forEach((v, j) =>
      field(box, (i + 1) + ' · ' + labels[j], v, value => row[j] = value, { rows: 1 })));
  }
  if (t === 'steps') {
    a.steps.forEach((item, i) => {
      const bar = blockFields(box, item, '步骤 ' + (i + 1));
      if (a.steps.length > 2) bar.append(btn('删除步骤', () => change(() => a.steps.splice(i, 1))));
    });
    box.append(
      btn(
        '＋ 添加步骤',
        () => change(() => a.steps.push({ heading: '下一步', body: '填写这一步的操作和依据。' })),
        'link'
      )
    );
  }
  if (t === 'figure') {
    imageField(box, a, true);
    prop(box, a, 'body', '正文', 3);
    select(
      box,
      '图文布局',
      a.side || 'auto',
      { auto: '自动', left: '图片在左', right: '图片在右' },
      (v) => (a.side = v)
    );
  }
  if (t === 'pair')
    a.figures.forEach((f, i) => {
      const card = div('panel');
      card.append(el('strong', i ? '右侧照片' : '左侧照片'));
      imageField(card, f, true);
      prop(card, f, 'label', '图下标题', 2);
      box.append(card);
    });
  if (t === 'chart') {
    const c = a.chart;
    select(box, '图表类型', c.kind, { column: '柱形图', bar: '条形图', line: '折线图' }, (v) => {
      c.kind = v;
      if (v === 'line') delete c.highlight;
    });
    select(
      box,
      '数值格式',
      c.format || 'General',
      {
        General: '自动',
        0: '整数',
        '0.0': '一位小数',
        '0.00': '两位小数',
        '0%': '百分数',
        '0.0%': '百分数 · 一位小数',
        '0.00%': '百分数 · 两位小数',
        '#,##0': '千分位',
        ...(c.format ? { [c.format]: c.format } : {}),
      },
      (v) => (c.format = v)
    );
    box.append(
      el('p', '单元格填原始数值。百分数 2.2% 对应 0.022。可左右滚动，或从表格批量粘贴。', 'extra')
    );
    blockGrid(box, a);
    const details = el('details');
    details.append(el('summary', '坐标轴与数值标签'));
    select(
      details,
      '显示数值',
      String(c.showValues ?? 'auto'),
      { auto: '自动', true: '显示', false: '隐藏' },
      (v) => optional(c, 'showValues', v === 'auto' ? undefined : v === 'true')
    );
    number(details, c, 'axisMin', '下限', undefined, 'any').removeAttribute('min');
    number(details, c, 'axisMax', '上限', undefined, 'any').removeAttribute('min');
    box.append(details);
    if (a.insight) blockFields(box, a.insight, '图旁解读');
    box.append(
      btn(
        a.insight ? '移除图旁解读' : '＋ 添加图旁解读',
        () =>
          change(() => {
            if (a.insight) delete a.insight;
            else a.insight = { heading: '核心结论', body: '解释读者需要关注的变化。' };
          }),
        'link'
      )
    );
  }
  if (t === 'table') {
    box.append(el('p', '第一行为表头。按内容自动分配列宽，长表会重复表头。', 'extra'));
    blockGrid(box, a);
    field(
      box,
      '相对列宽',
      a.widths?.join(' ') || '',
      (v) =>
        optional(
          a,
          'widths',
          v.trim()
            ? v
                .trim()
                .split(/[,，\s]+/)
                .map(Number)
            : undefined
        ),
      { hint: '留空自动计算，如 2 3 1' }
    );
  }
  if (!opening) {
    prop(box, a, 'caption', '图注或补充说明', 2);
    prop(box, a, 'credit', '页脚来源', 1, '省略时使用全局页脚');
  }
  box.append(el('hr'));
  field(
    box,
    '参考来源 · 每行一条',
    (a.sources || []).join('\n'),
    (v) =>
      (a.sources = v
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean)),
    { id: 'sources', rows: 4, hint: '填写论文页码、图号或实验记录' }
  );
  box.append(
    el(
      'p',
      opening ? '讲稿和出处写入备注。' : '导出前需要标明出处。现场讨论可写明是本次提出的问题。',
      'extra'
    )
  );
  number(box, a, 'duration', '指定本页讲解秒数');
}
function compareVariants() {
  const output = dialog('比较本页版式');
  output.append(el('p', '相同文稿在当前字体下的两种排法。可在设计面板撤销或保留原版。', 'extra'));
  const grid = div('variant-grid');
  output.append(grid);
  for (const on of [false, true]) {
    const wrap = div(''),
      mini = div('mini');
    grid.append(wrap);
    wrap.append(el('b', on ? '优化后' : '原版'), mini);
    try {
      const copy = clone(s.plan);
      copy.optimize = on;
      delete copy.slides[s.idx].locked;
      const deck = compile(copy, s.assets),
        p =
          deck.pages.find((q) => q.sourceIndex === s.idx && q.part === s.part) ||
          deck.pages.find((q) => q.sourceIndex === s.idx);
      draw(mini, p, deck.theme);
      wrap.append(
        btn(on ? '应用优化' : '保留原版', () => {
          closeDialog();
          change(() => {
            if (on) {
              s.plan.optimize = true;
              delete page().locked;
            } else page().locked = true;
          });
        })
      );
    } catch (err) {
      wrap.append(el('small', explain(err.message), 'warn'));
    }
  }
}
function design(box) {
  const plan = s.plan,
    theme = themes[plan.theme || 'atlas'] || themes.atlas;
  box.append(el('h3', '整套演示文稿'), el('p', '这里的设置会应用到整套文稿。', 'extra'));
  const a = page();
  const switcher = btn(
    plan.optimize ? '已启用优化 · 恢复原排版' : '优化整份汇报',
    () =>
      change(() => {
        plan.optimize = !plan.optimize;
      }),
    'primary'
  );
  switcher.id = 'optimize';
  box.append(switcher);
  select(
    box,
    '放映画面高度',
    String(plan.screen || 720),
    { 720: '720p · 标准', 1080: '1080p · 全高清', 2160: '2160p · 4K' },
    (v) => (plan.screen = Number(v))
  );
  if (plan.optimize && a.type === 'chart' && !a.locked && s.deck?.report.direction) {
    box.append(
      el('h3', '全篇系列配色'),
      el('p', '同名系列共用一种颜色。替换原图或修改实验条件后，请复核配色。', 'extra')
    );
    for (const item of a.chart.series) {
      const norm = (t) => t.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
      const entry = s.deck.report.direction.series.find((q) => norm(q.name) === norm(item.name));
      if (!entry) continue;
      field(
        box,
        item.name +
          (entry.reason === 'legend'
            ? ' · 取自原图图例' +
              (entry.lineStyle === 'dashed' ? ' · 虚线' : entry.lineStyle === 'solid' ? ' · 实线' : '')
            : entry.reason === 'source'
              ? ' · 根据原图说明'
              : ''),
        '#' + entry.color,
        (v) => {
          plan.seriesColors = [
            ...(plan.seriesColors || []).filter((q) => norm(q.name) !== norm(item.name)),
            { name: item.name, color: v },
          ];
        },
        { type: 'color' }
      );
    }
    if (plan.seriesColors?.length)
      box.append(btn('恢复自动系列配色', () => change(() => delete plan.seriesColors)));
  }
  box.append(el('h3', '本页布局'));
  select(
    box,
    '排版策略',
    a.locked ? 'locked' : 'auto',
    { auto: '跟随整套设置', locked: '保持原始版式' },
    (v) => (a.locked = v === 'locked')
  );
  if (a.type === 'cover' && !a.paper && plan.optimize && !a.locked && (!a.image || a.coverAsset)) {
    select(
      box,
      '封面构图',
      a.coverStyle || 'auto',
      {
        auto: '根据题目与图源选择',
        ...(a.coverAsset ? { plate: '原文图版' } : {}),
        classic: '大字起题',
        columns: '双栏标题',
        center: '居中问句',
        banner: '通栏标题',
      },
      (v) => optional(a, 'coverStyle', v === 'auto' ? null : v)
    );
    if (a.coverAsset)
      box.append(
        el(
          'small',
          '题图来自原文第 ' +
            a.coverAsset.page +
            ' 页图 ' +
            a.coverAsset.figure +
            '。选择文字版式后仍会保留题图素材。'
        )
      );
  }
  if ((a.image || a.figures) && a.type !== 'equation')
    select(
      box,
      '图片用途',
      a.imageUse || 'evidence',
      { evidence: '论文图像 · 保留原幅', decorative: '装饰性照片' },
      (v) => (a.imageUse = v)
    );
  if (
    plan.optimize &&
    !a.locked &&
    ['figure', 'comparison', 'chart', 'table', 'metric', 'text'].includes(a.type)
  ) {
    select(
      box,
      '候选布局',
      a.variant || 'auto',
      {
        auto: '自动选择',
        balanced: '均衡',
        focus: '突出重点',
        airy: '增加间距',
        compact: '紧凑',
        original: '基准',
      },
      (v) => optional(a, 'variant', v === 'auto' ? null : v)
    );
  }
  if (a.type !== 'equation') {
    const compare = btn('并排比较原版和优化版', compareVariants);
    compare.id = 'variants';
    box.append(compare);
  }
  const cur = current(),
    r = s.deck?.report.pages[pos()];
  if (cur?.visual)
    box.append(
      el(
        'p',
        cur.visual.label +
          ' · ' +
          Math.max(cur.visual.candidates.length, cur.imageLayout?.evaluated || 0) +
          ' 个候选 · 版式评分 ' +
          cur.visual.score +
          ' 分',
        'extra'
      )
    );
  if (r?.pictures?.length)
    for (const p of r.pictures)
      box.append(
        el(
          'p',
          p.original.join(' × ') + ' px　放大比例 ' + p.zoom + '×。' + p.recommendation + '。',
          'extra'
        )
      );
  box.append(el('hr'));
  const color = field(
    box,
    '强调色',
    plan.accent ? '#' + plan.accent.replace('#', '') : '#' + theme.accent,
    (v) => (plan.accent = v),
    { type: 'color' }
  );
  const buttons = div('row');
  buttons.append(
    btn('读取 PPTX 配色', () =>
      upload('.pptx', async (file) => {
        const rgb = await readPalette(file);
        change(() => (plan.accent = rgb));
        notify('已读取第一个主题的强调色。');
      })
    ),
    btn('恢复主题色', () => change(() => delete plan.accent))
  );
  box.append(
    buttons,
    el('p', '从本地模板提取首个 RGB 强调色。保留当前版式和字体，必要时提高文字对比度。', 'extra')
  );
  const list = {
    '': '根据系统选择',
    'PingFang SC': '苹方',
    'Microsoft YaHei': '微软雅黑',
    'Noto Sans CJK SC': '思源系 Noto Sans CJK SC',
    'Songti SC': '宋体',
    Arial: 'Arial',
    Georgia: 'Georgia',
  };
  for (const [key, title] of [
    ['font', '正文字体'],
    ['headingFont', '标题字体'],
  ]) {
    if (plan[key] && !list[plan[key]]) list[plan[key]] = plan[key];
    select(box, title, plan[key] || '', list, (v) => optional(plan, key, v));
  }
  box.append(el('p', '当前系统首选中文字体为 ' + preferred + '。请在演讲电脑上安装相同字体。', 'extra'));
  prop(box, plan, 'footer', '全局页脚', 2);
  prop(box, plan, 'author', '文档属性中的作者', 1);
  number(box, plan, 'minutes', '预计时长（分钟）');
  number(box, plan, 'slideCount', '指定总页数');
  number(box, plan, 'maxSlides', '最多页数');
  box.append(el('p', '页数留空时自动分页。如果超出指定页数，会提示调整内容。', 'extra'));
}
function report(box) {
  box.append(el('h3', '排版检查'));
  if (s.bad) {
    box.append(el('p', s.bad, 'warn'));
    const k = s.errorAt >= 0 ? s.errorAt : s.missing[0];
    if (k !== undefined)
      box.append(
        btn(
          '前往问题内容',
          () => {
            s.tab = 'content';
            go(k);
          },
          'link'
        )
      );
    if (!s.deck) return;
  }
  const d = s.deck,
    r = d.report;
  const stats = div('metrics');
  const min = d.pages.map((p) => p.minBodyPt).filter(Boolean);
  for (const [title, val] of [
    ['实际页数', r.slideCount + ' 页'],
    ['新增续页', r.slideCount - r.inputCount + ' 页'],
    ['最小正文', min.length ? Math.min(...min) + ' 磅' : '无正文'],
    ['含讲稿', r.pages.filter((p) => p.notes).length + ' 页'],
  ]) {
    const cell = div();
    cell.append(el('small', title), el('strong', val));
    stats.append(cell);
  }
  box.append(
    stats,
    el(
      'p',
      '已检查文字与表格框的位置、正文下限及纯色背景对比度。图注、页脚和坐标标注单独计量。',
      'extra'
    )
  );
  if (r.timingSeconds) box.append(el('p', '预计讲解 ' + clock(r.timingSeconds), 'extra'));
  r.warnings
    .filter((w) => !r.pageWarnings?.some((q) => q.code === w))
    .forEach((w) => box.append(el('p', warnMsg(w), 'warn')));
  box.append(
    btn(
      '下载逐页报告',
      () =>
        saveBlob(
          bookName() + '-检查.json',
          new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' })
        ),
      'link'
    )
  );
  box.append(
    el('p', '编辑器按当前系统字体预览。请在放映设备上复核最终 PPTX 的字体、图表及原文数据。', 'extra'),
    el('hr')
  );
  r.pages.forEach((p, i) => {
    const b = btn('', () => go(p.input - 1, p.part), 'audit');
    b.append(el('b', p.page + '　' + p.title));
    b.append(
      el(
        'small',
        [
          label(d.pages[i]),
          p.minBodyPt ? p.minBodyPt + ' 磅起' : '',
          p.sources + ' 条来源',
          p.notes ? '有备注' : '无讲稿',
        ]
          .filter(Boolean)
          .join(' · ')
      )
    );
    if (p.visual)
      b.append(
        el(
          'small',
          p.visual.label +
            ' · ' +
            Math.max(p.visual.candidates.length, p.imageLayout?.evaluated || 0) +
            ' 个候选，版式评分 ' +
            p.visual.score +
            ' 分'
        )
      );
    if (p.imageLayout)
      b.append(
        el('small', '最大放大倍数 ' + p.imageLayout.originalScale + '× → ' + p.imageLayout.scale + '×')
      );
    if (p.formula)
      b.append(
        el(
          'small',
          { native: 'Office 原生公式与兼容图', image: '公式图与可修改源码', original: '原始裁图' }[
            p.formula.mode
          ]
        )
      );
    for (const pic of p.pictures) {
      const q = pic.analysis;
      if (!q) continue;
      const detail = [
        q.sourcePage ? '原文第 ' + q.sourcePage + ' 页' : '',
        q.detail ? '局部图' : '',
        q.medianPx != null ? '字号中位数约 ' + q.medianPx + ' px' : '',
        q.tickPx != null ? '刻度约 ' + q.tickPx + ' px' : '',
        q.worstZoom ? '最大位图倍率 ' + q.worstZoom + '×' : '',
        q.detailCount ? '生成时附 ' + q.detailCount + ' 页局部图' : '',
        q.context
          ? '保留全图定位，' + (q.context.mode === 'dashed' ? '虚线跨区' : '连线延续至相邻区域')
          : '',
        q.gain ? '局部放大 ' + q.gain + '×' : '',
        q.alternateSource?.status === 'accepted'
          ? '另版原文核验 ' +
            q.alternateSource.tiles +
            ' 格，' +
            q.alternateSource.improvedTiles +
            ' 格有更高分辨率'
          : '',
        q.alternateSource?.status === 'rejected' ? '另版原文未匹配，保留原图' : '',
        q.tableRecovery
          ? '核验表 ' + q.tableRecovery.table + (q.tableAdded ? '，已附原生图表' : '，可放宽页数后重绘')
          : '',
        q.rasterAudit?.status === 'recovered' ? '已核实同一份 PDF 的高清同图' : '',
        q.grid ? '原图第 ' + q.grid.row + ' 行，取第 ' + q.grid.columns.join('、') + ' 列' : '',
        q.legend?.entries?.length
          ? '原图图例（' +
            q.legend.method +
            '） ' +
            q.legend.entries
              .map(
                (a) =>
                  a.label +
                  ' #' +
                  a.color +
                  (a.style === 'dashed' ? ' 虚线' : ' 实线') +
                  (a.layout === 'endpoint' ? ' 端点直标' : '')
              )
              .join('，')
          : '',
        q.legend?.status === 'unavailable' ? '本地文字识别不可用，请核对位图图例' : '',
        q.recovered ? '已回源重取' : '',
      ].filter(Boolean);
      if (detail.length) b.append(el('small', detail.join(' · ')));
    }
    for (const g of (r.glyphs || []).filter((g) => g.page === p.page))
      b.append(
        el(
          'small',
          g.field + ' · ' + g.char + ' ' + g.code + ' · ' + (g.fallback || g.face || g.font),
          'warn'
        )
      );
    p.warnings.forEach((w) => b.append(el('small', warnMsg(w), 'warn')));
    box.append(b);
  });
}
function inspector() {
  const panel = $('inspector');
  const keep = panel.dataset.current === s.idx + '/' + s.tab ? panel.scrollTop : 0;
  panel.replaceChildren();
  ({ content, design, report })[s.tab](panel);
  panel.dataset.current = s.idx + '/' + s.tab;
  panel.scrollTop = keep;
}
const templates = {
  equation: [
    '可编辑 LaTeX、式号与推导',
    { latex: 'N = \\frac{H W}{P^2}', body: '解释变量含义或计算步骤。' },
  ],
  cover: ['标题、署名与可选题图', { subtitle: '副标题' }],
  section: ['进入一个新问题', {}],
  text: ['段落自动换行或分页', { paragraphs: ['写下最重要的结论。', '用一段证据解释它。'] }],
  metric: ['用一个数字讲清变化', { value: '0%', label: '指标名称与统计范围' }],
  diagram: [
    '用对照图解释不同处理的结果',
    { diagram: { kind: 'parallel', rows: [['原方案', '原先如何处理', '留下什么困难'], ['新方案', '改变了哪个操作', '解决了什么困难']] } },
  ],
  steps: [
    '按顺序解释方法与过程',
    {
      steps: [
        { heading: '第一步', body: '说明操作。' },
        { heading: '第二步', body: '解释判断标准。' },
      ],
    },
  ],
  comparison: [
    '并列比较两个观点',
    {
      left: { heading: '左侧观点', body: '写下依据。' },
      right: { heading: '右侧观点', body: '写下依据。' },
    },
  ],
  chart: [
    '原生可编辑图表',
    {
      chart: {
        kind: 'column',
        labels: ['甲', '乙'],
        series: [{ name: '演示数据', values: [1, 2] }],
        format: '0',
      },
    },
  ],
  table: [
    '自动分配列宽和重复表头',
    {
      rows: [
        ['指标', '数据', '说明'],
        ['名称', '—', '填写条件'],
      ],
    },
  ],
  figure: ['选择一张本地图片', {}],
  pair: ['并排展示两张本地图片', {}],
  closing: ['结论与下一步', {}],
};
$('add').onclick = () => {
  const box = dialog('添加内容'),
    cards = div('opts');
  box.append(cards);
  for (const [type, [hint, base]] of Object.entries(templates)) {
    option(cards, names[type], hint, () => {
      const model = { type, title: '填写标题', ...clone(base) };
      if (!['figure', 'pair'].includes(type)) {
        closeDialog();
        insert(model);
        return;
      }
      const input = el('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg';
      input.multiple = type === 'pair';
      input.onchange = async () => {
        try {
          if (input.files.length !== (type === 'pair' ? 2 : 1)) throw Error('请同时选择两张图片。');
          const figs = [];
          for (const f of input.files) {
            const pic = await decodeImage(f),
              name =
                'images/' +
                crypto.randomUUID() +
                (pic.data.startsWith('data:image/png') ? '.png' : '.jpg');
            const label = f.name.replace(/\.[^.]+$/, '');
            s.assets.set(name, pic);
            figs.push({ alt: label, image: name, label });
          }
          if (type === 'figure') {
            delete figs[0].label;
            Object.assign(model, figs[0]);
          } else model.figures = figs;
          closeDialog();
          insert(model);
        } catch (e) {
          message('无法添加图片', e.message);
        }
      };
      input.click();
    });
  }
};
async function replaceProject(project, origin) {
  const next = await project;
  clearTimeout(s.timer);
  Object.assign(s, next, {
    origin,
    idx: 0,
    part: 1,
    tab: 'content',
    dirty: false,
    undo: [],
    redo: [],
    group: null,
  });
  closeDialog();
  refresh(true, true);
  document.title = bookName() + ' · Research PPT ' + version;
}
function guard(fn) {
  if (!s.dirty) return fn();
  const box = dialog('要切换文稿吗？');
  box.append(el('p', '当前更改只在本次窗口中保留。可以先保存项目，再打开其他文稿。'));
  const bar = div('row');
  bar.append(
    btn('返回', closeDialog),
    btn('放弃更改并继续', () => {
      closeDialog();
      fn();
    }),
    btn(
      '保存当前项目',
      () => {
        closeDialog();
        $('save').click();
      },
      'primary'
    )
  );
  box.append(bar);
}
function starterDialog(key) {
  const spec = starters[key];
  const box = dialog('新建' + spec.name);
  const form = div('start-form');
  const title = fieldValue('汇报题目', 'text', '', '输入你希望显示在封面的题目');
  const minutes = fieldValue('预计时长（分钟）', 'number', String(spec.minutes));
  minutes.min = 1;
  minutes.max = 600;
  const warning = el('p', '', 'warn');
  function fieldValue(label, type, value, hint) {
    const shell = el('label', undefined, 'field'),
      input = el('input');
    input.type = type;
    input.value = value;
    input.placeholder = hint || '';
    input.autocomplete = 'off';
    shell.append(el('span', label), input);
    form.append(shell);
    return input;
  }
  const make = btn(
    '开始起稿',
    async () => {
      try {
        if (!title.value.trim()) throw Error('请先填写汇报题目。');
        if (!Number.isInteger(+minutes.value) || +minutes.value < 1 || +minutes.value > 600)
          throw Error('请输入 1 到 600 之间的整数分钟。');
        const plan = createStarter(key, title.value.trim(), +minutes.value);
        validate(plan, { allowMissingSources: true });
        await replaceProject({ plan, assets: new Map() }, spec.name + '草稿');
        s.dirty = true;
        refresh();
      } catch (e) {
        warning.textContent = explain(e.message);
      }
    },
    'primary'
  );
  form.onkeydown = (e) => {
    if (!e.isComposing && e.key === 'Enter') {
      e.preventDefault();
      make.click();
    }
  };
  box.append(
    el('p', spec.description),
    form,
    el('p', '用你的材料替换「待填」内容并注明出处。可调整页序、添加图表或删去不需要的页。'),
    warning,
    make
  );
  title.focus();
}
function outlineDialog() {
  const box = dialog('粘贴 Markdown 提纲');
  box.append(el('p', '一级标题作为封面，二级标题开启新页。段落之间空一行，可插入 Markdown 表格。'));
  const area = el('textarea');
  area.rows = 11;
  area.placeholder =
    '# 研究问题\n汇报人\n\n## 主要发现\n第一条结论\n\n具体的证据\n> 来源：论文第 3 页\n> 备注：解释实验条件。';
  const warning = el('p', '', 'warn');
  box.append(
    area,
    warning,
    btn(
      '生成预览',
      async () => {
        try {
          const plan = parseOutline(area.value, '提纲.md');
          validate(plan);
          if (imagesUsed(plan).length) throw Error('如需本地图片，请从“打开”同时选择 .md 与对应图片。');
          await replaceProject({ plan, assets: new Map() }, '本地提纲');
          s.dirty = true;
          refresh();
        } catch (e) {
          warning.textContent = explain(e.message);
        }
      },
      'primary'
    )
  );
}
$('begin').onclick = () =>
  guard(() => {
    const box = dialog('新建文稿'),
      opts = div('opts');
    box.append(opts);
    option(opts, '空白文稿', '从封面开始，按需添加新页。', () =>
      replaceProject(
        {
          plan: {
            version: 2,
            optimize: true,
            language: 'zh-CN',
            slides: [{ type: 'cover', title: '未命名研究汇报' }],
          },
          assets: new Map(),
        },
        '新文稿'
      )
    );
    option(opts, '粘贴 Markdown', '按标题、段落、步骤和表格排版。', outlineDialog);
    const guided = div('opts'),
      demos = div('opts');
    box.append(el('h3', '按场景起稿'), guided, el('h3', '打开完整示例'), demos);
    for (const [key, spec] of Object.entries(starters)) {
      option(guided, spec.name, spec.description, () => starterDialog(key));
    }
    if (examples.night)
      option(demos, '地球的夜晚在变亮吗？', '9 页论文精读 · 地图、照片和原生图表', () =>
        replaceProject(loadExample(examples, 'night'), '本地示例')
      );
    option(demos, '论文笔记校验实验', '4 页小型实验复盘 · 兼容旧版输入', () =>
      replaceProject(loadExample(examples, 'scholar'), '本地示例')
    );
  });
$('open').onclick = () => guard(() => $('importer').click());
async function loadFiles(files) {
  try {
    await replaceProject(importFiles(files), '本地文稿');
  } catch (e) {
    message('无法打开文稿', explain(e.message));
  }
}
$('importer').onchange = (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) loadFiles(files);
};
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault();
  const files = [...e.dataTransfer.files];
  guard(() => loadFiles(files));
});
$('save').onclick = async () => {
  refresh(false);
  try {
    validate(s.plan, { allowMissingSources: true });
    const draft = !!s.bad;
    const snapshot = clone(s.plan);
    const file = await bundle(snapshot, s.assets);
    saveBlob(bookName() + '.zip', file);
    if (JSON.stringify(snapshot) === JSON.stringify(s.plan)) s.dirty = false;
    s.origin = draft ? '草稿已导出' : '项目已导出';
    refresh(false);
    notify(
      draft ? '已保存草稿。下次打开可继续补全内容和来源。' : '已生成项目包，下次点“打开”即可继续。'
    );
  } catch (e) {
    message('请先补全文稿', explain(e.message));
  }
};
$('export').onclick = async () => {
  refresh(false);
  if (s.bad) return selectTab('report');
  const deck = s.deck,
    filename = bookName();
  s.exporting = true;
  $('export').disabled = true;
  set('export', '正在生成…');
  try {
    const bytes = await exportDeck(deck, 'uint8array');
    saveBlob(
      filename + '.pptx',
      new Blob([bytes], {
        type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      })
    );
    notify('已生成 ' + deck.pages.length + ' 页 PPTX。要继续编辑，请另存项目。');
  } catch (e) {
    message('导出未完成', e.message);
  } finally {
    s.exporting = false;
    set('export', '导出 PPTX');
    $('export').disabled = !!s.bad;
  }
};
$('help').onclick = () => {
  const box = dialog('使用 Research PPT');
  for (const v of [
    '打开本地 JSON、Markdown 或项目 ZIP。使用图片时，请同时选择图片文件。请先将 PDF 原文整理成标有出处的提纲。',
    '「新建」提供论文精读、实验复盘和学位答辩提纲。填写题目与时长后，逐页用真实证据替换待填项。',
    '在右侧修改文本、数据与图片。页面过长时自动分段。选择“设计”可限制页数、改字体或读取 PPTX 的强调色。',
    '点击“检查”核对正文、来源和时长。图表与文字按浏览器字体预览，放映前请在目标电脑的 PowerPoint 中复查。',
    '“保存项目”会下载包含 presentation.json 和图片的 ZIP。来源未填完也可以保存草稿。文稿仅保留在当前窗口中，关闭前请保存。此页面不请求服务器，也不把文稿上传到网络。',
    '快捷键　← 和 → 翻页，Esc 退出放映，⌘ 或 Ctrl 加 S 保存项目。',
  ])
    box.append(el('p', v));
  const details = el('details');
  details.append(
    el('summary', '示例来源与开源组件'),
    el(
      'p',
      (examples.night
        ? '夜间灯光研究来自 Kyba 等，Science Advances (2017)，doi.org/10.1126/sciadv.1701528。论文原图按 CC BY-NC 4.0 展示，仅用于非商业示例。首尾照片来自 NASA。完整图注与出处见每页备注。'
        : '') + '笔记实验来自公开仓库 Galaxy-Dawn/claude-scholar 的指定快照。'
    )
  );
  details.append(el('pre', examples.notices || 'PptxGenJS、JSZip、Chart.js。完整声明见发行包。'));
  box.append(details);
};
document.addEventListener('keydown', (e) => {
  if ($('modal').open || e.isComposing) return;
  const edit = e.target.matches('input,textarea,select,[contenteditable]');
  const meta = e.metaKey || e.ctrlKey;
  if (meta && e.key.toLowerCase() === 's') {
    e.preventDefault();
    $('save').click();
    return;
  }
  if (edit) return;
  if (meta && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    $(e.shiftKey ? 'redo' : 'undo').click();
    return;
  }
  if (e.key === 'Escape' && !$('focus').hidden) {
    play(false);
    return;
  }
  if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !$('focus').hidden)) {
    e.preventDefault();
    jump(1);
  }
  if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
    e.preventDefault();
    jump(-1);
  }
  if (e.key === 'Home') {
    e.preventDefault();
    go(0);
  }
  if (e.key === 'End') {
    e.preventDefault();
    go(s.plan.slides.length - 1, 999);
  }
});
window.addEventListener('beforeunload', (e) => {
  if (s.dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});
replaceProject(loadExample(examples, examples.night ? 'night' : 'scholar'), '本地示例').catch((e) =>
  message('启动失败', e.message)
);
