'use strict';
// Geometry is shared by Studio and PowerPoint. No rasterized labels or external layout service.
const { frame, box, pushText } = require('./frame.cjs');

function diagramPage(ctx, slide) {
  const { kind, rows } = slide.diagram;
  const { page, area: a } = frame(ctx, slide, 'diagram-' + kind);
  const { theme: t, type, bodyMin: min, zh } = ctx;
  const n = rows.length;
  const shape = (preset, role, x, y, w, h, color) =>
    page.items.push({ type: 'shape', preset, role, ...box(x, y, w, h), color });
  const arrow = (x, y, w) => shape('rightArrow', 'direction', x, y - 12, w, 24, t.accent);
  function label(role, value, x, mid, w, h, size, color, bold = false, align = 'left') {
    const style = type.fit(value, w, h, Math.max(min, size), min, { bold, balance: true, leading: 1.23 });
    if (!style) throw Error('Shorten ' + role + ' in ' + kind + ' diagram: ' + value.slice(0, 32));
    pushText(page, role, x, mid - style.h / 2, w, style, color, align);
  }
  if (kind === 'flow') {
    const pitch = (a.w + 32) / n, w = pitch - 32;
    const y = a.y + Math.max(0, (a.h - 312) / 2);
    const available = Math.min(a.h, 312);
    const header = Math.round((available - 86) * 0.41);
    rows.forEach(([action, detail], i) => {
      const x = a.x + pitch * i;
      label('stage', String(i + 1).padStart(2, '0'), x, y + 31, 80, 62, 44, t.accent, true);
      if (i < n - 1) arrow(x + 87, y + 31, pitch - 114);
      const h = available - header - 86;
      label('action', action, x, y + 68 + header / 2, w, header, 37, t.ink, true);
      label('effect', detail, x, y + 86 + header + h / 2, w, h, 30, t.text);
    });
  } else {
    const example = kind === 'example';
    const first = a.w * 0.215, middle = a.w * 0.34;
    const start = a.x + first + 32, end = start + middle + 92;
    let top = a.y;
    if (example) {
      label('illustration', zh ? '教学示意' : 'Illustration', a.x, top + 22, first, 44, 26, t.muted, true);
      for (const [i, item] of (zh ? ['成功', '失败'] : ['Success', 'Failure']).entries()) {
        const x = start + middle * i / 2;
        shape(i ? 'diamond' : 'ellipse', 'key', x, top + 13, 18, 18, i ? t.muted : t.accent);
        label('legend', item, x + 28, top + 22, middle / 2 - 32, 44, 25, t.text);
      }
      top += 54;
    }
    const pitch = (a.y + a.h - top) / n;
    rows.forEach(([name, input, effect], i) => {
      const y = top + pitch * (i + 0.5), height = pitch - 18;
      if (i) shape('rect', 'divider', a.x, top + i * pitch - 1, a.w, 2, t.rule);
      label('condition', name, a.x, y, first, height, 33, t.accent, true);
      if (example) {
        const step = middle / input.length, size = Math.min(32, step * 0.72);
        Array.from(input, (v, j) => shape(v === '+' ? 'ellipse' : 'diamond',
          v === '+' ? 'success' : 'failure', start + (j + 0.5) * step - size / 2, y - size / 2,
          size, size, v === '+' ? t.accent : t.muted));
      } else label('action', input, start, y, middle, height, 31, t.text);
      arrow(end - 73, y, 50);
      label('effect', effect, end, y, a.x + a.w - end, height, 32, t.ink, true);
    });
  }
  return [page];
}
module.exports = { diagramPage };
