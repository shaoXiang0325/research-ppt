'use strict';
// Each prompt lives in an ordinary editable field. Never put invented results
// or citations in a starter, even temporarily.
const slot = (what) => '〔待填·' + what + '〕';
const text = (title, first, next) => ({ type: 'text', title, paragraphs: [slot(first), slot(next)] });
const pair = (title, left, a, right, b) => ({
  type: 'comparison',
  title,
  left: { heading: left, body: slot(a) },
  right: { heading: right, body: slot(b) },
});
const steps = (title, rows) => ({
  type: 'steps',
  title,
  steps: rows.map(([heading, what]) => ({ heading, body: slot(what) })),
});
const metric = (title, question) => ({
  type: 'metric',
  title,
  value: '〔待填〕',
  label: slot('指标与单位'),
  body: slot(question),
});
const results = (title, base, variant) => ({
  type: 'table',
  title,
  rows: [
    ['比较对象', '样本量', '指标与单位', '不确定性'],
    [base, slot('数量'), slot('测量值'), slot('区间')],
    [variant, slot('数量'), slot('测量值'), slot('区间')],
  ],
});
const end = (title, subtitle) => ({ type: 'closing', title: slot(title), subtitle: slot(subtitle) });
const method = () =>
  steps('研究如何得到这个结果？', [
    ['选择样本', '数据来源与纳入条件'],
    ['设置对照', '比较对象与控制变量'],
    ['衡量效果', '评价指标与计算方法'],
  ]);
const starters = {
  paper: {
    name: '论文精读',
    theme: 'folio',
    minutes: 8,
    density: 'standard',
    description: '8 页 · 从主要发现讲到证据和局限',
    pages: () => [
      metric('论文最重要的发现是什么？', '明确研究对象、时间范围和效应大小'),
      method(),
      results('这一差异有多大？', '参照组', '研究组'),
      text('原图中哪一处最能说明问题？', '指出图号和关键变化', '说明读图需要的坐标、尺度或分组'),
      pair('还有哪些解释？', '作者的解释', '作者如何解释观察结果', '其他可能', '哪些因素仍然无法排除'),
      text('结论可以推广到哪里？', '证据直接支持的范围', '仍需验证的条件'),
      end('用一句话概括论文的贡献', '留给组会的讨论问题'),
    ],
  },
  lab: {
    name: '实验复盘',
    theme: 'atlas',
    minutes: 6,
    density: 'standard',
    description: '6 页 · 理清对照、结果和下一步决策',
    pages: () => [
      pair('这次只改变了什么？', '基线条件', '上一轮的配置和运行编号', '本轮改动', '改动与预期效果'),
      steps('如何复现本轮实验？', [
        ['准备数据', '版本、划分和样本量'],
        ['执行实验', '固定参数与唯一改动'],
        ['复核结果', '评价口径和重复次数'],
      ]),
      results('结果是否达到预期？', '基线', '本次实验'),
      text('哪个现象还没有解释？', '最值得复查的异常或失败样本', '验证原因所需的额外记录'),
      end('本轮实验支持的决定', '下一步操作和验收标准'),
    ],
  },
  defense: {
    name: '学位答辩',
    theme: 'atlas',
    minutes: 15,
    density: 'talk',
    description: '12 页 · 区分已有工作、个人贡献与验证',
    pages: () => [
      text('为什么值得研究这个问题？', '实际场景中的困难', '这一困难的可测量后果'),
      pair(
        '前人工作还留下什么问题？',
        '已有进展',
        '最相关的研究及其结论',
        '待解决的问题',
        '当前方法的适用边界'
      ),
      text('我的主要贡献是什么？', '用一句话提出本研究的具体贡献', '相对最接近工作的改进'),
      method(),
      {
        type: 'table',
        title: '如何保证比较公平？',
        rows: [
          ['环节', '固定条件', '复核依据'],
          ['数据', slot('样本与划分'), slot('版本')],
          ['评估', slot('指标与阈值'), slot('流程')],
        ],
      },
      metric('最关键的结果是什么？', '说明与参照相比的实际意义'),
      results('与现有方法相比，差异有多大？', '参照方法', '本研究'),
      pair(
        '什么机制可能解释差异？',
        '研究假设',
        '假设成立时的预期表现',
        '验证结果',
        '对照结果及证据强度'
      ),
      text('换一种设置，结论是否仍成立？', '敏感性或外部验证的设置', '变化后结果及误差范围'),
      text('研究的边界在哪里？', '尚未覆盖的人群、条件或场景', '可能改变结论的偏差'),
      end('研究问题的直接答案', '下一项值得开展的验证'),
    ],
  },
};
function createStarter(key, title, minutes) {
  const p = starters[key];
  return {
    version: 2,
    language: 'zh-CN',
    theme: p.theme,
    density: p.density,
    minutes: minutes ?? p.minutes,
    slides: [{ type: 'cover', title: title || p.name,
      ...(key === 'paper' ? { paper: { name: slot('方法或论文简称') } } : { subtitle: p.name }) }, ...p.pages()],
  };
}
module.exports = { starters, createStarter };
