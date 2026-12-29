'use strict';
// Try a second composition of the SAME full PDF evidence. Keep the embedded
// bitmap budget as well as the source aspect ratio, body minimum and footer.
const { W, H, box } = require('./frame.cjs');
const { measure } = require('./evidence.cjs');

function enlarge(ctx, s, page) {
  const q = s.figureReview?.[0];
  const image = page.items.find(a => a.type === 'image' && a.role === 'figure');
  if (s.locked || s.variant || !ctx.plan.optimize || q?.context || q?.grid || !q?.sourcePage ||
      !q.bounds || !q.sourceSha256 || !image || image.fit !== 'contain' ||
      page.items.filter(a => a.type === 'image').length !== 1 ||
      page.imageLayout?.reason !== 'preserve-frame') return false;
  const screen = ctx.plan.screen;
  const before = measure(q, image.w, screen);
  const ticks = q.detail && before.tickPx > 0 && before.tickPx * H / screen < 12;
  if (!(ticks || before.warnings.includes('small-figure-text')) ||
      before.warnings.includes('bitmap-upscale')) return false;
  const aspect = image.pixelWidth / image.pixelHeight;
  const side = s.body && aspect < 1.9;
  const margin = aspect > 3.4 ? 36 : 48;
  const width = W - 2 * margin;
  const limit = Math.min(image.pixelWidth / 0.85,
    q.worstZoom ? q.measuredWidth * 1.18 / q.worstZoom : Infinity) * H / screen;
  const items = [...page.items, ...page.after];
  const slots = ['title', 'summary', 'body', 'caption'].map(role => items.find(a => a.role === role));
  const [title, summary, body, caption] = slots;
  const refit = (item, w, max, min, lines, leading) => ctx.type.fit(s[item.role], w, 320, max, min,
    { bold: item.bold, face: item.face, balance: true, leading, maxLines: lines });
  const place = (item, style, x, y, w) =>
    Object.assign(item, style, box(x, y, w, style.h), { value: style.lines.join('\n') });
  let area;
  if (side) {
    // A side column allows the full diagram to use the vertical space
    // otherwise split between a title band, diagram, and caption band.
    const gap = 36;
    const textW = Math.round(width * .30);
    const stack = slots.filter(Boolean).map(item => {
      const style = item === title ? refit(item, textW, Math.min(title.size, 46), 43, 3, 1.22)
        : item === caption ? refit(item, textW, item.size, 20, 4, 1.34)
        : refit(item, textW, Math.max(32, ctx.bodyMin), ctx.bodyMin, 7, 1.39);
      return { item, style };
    });
    if (stack.some(part => !part.style)) return false;
    const height = stack.reduce((h, part) => h + part.style.h, (stack.length - 1) * 26);
    if (height > 590) return false;
    const left = page.layout === 'figure-left';
    const x = left ? W - margin - textW : margin;
    let y = 336 - height / 2;
    for (const { item, style } of stack) {
      place(item, style, x, y, textW);
      y += item.h + 26;
    }
    area = box(left ? margin : margin + textW + gap, 38, width - textW - gap, 596);
    page.layout = left ? 'figure-column-left' : 'figure-column-right';
  } else {
    const head = refit(title, width, Math.min(50, title.size), 43, 2, 1.18);
    const sub = summary && refit(summary, width, summary.size, ctx.bodyMin, 2, 1.30);
    const text = body && refit(body, width, Math.max(32, ctx.bodyMin), ctx.bodyMin, 3, 1.30);
    if (!head || (summary && !sub) || (body && !text)) return false;
    place(title, head, margin, 26, width);
    let top = title.y + title.h + 14, bottom = 646;
    if (summary) {
      place(summary, sub, margin, top - 6, width);
      top += summary.h + 8;
    }
    if (caption) {
      Object.assign(caption, { x: margin, y: bottom - caption.h, w: width });
      bottom = caption.y - 14;
    }
    if (body) {
      place(body, text, margin, bottom - text.h, width);
      bottom = body.y - 16;
    }
    area = box(margin, top, width, bottom - top);
    page.layout = 'figure-wide';
  }
  const w = Math.min(area.w, area.h * aspect, limit);
  if (w < image.w * 1.05) throw Error('Full-figure gain below 5% at native resolution');
  const h = w / aspect;
  const gain = w / image.w;
  Object.assign(image, box(area.x + (area.w - w)/2, area.y + (area.h - h)/2, w, h));
  const after = measure(q, image.w, screen);
  const credit = page.after.find(a => a.role === 'credit');
  if (credit) credit.x = margin;
  page.fullTitle = s.title;
  Object.assign(page.imageLayout, {
    reason: 'enlarge-labels', gain: +gain.toFixed(3), scale: +(image.w / image.pixelWidth * screen / H).toFixed(3),
    medianBefore: before.medianPx, medianAfter: after.medianPx,
    tickBefore: before.tickPx, tickAfter: after.tickPx,
  });
  return true;
}
module.exports = { enlarge };
