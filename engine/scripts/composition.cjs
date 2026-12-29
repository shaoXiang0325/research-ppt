'use strict';
const { W, H, active, box, pushText, putImage, frame, pageShell, makeGroups } = require('./frame.cjs');
const { imageContrast } = require('./style.cjs');
const { fail } = require('./schema.cjs');

function titlePage(ctx, s) {
  const { type, theme: T, images } = ctx;
  const cover = s.type === 'cover' && ctx.plan.optimize && ctx.zh && !s.locked &&
    require('./front_layout.cjs').compose(ctx, s, require('./cover.cjs').questionCover);
  if (cover) return [cover];
  const asset = s.image ? images(s.image) : null;
  const closing = s.type === 'closing',
    section = s.type === 'section';
  const m = T.margin;
  const base = section ? T.light : T.dark;
  const fg = section ? T.ink : T.onDark;
  const p = pageShell(ctx, s, s.type, base);
  function stack(width, limit, max = 86) {
    const byline = s.author ? type.fit(s.author, width, 64, 21, 18, { maxLines: 2 }) : undefined;
    const subtitle = s.subtitle
      ? type.fit(s.subtitle, width, 148, Math.max(32, ctx.bodyMin), ctx.bodyMin, {
          maxLines: 3,
          balance: true,
        })
      : undefined;
    if ((s.author && !byline) || (s.subtitle && !subtitle)) return null;
    const off = (s.subtitle ? subtitle.h + 22 : 0) + (s.author ? byline.h + 34 : 0);
    const title = type.fit(
      s.title,
      width,
      limit - off,
      section ? 68 : closing && !active(ctx, s) ? 70 : max,
      section ? 45 : 55,
      { face: type.heading, bold: true, leading: 1.2, balance: true, maxLines: 4 }
    );
    if (!title) return null;
    return { title, subtitle, byline, h: title.h + off };
  }
  function arrange(dst, layout, x, y, w) {
    pushText(dst, 'title', x, y, w, layout.title, fg);
    y += layout.title.h;
    if (s.subtitle) {
      y += 22;
      pushText(dst, 'subtitle', x, y, w, layout.subtitle, section ? T.text : T.bright);
      y += layout.subtitle.h;
    }
    if (s.author) pushText(dst, 'byline', x, y + 34, w, layout.byline, fg);
  }
  const firstTryPhoto =
    !active(ctx, s) ||
    (asset && s.imageUse === 'decorative' && require('./photo.cjs').displayScale(ctx, asset, { w: W, h: H }, true) <= 1 / 0.85);
  if (asset && s.placement !== 'split' && firstTryPhoto) {
    // Try a few reading positions on an unaltered photo. Busy images get a split cover.
    for (const option of [
      { w: W - 2 * m, f: 0.24 },
      { w: W - 2 * m, f: 0.76 },
      { w: 666, f: 0.42 },
      { w: W - 2 * m, f: 0.1 },
    ]) {
      const layout = stack(option.w, 480);
      if (!layout) continue;
      const y = m + (H - 2 * m - layout.h) * option.f;
      const test = { items: [] };
      arrange(test, layout, m, y, option.w);
      let score = 0;
      try {
        score = Math.min(
          ...test.items.map((el) => {
            const w = Math.max(...el.lines.map((x) => type.width(x, el) * el.size));
            return imageContrast(asset, { ...el, w }, el.color, base);
          })
        );
      } catch {
        p.warnings.push('photo-measurement-unavailable');
        break;
      }
      if (score >= 4.5) {
        putImage(p, asset, s.alt, box(0, 0, W, H), 'cover', 'backdrop');
        p.layout = s.type + '-photo';
        p.items.push(...test.items);
        p.photo = { contrast: score };
        return [p];
      }
    }
    p.warnings.push('split-cover-for-contrast');
  }
  if (asset && active(ctx, s)) {
    if (!require('./photo.cjs').chooseInset(ctx, s, p, asset, stack, arrange)) {
      fail('Shorten the title or subtitle so the entire source image fits.');
    }
    return [p];
  }
  if (asset) {
    const w = 580,
      layout = stack(w, H - 110, 72);
    if (!layout) fail('Shorten the title or remove the cover image.');
    putImage(p, asset, s.alt, box(m + w + 44, 0, W - m - w - 44, H), 'cover', 'art');
    arrange(p, layout, m, (H - layout.h) / 2, w);
    p.layout = s.type + '-split';
    return [p];
  }
  const w = W - 2 * m;
  const layout = stack(w, H - 2 * m, ctx.theme.key === 'folio' ? 88 : 84);
  if (!layout) fail('Cover title and subtitle are too long. Keep one main idea on the cover.');
  const y = (H - layout.h) * (section ? 0.46 : T.key === 'folio' ? 0.55 : 0.47);
  arrange(p, layout, m, y, w);
  return [p];
}
function textPages(ctx, s) {
  const { type, theme: T, bodyMin } = ctx;
  const { page, area } = frame(ctx, s, 'prose');
  const compact = ctx.plan.density === 'talk' ? [34, 32] : [32, 30, 28, 26, 24];
  const choices = [];
  // Try readable styles, then split only at paragraph or line boundaries.
  for (const size of compact) {
    const spacing = Math.max(20, size * 0.78),
      runs = [];
    for (const [idx, value] of s.paragraphs.entries()) {
      const lead = idx === 0;
      const font = lead ? Math.max(size + 4, 34) : size;
      const lineHeight = font * 1.38;
      const lines = type.lines(value, area.w - 4, font, { bold: lead, balance: lead });
      const per = Math.floor((area.h - 1 - font * 0.08) / lineHeight);
      if (per < 1) continue;
      const steps = Math.ceil(lines.length / per),
        batch = Math.ceil(lines.length / steps);
      for (let j = 0; j < lines.length; j += batch) {
        const part = lines.slice(j, j + batch);
        runs.push({
          lead,
          part,
          idx,
          h: Math.ceil(part.length * lineHeight + font * 0.08),
          size: font,
          lineHeight,
          face: type.family,
          bold: lead,
        });
      }
    }
    const groups = makeGroups(
      runs.map((r) => r.h + spacing),
      area.h + spacing,
      4
    );
    if (groups) choices.push({ groups, runs, spacing, size, score: groups.length * 12 - size });
  }
  if (!choices.length) fail('No readable text layout fits. Split this slide.');
  const { runs, groups, spacing } = choices.sort((a, b) => a.score - b.score)[0];
  return groups.map(([l, r], n) => {
    const p = n ? frame(ctx, s, 'prose').page : page;
    const subset = runs.slice(l, r);
    const h = subset.reduce((sum, a) => sum + a.h, 0) + spacing * (subset.length - 1);
    let y = area.y + (area.h - h) * 0.4;
    for (const a of subset) {
      pushText(
        p,
        a.lead ? 'lead' : 'body',
        area.x,
        y,
        area.w - 4,
        { size: a.size, lines: a.part, h: a.h, lineHeight: a.lineHeight, face: a.face, bold: a.bold },
        a.lead ? T.accent : T.text
      );
      y += a.h + spacing;
    }
    if (subset.length === 1 && subset[0].part.length === 1) p.layout = 'statement';
    return p;
  });
}

function metricPage(ctx, s) {
  const { type, theme: T, images, bodyMin } = ctx;
  const { page, area } = frame(ctx, s, 'metric');
  const photo = s.image ? images(s.image) : null;
  // A portrait often leaves unused horizontal space. Fit the annotation first,
  // then search for a slightly wider text column or a smaller display number.
  // Body text never goes below the venue floor and evidence is never cropped.
  const shares = photo ? [0.45, 0.5, 0.55, 0.6] : s.body ? [0.46, 0.4, 0.52, 0.56] : [0.46, 0.66, 1];
  const candidates = [];
  let labelAvailable = false;
  for (const share of shares) {
    const width = area.w * share;
    const bodyWidth = photo ? width : area.w - width - 52;
    const label = type.fit(s.label, width, area.h * 0.36, Math.max(31, bodyMin), bodyMin, {
      bold: true,
      balance: true,
      maxLines: 2,
    });
    if (!label) continue;
    labelAvailable = true;
    const columnLimit = photo ? area.h - label.h - 45 - 76 : area.h;
    const body = s.body
      ? type.fit(s.body, bodyWidth, columnLimit, photo ? Math.max(27, bodyMin) : 35, bodyMin, {
          balance: true,
        })
      : null;
    if (s.body && !body) continue;
    const allowable = Math.min(area.h * 0.6, area.h - label.h - (photo && body ? body.h + 45 : 8));
    const metric = type.fit(s.value, width, allowable, 148, 61, {
      bold: true,
      maxLines: 1,
      leading: 1.15,
    });
    if (!metric) continue;
    const score = metric.size + (body?.size || 0) * 2 + label.size - Math.abs(share - shares[0]) * 120;
    candidates.push({ width, metric, label, body, bodyWidth, score });
    if (share === shares[0] && metric.size >= 130) break;
  }
  if (!candidates.length)
    fail(
      !labelAvailable || !s.body
        ? 'Shorten the key number or its label.'
        : 'Shorten the explanation or the label on this number page.'
    );
  const { width, metric, label, body, bodyWidth } = candidates.sort((a, b) => b.score - a.score)[0];
  const contentH = metric.h + 8 + label.h + (photo && body ? body.h + 27 : 0);
  let top = area.y + (area.h - contentH) * 0.43;
  pushText(page, 'value', area.x, top, width, metric, T.accent);
  top += metric.h + 8;
  pushText(page, 'metric-label', area.x, top, width, label, T.ink);
  if (body)
    pushText(
      page,
      'body',
      photo ? area.x : area.x + area.w - bodyWidth,
      photo ? top + label.h + 27 : area.y + (area.h - body.h) * 0.46,
      bodyWidth,
      body,
      T.text
    );
  if (photo) {
    require('./photo.cjs').fitImage(
      ctx,
      s,
      page,
      photo,
      s.alt,
      box(area.x + width + 45, area.y, area.w - width - 45, area.h),
      'figure',
      candidates.length
    );
    page.layout = 'metric-figure';
  } else if (!body) {
    for (const a of page.items.filter((a) => ['value', 'metric-label'].includes(a.role))) {
      a.align = 'center';
      a.w = area.w;
    }
  }
  return [page];
}
function comparisonPage(ctx, s) {
  const { type, theme: T, bodyMin } = ctx;
  const { area, page } = frame(ctx, s, 'comparison');
  const w = (area.w - 78) / 2;
  const columns = [s.left, s.right];
  let chosen;
  for (let size = 34; size >= bodyMin; size -= 2) {
    const heads = columns.map((a) => type.set(a.heading, w, size + 5, { bold: true, balance: true }));
    const hh = Math.max(...heads.map((v) => v.h));
    const bodies = columns.map((a) => type.set(a.body, w, size, { balance: true }));
    const h = hh + 23 + Math.max(...bodies.map((v) => v.h));
    if (h <= area.h) {
      chosen = { h, heads, bodies, hh };
      break;
    }
  }
  if (!chosen) fail('Comparison is too dense. Limit each side to one point.');
  const y = area.y + (area.h - chosen.h) * 0.41;
  columns.forEach((item, i) => {
    const x = area.x + i * (w + 78);
    pushText(page, 'comparison-label', x, y, w, chosen.heads[i], i ? T.accent : T.ink);
    pushText(page, 'comparison-body', x, y + chosen.hh + 23, w, chosen.bodies[i], T.text);
  });
  return [page];
}
function stepsPages(ctx, s) {
  const { type, theme: T, bodyMin } = ctx;
  const { area, page } = frame(ctx, s, 'steps');
  const numberW = 78;
  const ratio = { balanced: 0.237, focus: 0.27, compact: 0.19, airy: 0.335 }[ctx.visual?.id] || 0.305;
  const headW = (area.w - numberW) * ratio,
    bodyW = area.w - numberW - headW - 38;
  const choices = [];
  for (let size = Math.max(30, bodyMin); size >= bodyMin; size -= 2) {
    const gap = Math.max(21, size);
    const items = s.steps.map((el, i) => {
      const num = type.set(String(i + 1).padStart(2, '0'), numberW, 36, { bold: true });
      const heading = type.set(el.heading, headW, size + 2, { bold: true, balance: true });
      const body = type.set(el.body, bodyW, size, { balance: !!ctx.visual });
      return { num, heading, body, h: Math.max(num.h, heading.h, body.h) };
    });
    const groups = makeGroups(
      items.map((v) => v.h + gap),
      area.h + gap,
      5
    );
    if (groups) choices.push({ size, gap, items, groups, score: groups.length * 50 - size });
  }
  if (!choices.length) fail('One method step exceeds the printable area. Shorten its explanation.');
  const { groups, items, gap } = choices.sort((a, b) => a.score - b.score)[0];
  return groups.map(([l, r], idx) => {
    const current = idx ? frame(ctx, s, 'steps').page : page;
    const subset = items.slice(l, r),
      h = subset.reduce((n, v) => n + v.h, 0);
    const delta = Math.min(55, (area.h - h) / Math.max(1, r - l - 1));
    let y = area.y + (area.h - h - delta * (r - l - 1)) * 0.45;
    for (const v of subset) {
      pushText(current, 'step-index', area.x, y, numberW, v.num, T.accent);
      pushText(current, 'step-title', area.x + numberW, y, headW, v.heading, T.ink);
      pushText(current, 'step-body', area.x + area.w - bodyW, y + 1, bodyW, v.body, T.text);
      y += v.h + delta;
    }
    return current;
  });
}
module.exports = { titlePage, textPages, metricPage, comparisonPage, stepsPages };
