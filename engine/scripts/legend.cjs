'use strict';
// Portable validation and evidence reconciliation. No OCR or file access in Studio.
const unit = (x) => Number.isFinite(x) && x >= 0 && x <= 1;
const box = (b) => Array.isArray(b) && b.length === 4 && b.every(unit) && b[2] > b[0] && b[3] > b[1];
function checkLegend(legend) {
  if (legend == null) return;
  const { method, status, entries } = legend;
  if (
    !['none', 'vision', 'tesseract', 'pdf-text'].includes(method) ||
    !['detected', 'no-match', 'unavailable', 'disabled'].includes(status) ||
    !Array.isArray(entries) ||
    entries.length > 40 ||
    (status === 'detected' ? method === 'none' || entries.length < 2 : entries.length !== 0) ||
    (['unavailable', 'disabled'].includes(status) && method !== 'none') ||
    !entries.every(
      (e) =>
        e &&
        typeof e.label === 'string' &&
        e.label.trim() &&
        e.label.length <= 240 &&
        !/[\u0000-\u001f\u007f]/.test(e.label) &&
        typeof e.color === 'string' &&
        /^[A-F\d]{6}$/.test(e.color) &&
        unit(e.confidence) &&
        ['solid', 'dashed'].includes(e.style) &&
        (e.layout === undefined || ['column', 'row', 'grid', 'endpoint'].includes(e.layout)) &&
        (e.verification === undefined ||
          e.verification === 'pixels' ||
          (e.verification === 'pdf-stroke' && method === 'pdf-text')) &&
        (e.layout !== 'endpoint' || e.verification === 'pdf-stroke') &&
        box(e.labelBox) &&
        box(e.markerBox)
    )
  )
    throw Error('Invalid legend evidence');
  return legend;
}

const clean = (s) =>
  s
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[‐‑‒–—−]/gu, '-')
    .replace(/\s+/gu, ' ');
function shot(s) {
  // "K" counts are optional qualifiers. Never conflate two specific K values.
  const match = clean(s).match(
    /^(zero[ -]?shot|零样本|one[ -]?shot|单样本|一样本|few[ -]?shot|少样本)(?:\s*\(\s*k\s*=\s*(\d{1,6})\s*\))?$/u
  );
  if (!match) return;
  const group = /^(zero|零)/.test(match[1]) ? 0 : /^(one|单|一)/.test(match[1]) ? 1 : 2;
  const k = match[2] === undefined ? undefined : Number(match[2]);
  if (k !== undefined && Math.min(k, 2) !== group) return;
  return { group, k };
}
// Match only explicit qualifiers. Never turn "20 layers" into "plain
// network" or drop a train/test qualifier to force a match.
function qualified(text) {
  const value = clean(text);
  const depth = value.match(/^(\d{1,5})[ -]?(?:layers?|层)$/u);
  if (depth) return 'depth/' + depth[1];
  const group = value.match(/^(.+?)\s*\(\s*(train|test|训练集?|测试集?)\s*\)$/u);
  if (group) return group[1] + '/' + (/^(train|训练)/.test(group[2]) ? 'train' : 'test');
}
function resolveLabel(label, names) {
  const exact = names.filter((n) => clean(n) === clean(label));
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const qualifier = qualified(label);
  if (qualifier) {
    const hits = names.filter((n) => qualified(n) === qualifier);
    return hits.length === 1 ? hits[0] : null;
  }
  const left = shot(label);
  if (!left) return null;
  const matches = names.filter((n) => {
    const right = shot(n);
    return (
      right &&
      left.group === right.group &&
      (left.k === undefined || right.k === undefined || left.k === right.k)
    );
  });
  return matches.length === 1 ? matches[0] : null;
}

// Hue names are used only to check independent textual evidence for conflicts.
// Preserve the measured RGB in the chart whenever contrast permits.
function hueName(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const max = Math.max(r, g, b),
    delta = max - Math.min(r, g, b);
  if (!delta) return null;
  const angle = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  const hue = (angle * 60 + 360) % 360;
  if (hue < 15 || hue >= 335) return '红';
  if (hue < 45) return '橙';
  if (hue < 75) return '黄';
  if (hue < 165) return '绿';
  if (hue < 195) return '青';
  return hue < 255 ? '蓝' : '紫';
}

function legendMatches(plan, names, visit) {
  for (const [i, slide] of plan.slides.entries()) {
    if (slide.locked || !['figure', 'pair'].includes(slide.type)) continue;
    for (const q of slide.figureReview || []) {
      const { legend, slot, sourcePage, sourceSha256, bounds } = q;
      if (
        checkLegend(legend)?.status !== 'detected' ||
        !box(bounds) ||
        !Number.isInteger(sourcePage) ||
        sourcePage <= 0 ||
        !/^[a-f\d]{64}$/i.test(sourceSha256)
      )
        continue;
      const strong = legend.entries.filter((entry) => entry.confidence >= 0.85);
      if (new Set(strong.map((entry) => clean(entry.label))).size < 2) continue;
      for (const row of strong) {
        const name = resolveLabel(row.label, names);
        if (name)
          visit(name, hueName(row.color), i, {
            ...row,
            method: legend.method,
            slot,
            sourcePage,
            sourceSha256,
            bounds,
          });
      }
    }
  }
}
module.exports = { checkLegend, legendMatches, resolveLabel };
