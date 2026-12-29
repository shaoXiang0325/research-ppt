'use strict';
const { putImage, pushText, box } = require('./frame.cjs');
function contextNote(c, zh) {
  const edge = c.edges[0];
  const names = zh
    ? { top: '下半部', bottom: '上半部', left: '右侧', right: '左侧' }
    : { top: 'Lower section', bottom: 'Upper section', left: 'Right section', right: 'Left section' };
  const explain = zh
    ? {
        top: '顶部的连线与全图上半部相接。',
        bottom: '底部的连线与全图下半部相接。',
        left: '左边的连线接到全图左侧。',
        right: '右边的连线接到全图右侧。',
      }
    : {
        top: 'Follow the paths up to the upper section.',
        bottom: 'Follow the paths down to the lower section.',
        left: 'Paths continue to the left.',
        right: 'Paths continue to the right.',
      };
  return [
    names[edge],
    c.mode === 'dashed'
      ? zh
        ? '虚线跨越两个区域，请对照全图阅读。'
        : 'Dashed lines span both sections.'
      : explain[edge],
  ];
}
function showFocus(ctx, s, page, area, asset) {
  const q = s.figureReview?.[0];
  if (!q?.detail || s.body) return false;
  const { type, theme: T, zh, bodyMin } = ctx;
  if (q.context && s.locator) {
    const [part, description] = contextNote(q.context, zh);
    const inset = ctx.images(s.locator);
    const wide = Math.min(850, area.w - 266);
    const w = Math.min(300, area.w - Math.min(wide, (area.h * asset.width) / asset.height) - 38);
    const h = area.h;
    const label = type.fit(part, w, 56, 34, bodyMin, { bold: true, maxLines: 1 });
    const copy = type.fit(description, w, 150, 26, 22, { balance: true, maxLines: 4 });
    if (!label || !copy || h < 315) return false;
    const main = Math.min(wide, (h * asset.width) / asset.height);
    const gap = Math.max(36, Math.min(118, area.w - main - w));
    const x = area.x + (area.w - main - gap - w) / 2;
    const y = area.y + (area.h - h) / 2;
    const right = x + main + gap;
    const mapH = Math.min(238, h - label.h - copy.h - 46, (w * inset.height) / inset.width);
    if (mapH < 60) return false;
    putImage(page, asset, s.alt, box(x, y, main, h), 'contain', 'figure');
    const yy = y + (h - label.h - copy.h - mapH - 40) / 2;
    putImage(
      page,
      inset,
      zh ? '原图中的位置，深色边框标出当前区域。' : 'Locator highlighting this section.',
      box(right, yy, w, mapH),
      'contain',
      'locator'
    );
    pushText(page, 'group', right, yy + mapH + 23, w, label, T.accent, 'center');
    pushText(page, 'caption', right, yy + mapH + 40 + label.h, w, copy, T.text, 'center');
    page.layout = 'figure-context';
    return true;
  }
  if (q.grid) {
    const g = q.grid,
      count = g.columns.length;
    const w = Math.min(area.w, asset.width);
    const h = (w * asset.height) / asset.width;
    const gap = g.gap || 0;
    const step = (w + (gap * w) / asset.width) / count;
    const tw = w - (count - 1) * step;
    const labels = g.columns.map((n) =>
      type.fit(zh ? '第 ' + n + ' 列' : 'Col. ' + n, tw, 48, 26, 20, { bold: true, maxLines: 1 })
    );
    if (labels.some((x) => !x) || h + 70 > area.h || tw < 50) return false;
    const x = area.x + (area.w - w) / 2,
      y = area.y + (area.h - h - 56) / 2;
    putImage(page, asset, s.alt, box(x, y, w, h), 'contain', 'figure');
    labels.forEach((label, i) => {
      const bounds = g.outputBoxes?.[i],
        scale = w / asset.width;
      const center = bounds ? ((bounds[0] + bounds[2]) * scale) / 2 : i * step + tw / 2;
      pushText(page, 'group', x + center - tw / 2, y + h + 18, tw, label, T.accent, 'center');
    });
    page.layout = 'figure-samples';
    return true;
  }
  return false;
}
module.exports = { showFocus, contextNote };
