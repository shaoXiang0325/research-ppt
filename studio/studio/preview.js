'use strict';
const {
  cellStyle,
  chartColors,
  formatNumber,
  compilePlan,
  estimate,
} = require('claude-scholar-research-ppt/browser');
const px = (n) => n + 'px';
const ink = (x) => '#' + x;
const family = (face) =>
  '"' + face + '","PingFang SC","Microsoft YaHei","Noto Sans CJK SC",Arial,sans-serif';
const measureCtx = document.createElement('canvas').getContext('2d');
const preferred = /Win/i.test(navigator.platform)
  ? 'Microsoft YaHei'
  : /Mac|iPhone|iPad/i.test(navigator.platform)
    ? 'PingFang SC'
    : 'Noto Sans CJK SC';
const cache = new Map();
function fonts() {
  const active = new Set();
  return {
    preferred,
    measure(s, face, bold) {
      const key = (bold ? '700' : '400') + ' 100px ' + family(face);
      active.add(face);
      const id = key + '\n' + s;
      if (cache.has(id)) return cache.get(id);
      if (cache.size > 45000) cache.clear();
      if (!measureCtx) return estimate(s, bold);
      measureCtx.font = key;
      // A missing CJK glyph can measure as a narrow fallback box on a machine
      // where PowerPoint later resolves the actual font. Preserve full advances.
      const actual = measureCtx.measureText(s).width / 100;
      const east = /[\u2e80-\u9fff\uf900-\ufaff\uff01-\uffef\uac00-\ud7a3]/u.test(s);
      const em = Math.max(actual, estimate(s, false) * (east ? 1 : 0.93));
      cache.set(id, em);
      return em;
    },
    status: () => [...active].map((face) => ({ name: face, mode: 'browser', missing: '' })),
  };
}
function compile(plan, assets) {
  return compilePlan(plan, {
    fonts: fonts(),
    editing: true,
    images: (p) => {
      if (!assets.has(p)) throw Error('找不到图片 ' + p);
      return assets.get(p);
    },
  });
}
function drawTable(node, a, T) {
  const table = document.createElement('table');
  table.style.width = '100%';
  table.style.fontFamily = family(a.face);
  table.style.fontSize = px(a.size);
  const cols = document.createElement('colgroup');
  a.widths.forEach((w) => {
    const col = document.createElement('col');
    col.style.width = px(w);
    cols.append(col);
  });
  table.append(cols);
  for (const [i, row] of a.values.entries()) {
    const tr = table.insertRow();
    const design = cellStyle(a, i, T);
    tr.style.cssText =
      'height:' +
      px(a.heights[i]) +
      ';background:' +
      ink(design.fill) +
      ';color:' +
      ink(design.color) +
      ';font-weight:' +
      (design.bold ? 700 : 400);
    row.forEach((value, j) => {
      const cell = tr.insertCell();
      cell.style.cssText =
        'padding:0 ' +
        px(a.pad) +
        ';text-align:' +
        a.align[j] +
        ';border-bottom:1px solid ' +
        ink(T.rule);
      cell.textContent = value;
    });
  }
  node.append(table);
}
const chartCache = new Map();
function drawChart(node, a, T) {
  const key = JSON.stringify([a, T.key, T.plot]);
  const cached = chartCache.get(key);
  if (cached) {
    node.append(cached.cloneNode(true));
    return;
  }
  const view = document.createElement('div');
  Object.assign(view.style, { width: '100%', height: '100%', position: 'relative' });
  node.append(view);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(a.w);
  canvas.height = Math.round(a.h);
  view.append(canvas);
  const horizontal = a.kind === 'bar',
    line = a.kind === 'line';
  const colors = chartColors(a, T).map(ink);
  const mixedStrokes = line && a.lineStyles?.includes('dashed');
  const font = { family: family(a.face), size: a.labelSize };
  const grid = { display: !a.showValues || line, color: ink(T.rule), drawTicks: false, lineWidth: 1 };
  const { low, high, unit, axisFormat } = a.scale;
  const cat = {
    grid: { display: false },
    border: { color: ink(T.rule) },
    ticks: {
      color: ink(T.text),
      font,
      maxRotation: 0,
      autoSkip: false,
      padding: 10,
      callback: (_, idx) => (idx % a.step === 0 ? a.labels[idx] : ''),
    },
  };
  const axis = {
    min: low,
    max: high,
    border: { display: false },
    grid,
    ticks: {
      font: { ...font, size: a.labelSize - 1 },
      color: ink(T.muted),
      padding: 10,
      stepSize: unit,
      callback: (v) => formatNumber(+Number(v).toPrecision(12), axisFormat),
    },
  };
  const datasets = a.series.map((s, i) => ({
    label: s.name,
    data: [...s.values],
    backgroundColor: a.highlight ? colors : colors[i],
    borderColor: colors[i],
    borderWidth: line ? 4 : 0,
    borderDash: line && a.lineStyles?.[i] === 'dashed' ? [16, 12] : [],
    pointRadius: a.labels.length > 30 ? 0 : 4,
    tension: 0,
    categoryPercentage: 0.73,
    barPercentage: 0.88,
  }));
  const { Chart } = require('./charts.js');
  const chart = new Chart(canvas, {
    type: line ? 'line' : 'bar',
    data: { labels: [...a.labels], datasets },
    options: {
      indexAxis: horizontal ? 'y' : 'x',
      animation: false,
      events: [],
      responsive: false,
      devicePixelRatio: 1.5,
      layout: { padding: { top: line && a.showValues ? 19 : 8, right: 15, left: 4, bottom: 0 } },
      scales: horizontal ? { y: cat, x: axis } : { x: cat, y: axis },
      plugins: {
        tooltip: { enabled: false },
        legend: {
          display: a.series.length > 1 || !!a.showSeries,
          position: 'bottom',
          labels: {
            font,
            color: ink(T.text),
            padding: 18,
            ...(mixedStrokes ? { boxWidth: 46, boxHeight: 1 } : { boxWidth: 15 }),
          },
        },
      },
    },
  });
  if (a.showValues)
    for (const [i, s] of a.series.entries()) {
      chart.getDatasetMeta(i).data.forEach((point, j) => {
        const value = s.values[j],
          neg = value < 0 && !line;
        const tag = document.createElement('span');
        tag.textContent = formatNumber(value, a.format);
        Object.assign(tag.style, {
          position: 'absolute',
          fontFamily: family(a.face),
          fontSize: px(a.labelSize + 1),
          fontWeight: '700',
          color: ink(T.ink),
          lineHeight: '1.1',
          padding: '0 2px',
          background: ink(T.paper),
          left: px(point.x + (horizontal ? (neg ? -7 : 7) : 0)),
          top: px(point.y + (horizontal ? 0 : neg ? 7 : -7)),
          transform: horizontal
            ? 'translate(' + (neg ? '-100%' : '0') + ',-50%)'
            : 'translate(-50%,' + (neg ? '0' : '-100%') + ')',
        });
        view.append(tag);
      });
    }
  const img = new Image();
  img.alt = a.series.map((s) => s.name).join(', ');
  img.style.width = px(a.w);
  img.style.height = px(a.h);
  img.src = canvas.toDataURL();
  canvas.replaceWith(img);
  chart.destroy();
  if (chartCache.size > 18) chartCache.clear();
  chartCache.set(key, view.cloneNode(true));
}
function fitCanvas(container, w, h) {
  const scale = Math.min(w / 1280, h / 720);
  container.style.width = px(1280 * scale);
  container.style.height = px(720 * scale);
  if (container.firstChild) container.firstChild.style.transform = 'scale(' + scale + ')';
}
function draw(root, page, T) {
  const frame = document.createElement('div');
  frame.className = 'slide';
  frame.style.backgroundColor = ink(page.background);
  frame.style.transform = 'scale(' + root.clientWidth / 1280 + ')';
  root.replaceChildren(frame);
  for (const a of page.items) {
    const el = document.createElement(a.type === 'image' ? 'img' : 'div');
    el.className = 'element ' + a.type;
    Object.assign(el.style, { left: px(a.x), top: px(a.y), width: px(a.w), height: px(a.h) });
    frame.append(el);
    if (a.type === 'text') {
      Object.assign(el.style, {
        fontFamily: family(a.face),
        fontSize: px(a.size),
        lineHeight: px(a.lineHeight),
        textAlign: a.align,
        fontWeight: a.bold ? 700 : 400,
        color: ink(a.color),
      });
      if (a.emphasis) {
        // One inline row inside the vertically centered flex container.
        const line = document.createElement('span'), name = document.createElement('strong');
        name.textContent = a.emphasis.prefix;
        name.style.color = ink(a.emphasis.color);
        line.append(name, a.value.slice(name.textContent.length));
        el.append(line);
      } else el.textContent = a.value;
    } else if (a.type === 'shape') {
      el.style.backgroundColor = ink(a.color);
      if (a.preset === 'ellipse') el.style.borderRadius = '50%';
      if (a.preset === 'diamond') el.style.clipPath = 'polygon(50% 0,100% 50%,50% 100%,0 50%)';
      if (a.preset === 'rightArrow')
        el.style.clipPath = 'polygon(0 25%,calc(100% - 12px) 25%,calc(100% - 12px) 0,100% 50%,calc(100% - 12px) 100%,calc(100% - 12px) 75%,0 75%)';
    } else if (a.type === 'image') {
      el.src = a.data;
      el.alt = a.alt;
      el.style.objectFit = a.fit;
    } else if (a.type === 'table') drawTable(el, a, T);
    else if (a.type === 'chart') drawChart(el, a, T);
  }
}
module.exports = { draw, compile, fitCanvas, preferred };
