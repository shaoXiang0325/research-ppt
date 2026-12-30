'use strict';
const { fail } = require('./schema.cjs');
const { contrast } = require('./style.cjs');

const W = 1280,
  H = 720;
const px = (x) => Math.round(x * 100) / 100;
const box = (x, y, w, h) => ({ x: px(x), y: px(y), w: px(w), h: px(h) });
function pushText(page, role, x, y, w, style, color, align = 'left') {
  if (!style) fail('No room for ' + role + '. Shorten it or move detail to speaker notes.');
  const { lines, ...rest } = style;
  const item = {
    type: 'text',
    role,
    ...box(x, y, w, style.h),
    ...rest,
    lines,
    value: lines.join('\n'),
    color,
    align,
  };
  page.items.push(item);
  return item;
}
function putImage(page, asset, alt, area, fit = 'contain', role = 'figure') {
  const { width, height } = asset,
    scale = Math.min(area.w / width, area.h / height);
  const w = width * scale,
    h = height * scale;
  const rect =
    fit === 'contain' ? box(area.x + (area.w - w) / 2, area.y + (area.h - h) / 2, w, h) : area;
  const el = {
    type: 'image',
    role,
    ...rect,
    data: asset.data,
    pixelWidth: width,
    pixelHeight: height,
    alt,
    fit,
  };
  if (width < el.w * 0.85 || height < el.h * 0.85) page.warnings.push('low-image-resolution');
  page.items.push(el);
  return el;
}
const rectsOverlap = (a, b, tol = 1) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > tol &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > tol;
function pageShell(ctx, sl, layout, background = ctx.theme.paper) {
  return {
    type: sl.type,
    layout,
    background,
    items: [],
    warnings: [],
    duration: sl.duration || null,
    notes: sl.notes,
    sources:
      sl.credit && ['cover', 'section', 'closing'].includes(sl.type)
        ? [...sl.sources, sl.credit]
        : sl.sources,
  };
}
function frame(ctx, sl, layout) {
  const { theme: T, type, bodyMin } = ctx,
    m = T.margin,
    w = W - 2 * m;
  const page = pageShell(ctx, sl, layout);
  const heading = type.fit(sl.title, w, 154, T.heading, 43, {
    bold: true,
    balance: true,
    face: type.heading,
    leading: 1.22,
    maxLines: 2,
  });
  const head = pushText(page, 'title', m, 45, w, heading, T.ink);
  let top = head.y + head.h + 18;
  if (sl.summary) {
    const sub = type.fit(sl.summary, w, 100, Math.max(29, bodyMin), bodyMin, { maxLines: 2 });
    top += pushText(page, 'summary', m, top, w, sub, T.text).h + 6;
  }
  top += 19;
  const credit = sl.credit || ctx.plan.footer;
  let bottom = credit ? 630 : 650;
  let caption;
  if (sl.caption) {
    caption = type.fit(sl.caption, w, 78, 23, 20, { maxLines: 2 });
    if (!caption)
      fail('Caption exceeds two lines. Keep its interpretation visible and move detail to notes.');
    bottom -= caption.h + 20;
  }
  if (bottom - top < 198)
    fail('Too little space for the main evidence. Shorten title, summary or caption.');
  // Append the caption after the evidence to preserve reading order.
  page.after = [];
  if (caption) pushText({ items: page.after }, 'caption', m, bottom + 22, w, caption, T.muted);
  if (credit)
    pushText(
      { items: page.after },
      'credit',
      m,
      662,
      w - 146,
      type.fit(credit, w - 146, 32, 18, 16, { maxLines: 1 }),
      T.muted
    );
  return { page, area: box(m, top, w, bottom - top), top, bottom };
}
function finish(ctx, page, i, total) {
  if (page.after) page.items.push(...page.after);
  delete page.after;
  const T = ctx.theme;
  if (!['cover', 'closing', 'section'].includes(page.type)) {
    const folio =
      page.parts > 1
        ? (ctx.zh ? '分段 ' : 'Part ') + page.part + '/' + page.parts + '     ' + (i + 1)
        : String(i + 1);
    if (page.parts > 1) {
      const credit = page.items.find((a) => a.role === 'credit');
      if (credit) {
        const available = W - T.margin * 2 - 228;
        const reflow = ctx.type.fit(credit.value, available, 32, 18, 16, { maxLines: 1 });
        if (!reflow) fail('Shorten credit to make room for the continuation number.');
        Object.assign(credit, reflow, { w: available });
      }
    }
    const span = page.parts > 1 ? 204 : 92;
    pushText(
      page,
      'folio',
      W - T.margin - span,
      660,
      span,
      ctx.type.set(folio, span, 18, { bold: true }),
      T.muted,
      'right'
    );
  }
  const notes = page.notes;
  const sources = page.sources.length
    ? (ctx.zh ? '资料来源' : 'Sources') +
      '\n' +
      page.sources.map((v, k) => '[' + (k + 1) + '] ' + v).join('\n')
    : '';
  page.speech = notes;
  page.notes = [notes, sources].filter(Boolean).join('\n\n');
  page.pageNumber = i + 1;
  page.title =
    page.fullTitle || page.items.find((a) => a.role === 'title')?.lines.join(ctx.zh ? '' : ' ') || '';
  page.warnings = [...new Set(page.warnings)];
  const min = ctx.bodyMin;
  for (const [n, a] of page.items.entries()) {
    if (
      ![a.x, a.y, a.w, a.h].every(Number.isFinite) ||
      a.x < -0.1 ||
      a.y < -0.1 ||
      a.w <= 0 ||
      a.h <= 0 ||
      a.x + a.w > W + 0.1 ||
      a.y + a.h > H + 0.1
    )
      fail('Page ' + (i + 1) + ' element outside slide: ' + a.role);
    if (a.role === 'backdrop') continue;
    for (const b of page.items.slice(0, n))
      if (b.role !== 'backdrop' && rectsOverlap(a, b))
        fail('Page ' + (i + 1) + ' overlap: ' + a.role + ' and ' + b.role);
    if (a.type === 'text') {
      for (const line of a.lines) {
        if (ctx.type.width(line, a) * a.size > a.w + 0.2)
          fail('Page ' + (i + 1) + ' text too wide: ' + a.role);
      }
      if (
        !['folio', 'credit', 'caption', 'byline', 'continuation', 'group', 'eyebrow'].includes(a.role) &&
        a.size < min &&
        a.role !== 'title'
      )
        fail('Body text below the minimum');
      if (!page.photo && [a.color, a.emphasis?.color].some(c => c && contrast(c, page.background) < 4.49))
        fail('Insufficient text contrast in ' + a.role);
    }
  }
  page.minBodyPt = Math.min(
    ...page.items
      .filter(
        (a) =>
          (a.type === 'text' &&
            ![
              'title',
              'folio',
              'credit',
              'caption',
              'byline',
              'continuation',
              'group',
              'eyebrow',
            ].includes(a.role)) ||
          a.type === 'table'
      )
      .map((a) => a.size * 0.75)
  );
  if (!Number.isFinite(page.minBodyPt)) page.minBodyPt = null;
  return page;
}
function makeGroups(units, room, maxItems = 1000) {
  // Balance continuation pages by minimizing unused space. Do not split a row.
  const N = units.length,
    score = Array(N + 1).fill(Infinity),
    next = Array(N).fill(0);
  score[N] = 0;
  for (let i = N - 1; i >= 0; i--) {
    let h = 0;
    for (let j = i; j < N && j < i + maxItems; j++) {
      h += units[j];
      if (h > room + 0.01) break;
      const val = 100 + (1 - h / room) ** 2 + score[j + 1];
      if (val < score[i]) {
        score[i] = val;
        next[i] = j + 1;
      }
    }
  }
  if (!Number.isFinite(score[0])) return null;
  const groups = [];
  for (let k = 0; k < N; k = next[k]) groups.push([k, next[k]]);
  return groups;
}
function active(ctx, slide) {
  return ctx.plan.optimize === true && !slide.locked;
}
module.exports = {
  active,
  W,
  H,
  px,
  box,
  pushText,
  putImage,
  frame,
  pageShell,
  finish,
  makeGroups,
  rectsOverlap,
};
