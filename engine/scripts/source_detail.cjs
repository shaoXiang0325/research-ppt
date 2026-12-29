'use strict';
// This slide is supplemental. The original chart, including its continuous
// x-axis, always stays on the previous page. No curve digitization.
function tableSlide(r, s, plan) {
  if (
    !r ||
    !r.evidence ||
    r.axis !== 'category' ||
    !/^acc(?:uracy)?$/i.test(r.metric) ||
    s.locked ||
    !r.raw?.every(
      (row, j) =>
        row.length === r.chart.labels.length &&
        row.every((v, i) => Math.abs(Number(v) / 100 - r.chart.series[j]?.values[i]) < 1e-10)
    ) ||
    r.raw.length !== 3 ||
    (s.sources || []).length > 48
  )
    return;
  const zh = (plan.language || 'zh').startsWith('zh');
  const e = r.evidence,
    base = e.rawBaseline + '%',
    ref = 'PDF p. ' + r.sourcePage + ' · Table ' + r.table;
  const split = { dev: '开发集', test: '测试集', train: '训练集' }[r.split] || r.split;
  const title = zh ? r.topic + ' 准确率如何随模型规模变化？' : r.topic + ' accuracy by model size';
  const summary = zh
    ? split + '准确率。少样本设置使用 ' + r.k + ' 个示例，论文给出的微调基准为 ' + base + '。'
    : r.split + ' accuracy. Few-shot K = ' + r.k + '. Fine-tuned baseline ' + base + '.';
  const caption = zh
    ? '横轴按表 ' + r.table + ' 的模型顺序等距排列，间距不表示参数量之差。'
    : 'Equally spaced categories from Table ' +
      r.table +
      '. Spacing does not encode parameter distance.';
  const credit = zh
    ? '原文第 ' +
      r.sourcePage +
      ' 页表 ' +
      r.table +
      '，按原表重绘。终点核对见表 ' +
      e.endpointTable +
      '。'
    : ref + ' / endpoints checked against Table ' + e.endpointTable;
  const sources = [
    ...(s.sources || []),
    ref + ' / ' + r.topic + ' / ' + r.split,
    'PDF p. ' + e.endpointPage + ' · Table ' + e.endpointTable,
  ];
  const notes = [
    summary,
    caption,
    zh
      ? '横轴标签沿用附录表头。原图使用另一种刻度方式，比较时请依据模型名称和数据，勿以折线斜率判断单位参数带来的收益。'
      : 'These model labels follow the table. See the original figure for numeric axis spacing.',
    r.chart.labels.join(' / '),
    ...r.raw.map((row, j) => r.chart.series[j].name + '  ' + row.map((x) => x + '%').join(' / ')),
  ].join('\n');
  return { type: 'chart', title, summary, chart: r.chart, caption, credit, sources, notes };
}
function styleGuide(legend, zh) {
  const rows = legend?.entries;
  if (
    !rows ||
    rows.length < 4 ||
    !rows.every((a) => a.verification === 'pdf-stroke' && a.confidence >= 0.85)
  )
    return '';
  const pairs = new Map();
  for (const a of rows) {
    const match = /^(.+?)\s*\((train|test)\)$/i.exec(a.label);
    if (!match) return '';
    const key = match[1] + '/' + a.color,
      slot = match[2].toLowerCase();
    if (!pairs.has(key)) pairs.set(key, {});
    const attrs = pairs.get(key);
    if (attrs[slot]) return '';
    attrs[slot] = a.style;
  }
  for (const [train, test] of [
    ['solid', 'dashed'],
    ['dashed', 'solid'],
  ]) {
    if ([...pairs.values()].every((p) => p.train === train && p.test === test)) {
      if (!zh)
        return train === 'solid'
          ? 'Solid lines show training, dashed lines show test results.'
          : 'Dashed lines show training, solid lines show test results.';
      return train === 'solid' ? '实线表示训练集，虚线表示测试集。' : '虚线表示训练集，实线表示测试集。';
    }
  }
  return '';
}
module.exports = { tableSlide, styleGuide };
