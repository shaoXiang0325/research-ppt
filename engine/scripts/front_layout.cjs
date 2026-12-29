'use strict';
const { W, H, box, pushText, putImage, pageShell } = require('./frame.cjs');
const { contrast } = require('./style.cjs');
function choose(ctx, s, name, question) {
  const key = s.coverStyle || 'auto';
  if (key !== 'auto') return key;
  if (s.coverAsset && s.image) return 'plate';
  if (name.length >= 9) return 'banner';
  if (ctx.plan.slides.length <= 1) return 'classic';
  if (
    ctx.theme.key === 'folio' &&
    ctx.plan.slides.filter((p) => p.type === 'figure' && !p.figureReview?.[0]?.detail).length > 1
  )
    return 'classic';
  if (
    ctx.theme.key === 'folio' &&
    ctx.plan.slides.some((p) => p.type === 'metric' && p.value?.length >= 4)
  )
    return 'center';
  if (
    (ctx.theme.key === 'atlas' || ctx.plan.slides.some((p) => p.type === 'steps')) &&
    question.length <= 17
  )
    return 'columns';
  if ((s.author || '').length <= 18) return 'banner';
  return 'center';
}
function compose(ctx, s, classic) {
  if (
    s.type !== 'cover' ||
    !ctx.plan.optimize ||
    !ctx.zh ||
    s.locked ||
    s.variant ||
    (s.image && !s.coverAsset) ||
    (s.placement && s.placement !== 'auto')
  )
    return;
  const m = /^([A-Za-z][A-Za-z0-9.+-]{1,17})[ \t]+([\p{Script=Han}][^\n]{4,}[？?])$/u.exec(s.title);
  if (!m) return;
  const [, name, question] = m,
    T = ctx.theme,
    t = ctx.type,
    k = choose(ctx, s, name, question);
  const lit = T.key === 'folio',
    noct = T.key === 'orbit';
  const boost = ctx.visual?.boost || 0;
  const retry = () => classic(ctx, { ...s, image: undefined });
  if (k === 'classic') return retry();
  const dark = k === 'columns' ? !noct : k === 'banner' ? T.key !== 'folio' : noct;
  const base = dark ? T.dark : lit ? T.paper : noct ? 'F0F5F5' : T.paper;
  const ink = dark ? T.onDark : noct ? '0C2434' : T.ink;
  const highlight = dark ? T.bright : noct ? '006959' : T.accent;
  const sub = dark ? T.onDark : noct ? '253B48' : T.text;
  const light = dark ? (noct ? 'B2C4D0' : 'CCD8E2') : noct ? '49616F' : T.muted;
  const page = pageShell(ctx, s, 'cover-' + k, base);
  page.fullTitle = s.title;
  const head = { bold: true, face: t.heading, leading: 1.16, balance: true };
  function fit(value, w, h, start, end, max = 1, isTitle = false) {
    if (!value) return null;
    const fitted = t.fit(value, w, h, start, end, {
      ...(isTitle ? head : { balance: true, leading: 1.3 }),
      maxLines: max,
    });
    if (!isTitle || max !== 2 || fitted?.lines.length !== 2) return fitted;
    // Prefer a natural boundary ahead of a modal phrase or the verb
    // complement, without modifying any source characters.
    for (const m of value.matchAll(/(?:就能|才能|如何|更容易|生成|识别|找出|区分)/gu)) {
      const n = m.index;
      if (n < 4 || value.length - n < 4 || Math.max(n, value.length - n) > value.length * 0.68) continue;
      const alt = t.fit(
        value.slice(0, n) + '\n' + value.slice(n),
        w,
        h,
        start,
        Math.max(end, fitted.size - 14),
        { ...head, maxLines: 2 }
      );
      if (alt && alt.lines.join('') === value) return alt;
    }
    return fitted;
  }
  function text(role, x, y, w, fit, color, align = 'left') {
    if (fit) pushText(page, role, x, y, w, fit, color, align);
  }
  const h = (a) => a?.h || 0;
  if (k === 'plate') {
    if (!s.image || !s.coverAsset) return retry();
    const im = ctx.images(s.image),
      panorama = im.width / im.height > 2;
    const ref = s.coverAsset;
    const tag =
      '图 ' +
      ref.figure +
      (ref.part ? ' · ' + (ref.part === 'left' ? '左图' : ref.part) : '') +
      '    /    原文第 ' +
      ref.page +
      ' 页';
    const left = lit;
    // Re-evaluate the available pixels when an imported project changes screens.
    function plate(x, y, w, h) {
      const ratio = Math.min(w / im.width, h / im.height, (1.14 * H) / (ctx.plan.screen || H));
      const width = im.width * ratio,
        height = im.height * ratio;
      putImage(
        page,
        im,
        s.alt,
        box(x + (w - width) / 2, y + (h - height) / 2, width, height),
        'contain',
        'art'
      );
    }
    if (panorama) {
      const w = 1100;
      const a = fit(name, 355, 111, 82, 56, 1, true);
      const b = fit(question, w - 365, 100, 51, 39, 1, true);
      const c = fit(s.subtitle, w - 330, 60, 32, ctx.bodyMin, 1);
      const d = fit(s.author, w - 340, 50, 21, 17);
      const info = fit(tag, 290, 35, 18, 16);
      if (!a || !b || (s.subtitle && !c) || (s.author && !d) || !info) return;
      const l = 90;
      text('cover-subject', l, 29, 355, a, highlight);
      text('title', l + 365, 29 + (a.h - b.h) / 2, w - 365, b, ink, 'right');
      plate(l, 149, w, 396);
      text('subtitle', l, 574, w - 330, c, sub);
      text('byline', l, 641, w - 340, d, light);
      text('credit', l + w - 290, 641, 290, info, light, 'right');
      page.layout = 'cover-panorama';
    } else {
      const sw = 570,
        iw = 502,
        ix = left ? 76 : W - 76 - iw;
      const sx = left ? W - 76 - sw : 76;
      const a = fit(name, sw, 147, 115 + boost, 71, 1, true);
      const b = fit(question, sw, 161, 60 + boost, 45, 2, true);
      const c = fit(s.subtitle, sw, 144, 34, ctx.bodyMin, 3);
      const d = fit(s.author, sw, 94, 22, 17, 3);
      const info = fit(tag, iw, 40, 18, 16);
      const total = h(a) + 18 + h(b) + 28 + h(c);
      if (!a || !b || !info || (s.subtitle && !c) || (s.author && !d) || total + h(d) > 566) return;
      const y = 68 + (575 - total - h(d)) * 0.27;
      text('cover-subject', sx, y, sw, a, highlight);
      text('title', sx, y + a.h + 18, sw, b, ink);
      text('subtitle', sx, y + a.h + b.h + 46, sw, c, sub);
      text('byline', sx, 634 - h(d), sw, d, light);
      plate(ix, 82, iw, iw);
      text('credit', ix, 606, iw, info, light, 'center');
      page.layout = left ? 'cover-plate-left' : 'cover-plate-right';
    }
  } else if (k === 'columns') {
    const l = 74,
      sw = 460,
      r = 600,
      w = W - r - 74;
    const a = fit(name, sw, 211, 152 + boost, 74, 1, true);
    const b = fit(question, w, 205, 71 + boost, 50, 2, true);
    const c = fit(s.subtitle, w, 154, 34, ctx.bodyMin, 3);
    const d = fit(s.author, W - l * 2, 78, 24, 17, 2);
    if (!a || !b || (s.subtitle && !c) || (s.author && !d)) return retry();
    const y = 320 - (h(b) + 35 + h(c)) / 2;
    text('cover-subject', l, 301 - a.h / 2, sw, a, highlight);
    text('title', r, y, w, b, ink);
    text('subtitle', r, y + b.h + 35, w, c, sub);
    text('byline', l, 639 - h(d), W - 2 * l, d, light);
  } else if (k === 'banner') {
    const l = 82,
      w = W - 2 * l;
    const a = fit(name, w, 260, 204 + boost, 82, 1, true);
    const b = fit(question, w, 154, 64 + boost, 48, 2, true);
    const c = fit(s.subtitle, w, 105, 34, ctx.bodyMin, 2);
    const d = fit(s.author, w, 70, 23, 17, 2);
    if (!a || !b || (s.subtitle && !c) || (s.author && !d) || h(a) + h(b) + h(c) + h(d) > 512)
      return retry();
    const y = 652 - h(b) - h(c) - 21;
    text('cover-subject', l, 85 + h(d), w, a, highlight);
    text('title', l, y, w, b, ink);
    text('subtitle', l, y + h(b) + 21, w, c, sub);
    text('byline', l, 53, w, d, light);
  } else if (k === 'center') {
    const l = 76,
      w = W - 2 * l;
    const a = fit(name, w, 108, 74, 50, 1, true);
    const b = fit(question, w, 202, 84 + boost, 57, 2, true);
    const c = fit(s.subtitle, w, 103, 36, ctx.bodyMin, 2);
    const d = fit(s.author, w, 70, 23, 17, 2);
    if (!a || !b || (s.subtitle && !c) || (s.author && !d)) return retry();
    const y = 365 - (b.h + 28 + h(c)) / 2;
    text('cover-subject', l, 88, w, a, highlight, 'center');
    text('title', l, y, w, b, ink, 'center');
    text('subtitle', l, y + b.h + 28, w, c, sub, 'center');
    text('byline', l, 640 - h(d), w, d, light, 'center');
  } else return retry();
  if (page.items.some((a) => a.type === 'text' && contrast(a.color, base) < 4.5))
    return s.coverAsset ? undefined : retry();
  return page;
}
module.exports = { compose, choose };
