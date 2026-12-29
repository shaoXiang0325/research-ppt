'use strict';
// Portable subset of a verified figure measurement. No paths or image bytes
// are read here. Recalculate measurements after editing the layout in Studio.
const one = (v, n) => Number.isFinite(v) && v >= 0 && v <= n;
const optional = (v, n) => v == null || one(v, n);
function checkReview(list) {
  if (!Array.isArray(list) || list.length > 2) throw Error('Expected one review per figure');
  return list.map((q) => {
    if (
      !q ||
      !Number.isInteger(q.slot) ||
      q.slot < 0 ||
      q.slot > 1 ||
      !one(q.measuredWidth, 50000) ||
      !q.measuredWidth ||
      ![q.medianPx, q.smallPx, q.tickPx, q.worstZoom].every((v) => optional(v, 1e7)) ||
      !one(q.textCount, 1e7) ||
      !optional(q.sourcePage, 1e6) ||
      !['raster', 'mixed', 'vector', 'unknown'].includes(q.kind) ||
      !Array.isArray(q.warnings) ||
      q.warnings.length > 50 ||
      !q.warnings.every((v) => typeof v === 'string' && /^[a-z0-9-]{1,65}$/.test(v)) ||
      !Array.isArray(q.layers) ||
      q.layers.length > 5000 ||
      !q.layers.every(
        (b) =>
          b &&
          one(b.zoom, 1e7) &&
          [b.native, b.shown].every(
            (a) => Array.isArray(a) && a.length === 2 && a.every((v) => one(v, 1e8))
          )
      ) ||
      (q.bounds != null &&
        (!Array.isArray(q.bounds) || q.bounds.length !== 4 || !q.bounds.every((v) => one(v, 1.001)))) ||
      !optional(q.detailCount, 250) ||
      !optional(q.availableDetails, 250)
    )
      throw Error('Invalid figureReview measurements');
    if (q.alternateSource !== undefined) {
      const a = q.alternateSource;
      if (
        !a ||
        !['accepted', 'rejected', 'unavailable'].includes(a.status) ||
        !/^[a-f0-9]{64}$/.test(a.sha256) ||
        !one(a.page, 1e6) ||
        (a.status === 'accepted' &&
          (!one(a.tiles, 1e6) ||
            !one(a.improvedTiles, a.tiles) ||
            a.unchangedTiles + a.improvedTiles !== a.tiles))
      )
        throw Error('Invalid alternate source data');
    }
    if (q.tableRecovery !== undefined) {
      const t = q.tableRecovery;
      if (
        !t ||
        typeof t.table !== 'string' ||
        t.table.length > 80 ||
        !one(t.sourcePage, 1e6) ||
        t.sourceSha256 !== q.sourceSha256 ||
        t.axis !== 'category' ||
        !Array.isArray(t.raw) ||
        t.raw.length !== 3 ||
        t.raw.some(
          (row) =>
            !Array.isArray(row) ||
            row.length > 150 ||
            !row.every((v) => typeof v === 'string' && Number.isFinite(Number(v)))
        )
      )
        throw Error('Invalid source table evidence');
    }
    if (q.legend !== undefined) require('./legend.cjs').checkLegend(q.legend);
    const pos = (n) => Number.isSafeInteger(n) && n > 0 && n <= 1e7;
    const rect = (b, limit = 1) =>
      Array.isArray(b) && b.length === 4 && b.every((x) => one(x, limit)) && b[2] > b[0] && b[3] > b[1];
    if (q.context !== undefined) {
      const c = q.context;
      if (
        !c ||
        !rect(c.rect) ||
        !['x', 'y'].includes(c.axis) ||
        !Array.isArray(c.edges) ||
        c.edges.length !== 1 ||
        !(c.axis === 'x' ? ['left', 'right'] : ['top', 'bottom']).includes(c.edges[0]) ||
        !['dashed', 'connector'].includes(c.mode) ||
        !one(c.crossings, 1e7)
      )
        throw Error('Invalid figure context');
    }
    if (q.grid !== undefined) {
      const g = q.grid;
      if (
        !g ||
        ![g.row, g.rows, g.cols, g.tile, g.repeat].every(pos) ||
        g.row > g.rows ||
        !optional(g.gap, 1e4) ||
        !Array.isArray(g.columns) ||
        g.columns.length < 2 ||
        g.columns.length > 24 ||
        !g.columns.every((v, i, a) => pos(v) && v <= g.cols && (!i || a[i - 1] < v)) ||
        !Array.isArray(g.boxes) ||
        g.boxes.length !== g.columns.length ||
        !g.boxes.every((b) => rect(b, 1e7))
      )
        throw Error('Invalid grid positions');
    }
    if (
      q.grid?.outputBoxes &&
      (!Array.isArray(q.grid.outputBoxes) ||
        q.grid.outputBoxes.length !== q.grid.columns.length ||
        !q.grid.outputBoxes.every((b) => rect(b, 1e7)))
    )
      throw Error('Invalid output boxes');
    if (
      q.rasterAudit !== undefined &&
      (!q.rasterAudit || !['recovered', 'limited', 'native', 'detail'].includes(q.rasterAudit.status))
    )
      throw Error('Invalid raster audit');
    return q;
  });
}
const round = (n) => +n.toFixed(2);
function measure(q, width, screen) {
  const k = (width * screen) / 720 / q.measuredWidth;
  const project = (v) => (v == null ? null : round(v * k));
  const medianPx = project(q.medianPx),
    tickPx = project(q.tickPx),
    smallPx = project(q.smallPx),
    worstZoom = project(q.worstZoom);
  const layers = q.layers.map((b) => ({
    ...b,
    native: b.native,
    shown: b.shown.map(project),
    zoom: project(b.zoom),
  }));
  const warnings = q.warnings.filter(
    (w) => !['small-figure-text', 'bitmap-upscale', 'raster-source-limited'].includes(w)
  );
  if (worstZoom > 1.18 && q.rasterAudit && q.rasterAudit.status !== 'native')
    warnings.push('raster-source-limited');
  const small =
    (medianPx != null && medianPx < (12 * screen) / 720) ||
    (tickPx != null && tickPx < (8 * screen) / 720) ||
    (q.warnings.includes('small-figure-text') &&
      smallPx != null &&
      smallPx < (8 * screen) / 720 &&
      q.textCount > 10);
  if (small) warnings.push('small-figure-text');
  if (worstZoom > 1.18) warnings.push('bitmap-upscale');
  return {
    ...q,
    screen,
    gain: q.gain ? round(q.gain * k) : undefined,
    actualWidth: round((width * screen) / 720),
    medianPx,
    tickPx,
    smallPx,
    worstZoom,
    layers,
    warnings,
  };
}
function applyReview(p, review, plan, report) {
  for (const q of review) {
    let im = p.pictures[q.slot];
    if (!im) continue;
    const info = measure(q, im.shown[0], plan.screen);
    im.analysis = info;
    const flags = info.warnings;
    const small = flags.includes('small-figure-text'),
      bitmap = flags.includes('bitmap-upscale');
    const zh = plan.language.startsWith('zh');
    const terms = [];
    if (small)
      terms.push(
        zh
          ? q.detailCount
            ? '全图小字，已附局部放大页'
            : '图内文字偏小，请放大局部'
          : 'Small labels inside the figure'
      );
    if (q.grid) terms.push(zh ? '按原始像素展示，未增加细节' : 'Integer pixel enlargement');
    else if (bitmap) terms.push(zh ? '部分子图超过原生分辨率' : 'Embedded bitmap enlarged');
    if (flags.includes('figure-text-unverified'))
      terms.push(zh ? '位图文字需目检' : 'Inspect raster labels');
    if (flags.some((w) => /source-(unavailable|mismatch)|analysis-failed/.test(w)))
      terms.push(zh ? '图源未核实' : 'Unverified source');
    if (terms.length)
      im.recommendation = [...(im.zoom > 1.18 ? [im.recommendation] : []), ...terms].join(
        zh ? '，' : '. '
      );
    for (const w of flags) if (!p.warnings.includes(w)) p.warnings.push(w);
    if (p.visual && terms.length) {
      p.visual.issues = [...new Set([...p.visual.issues, ...terms])];
      p.visual.reviewRequired = true;
    }
  }
}
// Width in the first pass can differ from the final fitted overview. Use
// the projected width of the *same PDF region* in both final frames, even
// after resizing in Studio. Never use a guessed gain for an orphaned crop.
function finalGains(pages) {
  const originals = [];
  for (const page of pages) {
    for (const { analysis: q } of page.pictures) {
      if (!q?.bounds || !q.sourceSha256 || !q.sourcePage) continue;
      if (!q.detail) {
        originals.push({ q, page: page.page });
        continue;
      }
      if (q.grid) continue;
      delete q.gain;
      delete q.overviewPage;
      const b = q.bounds;
      if (b[2] <= b[0] || b[3] <= b[1]) continue;
      for (let i = originals.length - 1; i >= 0; i--) {
        const base = originals[i].q,
          r = base.bounds;
        if (
          base.sourceSha256 !== q.sourceSha256 ||
          base.sourcePage !== q.sourcePage ||
          !base.detailCount ||
          r[0] > b[0] + 1e-6 ||
          r[1] > b[1] + 1e-6 ||
          r[2] < b[2] - 1e-6 ||
          r[3] < b[3] - 1e-6 ||
          r[2] <= r[0]
        )
          continue;
        const width = (base.actualWidth * (b[2] - b[0])) / (r[2] - r[0]);
        if (width > 0) {
          q.gain = round(q.actualWidth / width);
          q.overviewPage = originals[i].page;
        }
        break;
      }
    }
  }
}
module.exports = { checkReview, applyReview, measure, finalGains };
