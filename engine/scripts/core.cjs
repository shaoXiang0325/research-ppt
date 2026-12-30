'use strict';
const { validate, fail } = require('./schema.cjs');
const { makeType } = require('./typography.cjs');
const { chooseTheme } = require('./style.cjs');
const { finish } = require('./frame.cjs');
const { layoutFor } = require('./layouts.cjs');
const { version } = require('../package.json');
function compilePlan(input, { fonts, images, editing = false, equations = new Map() }) {
  const plan = validate(input, { allowMissingSources: editing });
  const theme = chooseTheme(plan.theme, plan.accent);
  const zh = plan.language.startsWith('zh');
  const font = plan.font || (zh ? fonts.preferred : 'Arial');
  const heading =
    plan.headingFont || (plan.font ? font : theme.key === 'folio' && !zh ? 'Georgia' : font);
  const type = makeType(fonts, font, heading);
  const direction = plan.optimize && (plan.seriesColors?.length || plan.slides.some(s => s.type === 'chart'))
    ? require('./direction.cjs').direct(plan, theme)
    : { warnings: [], records: [], selected: [] };
  const ctx = {
    direction,
    plan,
    zh,
    theme,
    type,
    bodyMin: plan.density === 'talk' ? 32 : 24,
    images,
    equations,
  };
  const warnings = [...direction.warnings];
  if (theme.requestedAccent && theme.requestedAccent !== theme.accent)
    warnings.push('accent-adjusted-for-contrast');
  const groups = plan.slides.map((s, index) => {
    try {
      const incomplete = /〔待填(?:·[^〕]*)?〕/u.test(JSON.stringify(s));
      const missing = !['cover', 'section', 'closing'].includes(s.type) && !s.sources.length;
      if (incomplete && !editing) fail('Replace the 〔待填〕 fields in the starter before exporting.');
      const fn = layoutFor(s.type);
      const c = { ...ctx, index };
      const result =
        plan.optimize && !s.locked && s.type !== 'equation'
          ? require('./visual.cjs').chooseLayout(c, s, fn)
          : fn(c, s);
      result.forEach((p, i) => {
        if (incomplete) p.warnings.push('unfinished-starter');
        if (s.type === 'cover' && !s.paper && p.items.some(a => a.role === 'subtitle' && a.lines.length > 1))
          p.warnings.push('verbose-cover');
        if (missing) p.warnings.push('source-required');
        p.sourceIndex = index;
        p.part = i + 1;
        p.parts = result.length;
        if (result.length > 1) {
          p.warnings.push('auto-paginated');
          if (p.duration)
            p.duration =
              Math.floor(s.duration / result.length) + (i < s.duration % result.length ? 1 : 0);
        }
      });
      return result;
    } catch (e) {
      fail('Slide ' + (index + 1) + ': ' + e.message);
    }
  });
  const pages = groups.flat();
  const split = groups
    .map((g, k) => (g.length > 1 ? '#' + (k + 1) + ' (' + g.length + ')' : ''))
    .filter(Boolean);
  if (
    (plan.slideCount !== undefined && plan.slideCount !== pages.length) ||
    plan.maxSlides < pages.length ||
    pages.length > 250
  ) {
    const target =
      plan.slideCount !== undefined
        ? 'exactly ' + plan.slideCount
        : 'at most ' + (plan.maxSlides || 250);
    fail(
      'Slide count: layout needs ' +
        pages.length +
        ' pages, expected ' +
        target +
        '. ' +
        (split.length ? 'Split inputs: ' + split.join(', ') + '. ' : '') +
        'Revise the plan without dropping content.'
    );
  }
  pages.forEach((p, i) => finish(ctx, p, i, pages.length));
  const target = plan.minutes ? plan.minutes * 60 : null;
  const specified = pages.reduce((n, p) => n + (p.duration || 0), 0);
  const untimed = pages.filter((p) => p.duration === null);
  if (pages.some((p) => p.duration === 0)) warnings.push('insufficient-time-budget');
  if (target && specified > target) warnings.push('over-time-budget');
  if (target && untimed.length && target - specified >= untimed.length) {
    const weight = (p) =>
      ({
        cover: 16,
        section: 15,
        closing: 35,
        figure: 65,
        pair: 65,
        chart: 85,
        table: 75,
      })[p.type] || 60;
    let left = target - specified,
      units = untimed.reduce((n, p) => n + weight(p), 0);
    for (const [i, p] of untimed.entries()) {
      p.duration = Math.min(
        left - (untimed.length - i - 1),
        Math.max(1, Math.round((weight(p) * left) / units))
      );
      units -= weight(p);
      left -= p.duration;
    }
  } else if (target && untimed.length && !warnings.includes('insufficient-time-budget'))
    warnings.push('insufficient-time-budget');
  const glyphs = require('./diagnostics.cjs').diagnose(pages, plan, fonts);
  const status = fonts.status();
  if (status.some((f) => f.mode === 'estimate')) warnings.push('font-fallback-estimate');
  if (status.some((f) => f.missing)) warnings.push('missing-glyphs');
  const report = {
    version: 2,
    title: plan.title,
    theme: theme.key,
    language: plan.language,
    engine: version,
    direction: { series: direction.records, layouts: direction.selected },
    inputCount: plan.slides.length,
    slideCount: pages.length,
    timingSeconds: pages.reduce((n, p) => n + (p.duration || 0), 0),
    targetSeconds: target,
    fonts: status,
    glyphs,
    warnings,
    pages: pages.map((p) => ({
      page: p.pageNumber,
      input: p.sourceIndex + 1,
      part: p.part,
      parts: p.parts,
      title: p.title,
      layout: p.layout,
      cover:
        p.type === 'cover'
          ? {
              lines: p.items
                .filter((a) => ['cover-subject', 'title'].includes(a.role))
                .reduce((n, a) => n + a.lines.length, 0),
              split: !!p.fullTitle,
              ...(plan.slides[p.sourceIndex].paper ? {
                tone: p.coverTone,
                alignment: p.items.find(a => a.role === 'title')?.align,
                identityLines: p.items.find(a => a.role === 'subtitle')?.lines.length || 0,
                keyLines: p.items.find(a => a.role === 'keyline')?.lines.length || 0,
              } : {}),
            }
          : undefined,
      minBodyPt: p.minBodyPt,
      sources: p.sources.length,
      notes: !!p.speech,
      seconds: p.duration,
      warnings: p.warnings,
      photo: p.photo,
      formula: p.formula,
      visual: p.visual,
      imageLayout: p.imageLayout,
      locked: plan.slides[p.sourceIndex].locked,
      pictures: p.items
        .filter((a) => a.type === 'image' && !a.math)
        .map((a) => {
          const scale = (plan.screen / 720) * Math.max(a.w / a.pixelWidth, a.h / a.pixelHeight);
          return {
            use: plan.slides[p.sourceIndex].imageUse,
            original: [a.pixelWidth, a.pixelHeight],
            shown: [a.w, a.h],
            screen: plan.screen,
            zoom: +scale.toFixed(3),
            fit: a.fit,
            recommendation:
              scale > 1.18
                ? zh
                  ? '建议缩小或更换原图'
                  : 'Use a smaller frame or higher resolution original'
                : zh
                  ? '当前尺寸合适'
                  : 'Size appropriate',
          };
        }),
      elements: p.items.map(({ role, x, y, w, h, type, size, lines, values, firstRow, lastRow }) => ({
        role,
        type,
        x,
        y,
        w,
        h,
        points: size ? +(size * 0.75).toFixed(2) : undefined,
        lines: lines?.length,
        rows: values?.length,
        firstRow,
        lastRow,
      })),
    })),
  };
  report.optimization = {
    enabled: plan.optimize,
    screen: plan.screen,
    locked: plan.slides.filter((s) => s.locked).length,
    lowResolutionPages: [],
    candidates: 0,
  };
  for (const p of report.pages) {
    if (p.pictures.some((x) => x.zoom > 1.18)) {
      report.optimization.lowResolutionPages.push(p.page);
      if (plan.optimize && !p.warnings.includes('low-image-resolution'))
        p.warnings.push('low-image-resolution');
    }
    const slide = plan.slides[p.input - 1];
    if (slide.figureReview) require('./evidence.cjs').applyReview(p, slide.figureReview, plan, report);
    report.optimization.candidates += Math.max(
      p.visual?.candidates?.length || 0,
      p.imageLayout?.evaluated || 0
    );
  }
  if (plan.slides.some(s => s.figureReview)) require('./evidence.cjs').finalGains(report.pages);
  report.pageWarnings = report.pages.flatMap((p) =>
    p.warnings.map((code) => ({ page: p.page, input: p.input, code }))
  );
  report.warnings = [...new Set([...report.warnings, ...report.pageWarnings.map((w) => w.code)])];
  report.optimization.readabilityReviewPages = report.pages
    .filter((p) => p.warnings.includes('small-figure-text'))
    .map((p) => p.page);
  report.optimization.layerReviewPages = report.pages
    .filter((p) => p.warnings.includes('bitmap-upscale'))
    .map((p) => p.page);
  return {
    pages,
    title: plan.title,
    author: plan.author,
    language: plan.language,
    font,
    heading,
    theme,
    report,
  };
}
module.exports = { compilePlan };
