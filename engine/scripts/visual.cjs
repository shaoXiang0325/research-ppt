'use strict';
// Candidate generation is deterministic and offline. Measure the same font
// runs that are exported. No content generation, image substitution or trimming.
const { W, box, finish } = require('./frame.cjs');
const { contrast, coverPalette } = require('./style.cjs');

const variants = [
  // Label, extra body size, line spacing, title delta, table, pad, ticks, axis gap
  ['original', '基准排版', 'Baseline', 0, 1.34, 0, 0, 0, 0, 0],
  ['balanced', '均衡排版', 'Balanced', 2, 1.39, 0, 2, 0, 1, 2],
  ['focus', '放大重点', 'Emphasis', 5, 1.36, 0, 4, 1, 3, 2],
  ['airy', '宽松留白', 'Open spacing', 1, 1.51, -1, 0, 5, 1, 12],
  ['compact', '紧凑排版', 'Compact', 0, 1.3, -4, 0, -1, 0, 0],
].map(([id, zh, en, boost, leading, head, tableBoost, padding, tickBoost, labelGap]) => ({
  id,
  zh,
  en,
  boost,
  leading,
  head,
  tableBoost,
  padding,
  tickBoost,
  labelGap,
}));
const clamp = (x) => Math.min(100, Math.max(0, x));
const round = (x) => Math.round(x * 10) / 10;
const average = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const controls = new Set([
  'cover-subject',
  'title',
  'summary',
  'folio',
  'credit',
  'caption',
  'eyebrow',
  'byline',
]);
const items = (p) => [...p.items, ...(p.after || [])];
const compact = (t) => t.replace(/\s/gu, '');

function styleContext(ctx, v) {
  const src = ctx.type;
  const opts = (o) => ({ science: true, balance: true, ...o });
  const type = {
    ...src,
    lines: (t, w, sz, o) => src.lines(t, w, sz, opts(o)),
    set: (t, w, sz, o) => src.set(t, w, sz, opts(o)),
    fit: (t, w, h, max, min, o) => src.fit(t, w, h, max, min, opts(o)),
  };
  if (v.id === 'original') return { ...ctx, type };
  return { ...ctx, type, theme: { ...ctx.theme, heading: ctx.theme.heading + v.head }, visual: v };
}

// Compare meaningful content, not XML object counts. Line endings can change,
// but category labels, series, values, sources, order and numerical formats may not.
function signature(pages) {
  return JSON.stringify(
    pages.map((p) => [
      p.notes,
      p.sources,
      items(p).map((a) => {
        if (a.type === 'text') return [a.role, compact(a.value)];
        if (a.type === 'image') return [a.role, a.alt, a.pixelWidth, a.pixelHeight];
        if (a.type === 'chart') return [a.kind, a.format, a.labels, a.series, a.highlight, a.showValues];
        if (a.type === 'table')
          return [a.values.map((r) => r.map(compact)), a.highlight, a.firstRow, a.lastRow, a.align];
        if (a.type === 'shape') return [a.role, a.preset, a.color];
        return [a.type, a.role];
      }),
    ])
  );
}
function contentArea(ctx, p) {
  const top = items(p).find((a) => a.role === 'summary') || items(p).find((a) => a.role === 'title');
  const cap = items(p).find((a) => a.role === 'caption');
  const b = cap ? cap.y - 22 : items(p).some((a) => a.role === 'credit') ? 630 : 650;
  const y = top.y + top.h + (top.role === 'title' ? 37 : 25);
  return box(ctx.theme.margin, y, W - 2 * ctx.theme.margin, b - y);
}
function text(a, shape, x, y, w) {
  Object.assign(a, shape, box(x, y, w, shape.h), { value: shape.lines.join('\n') });
}
function figures(ctx, s, p, v) {
  if (v.id === 'focus' && s.figureReview?.length &&
      require('./figure-reading.cjs').enlarge(ctx, s, p)) return;
  const a = p.items.find((a) => a.role === 'figure' && a.type === 'image');
  const b = p.items.find((a) => a.role === 'body');
  if (!a || !b || !s.body) return;
  const area = contentArea(ctx, p);
  // Always retain the fitted image and any source-resolution constraints set
  // by the photo module. Refit the text into the space it actually leaves.
  const stacked = p.layout === 'figure-wide';
  const left = a.x < b.x;
  const gap = v.id === 'airy' ? 60 : v.id === 'compact' ? 32 : 44;
  const w = stacked ? area.w : area.w - a.w - gap;
  const space = stacked ? area.h - a.h - 24 : area.h;
  if (w <= 0 || space <= 0) return;
  const shape = ctx.type.fit(s.body, w, space, 32 + v.boost, ctx.bodyMin, {
    balance: true,
    leading: v.leading,
  });
  if (!shape) return;
  if (stacked) {
    a.y = area.y + Math.max(0, area.h - a.h - shape.h - 24) * 0.5;
    text(b, shape, area.x, a.y + a.h + 24, w);
  } else {
    a.x = left ? area.x : area.x + area.w - a.w;
    const x = left ? area.x + a.w + gap : area.x;
    text(b, shape, x, area.y + (area.h - shape.h) * 0.5, w);
  }
}

function comparisons(ctx, s, p, v) {
  const area = contentArea(ctx, p);
  const heads = p.items.filter((a) => a.role === 'comparison-label');
  const bodies = p.items.filter((a) => a.role === 'comparison-body');
  const values = [s.left, s.right];
  // Horizontal pairs read well for short explanations. Also try two stacked
  // entries with shared label and description columns for longer paragraphs.
  const rows = v.id === 'compact';
  const gutter = v.id === 'airy' ? 85 : 56;
  const w = (area.w - gutter) / 2;
  const hw = rows ? Math.round(area.w * 0.34) : w;
  const bw = rows ? area.w - hw - gutter : w;
  const gap = rows ? 32 : v.id === 'airy' ? 34 : 22;
  for (let size = 34 + v.boost; size >= ctx.bodyMin; size--) {
    const titles = values.map((a) =>
      ctx.type.set(a.heading, hw, size + 6, { bold: true, balance: true })
    );
    const body = values.map((a) =>
      ctx.type.set(a.body, bw, size, { balance: true, leading: v.leading })
    );
    const hh = Math.max(...titles.map((a) => a.h));
    const heights = titles.map((a, i) => Math.max(a.h, body[i].h));
    const h = rows ? heights[0] + heights[1] + gap : hh + gap + Math.max(...body.map((a) => a.h));
    if (h > area.h) continue;
    const y = area.y + (area.h - h) * 0.49;
    for (let i = 0; i < 2; i++) {
      const x = area.x + (rows ? 0 : (w + gutter) * i);
      const pos = y + (rows && i ? heights[0] + gap : 0);
      text(heads[i], titles[i], x, pos, hw);
      text(bodies[i], body[i], rows ? x + hw + gutter : x, rows ? pos : pos + hh + gap, bw);
    }
    if (rows) p.layout = 'comparison-rows';
    return;
  }
}
function metric(ctx, s, p, v) {
  if (s.image) return;
  const area = contentArea(ctx, p);
  const value = p.items.find((a) => a.role === 'value');
  const label = p.items.find((a) => a.role === 'metric-label');
  const body = p.items.find((a) => a.role === 'body');
  const stack = !body || v.id === 'compact';
  const w = stack ? area.w : area.w * (v.id === 'airy' ? 0.45 : v.id === 'focus' ? 0.49 : 0.47);
  const bw = stack ? area.w : area.w - w - (v.id === 'airy' ? 72 : 52);
  const num = ctx.type.fit(s.value, w, area.h * 0.6, 148 + v.boost * 2, 61, {
    bold: true,
    maxLines: 1,
    leading: 1.15,
  });
  const key = ctx.type.fit(s.label, w, area.h * 0.36, 32 + v.boost, ctx.bodyMin, {
    bold: true,
    maxLines: 2,
  });
  const explanation =
    body && ctx.type.fit(s.body, bw, area.h, 35 + v.boost, ctx.bodyMin, { leading: v.leading });
  if (!num || !key || (body && !explanation)) return;
  const h = num.h + 10 + key.h + (stack && body ? 24 + explanation.h : 0);
  if (h > area.h) return;
  const y = area.y + (area.h - h) * 0.48;
  text(value, num, area.x, y, w);
  text(label, key, area.x, y + num.h + 10, w);
  if (body)
    text(
      body,
      explanation,
      stack ? area.x : area.x + area.w - bw,
      stack ? y + num.h + key.h + 34 : area.y + (area.h - explanation.h) * 0.48,
      bw
    );
  if (stack) {
    for (const a of [value, label, body].filter(Boolean)) a.align = 'center';
    p.layout = 'metric-stack';
  }
}
function prose(ctx, s, p, v) {
  const area = contentArea(ctx, p);
  const runs = p.items.filter((a) => ['lead', 'body'].includes(a.role));
  if (runs.length !== s.paragraphs.length) return;
  const width = area.w * (v.id === 'airy' ? 0.88 : 1);
  const gap = v.id === 'airy' ? 42 : 26;
  const statement = runs.length === 1;
  const shapes = runs.map((a, i) =>
    ctx.type.set(s.paragraphs[i], width, a.size + v.boost * (statement ? 4 : 1), {
      bold: a.bold,
      balance: true,
      leading: v.leading,
    })
  );
  const h = gap * (runs.length - 1) + shapes.reduce((z, a) => z + a.h, 0);
  if (h > area.h) return;
  let y = area.y + (area.h - h) * 0.47;
  for (const [i, a] of runs.entries()) {
    text(a, shapes[i], area.x, y, width);
    y += a.h + gap;
  }
}
function opening(ctx, s, p, v) {
  const headline = p.items.find((a) => a.role === 'title');
  const sub = p.items.find((a) => a.role === 'subtitle');
  const byline = p.items.find((a) => a.role === 'byline');
  const limit = 720 - 2 * ctx.theme.margin;
  const w = headline.w;
  const gap = v.id === 'airy' ? 36 : 22;
  const subtitle =
    sub &&
    ctx.type.fit(s.subtitle, w, 148, 32 + v.boost, ctx.bodyMin, {
      maxLines: 3,
      balance: true,
      leading: v.leading,
    });
  if (sub && !subtitle) return;
  const room = limit - (subtitle ? subtitle.h + gap : 0) - (byline ? byline.h + 34 : 0);
  const size = v.id === 'compact' ? 64 : v.id === 'focus' ? 92 : v.id === 'balanced' ? 78 : 70;
  const title = ctx.type.fit(s.title, w, room, size, 50, {
    face: ctx.type.heading,
    bold: true,
    leading: 1.2,
    balance: true,
    maxLines: 3,
  });
  if (!title) return;
  const y = (720 - (limit - room + title.h)) * 0.49;
  text(headline, title, headline.x, y, w);
  let bottom = y + title.h;
  if (sub) {
    text(sub, subtitle, sub.x, bottom + gap, w);
    bottom = sub.y + sub.h;
  }
  if (byline) byline.y = bottom + 34;
  // Keep the same semantic title, subtitle and byline. Let the three
  // existing themes differ in reading order, scale, colour and alignment.
  const T = ctx.theme,
    centered = T.key === 'folio' || s.type === 'closing';
  if (centered && s.type !== 'section') {
    if (s.type === 'closing' && T.key === 'atlas') {
      p.background = T.paper;
      headline.color = T.ink;
      if (sub) sub.color = T.accent;
      if (byline) byline.color = T.muted;
    } else if (s.type === 'closing' && T.key === 'orbit') {
      headline.color = T.bright;
      if (sub) sub.color = T.onDark;
    }
    for (const a of [headline, sub, byline]) if (a) a.align = 'center';
    if (byline && bottom + 74 + byline.h < 665) byline.y = bottom + 74;
    p.layout = s.type + '-center';
  } else if (s.type === 'cover' && byline && y >= byline.h + 102) {
    byline.y = Math.max(T.margin, y - byline.h - 55);
    byline.color = s.coverStyle === 'classic' ? T.bright : coverPalette(T).muted;
    headline.y += 14;
    if (sub) {
      sub.y += 23;
      sub.color = headline.color;
    }
    p.layout = 'cover-author';
  }
}
function adjust(ctx, s, pages, v) {
  if (v.id === 'original') return;
  for (const p of pages) {
    if (!s.paper && !p.fullTitle && !s.image && ['cover', 'closing', 'section'].includes(s.type))
      opening(ctx, s, p, v);
    if (s.type === 'figure') figures(ctx, s, p, v);
    if (s.type === 'comparison') comparisons(ctx, s, p, v);
    if (s.type === 'metric') metric(ctx, s, p, v);
    if (s.type === 'text' && pages.length === 1) prose(ctx, s, p, v);
  }
}

// Require the same geometric, contrast, point-size and text-width checks as
// the final writer. The disposable frame includes the footer and continuation
// label. Never mutate the selected page by appending a second footer.
function inspect(ctx, p, i, count) {
  const trial = {
    ...p,
    part: i + 1,
    parts: count,
    items: p.items.map((a) => ({ ...a })),
    after: p.after?.map((a) => ({ ...a })),
    warnings: p.warnings.slice(),
  };
  finish(ctx, trial, ctx.index + i, ctx.plan.slides.length);
  const notes = [],
    strings = trial.items.filter((a) => a.type === 'text');
  const content = trial.items.filter((a) => !controls.has(a.role));
  const body = content.filter(
    (a) => a.type === 'text' && !['value', 'step-index', 'comparison-label'].includes(a.role)
  );
  const title = strings.find((a) => a.role === 'title');
  const say = (zh, en) => notes.push(ctx.zh ? zh : en);
  const target = ctx.bodyMin + 5;
  const metric = { readability: 100, spacing: 100, hierarchy: 100, evidence: 100, alignment: 100 };
  if (body.length) {
    metric.readability -= average(body.map((a) => Math.max(0, target - a.size) * 2.8));
    metric.spacing -= average(body.map((a) => Math.abs(a.lineHeight / a.size - 1.42) * 55));
  }
  if (title) {
    const cover = ['cover', 'section', 'closing'].includes(p.type);
    metric.hierarchy -= Math.max(0, (cover ? 68 : ctx.theme.heading) - title.size) * 1.8;
    if (title.lines.length > (cover ? 2 : 1)) metric.hierarchy -= 15;
    if (title.lines.length > 2) say('标题超过两行', 'Long title');
  }
  let orphans = 0,
    splits = 0;
  for (const a of strings) {
    if (!a.lines || ['credit', 'folio'].includes(a.role)) continue;
    const lines = a.lines.filter((l) => l.trim());
    if (lines.length > 1) {
      const widths = lines.map((l) => ctx.type.width(l, a));
      if (widths[widths.length - 1] < 0.27 * Math.max(...widths)) orphans++;
      for (let n = 1; n < lines.length; n++) {
        const x = lines[n - 1],
          y = lines[n];
        if (/\d\s*个$/u.test(x) && /^百分点/u.test(y)) splits++;
        if (
          /^[，。、；）】,.;!?]/u.test(y) ||
          /(?:\d\s*[×x]|[（【(])$/u.test(x) ||
          (/\d$/.test(x) &&
            /^(?:×|[xX]\s*\d|个百分点|像素|%|％|毫秒|nm\b|px\b|pixels?\b|percentage points?\b)/iu.test(
              y
            ))
        )
          splits++;
      }
      if (a.role === 'title')
        metric.hierarchy -= 12 * (1 - Math.min(...widths) / Math.max(0.01, ...widths));
    }
  }
  if (orphans) say('部分末行过短', 'Short final line');
  if (splits) say('数值或标点断行', 'Split number, unit or punctuation');
  metric.readability -= orphans * 12 + splits * 32;
  const cols = content.filter((a) => a.role === 'comparison-body');
  if (cols.length === 2) {
    metric.alignment -= Math.min(30, Math.abs(cols[0].lines.length - cols[1].lines.length) * 12);
    if (p.layout === 'comparison-rows' && cols.every((a) => a.lines.length < 3)) metric.hierarchy -= 7;
  }
  // A full-height diagram sits beside the title rather than below it.
  if (content.length && title && !['cover', 'closing', 'section'].includes(p.type)
      && !p.layout?.startsWith('figure-column-')) {
    const area = contentArea(ctx, p);
    const before = Math.min(...content.map((a) => a.y)) - area.y;
    const after = area.y + area.h - Math.max(...content.map((a) => a.y + a.h));
    metric.spacing -= (Math.abs(before - after) / Math.max(1, area.h)) * 48;
    metric.spacing -= Math.max(0, (before + after) / Math.max(1, area.h) - 0.33) * 75;
    if (
      p.type === 'figure' &&
      p.imageLayout?.reason !== 'constrain-upscale' &&
      p.layout !== 'figure-wide'
    ) {
      const edge = Math.min(...content.map((a) => a.x)) - area.x;
      metric.alignment -= Math.min(20, Math.max(0, edge) * 0.25);
    }
    if (p.type === 'figure' && p.layout !== 'figure-wide' && content.length === 2) {
      const [a, b] = content;
      metric.alignment -= Math.abs(a.y + a.h / 2 - b.y - b.h / 2) * 0.24;
    }
  }
  let imageSlot = 0;
  for (const a of content) {
    if (a.type === 'image') {
      const analysis = ctx.plan.slides[ctx.index]?.figureReview?.find((q) => q.slot === imageSlot);
      imageSlot++;
      if (analysis) {
        const info = require('./evidence.cjs').measure(analysis, a.w, ctx.plan.screen);
        if (info.warnings.includes('small-figure-text')) {
          metric.readability -= Math.max(
            20,
            45 - (2 * (info.medianPx || info.tickPx || 0) * 720) / ctx.plan.screen
          );
          metric.evidence -= 25;
        }
        if (info.warnings.includes('bitmap-upscale'))
          metric.evidence -= Math.min(75, 25 + 25 * (info.worstZoom - 1.18));
        if (info.warnings.includes('figure-text-unverified')) metric.evidence -= 12;
      }
      const zoom = (Math.max(a.w / a.pixelWidth, a.h / a.pixelHeight) * (ctx.plan.screen || 720)) / 720;
      if (zoom > 1.18) say('原图分辨率不足', 'Low source resolution');
      metric.evidence -= Math.max(0, zoom - 1.12) * 25;
    }
    if (a.type === 'table') {
      if (a.size < ctx.bodyMin || a.widths.some((w) => !Number.isFinite(w) || w <= 0))
        throw Error('Invalid table geometry');
      if (contrast(ctx.theme.onDark, ctx.theme.header) < 4.49)
        throw Error('Insufficient contrast in table header');
      const wraps = a.values.filter((row) => row.some((v) => v.includes('\n'))).length;
      metric.readability -= Math.max(0, target - a.size) * 3.2;
      metric.spacing -= wraps * 7 + Math.max(0, 15 - a.pad) * 1.3;
      const widthInset = a.widths.map((w, k) =>
        Math.max(
          ...a.values.map(
            (r, i) =>
              (Math.max(
                ...r[k].split('\n').map((t) => ctx.type.width(t, { bold: i === 0 || i === a.highlight }))
              ) *
                a.size) /
              (w - 2 * a.pad)
          )
        )
      );
      metric.alignment -= Math.max(0, Math.max(...widthInset) - 0.87) * 70;
    }
    if (a.type === 'chart') {
      const { labelSpace, formatNumber } = require('./data.cjs');
      metric.readability -= Math.max(0, (ctx.plan.density === 'talk' ? 26 : 23) - a.labelSize) * 4;
      const nums = a.series.flatMap((x) => x.values);
      const longest = Math.max(
        ...nums.map((x) => ctx.type.width(formatNumber(x, a.format), { bold: true }) * a.labelSize)
      );
      const { span, required } = labelSpace(a.kind, a, a, a.scale, a.labelSize, longest);
      const delta = a.scale.high - a.scale.low;
      if (!(delta > 0) || a.scale.low > a.min || a.scale.high < a.max)
        throw Error('Axis excludes one or more chart values');
      if (a.showValues) {
        const room =
          (Math.min(
            a.min < 0 ? a.min - a.scale.low : Infinity,
            a.max > 0 ? a.scale.high - a.max : Infinity
          ) /
            delta) *
          span;
        if (room < required) {
          metric.evidence -= Math.min(60, 12 + 2 * (required - room));
          say('数据标签接近坐标轴', 'Value label close to plot edge');
        }
      }
      const tickSpan = span / (delta / a.scale.unit);
      if (a.kind !== 'bar') metric.spacing -= Math.max(0, 1.42 * a.labelSize - tickSpan);
    }
  }
  for (const k in metric) metric[k] = Math.round(clamp(metric[k]));
  const score = round(
    metric.readability * 0.3 +
      metric.spacing * 0.2 +
      metric.hierarchy * 0.15 +
      metric.evidence * 0.2 +
      metric.alignment * 0.15
  );
  return { score, metrics: metric, issues: [...new Set(notes)] };
}

function explain(ctx, p, base, chosen) {
  const out = [];
  const say = (zh, en) => out.push(ctx.zh ? zh : en);
  if (p.imageLayout && p.imageLayout.scale < p.imageLayout.originalScale - 0.01)
    say('降低图片放大倍数', 'Reduced image enlargement');
  if (p.imageLayout?.reason === 'enlarge-labels')
    say('保留完整原图并放大图内文字', 'Enlarged the complete figure for legibility');
  if (!base) return out;
  for (const a of p.items) {
    const b = base.items.find((x) => x.role === a.role);
    if (!b) continue;
    if (a.type === 'chart') {
      if (a.scale.low < b.scale.low || a.scale.high > b.scale.high)
        say('为数据标签留出轴距', 'Added value label clearance');
      if (a.labelSize > b.labelSize) say('增大坐标标签', 'Enlarged axis labels');
    }
    if (a.type === 'table' && a.size > b.size) say('放大表格字号', 'Enlarged table type');
    if (a.type === 'text' && !controls.has(a.role)) {
      if (a.size > b.size) say('放大重点文字', 'Increased content type');
      if (Math.abs(a.lineHeight / a.size - b.lineHeight / b.size) > 0.05)
        say('调整行距', 'Adjusted line spacing');
    }
  }
  if (p.layout !== base.layout) say('调整版式', 'Changed composition');
  if (
    chosen.id !== 'original' &&
    p.items.some((a, i) => a.type === 'text' && a.value !== base.items[i]?.value)
  )
    say('优化换行', 'Reflowed lines');
  if (!out.length && chosen.id !== 'original') say('调整留白和断行', 'Adjusted spacing and breaks');
  return [...new Set(out)];
}

function chooseLayout(ctx, s, layoutFn) {
  if (s.locked || !ctx.plan.optimize) return layoutFn(ctx, s);
  const candidates = [],
    valid = [];
  let reference, originalError;
  const singlePass = !!s.paper || s.type === 'pair' || (!!s.image && ['cover', 'closing'].includes(s.type));
  for (const v of singlePass ? variants.slice(0, 1) : variants) {
    const c = styleContext(ctx, v);
    const entry = { id: v.id, label: ctx.zh ? v.zh : v.en, score: null };
    candidates.push(entry);
    try {
      const pages = layoutFn(c, s);
      adjust(c, s, pages, v);
      const id = signature(pages);
      if (reference !== undefined && reference !== id)
        throw Error(ctx.zh ? '保留原始内容和分页' : 'Preserve content and pagination');
      const stats = pages.map((p, i) => inspect(c, p, i, pages.length));
      reference = id;
      entry.score = round(average(stats.map((x) => x.score)));
      if (singlePass && pages[0]?.imageLayout) {
        entry.label = ctx.zh ? '按图幅适配' : 'Source-aware placement';
      }
      valid.push({ entry, pages, stats });
    } catch (error) {
      if (!originalError) originalError = error;
      entry.reason = String(error?.message || error).slice(0, 200);
    }
  }
  if (!valid.length) throw originalError;
  const base = valid.find((x) => x.entry.id === 'original');
  const best = valid.reduce((a, b) => (b.entry.score > a.entry.score ? b : a));
  const requested = s.variant && valid.find((x) => x.entry.id === s.variant);
  // Within the existing tie window prefer an actual label gain to repeating
  // the preceding slide's layout. Never trade a new issue for extra width.
  const larger = s.type === 'figure' && valid.find(c =>
    c.pages[0]?.imageLayout?.reason === 'enlarge-labels' &&
    c.entry.score >= best.entry.score - 2.6 &&
    c.stats[0].issues.length <= best.stats[0].issues.length);
  const chosen = requested || larger || require('./direction.cjs').chooseAcrossDeck(ctx, s, valid, best);
  ctx.direction?.selected.push({
    input: ctx.index + 1,
    type: s.type,
    variant: chosen.entry.id,
    layout: chosen.pages[0].layout,
    reason: requested ? 'manual' : chosen === best ? 'page' : 'deck',
  });
  for (const [i, p] of chosen.pages.entries()) {
    const result = chosen.stats[i];
    const improvements = explain(ctx, p, base?.pages[i], chosen.entry);
    if (s.variant && !requested && !singlePass)
      result.issues.push(
        ctx.zh ? '指定版式不满足检查，已改用安全方案' : 'Requested layout could not be used'
      );
    p.visual = {
      ...result,
      selected: chosen.entry.id,
      label: chosen.entry.label,
      candidates,
      improvements,
    };
  }
  return chosen.pages;
}
module.exports = { chooseLayout };
