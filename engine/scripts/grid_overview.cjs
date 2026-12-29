'use strict';
const { putImage, pushText, box } = require('./frame.cjs');
// Align the sampled columns with the original, uncropped filmstrip. Cap
// oversampling when possible but never shrink a figure to an unreadable dot.
function place(ctx, s, page, area, asset) {
  const q = s.figureReview?.[0],
    g = q?.rasterAudit?.grid;
  if (
    s.body ||
    q?.detail ||
    !g ||
    !Array.isArray(g.columns) ||
    !Array.isArray(g.centers) ||
    g.columns.length !== 6 ||
    g.centers.length !== 6 ||
    !g.centers.every((x, i, a) => Number.isFinite(x) && x >= 0 && x <= 1 && (!i || x > a[i - 1])) ||
    !Number.isFinite(g.centerY) ||
    g.centerY < 0 ||
    g.centerY > 1 ||
    !Number.isInteger(g.row) ||
    g.row <= 0 ||
    g.row > 100 ||
    !g.columns.every((n) => Number.isInteger(n) && n >= 1 && n <= 100)
  )
    return false;
  const { type, theme: T, zh } = ctx;
  const ar = asset.width / asset.height;
  const w = Math.min(
    area.w - 200,
    (area.h - 66) * ar,
    Math.max(area.w * 0.65, (asset.width * 1.1 * 720) / ctx.plan.screen)
  );
  const h = w / ar,
    x = area.x + (area.w - w) / 2,
    y = area.y + (area.h - h - 51) / 2;
  if (w < 620 || h < 90 || g.centers.some((v, i, a) => i > 0 && (v - a[i - 1]) * w < 63)) return false;
  const row = type.fit(zh ? '第 ' + g.row + ' 行' : 'Row ' + g.row, 91, 42, 23, 19, {
    bold: true,
    maxLines: 1,
  });
  const labels = g.columns.map((n) => type.fit(String(n), 58, 42, 23, 20, { bold: true, maxLines: 1 }));
  if (!row || labels.some((a) => !a)) return false;
  const cy = y + h * g.centerY - row.h / 2;
  if (cy < area.y || cy + row.h > area.y + area.h) return false;
  putImage(page, asset, s.alt, box(x, y, w, h), 'contain', 'figure');
  pushText(page, 'group', x - 100, cy, 91, row, T.accent, 'right');
  labels.forEach((label, i) =>
    pushText(page, 'group', x + w * g.centers[i] - 29, y + h + 12, 58, label, T.accent, 'center')
  );
  page.layout = 'figure-indexed';
  return true;
}
module.exports = { place };
