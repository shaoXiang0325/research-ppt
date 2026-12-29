'use strict';
// CLI-only boundary. Every intermediate is private. Projects contain local
// evidence and measurements, never the source PDF or an absolute path.
const fs = require('node:fs'),
  path = require('node:path'),
  { runPython, failure } = require('./local-tools.cjs');
const { fileImages } = require('./platform.cjs');
// Quote only an unambiguous panel description from the existing script.
// Reuse the original panel name and locator when a match is uncertain.
function detailText(s, q, sub, zh, count) {
  const raw = sub.label || '';
  if (sub.grid) {
    const { row, columns, tile, repeat } = sub.grid;
    const caption = zh
      ? '原图第 ' +
        row +
        ' 行，每格 ' +
        tile +
        ' × ' +
        tile +
        ' 像素。按原始像素放大 ' +
        repeat +
        ' 倍。'
      : 'Row ' +
        row +
        ', ' +
        tile +
        ' × ' +
        tile +
        ' pixels per sample. Integer enlargement ×' +
        repeat +
        '.';
    const rowText = (s.alt || '')
      .split(/[。！？]/u)
      .find(
        (x) =>
          (x.includes('第' + row + '行') ||
            (row <= 10 && x.includes('第' + '零一二三四五六七八九十'[row] + '行'))) &&
          x.length <= 34
      );
    return {
      title: zh
        ? '第 ' + row + ' 行的 ' + columns.length + ' 个阶段'
        : 'Row ' + row + ' in ' + columns.length + ' stages',
      summary: zh && rowText ? rowText + '。' : undefined,
      caption,
    };
  }
  if (sub.context && sub.context.axis === 'y') {
    return {
      title:
        s.title.length <= 19
          ? s.title
          : zh
            ? '原文第 ' + q.sourcePage + ' 页的结构图'
            : 'Structure on page ' + q.sourcePage,
    };
  }
  if (!zh)
    return {
      title: 'Page ' + q.sourcePage + ' · Detail ' + (q.details.indexOf(sub) + 1) + ' of ' + count,
    };
  const group = raw.replace('局部', '');
  let fallback = { title: '原文第 ' + q.sourcePage + ' 页 · ' + raw };
  const rows = [s.body, s.caption, s.alt, s.summary].filter(Boolean);
  if (/^上排|^下排/.test(raw)) {
    for (const line of rows) {
      const pair = line.match(/上排(?:是|为|展示)([^，。]{1,16})，下排(?:是|为|展示)([^，。]{1,16})/u);
      if (!pair) continue;
      const title = pair[raw.startsWith('上') ? 1 : 2] + ' · ' + group;
      const legend = rows
        .flatMap((r) => r.split('。'))
        .find((t) => t.length < 40 && /线(?:表示|代表|为)/u.test(t) && !/[上下]排/.test(t));
      return { title, ...(legend ? { caption: legend + '。' } : {}) };
    }
  }
  if (count !== 2 || !/^左侧|^右侧/.test(raw)) return fallback;
  const side = raw[0];
  for (const line of rows) {
    if (!/左[图侧]/u.test(line) || !/右[图侧]/u.test(line)) continue;
    const clause = line.match(new RegExp(side + '[图侧](?:中，|是|为)([^，。]{3,24})[，。]', 'u'));
    if (clause && !/^(?:其|这|该|而|但)/u.test(clause[1]) && !/右图|左图/u.test(clause[1]))
      return { title: clause[1].trim() };
  }
  if (q.layers.length === 4 && q.bounds && sub.bounds) {
    const fraction = (sub.bounds[2] - sub.bounds[0]) / (q.bounds[2] - q.bounds[0]);
    if (fraction > 0.44 && fraction < 0.56)
      for (const line of rows) {
        const seq = line.match(/从左到右依次(?:为|是)([^。]{5,60})。/u)?.[1].split(/[、和与]/u);
        if (seq?.length === 4 && seq.every((w) => w.length > 0 && w.length < 10))
          return { title: (side === '左' ? seq.slice(0, 2) : seq.slice(2)).join('与') };
      }
  }
  return fallback;
}

function reviewFigures(plan, input, paper, report, temp, expand, sourcePdf) {
  if (!/\.json$/i.test(input)) throw Error('--paper requires the JSON slide plan and the original PDF.');
  if (!/\.pdf$/i.test(paper) || !fs.statSync(paper).isFile()) throw Error('Choose a local paper PDF.');
  if (!plan.optimize) throw Error('Use --optimize with --paper. Omit --paper for original layouts.');
  const dir = path.join(temp, 'review');
  const stub = path.join(temp, 'first.json');
  fs.writeFileSync(stub, JSON.stringify(report), { flag: 'wx' });
  const args = [
    path.resolve(input),
    stub,
    path.resolve(paper),
    dir,
  ];
  if (sourcePdf) {
    if (!/\.pdf$/i.test(sourcePdf) || !fs.statSync(sourcePdf).isFile())
      throw Error('Choose a local PDF for --source-pdf.');
    args.push('--source-pdf', path.resolve(sourcePdf));
  }
  const result = runPython('paper', args, {
    encoding: 'utf8',
    timeout: 150000,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (result.status !== 0)
    throw Error(
      'PDF figure review failed. Check Python 3 and PyMuPDF. ' +
        failure(result)
    );
  const raw = JSON.parse(fs.readFileSync(path.join(dir, 'review.json'), 'utf8'));
  const base = fileImages(path.dirname(path.resolve(input))),
    generated = fileImages(dir);
  const staged = new Map();
  function store(file, producer) {
    const id = (producer === base ? 'base/' : 'review/') + file;
    if (staged.has(id)) return staged.get(id);
    const { data } = producer(file);
    const target = 'src-' + (staged.size + 1) + (data.startsWith('data:image/png;') ? '.png' : '.jpg');
    fs.writeFileSync(path.join(temp, target), Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'), {
      flag: 'wx',
    });
    staged.set(id, target);
    return target;
  }
  const expanded = structuredClone(plan),
    slides = [],
    origins = [],
    max = plan.maxSlides || 250;
  let free = expand || plan.slideCount === undefined ? Math.min(250, max) - report.slideCount : 0;
  let recovered = 0,
    additional = 0;
  for (const [i, s] of expanded.slides.entries()) {
    const rows = raw.figures.filter((q) => q.input === i + 1),
      assets = s.image ? [s] : s.figures || [];
    const children = [];
    if (s.locator) s.locator = store(s.locator, base);
    if (s.sourceCrop) s.sourceCrop = store(s.sourceCrop, base);
    const review = [];
    for (const [slot, obj] of assets.entries()) {
      const q = rows.find((e) => e.slot === slot && e.image === obj.image);
      let target = store(obj.image, base);
      if (q && !s.locked && q.replacement) {
        target = store(q.replacement.file, generated);
        recovered++;
      }
      obj.image = target;
      if (!q || !['figure', 'pair'].includes(s.type)) continue;
      const proposed = q.details || [];
      const use =
        !s.locked &&
        proposed.length > 0 &&
        proposed.length <= free &&
        (!s.duration || s.duration >= proposed.length + 1);
      const baseReview = {
        slot,
        kind: q.kind,
        rasterAudit: q.rasterAudit,
        alternateSource: q.alternateSource,
        tableRecovery: q.tableRecovery,
        legend: q.legend,
        sourcePage: q.sourcePage,
        bounds: q.bounds,
        measuredWidth: q.shown[0],
        medianPx: q.medianPx,
        smallPx: q.smallPx,
        tickPx: q.tickPx,
        textCount: q.textCount,
        worstZoom: q.worstZoom,
        layers: q.layers,
        warnings: q.warnings.slice(),
        recovered: !!q.replacement,
        sourceSha256: raw.sourceSha256,
        detailCount: use ? proposed.length : 0,
        availableDetails: proposed.length,
      };
      if (proposed.length && !use) baseReview.warnings.push('detail-budget');
      review.push(baseReview);
      const table = q.tableRecovery;
      if (table && !s.locked && !proposed.length) {
        if (free > 0 && (!s.duration || s.duration >= 2)) {
          const slide = require('./source_detail.cjs').tableSlide(table, s, plan);
          if (slide) {
            children.push(slide);
            free--;
            baseReview.tableAdded = true;
          }
        } else baseReview.warnings.push('detail-budget');
      }
      if (!use) continue;
      free -= proposed.length;
      for (const [j, sub] of proposed.entries()) {
        const zh = (plan.language || 'zh').startsWith('zh');
        const name = zh ? sub.label : 'Detail ' + (j + 1) + ' of ' + proposed.length;
        const heading = detailText(s, q, sub, zh, proposed.length);
        const guide = require('./source_detail.cjs').styleGuide(q.legend, zh);
        if (guide && !sub.grid && !sub.context && (heading.caption || '').length + guide.length < 53)
          heading.caption = (heading.caption || '') + guide;
        const desc = zh
          ? '原图局部，完整图见前面的总览页。'
          : 'Detail from the full figure on the overview slide.';
        const slide = {
          type: 'figure',
          ...heading,
          alt: (name + ' · ' + obj.alt).slice(0, 1000),
          image: store(sub.file, generated),
          imageUse: 'evidence',
          sources: [...(s.sources || [])],
          notes: [
            s.title,
            desc,
            zh ? '原文第 ' + q.sourcePage + ' 页。' : 'PDF page ' + q.sourcePage + '.',
          ].join(' '),
          figureReview: [
            {
              slot: 0,
              sourcePage: q.sourcePage,
              grid: sub.grid,
              context: sub.context,
              gain: sub.gain,
              kind: sub.sourceType || q.kind,
              sourceSha256: raw.sourceSha256,
              bounds: sub.bounds,
              measuredWidth:
                sub.measuredWidth || (Math.min(1120, (430 * sub.width) / sub.height) * raw.screen) / 720,
              medianPx: sub.medianPx,
              smallPx: sub.smallPx,
              textCount: sub.textCount || 0,
              tickPx: sub.tickPx || null,
              worstZoom: sub.worstZoom || 0,
              layers: sub.layers || [],
              warnings: sub.warnings || [],
              detail: true,
              detailCount: 0,
            },
          ],
        };
        if (sub.locator) slide.locator = store(sub.locator, generated);
        if (sub.context || sub.grid) slide.notes += [heading.caption, s.notes].filter(Boolean).join(' ');
        if (s.credit) slide.credit = s.credit;
        children.push(slide);
      }
    }
    if (review.length) s.figureReview = review;
    if (s.duration && children.length) {
      const d = s.duration;
      [s, ...children].forEach(
        (p, j) =>
          (p.duration = Math.floor(d / (1 + children.length)) + (j < d % (1 + children.length) ? 1 : 0))
      );
    }
    additional += children.length;
    slides.push(s, ...children);
    [s, ...children].forEach((p, j) => origins.push({ input: i + 1, detail: j }));
  }
  const front = slides[0];
  let cover;
  if (front?.type === 'cover' && !front.image && !front.locked && !front.placement && !front.variant) {
    cover = { choice: 'typography' };
    const art = raw.cover;
    if (
      art &&
      (front.sources || []).length < 50 &&
      !slides.some((slide) =>
        (slide.image ? [slide] : slide.figures || []).some(
          (obj) => fileImages(temp)(obj.image).data === generated(art.file).data
        )
      )
    ) {
      const ref = 'PDF p. ' + art.page + ' / Fig. ' + art.figure + (art.part ? ' · ' + art.part : '');
      const coverAsset = { page: art.page, figure: art.figure, part: art.part, sha256: art.sha256 };
      Object.assign(front, {
        image: store(art.file, generated),
        alt: ref + ' / ' + art.caption,
        imageUse: 'evidence',
        coverAsset,
        sources: [...(front.sources || []), ref + ' / ' + art.caption],
      });
      cover = { ...coverAsset, bounds: art.bounds, xref: art.xref, choice: 'source-panel' };
    }
  }
  expanded.slides = slides;
  if (additional && expanded.slideCount !== undefined) expanded.slideCount += additional;
  return {
    plan: expanded,
    root: temp,
    summary: {
      sha256: raw.sourceSha256,
      screen: raw.screen,
      alternate: raw.figures.map((q) => q.alternateSource).filter(Boolean),
      tableDetails: slides.filter((s) => s.figureReview?.some((q) => q.tableAdded)).length,
      cover,
      measured: raw.figures.length,
      recovered,
      additional,
      origins,
    },
  };
}
module.exports = { reviewFigures, detailText };
