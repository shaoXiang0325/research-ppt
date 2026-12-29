'use strict';
const { W, H, pushText, pageShell } = require('./frame.cjs');
// A compact model name followed by a Chinese question can have its own
// typographic scale. The two runs still form one title in the content model.
function questionCover(ctx, s) {
  if (
    s.type !== 'cover' ||
    !ctx.plan.optimize ||
    !ctx.zh ||
    s.locked ||
    s.image ||
    s.variant ||
    (s.placement && s.placement !== 'auto')
  )
    return;
  const match = /^([A-Za-z][A-Za-z0-9.+-]{1,17})[ \t]+([\p{Script=Han}][^\n]{4,}[？?])$/u.exec(s.title);
  if (!match) return;
  const [, name, question] = match;
  const { type, theme: T, bodyMin } = ctx,
    folio = T.key === 'folio',
    orbit = T.key === 'orbit';
  const p = pageShell(ctx, s, 'cover-question', orbit ? T.dark : T.paper);
  const boost = ctx.visual?.boost || 0;
  const margin = folio ? 80 : 90,
    w = W - 2 * margin;
  const font = { face: type.heading, bold: true, leading: 1.18, balance: true };
  const subject = type.fit(name, w, 218, (folio ? 150 : 162) + boost * 2, 84, { ...font, maxLines: 1 });
  const title =
    type.fit(question, w, 118, 72 + boost, 56, { ...font, maxLines: 1 }) ||
    type.fit(question, w, 167, 64, 48, { ...font, maxLines: 2 });
  const sub =
    s.subtitle &&
    type.fit(s.subtitle, w, 100, Math.max(bodyMin, 34 + boost), bodyMin, { maxLines: 2, balance: true });
  const by = s.author && type.fit(s.author, w, 71, 23, 18, { maxLines: 2 });
  if (!subject || !title || (s.author && !by) || (s.subtitle && !sub)) return;
  const h = subject.h + 14 + title.h + (sub ? sub.h + 27 : 0);
  const end = by ? H - 69 - by.h : H - 52;
  if (h > end - (by ? 108 : 50)) return;
  const align = folio ? 'center' : 'left';
  let y = (end - h) * (folio ? 0.51 : 0.45);
  const draw = (role, shape, color) => {
    pushText(p, role, margin, y, w, shape, color, align);
    y += shape.h;
  };
  draw('cover-subject', subject, orbit ? T.bright : T.accent);
  y += 14;
  draw('title', title, orbit ? T.onDark : T.ink);
  if (sub) {
    y += 27;
    draw('subtitle', sub, T.text);
  }
  if (by) {
    y = end;
    draw('byline', by, T.muted);
  }
  p.fullTitle = s.title;
  return p;
}
module.exports = { questionCover };
