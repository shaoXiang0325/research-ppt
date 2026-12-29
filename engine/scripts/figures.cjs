'use strict';
const { frame, box, putImage, pushText } = require('./frame.cjs');
const { fail } = require('./schema.cjs');
const { fitImage, pairScale } = require('./photo.cjs');
function figurePage(ctx, s) {
  const { type, theme: T, images, bodyMin } = ctx;
  const { page, area } = frame(ctx, s, 'figure');
  const asset = images(s.image),
    aspect = asset.width / asset.height;
  if (ctx.plan.optimize && !s.locked && require('./grid_overview.cjs').place(ctx, s, page, area, asset))
    return [page];
  if (require('./focus.cjs').showFocus(ctx, s, page, area, asset)) return [page];
  if (!s.body) {
    fitImage(ctx, s, page, asset, s.alt, area);
    return [page];
  }
  const gap = 48,
    choices = [];
  const small =
    ctx.plan.optimize && !s.locked && s.figureReview?.[0]?.warnings.includes('small-figure-text');
  const fractions = [0.32, 0.36, 0.42, 0.47, 0.53, 0.6, 0.65, 0.7];
  if (small) fractions.push(0.58, 0.62, 0.67, 0.73);
  for (const fraction of fractions) {
    const iw = area.w * fraction;
    const tw = area.w - iw - gap;
    const body = type.fit(s.body, tw, area.h, Math.max(bodyMin, 32), bodyMin, { balance: true });
    if (!body) continue;
    const actual = Math.min(area.h * aspect, iw);
    const free = iw - actual;
    if (free > 116) continue;
    const score =
      (actual * (actual / aspect)) / (area.w * area.h) +
      body.size / 95 -
      free / 500 -
      body.lines.length * 0.005 +
      (small ? actual / 500 : 0);
    choices.push({ iw, tw, body, score });
  }
  const bottomBlock = type.fit(s.body, area.w, area.h * 0.36, Math.max(28, bodyMin), bodyMin, {
    maxLines: 3,
    balance: true,
  });
  if (bottomBlock && (s.side === 'auto' || (small && aspect > 2.1))) {
    const h = area.h - bottomBlock.h - 24;
    const actual = Math.min(h * aspect, area.w);
    choices.push({
      stack: true,
      h,
      body: bottomBlock,
      score:
        (actual * (actual / aspect)) / (area.w * area.h) +
        bottomBlock.size / 95 +
        0.03 +
        (small ? actual / 500 : 0),
    });
  }
  if (!choices.length)
    fail(
      'Cannot place the explanation next to the uncropped figure. Shorten the text or give the figure its own page.'
    );
  const pick = choices.sort((a, b) => b.score - a.score)[0];
  if (pick.stack) {
    fitImage(ctx, s, page, asset, s.alt, box(area.x, area.y, area.w, pick.h), 'figure', choices.length);
    pushText(page, 'body', area.x, area.y + pick.h + 24, area.w, pick.body, T.text);
    page.layout = 'figure-wide';
  } else {
    const imageLeft = s.side === 'left' || (s.side === 'auto' && ctx.index % 2 === 1);
    const x = area.x + (imageLeft ? pick.iw + gap : 0);
    const ix = imageLeft ? area.x : area.x + pick.tw + gap;
    const iy = area.y + (area.h - pick.body.h) * 0.45;
    fitImage(ctx, s, page, asset, s.alt, box(ix, area.y, pick.iw, area.h), 'figure', choices.length);
    pushText(page, 'body', x, iy, pick.tw, pick.body, T.text);
    page.layout = 'figure-' + (imageLeft ? 'left' : 'right');
  }
  return [page];
}
function pairPage(ctx, s) {
  const { type, theme: T, images, bodyMin } = ctx;
  const { page, area } = frame(ctx, s, 'pair');
  const photos = s.figures.map((f) => images(f.image));
  const ratio = photos.map((p) => p.width / p.height);
  const initialW = (area.w - 38) / 2;
  const labels = s.figures.map((a) =>
    type.fit(a.label, initialW, 104, Math.max(26, bodyMin), bodyMin, {
      bold: true,
      balance: true,
      maxLines: 2,
    })
  );
  if (labels.some((a) => !a)) fail('Shorten the image labels.');
  const lh = Math.max(...labels.map((x) => x.h)),
    h = area.h - lh - 16;
  const textW =
    1 +
    Math.max(...labels.map((a) => Math.max(...a.lines.map((l) => (type.width(l, a) * a.size) / 0.945))));
  const w = Math.min(initialW, Math.max(h * Math.max(...ratio), area.w * 0.31, textW));
  const fraction = pairScale(ctx, s, page, photos, w, h);
  const imageHeight = fraction * h,
    imageWidth = fraction * w;
  const top = area.y + (h - imageHeight) / 2;
  const gap = Math.min(68, area.w - 2 * w),
    origin = area.x + (area.w - (2 * w + gap)) / 2;
  s.figures.forEach((f, i) => {
    const x = origin + (w + gap) * i;
    const label = type.fit(f.label, w, lh + 2, Math.max(26, bodyMin), bodyMin, {
      bold: true,
      maxLines: 2,
      balance: true,
    });
    if (!label) fail('Shorten the image labels.');
    putImage(page, photos[i], f.alt, box(x + (w - imageWidth) / 2, top, imageWidth, imageHeight));
    pushText(page, 'image-label', x, top + imageHeight + 16, w, label, T.ink, 'center');
  });
  return [page];
}
module.exports = { figurePage, pairPage };
