'use strict';
const { contrast, mix } = require('./style.cjs');
const ink = {
  蓝: ['1465A2', '78B9FF'],
  绿: ['167450', '64DEA3'],
  橙: ['AE5005', 'FFAF53'],
  红: ['B02B48', 'FF879D'],
  紫: ['7C449D', 'CFA0FF'],
  黄: ['8B6200', 'FFDB76'],
  青: ['006D77', '5CE0DE'],
};
const norm = (s) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
function checkColors(values) {
  if (!Array.isArray(values) || values.length > 100)
    throw Error('seriesColors must be an array of up to 100 entries.');
  const result = [],
    seen = new Set();
  for (const entry of values) {
    if (
      typeof entry?.name !== 'string' ||
      !entry.name.trim() ||
      entry.name.length > 100 ||
      typeof entry.color !== 'string' ||
      !/^#?[\da-f]{6}$/i.test(entry.color) ||
      seen.has(norm(entry.name))
    )
      throw Error('Use unique seriesColors entries with name and six-digit RGB color.');
    seen.add(norm(entry.name));
    result.push({ name: entry.name.trim(), color: entry.color.replace('#', '').toUpperCase() });
  }
  return result;
}
// Text cues supplement measured image keys when the author explicitly names colors.
// When a list describes counts, accept a unique zero/one/many category match.
function matchLabel(text, names) {
  const v = text.trim().replace(/(?:个)?(?:示例|例子|样例)$/, '');
  const direct = names.filter((n) => norm(n) === norm(text) || norm(n) === norm(v));
  if (direct.length === 1) return direct[0];
  const count = /^(零|0)个?$/.test(v)
    ? /^(零样本|zero[ -]?shot)$/i
    : /^(一|1)个?$/.test(v)
      ? /^(单样本|一样本|one[ -]?shot)$/i
      : /^(?:[2-9]|\d{2,}|[两二三四五六七八九十百千万]+)个?$/.test(v)
        ? /^(少样本|few[ -]?shot)$/i
        : null;
  const hits = count ? names.filter((n) => count.test(n)) : [];
  return hits.length === 1 ? hits[0] : null;
}
function references(plan, names, bind) {
  for (const [i, s] of plan.slides.entries()) {
    if (!['figure', 'pair', 'chart'].includes(s.type)) continue;
    for (const text of [s.alt, s.caption, s.body, s.notes, s.summary].filter(Boolean)) {
      for (const m of text.matchAll(
        /((?:[蓝绿橙红紫黄青]色?(?:实线|虚线|曲线|线|柱|点)?[、，和与]?){2,6})分别(?:对应|表示|代表|指)([^，。；\n]{1,140})/gu
      )) {
        const hues = m[1].match(/[蓝绿橙红紫黄青]/gu),
          labels = m[2].split(/[、和与]/u);
        if (hues.length !== labels.length) continue;
        const ns = labels.map((t) => matchLabel(t, names));
        if (ns.every(Boolean) && new Set(ns).size === ns.length)
          ns.forEach((n, j) => bind(n, hues[j], i));
      }
      for (const name of names) {
        for (const [color] of Object.entries(ink)) {
          if (
            [color + '色代表', color + '色表示', color + '线表示', color + '线代表'].some((k) =>
              text.includes(k + name)
            )
          )
            bind(name, color, i);
        }
      }
    }
  }
}
function direct(plan, theme) {
  const palette = new Map(),
    strokes = new Map(),
    records = [],
    warnings = new Set(),
    conflicts = new Map();
  const names = [
    ...new Set(
      plan.slides
        .filter((s) => s.type === 'chart' && !s.locked)
        .flatMap((s) => s.chart.series.map((r) => r.name))
    ),
  ];
  const lineNames = new Set(
    plan.slides
      .filter((s) => s.type === 'chart' && !s.locked && s.chart.kind === 'line')
      .flatMap((s) => s.chart.series.map((r) => norm(r.name)))
  );
  const canDistinguish = (key) =>
    key?.verification === 'pdf-stroke' || (key?.verification === 'pixels' && key.confidence >= 0.94);
  const assign = (name, hex, reason, input, evidence) => {
    let color = hex;
    for (let step = 1; contrast(color, theme.paper) < 3 && step <= 10; step++)
      color = mix(hex, theme.ink, step / 10);
    if (color !== hex) warnings.add('series-contrast-adjusted');
    palette.set(norm(name), color);
    const lineStyle = lineNames.has(norm(name)) && canDistinguish(evidence) ? evidence.style : null;
    if (lineStyle) strokes.set(norm(name), lineStyle);
    records.push({
      name,
      color,
      reason,
      input,
      ...(evidence ? { evidence } : {}),
      ...(lineStyle ? { lineStyle } : {}),
    });
  };
  if (plan.optimize) {
    for (const e of plan.seriesColors || []) assign(e.name, e.color, 'author');
    const evidence = new Map();
    const bind = (n, h, i, key) => {
      if (palette.has(norm(n))) return;
      const first = evidence.get(n);
      if (
        first &&
        (first.h !== h ||
          (key && first.key && (first.key.color !== key.color || first.key.style !== key.style)))
      ) {
        conflicts.set(n, true);
        warnings.add('inconsistent-legend');
      } else if (!first || (key && (!first.key || key.confidence > first.key.confidence))) {
        evidence.set(n, { h, i, key });
      }
    };
    references(plan, names, bind);
    if (names.length && plan.slides.some(s => s.figureReview))
      require('./legend.cjs').legendMatches(plan, names, bind);
    // Only a line chart can carry same-color keys whose dashes differ.
    for (const s of plan.slides) {
      if (s.type !== 'chart' || s.locked) continue;
      const seen = new Map();
      for (const { name } of s.chart.series) {
        const color = evidence.get(name)?.key?.color;
        if (!color) continue;
        if (!seen.has(color)) seen.set(color, []);
        seen.get(color).push(name);
      }
      for (const group of seen.values()) {
        if (group.length < 2) continue;
        const keys = group.map((n) => evidence.get(n).key);
        if (
          s.chart.kind === 'line' &&
          keys.every(canDistinguish) &&
          new Set(keys.map((k) => k.style)).size === group.length
        )
          continue;
        for (const name of group) conflicts.set(name, true);
        warnings.add('indistinct-series-colors');
      }
    }
    for (const [n, { h, i, key }] of evidence) {
      if (conflicts.has(n)) continue;
      if (key) assign(n, key.color, 'legend', i + 1, key);
      else assign(n, ink[h][theme.key === 'orbit' ? 1 : 0], 'source', i + 1);
    }
    const choices = [
      ...theme.plot,
      ...Object.values(ink).map((pair) => pair[theme.key === 'orbit' ? 1 : 0]),
    ];
    for (const s of plan.slides) {
      if (!s.chart || s.locked) continue;
      const keys = s.chart.series.map((r) => norm(r.name));
      for (const d of s.chart.series) {
        if (palette.has(norm(d.name))) continue;
        const used = keys.map((x) => palette.get(x));
        const color =
          choices.find((c) => !used.includes(c) && ![...palette.values()].includes(c)) ||
          choices.find((c) => !used.includes(c)) ||
          choices[0];
        assign(d.name, color, 'deck');
      }
      const appearance = keys.map(
        (k) => palette.get(k) + (s.chart.kind === 'line' ? strokes.get(k) || 'solid' : '')
      );
      if (new Set(appearance).size < keys.length) warnings.add('indistinct-series-colors');
    }
  }
  return {
    records,
    warnings: [...warnings],
    colors: (s) => s.series.map((r) => palette.get(norm(r.name))),
    lineStyles: (s) => s.series.map((r) => strokes.get(norm(r.name)) || 'solid'),
    selected: [],
  };
}
// A layout preference only breaks close scores. Avoid changing layout for
// adjacent pages of the same kind, whose side-by-side comparison matters.
function chooseAcrossDeck(ctx, s, valid, best) {
  if (!ctx.direction || !valid.length) return best;
  const last = ctx.direction.selected.at(-1);
  const target =
    last?.type === s.type
      ? last.variant
      : {
          cover: ctx.theme.key === 'folio' ? 'balanced' : 'focus',
          closing: 'airy',
          comparison: 'balanced',
          steps: 'balanced',
          figure: 'balanced',
          pair: 'original',
          table: 'focus',
          chart: 'focus',
          metric: 'airy',
          section: 'airy',
          text: 'balanced',
        }[s.type];
  let alt = valid.find((c) => c.entry.id === target && c.entry.score >= best.entry.score - 2.6);
  if (alt && alt.stats.some((r, i) => r.issues.length > best.stats[i].issues.length)) alt = null;
  return alt || best;
}
module.exports = { direct, chooseAcrossDeck, checkColors };
