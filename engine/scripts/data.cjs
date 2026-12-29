'use strict';
const { frame, makeGroups, box, pushText } = require('./frame.cjs');
const { fail } = require('./schema.cjs');

const numeric = /^[\s\d+$−<>.%±×()-][\s\d+−<>.,%±×eE()\-]*$/u;
function quantile(values, f) {
  const a = [...values].sort((x, y) => x - y);
  return a[Math.floor((a.length - 1) * f)];
}
function distribute(weights, mins, total) {
  const rest = total - mins.reduce((a, b) => a + b, 0);
  if (rest < -0.5) return null;
  const sum = weights.reduce((a, b) => a + b, 0);
  const out = weights.map((v, i) => Math.floor(mins[i] + rest * (v / sum)));
  out[out.length - 1] += total - out.reduce((a, b) => a + b, 0);
  return out;
}
function columnWidths(type, rows, w, size, weights, pad, wordMins = []) {
  const columns = rows[0].map((_, i) => rows.map((r) => r[i]));
  if (weights)
    return distribute(
      weights,
      columns.map(() => 0),
      w
    );
  const stats = columns.map((values, j) => {
    const lengths = values.map((s, i) =>
      Math.max(...s.split('\n').map((line) => type.width(line, { bold: i === 0 }) * size))
    );
    const numbers = values.slice(1).every((v) => numeric.test(v) || v === '—');
    const max = Math.max(...lengths),
      head = lengths[0];
    const compact = Math.max(1.7 * size, Math.min(Math.max(4 * size, head * 0.55), max));
    const numbersWidth = Math.max(0, ...lengths.slice(1));
    return {
      weights: Math.pow(0.68 * quantile(lengths, 0.85) + 0.32 * max, 0.71) + 10,
      ideal: max / 0.94 + pad * 2 + 2,
      min:
        Math.max(
          compact,
          numbers ? numbersWidth : 0,
          Math.min(head, 3 * size),
          (wordMins[j] || 0) * size
        ) /
          0.94 +
        2 * pad,
    };
  });
  const ideals = stats.map((x) => x.ideal);
  if (ideals.reduce((a, b) => a + b, 0) < w)
    return distribute(
      stats.map((x) => x.weights),
      ideals,
      w
    );
  const mins = stats.map((x) => x.min);
  return (
    distribute(
      stats.map((x) => Math.max(1, x.ideal - x.min)),
      mins,
      w
    ) ||
    distribute(
      stats.map((x) => x.weights),
      stats.map(() => size * 1.95 + pad * 2),
      w
    )
  );
}
function tablePagePlans(ctx, sl) {
  const { area, page } = frame(ctx, sl, 'table');
  const { type, bodyMin } = ctx;
  const rows = sl.rows;
  const align =
    sl.align ||
    rows[0].map((_, i) =>
      i > 0 && rows.slice(1).every((r) => numeric.test(r[i]) || r[i] === '—') ? 'right' : 'left'
    );
  const choices = [];
  const sizes = bodyMin >= 32 ? [34, 32] : [30, 28, 26, 24];
  if (ctx.visual?.tableBoost) sizes.unshift(sizes[0] + ctx.visual.tableBoost);
  // Preserve whole words, then try modest horizontal padding changes before
  // asking the speaker to move a row onto a continuation page.
  const wordMins = rows[0].map(() => 0);
  rows.forEach((row, i) =>
    row.forEach((cell, j) => {
      const words =
        cell.match(
          /[\p{Script=Latin}\p{Script=Greek}][\p{Script=Latin}\p{Script=Greek}\p{Mark}’']*/gu
        ) || [];
      for (const word of words)
        wordMins[j] = Math.max(
          wordMins[j],
          type.width(word, { bold: i === 0 || i === sl.highlightRow })
        );
    })
  );
  for (const size of sizes) {
    const normalPad = (size >= 30 ? 15 : 12) + (ctx.visual?.padding || 0);
    for (const pad of [normalPad, normalPad - 3, Math.max(8, normalPad - 6)]) {
      const widths = columnWidths(type, rows, area.w, size, sl.widths, pad, wordMins);
      if (!widths || widths.some((w) => w < 2 * pad + size * 1.1)) continue;
      if (widths.some((w, j) => wordMins[j] * size > (w - 2 * pad) * 0.945 + 0.001)) continue;
      const data = rows.map((row, i) =>
        row.map((value, j) =>
          type.lines(value, widths[j] - 2 * pad, size, {
            bold: i === 0 || sl.highlightRow === i,
            balance: i === 0,
          })
        )
      );
      if (
        data.some((r, i) =>
          r.some((cell, j) =>
            cell.some(
              (line) =>
                type.width(line, { bold: i === 0 || sl.highlightRow === i }) * size >
                widths[j] - pad * 2 + 0.1
            )
          )
        )
      )
        continue;
      // Numbers which would break in the middle are never split or rounded to make them fit.
      if (data.some((row, i) => row.some((cell, j) => cell.length > 1 && numeric.test(rows[i][j]))))
        continue;
      const heights = data.map(
        (r, i) =>
          Math.ceil(Math.max(...r.map((cell) => cell.length)) * size * 1.39) + (i === 0 ? 18 : 14)
      );
      if (heights[0] > area.h * 0.43) continue;
      const groups = makeGroups(heights.slice(1), area.h - heights[0]);
      if (!groups) continue;
      const wraps = heights.filter((h, i) => h > size * 1.4 + (i === 0 ? 18 : 14) + 1).length;
      const score = groups.length * 80 + wraps * 2 + (sizes[0] - size) + (normalPad - pad) * 0.65;
      choices.push({ data, widths, heights, groups, size, pad, score });
      if (groups.length === 1 && wraps === 0) break;
    }
  }
  if (!choices.length)
    fail(
      'The table cannot be read at the minimum size. Split columns or shorten cells. Numeric values will not be truncated.'
    );
  const { data, widths, heights, groups, size, pad } = choices.sort((a, b) => a.score - b.score)[0];
  return groups.map(([first, last], pageIndex) => {
    const p = pageIndex ? frame(ctx, sl, 'table').page : page;
    const rowHeights = [heights[0], ...heights.slice(first + 1, last + 1)];
    const extra = Math.min(
      32,
      Math.floor((area.h - rowHeights.reduce((x, y) => x + y, 0)) / rowHeights.length)
    );
    const hs = rowHeights.map((x) => x + extra),
      h = hs.reduce((a, b) => a + b, 0);
    const values = [data[0], ...data.slice(first + 1, last + 1)].map((r) =>
      r.map((cell) => cell.join('\n'))
    );
    p.items.push({
      type: 'table',
      role: 'data',
      ...box(area.x, area.y + (area.h - h) * 0.44, area.w, h),
      widths,
      heights: hs,
      pad,
      size,
      align,
      values,
      face: type.family,
      firstRow: first + 1,
      lastRow: last,
      header: true,
      highlight: sl.highlightRow > first && sl.highlightRow <= last ? sl.highlightRow - first : 0,
    });
    return p;
  });
}
function formatNumber(n, format) {
  if (format === 'General') return String(n);
  const percent = format.endsWith('%');
  const precision = (format.split('.')[1] || '').replace('%', '').length;
  return new Intl.NumberFormat('en-US', {
    style: percent ? 'percent' : 'decimal',
    useGrouping: format.includes(','),
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  }).format(n);
}
// Match the axis across split bar charts and reserve room for native labels.
// Choose four to six major intervals, avoid duplicate rounded tick labels.
function chartScale(kind, values, raw, showValues) {
  const n = Math.min(...values),
    x = Math.max(...values);
  const axisMin = raw.axisMin,
    axisMax = raw.axisMax;
  const low = axisMin ?? Math.min(n, 0),
    high = axisMax ?? Math.max(x, 0);
  const delta = high - low || Math.abs(x) || 1;
  const stepBase = Math.pow(10, Math.floor(Math.log10(delta / 4.8)));
  const unit = +[1, 2, 2.5, 5, 10]
    .map((a) => a * stepBase)
    .find((a) => a >= delta / 5.4)
    .toPrecision(12);
  const space = showValues ? 0.13 : 0.03;
  let bottom = axisMin ?? (low < 0 ? Math.floor((low - delta * space) / unit) * unit : 0);
  let top = axisMax ?? (high > 0 ? Math.ceil((high + delta * space) / unit) * unit : 0);
  if (top <= bottom) {
    if (axisMax !== undefined) bottom = top - delta;
    else top = bottom + delta;
  }
  const percent = raw.format.endsWith('%');
  const show = percent ? 100 * unit : unit;
  const decimals =
    show < 1e-8
      ? undefined
      : Array.from({ length: 10 }, (_, i) => i).find(
          (i) => Math.abs(show * 10 ** i - Math.round(show * 10 ** i)) < 1e-7
        );
  const axisFormat =
    decimals === undefined
      ? 'General'
      : (raw.format.includes(',') ? '#,##0' : '0') +
        (decimals ? '.' + '0'.repeat(decimals) : '') +
        (percent ? '%' : '');
  return { low: +bottom.toPrecision(12), high: +top.toPrecision(12), unit, axisFormat };
}
// The value labels of a native chart extend beyond the bars. Estimate their
// physical clearance against the plot, including the category labels and the
// legend. Never override user bounds or change the steps across split groups.
function labelSpace(kind, area, raw, scale, labelSize, longest) {
  const bar = kind === 'bar';
  const span = bar ? area.w * 0.68 : area.h - labelSize * (raw.series.length > 1 ? 4.4 : 2.6);
  const required = bar ? longest + 15 : 1.4 * labelSize + 6;
  return { span: Math.max(1, span), required };
}
function adjustScale(kind, raw, area, values, scale, labelSize, longest, extra = 0) {
  const { span, required } = labelSpace(kind, area, raw, scale, labelSize, longest);
  const min = Math.min(...values),
    max = Math.max(...values);
  let { low, high, unit } = scale;
  for (let n = 0; n < 3; n++) {
    const room = Math.min(0.23, (required + extra) / span) * (high - low);
    if (min < 0 && raw.axisMin === undefined && min - low < room) low -= unit;
    else if (max > 0 && raw.axisMax === undefined && high - max < room) high += unit;
    else break;
  }
  return { ...scale, low: +low.toPrecision(12), high: +high.toPrecision(12) };
}
function nativeChart(ctx, raw, area, page) {
  const { type } = ctx;
  let { labels, series, kind, format } = raw;
  const labelSize = (ctx.plan.density === 'talk' ? 23 : 20) + (ctx.visual?.tickBoost || 0);
  const maxLabel = Math.max(...labels.map((l) => type.width(l) * labelSize));
  const minGap = 18;
  const labelSlot = (area.w - 95) / labels.length;
  if (
    kind === 'column' &&
    maxLabel + minGap > labelSlot &&
    maxLabel <= area.w * 0.4 &&
    labels.length <= 12
  ) {
    kind = 'bar';
    page.warnings.push('horizontal-for-long-labels');
  }
  if (kind === 'bar' && maxLabel > area.w * 0.46)
    fail('Shorten chart label text, or use a table so labels can wrap.');
  if (kind === 'column' && maxLabel + 6 > labelSlot)
    fail('Not enough horizontal space. Use shorter categories, a bar chart, or a table.');
  const totalNames = series.reduce((sum, s) => sum + (type.width(s.name) * labelSize + 54), 0);
  if (series.length > 1 && totalNames > area.w * 1.66)
    fail('Shorten chart legend entries to preserve readability.');
  const values = series.flatMap((s) => s.values);
  if (raw.axisMin !== undefined && raw.kind === 'line' && raw.axisMin > 0)
    page.warnings.push('nonzero-line-axis');
  const step = kind === 'line' ? Math.max(1, Math.ceil((maxLabel + 18) / labelSlot)) : 1;
  if (kind === 'line' && maxLabel > area.w * 0.36)
    fail('Shorten date or category text on the line axis.');
  const longest = Math.max(
    ...values.map((x) => type.width(formatNumber(x, format), { bold: true }) * labelSize)
  );
  const canShow =
    kind === 'bar'
      ? area.h / (labels.length * series.length) > 30 && longest < area.w * 0.22
      : labelSlot / series.length > longest + 12 && labels.length <= 12;
  const showValues =
    raw.showValues ?? (canShow && (kind !== 'line' || labels.length <= 7) && series.length === 1);
  if (raw.showValues && !canShow)
    fail('Requested values would collide. Use fewer categories or set showValues to false.');
  if (step > 1) page.warnings.push('axis-label-stride-' + step);
  const fractions = format.endsWith('%');
  if (
    format !== 'General' &&
    values.some((v) => v !== 0 && formatNumber(v, format) === formatNumber(0, format))
  )
    page.warnings.push('rounded-to-zero');
  if (fractions && values.some((v) => Math.abs(v) > 1)) page.warnings.push('percentage-over-100');
  let scale = chartScale(kind, values, raw, showValues);
  if (ctx.visual && showValues)
    scale = adjustScale(kind, raw, area, values, scale, labelSize, longest, ctx.visual.labelGap);
  return {
    type: 'chart',
    role: 'data',
    colors:
      ctx.plan.optimize && !ctx.plan.slides[ctx.index].locked && ctx.direction
        ? ctx.direction.colors(raw)
        : undefined,
    lineStyles:
      kind === 'line' && ctx.plan.optimize && !ctx.plan.slides[ctx.index].locked
        ? ctx.direction?.lineStyles?.(raw)
        : undefined,
    showSeries: page.warnings.includes('series-in-legend'),
    ...area,
    ...raw,
    kind,
    showValues,
    labelSize,
    step,
    face: type.family,
    scale,
    format,
    labels,
    series,
    min: Math.min(...values),
    max: Math.max(...values),
  };
}
function chartPagePlans(ctx, sl) {
  const main = sl.chart.series[0].name;
  let header =
    sl.chart.series.length === 1 && !sl.summary && !sl.title.includes(main) && main.length <= 44
      ? { ...sl, summary: main }
      : sl;
  if (
    ctx.plan.optimize &&
    !sl.locked &&
    sl.chart.series.length === 1 &&
    sl.summary &&
    ![sl.summary, sl.title].some((t) => t.toLowerCase().includes(main.toLowerCase()))
  ) {
    const summary = main + '  ·  ' + sl.summary;
    const m = ctx.theme.margin;
    if (
      ctx.type.fit(summary, 1280 - 2 * m, 100, Math.max(29, ctx.bodyMin), ctx.bodyMin, { maxLines: 2 })
    ) {
      try {
        frame(ctx, { ...sl, summary }, 'chart');
        header = { ...sl, summary };
      } catch {}
    }
  }
  const { page, area } = frame(ctx, header, 'chart');
  const needLabel =
    ctx.plan.optimize &&
    !sl.locked &&
    sl.chart.series.length === 1 &&
    ![header.title, header.summary || ''].some((v) => v.toLowerCase().includes(main.toLowerCase()));
  if (needLabel) page.warnings.push('series-in-legend');
  const { type, bodyMin, theme: T } = ctx;
  let chartArea = area;
  if (sl.insight) {
    const sideW = area.w * 0.296;
    const a = type.fit(sl.insight.heading, sideW, area.h * 0.44, 46, Math.max(bodyMin, 30), {
      bold: true,
      balance: true,
      maxLines: 3,
    });
    const b =
      a &&
      type.fit(sl.insight.body, sideW, area.h - a.h - 22, Math.max(27, bodyMin), bodyMin, {
        balance: true,
      });
    if (!b) fail('Shorten the chart commentary or place details in the speaker notes.');
    const left = area.x + area.w - sideW,
      y = area.y + (area.h - a.h - b.h - 22) * 0.44;
    pushText(page, 'insight', left, y, sideW, a, T.accent);
    pushText(page, 'interpretation', left, y + a.h + 22, sideW, b, T.text);
    chartArea = box(area.x, area.y, area.w - sideW - 48, area.h);
    page.layout = 'chart-aside';
  }
  const c = sl.chart;
  const maxRows = Math.max(
    2,
    Math.floor((chartArea.h - (c.series.length > 1 ? 85 : 47)) / Math.max(42, c.series.length * 23))
  );
  const horizontal =
    c.kind === 'bar' ||
    (c.kind === 'column' &&
      Math.max(...c.labels.map((s) => type.width(s) * 20)) + 18 > (chartArea.w - 95) / c.labels.length);
  if (!horizontal || c.labels.length <= maxRows) {
    page.items.push(nativeChart(ctx, c, chartArea, page));
    return [page];
  }
  if (sl.insight)
    fail('There are too many chart categories for a side note. Remove the aside or split this chart.');
  const groups = makeGroups(
    c.labels.map(() => 1),
    maxRows
  );
  const all = c.series.flatMap((s) => s.values);
  let scale = chartScale('bar', all, c, true);
  if (ctx.visual && c.showValues !== false) {
    const size = (ctx.plan.density === 'talk' ? 23 : 20) + ctx.visual.tickBoost;
    const longest = Math.max(
      ...all.map((x) => type.width(formatNumber(x, c.format), { bold: true }) * size)
    );
    scale = adjustScale('bar', c, chartArea, all, scale, size, longest, ctx.visual.labelGap);
  }
  return groups.map(([l, r], index) => {
    const slide = index === 0 ? page : frame(ctx, header, 'chart').page;
    const group = {
      ...c,
      kind: 'bar',
      labels: c.labels.slice(l, r),
      series: c.series.map((s) => ({ ...s, values: s.values.slice(l, r) })),
      axisMin: scale.low,
      axisMax: scale.high,
    };
    if (c.highlight) group.highlight = c.highlight > l && c.highlight <= r ? c.highlight - l : undefined;
    slide.items.push({ ...nativeChart(ctx, group, chartArea, slide), scale });
    return slide;
  });
}
module.exports = { chartScale, tablePagePlans, chartPagePlans, formatNumber, columnWidths, labelSpace };
