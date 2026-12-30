'use strict';
// Work in the same logical 1280 × 720 units as frame.cjs. Never decode, sharpen,
// synthesize or replace the pixels in a scientific figure.
const { H, W, box, putImage, active } = require('./frame.cjs');
function displayScale(ctx, asset, area, crop = false) {
  return (
    (crop ? Math.max : Math.min)(area.w / asset.width, area.h / asset.height) *
    ((ctx.plan.screen || H) / H)
  );
}
function scaled(area, fraction) {
  const w = area.w * fraction,
    h = area.h * fraction;
  return box(area.x + (area.w - w) / 2, area.y + (area.h - h) / 2, w, h);
}
function recordSize(ctx, page, original, scale, evaluated = 1, reason = 'preserve-frame') {
  page.imageLayout = {
    reason,
    evaluated,
    originalScale: +original.toFixed(3),
    scale: +scale.toFixed(3),
    screen: ctx.plan.screen || H,
  };
  // Avoid shrinking an illustration to invisibility just to make the preflight
  // pass. A real replacement source is preferable in this case.
  if (scale > 1 / 0.85 + 0.0001) page.warnings.push('low-image-resolution');
}
function fitImage(ctx, slide, page, asset, alt, area, role = 'figure', evaluated = 1) {
  if (!active(ctx, slide)) return putImage(page, asset, alt, area, 'contain', role);
  const original = displayScale(ctx, asset, area);
  const q = slide.figureReview?.[0];
  const nativeScale = q?.worstZoom > 0 ? (original * asset.width * q.worstZoom) / q.measuredWidth : 0;
  // Protect both physical pixel density and readable size. Never shrink for
  // embedded pixels when small text would then become harder to read.
  const protect = nativeScale > 1.18 && !q.warnings.includes('small-figure-text') && q.kind === 'mixed';
  const fraction = Math.min(
    original > 1 / 0.85 ? Math.max(0.78, 1.08 / original) : 1,
    protect ? Math.max(0.76, 1.14 / nativeScale) : 1
  );
  if (protect) page.warnings.push('fitted-bitmap-layer');
  const bounds = scaled(area, fraction);
  const el = putImage(page, asset, alt, bounds, 'contain', role);
  recordSize(
    ctx,
    page,
    original,
    displayScale(ctx, asset, el),
    evaluated,
    fraction < 1 ? 'constrain-upscale' : 'preserve-frame'
  );
  if (protect) page.imageLayout.layerZoomBefore = +nativeScale.toFixed(3);
  return el;
}
function pairScale(ctx, slide, page, photos, w, h) {
  if (!active(ctx, slide)) return 1;
  const physical = photos.map((p) => displayScale(ctx, p, { w, h }));
  // An alternate mosaic may include both genuine high-resolution tiles
  // and a few unchanged tiles. Respect the weakest tile on the final frame.
  const constraints = photos.map((p, i) => {
    const q = slide.figureReview?.find((e) => e.slot === i);
    if (q?.alternateSource?.status !== 'accepted' || !q.worstZoom) return physical[i];
    return Math.max(physical[i], (physical[i] * p.width * q.worstZoom) / q.measuredWidth);
  });
  const worst = Math.max(...constraints);
  // A shared factor preserves matching zoom and optical centers in an
  // original / result comparison. Never crop one side to match the other.
  const shrink = worst > 1 / 0.85 ? Math.max(Math.min(0.73, 268 / h), 1 / worst) : 1;
  const physicalMax = Math.max(...physical);
  if (worst > physicalMax * 1.01 && shrink < 1) page.warnings.push('fitted-bitmap-layer');
  recordSize(
    ctx,
    page,
    physicalMax,
    physicalMax * shrink,
    2,
    shrink < 1 ? 'match-pair' : 'preserve-frame'
  );
  return shrink;
}
function chooseInset(ctx, slide, page, asset, stack, arrange, paper = false) {
  const m = paper ? 54 : ctx.theme.margin,
    screen = ctx.plan.screen || H;
  const original = displayScale(ctx, asset, { w: W - m - 580 - 44, h: H }, true);
  const landscape = asset.width / asset.height;
  const legible = Math.max((1.12 * H) / screen, 282 / Math.max(asset.width, asset.height));
  const candidates = [];
  const free = W - 2 * m;
  // Compete with several text/image balances. Candidate boxes reserve only
  // the actual projected width. The score penalizes weak title line breaks.
  function consider(width, height, under = false) {
    const zoom = Math.min(width / asset.width, height / asset.height, legible);
    if (zoom <= 0) return;
    const w = asset.width * zoom,
      h = asset.height * zoom;
    if (candidates.some((c) => c.under === under && Math.abs(c.w - w) < 0.5)) return;
    const textW = under ? free : free - w - 68;
    const textH = under ? H - 2 * m - h - 40 : H - 2 * m;
    if (textW < 300 || textH < 75) return;
    const layout = stack(textW, textH, under ? 74 : 88);
    if (!layout) return;
    const rag = layout.title.lines.reduce((n, row) => {
      const ratio = (ctx.type.width(row, layout.title) * layout.title.size) / textW;
      return n + Math.max(0, 0.34 - ratio);
    }, 0);
    const score =
      0.4 * layout.title.size +
      (w * h) / 5300 -
      10 * (layout.title.lines.length - 1) -
      5 * (layout.subtitle?.lines.length || 0) -
      rag * 18 -
      (layout.weakBreak ? 15 : 0) -
      (under && landscape < 2.1 ? 16 : 0);
    candidates.push({ layout, w, h, textW, under, score, zoom });
  }
  for (const w of [574, 522, 460, 400, 340, 294, 236]) {
    consider(Math.min(free * 0.52, w), H - 2 * m);
  }
  for (const h of [256, 200, 148]) consider(free, h, true);
  let pool = candidates;
  if (paper) {
    // Fit the complete panel in the space left by the actual title. The
    // smaller candidates above still help longer headings and low-res images.
    const full = stack(free, H - 2 * m, 74);
    if (full) consider(free, H - 2 * m - full.h - 40, true);
    const pin = slide.coverStyle;
    const stacked = pin === 'center' || pin === 'banner' || (pin !== 'columns' && landscape >= 1.8);
    // A wide sequence reduced to a narrow column loses its frame labels.
    const rows = candidates.filter(c => c.under);
    const columns = candidates.filter(c => !c.under && c.h >= 180);
    const preferred = stacked ? rows : columns;
    if (preferred.length) pool = preferred;
    else {
      if (rows.length) pool = rows;
      if (['center', 'columns', 'banner'].includes(pin)) page.warnings.push('cover-layout-fallback');
    }
  }
  const choice = pool.sort((a, b) => b.score - a.score)[0];
  if (!choice) return false;
  const { w, h, layout, textW, under, zoom } = choice;
  const mirror = slide.type === 'closing' && !under;
  // Optical margins are based on the widest typeset line, not the unused
  // space after it. Leave 5.5% for differences between local and Office fonts.
  const contentW = Math.max(
    ...[layout.title, layout.subtitle, layout.byline]
      .filter(Boolean)
      .flatMap((block) => block.lines.map((line) => ctx.type.width(line, block) * block.size))
  );
  const width = under ? textW : Math.min(textW, contentW / 0.945 + 4);
  const margin = m + (textW - width) / 2;
  const artX = under ? (W - w) / 2 : mirror ? margin : W - margin - w;
  const artY = under ? (H + layout.h + 40 - h) / 2 : (H - h) / 2;
  const textX = mirror ? W - margin - width : margin;
  const textY = under ? (H - h - 40 - layout.h) / 2 : (H - layout.h) / 2;
  putImage(page, asset, slide.alt, box(artX, artY, w, h), 'contain', 'art');
  arrange(page, layout, textX, textY, width, under);
  page.layout = slide.type + (under ? '-strip' : '-inset');
  recordSize(
    ctx,
    page,
    original,
    (zoom * screen) / H,
    candidates.length,
    (zoom * screen) / H < original ? 'constrain-upscale' : 'preserve-frame'
  );
  return true;
}
module.exports = { displayScale, fitImage, pairScale, chooseInset };
