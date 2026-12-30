'use strict';

// Work from the selected page, after pagination, so a single bad character
// points to the right on-screen page and the field that must be edited.
function fieldOf(item, slide, index) {
  const short = (s) => s.replace(/\s+/gu, '');
  const wanted = short(item.value);
  const field =
    {
      byline: 'author',
      'comparison-label': 'heading',
      'comparison-body': 'body',
      'step-title': 'heading',
      'step-body': 'body',
      'pair-label': 'label',
      interpretation: 'insight.body',
      insight: 'insight.heading',
    }[item.role] || item.role;
  if (item.role.startsWith('comparison-')) return (index === 0 ? 'left.' : 'right.') + field;
  if (typeof slide[field] === 'string') return field;
  for (const key of ['steps', 'figures', 'paragraphs']) {
    const list = slide[key];
    if (!Array.isArray(list)) continue;
    for (const [n, obj] of list.entries()) {
      const v = typeof obj === 'string' ? obj : obj[field];
      if (typeof v === 'string' && wanted && short(v).includes(wanted))
        return key + '[' + n + ']' + (typeof obj === 'string' ? '' : '.' + field);
    }
  }
  return field;
}

// Split for fallback glyphs and emphasized names in one pass. The original Unicode
// string is untouched. Breaks belong on the preceding run in PptxGenJS.
function runs(item, choices) {
  const result = [];
  let offset = 0;
  for (const [i, line] of item.lines.entries()) {
    let current;
    for (const c of line || ['']) {
      const fontFace = choices.get(c) || item.face;
      const color = offset < (item.emphasis?.prefix.length || 0) ? item.emphasis.color : undefined;
      offset += c.length;
      if (!current || current.options.fontFace !== fontFace || current.options.color !== color) {
        current = { text: '', options: { fontFace, ...(color ? { color, bold: true } : {}) } };
        result.push(current);
      }
      current.text += c;
    }
    if (i + 1 < item.lines.length) current.options.breakLine = true;
  }
  return result;
}

function diagnose(pages, plan, fonts) {
  // The browser uses the CSS font stack, not the CLI's local font reader.
  if (!fonts.missingGlyph) {
    for (const p of pages) for (const a of p.items)
      if (a.emphasis) a.fontRuns = runs(a, new Map());
    return [];
  }
  const diagnostics = [];
  for (const p of pages) {
    const slide = plan.slides[p.sourceIndex];
    const byRole = new Map();
    const count = diagnostics.length;
    for (const a of p.items) {
      if (!a.face || !['text', 'chart', 'table'].includes(a.type)) continue;
      const index = byRole.get(a.role) || 0;
      byRole.set(a.role, index + 1);
      const inspect = (value, field, bold, canSplit = false) => {
        const replacements = new Map();
        const standalone = canSplit && !/[\u200d\ufe0f\p{Mark}]/u.test(value);
        for (const char of new Set(value)) {
          const missing = fonts.missingGlyph(char, a.face, !!bold);
          if (!missing) continue;
          const fallback = standalone ? missing.fallback : null;
          diagnostics.push({
            page: p.pageNumber,
            input: p.sourceIndex + 1,
            field: field || fieldOf(a, slide, index),
            role: a.role,
            char,
            code: 'U+' + char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'),
            font: a.face,
            face: missing.face,
            bold: !!bold,
            fallback,
            status: fallback ? 'fallback' : 'missing',
          });
          if (fallback) replacements.set(char, fallback);
        }
        if (replacements.size || a.emphasis) a.fontRuns = runs(a, replacements);
      };
      if (a.type === 'text') inspect(a.value, '', a.bold, true);
      if (a.type === 'table') {
        for (const [r, row] of a.values.entries()) {
          const original = r ? a.firstRow + r - 1 : 0;
          row.forEach((text, c) =>
            inspect(text, 'rows[' + original + '][' + c + ']', !r || r === a.highlight)
          );
        }
      }
      if (a.type === 'chart') {
        a.labels.forEach((label, i) => inspect(label, 'chart.labels[' + i + ']', false));
        if (a.series.length > 1)
          a.series.forEach((s, i) => inspect(s.name, 'chart.series[' + i + '].name', false));
      }
    }
    const found = diagnostics.slice(count);
    if (found.some((d) => d.fallback)) p.warnings.push('glyph-fallback');
    if (found.some((d) => !d.fallback)) p.warnings.push('missing-glyphs');
  }
  fonts.recordGlyphs?.(diagnostics);
  return diagnostics;
}

function messages(glyphs = [], pages = []) {
  const text = glyphs
    .slice(0, 25)
    .map(
      (d) =>
        'p.' +
        d.page +
        ' slides[' +
        (d.input - 1) +
        '].' +
        d.field +
        ' ' +
        (d.face || d.font) +
        ' 缺少 ' +
        JSON.stringify(d.char) +
        ' (' +
        d.code +
        ')' +
        (d.fallback
          ? '，该字符已改用 ' + d.fallback + '，原文保留。'
          : '，请更换字体或使用 --font-file。')
    );
  if (glyphs.length > 25) text.push('其余 ' + (glyphs.length - 25) + ' 处请用 --report 查看。');
  for (const p of pages)
    if (p.pictures.some((img) => img.analysis?.legend?.status === 'unavailable'))
      text.push(`p.${p.page} 图例识别不可用，请核对原图。依赖图例核验的补充图可能未生成。`);
  return text;
}
// PptxGenJS 4 emits paragraph properties on every rich-text run. OOXML
// permits only one a:pPr per paragraph, before all runs. Drop exact duplicates,
// never modify differing properties or elements outside an a:p.
function normalizeParagraphs(xml, page) {
  if (!page.items.some((a) => a.fontRuns)) return xml;
  return xml.replace(/<a:p>[\s\S]*?<\/a:p>/gu, (para) => {
    let first;
    return para.replace(/<a:pPr\b[^>]*?(?:\/>|>[\s\S]*?<\/a:pPr>)/gu, (properties) => {
      if (first === properties) return '';
      if (first === undefined) first = properties;
      return properties;
    });
  });
}
module.exports = { diagnose, messages, normalizeParagraphs };
