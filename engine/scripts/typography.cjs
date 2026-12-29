'use strict';

const breaking = /^(?:[，。！？、；：％…）》」』】〉〕”’：.,;:!?%‰)\]}]|\p{Mark})/u;
const opening = /[（《〈「『【〔“‘(\[{$£€¥]$/u;
const ideograph = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const wc =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh-Hans', { granularity: 'word' }) : null;
const gc =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
const glyphs = (s) => (gc ? Array.from(gc.segment(s), (x) => x.segment) : Array.from(s));

function estimate(s, bold = false) {
  let total = 0;
  for (const ch of s) {
    if (/\p{Mark}|\u200d|\ufe0f/u.test(ch)) continue;
    if (ideograph.test(ch) || ch.codePointAt(0) > 0x2fff) total += 1;
    else if (/[ilI.,:'\x60|!;\s]/.test(ch)) total += 0.3;
    else if (/[MW@%—]/.test(ch)) total += 0.94;
    else if (/[A-Z]/.test(ch)) total += 0.69;
    else total += 0.57;
  }
  return total * (bold ? 1.045 : 1);
}
// ICU segments general prose, but often splits domain terms into single
// characters. Restrict phrase protection to complete, known words and
// productive constructions. No text or spaces are inserted or rewritten.
const terms = new RegExp(
  [
    '(?:零|单|少|小|多|无|弱)样本',
    '(?:有|无|弱|强|半|自)监督',
    '(?:浅层|深层|循环|卷积|神经)网络',
    '(?:输入|输出|隐藏|双向|单向|卷积|循环|池化|全连接)层',
    '(?:上|下|前|后|这|那|每|另|同)一?(?:句话|句|段|幅图|张图|页|步|层|轮|组|批|种|类)',
    '[一二三四五六七八九十两几]+(?:句话|幅图|张图|组数据|个样本|个例子|类问题|个[词字点值框]|道题)',
    '大语言模型|自然语言|自注意力|多头注意力|注意力|微调|预训练|词向量|词元|语料库|数据集|文本框|嵌入层',
    '编码器|解码器|生成器|判别器|分类器|神经网络|卷积层|残差块|重参数化|交叉熵|训练集|测试集|验证集',
    '置信区间|标准误差|标准差|均值|方差|归一化|似然函数|拟合度|准确率|精确率|召回率|点积|梯度|上界|下界',
    '百分比|百分点|分辨率|坐标轴|像素|样本量|误差率|学习率|损失函数|目标函数|优化器|超参数|潜变量',
    '左图|右图|左侧|右侧|左邻|右邻|读取|写入|图像|配对|分类|通道数|高维|维度|对角线[上下]?|子集|时间步',
  ].join('|'),
  'gu'
);
function segmentChinese(run, add, semantic) {
  const plain = (s) => {
    if (wc) for (const x of wc.segment(s)) add(x.segment);
    else for (const x of s) add(x);
  };
  if (!semantic || !/\p{Script=Han}/u.test(run)) return plain(run);
  let offset = 0;
  for (const found of run.matchAll(terms)) {
    if (found.index > offset) plain(run.slice(offset, found.index));
    add(found[0]);
    offset = found.index + found[0].length;
  }
  if (offset < run.length) plain(run.slice(offset));
}
function makeTokens(s, semantic = false) {
  const parts = [];
  // Keep decimals, year ranges, hyphenated English words, units and CJK words together.
  const chunks =
    s.match(
      /\s+|[+\-−±]?\d+(?:[.,:/–−-]\d+)*(?:[%‰°]|[A-Za-z]+)?|[\p{Script=Latin}\p{Script=Greek}\d]+(?:[\-’'][\p{Script=Latin}\p{Script=Greek}\d]+)*|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+|./gu
    ) || [];
  const add = (x) => {
    const end = parts.length - 1;
    if (
      end >= 0 &&
      (breaking.test(x) ||
        opening.test(parts[end]) ||
        /^[–\-—·/‑]|^\u200d/u.test(x) ||
        /[–\-—·/‑\u200d]$/u.test(parts[end]))
    )
      parts[end] += x;
    else parts.push(x);
  };
  for (const run of chunks) {
    if (ideograph.test(run)) {
      segmentChinese(run, add, semantic);
    } else add(run);
  }
  const atoms = [];
  const unit =
    /^(?:nm|kg|mm|cm|km|px|年|月|天|个|nW|ms|Hz|kHz|GB|MB|kW|MW|K|s|m|L|人|次|项|例|倍|秒|小时|纳米|厘米|分钟|毫秒|平方米|℃|°C)(?:[，。；、：！？.!?,;）)]*)$/iu;
  for (let i = 0; i < parts.length; i++) {
    const v = parts[i],
      gap = /^\s+$/.test(parts[i + 1] || '') ? 1 : 0;
    if (/\d$/.test(v) && unit.test(parts[i + 1 + gap] || '')) {
      atoms.push(parts.slice(i, i + 2 + gap).join(''));
      i += 1 + gap;
    } else atoms.push(v);
  }
  return atoms;
}

// Scientific spans are a single breaking opportunity only in the optimizer.
// Keep exact source characters, including spaces between factors and units.
const scientific =
  /(?:[+\-−±]?\d+(?:[.,]\d+)*(?:[ \t]*[×xX][ \t]*\d+(?:[.,]\d+)*)(?:[ \t]*[×xX][ \t]*\d+(?:[.,]\d+)*)?(?:[ \t]*(?:像素|pixels?\b|px\b|mm\b|cm\b|m\b))?|[+\-−±]?\d+(?:[.,]\d+)*(?:[ \t]*±[ \t]*\d+(?:[.,]\d+)*)?[ \t]*(?:个百分点|万张|万亿|万|亿|小时|毫秒|维|层|轮|像素|倍|秒|次|个|%|％|‰|°C|℃|percentage points?\b|pixels?\b|EFLOPs?\b|[MGT]?Hz\b|[kMGT]?B\b|mm\b|cm\b|kg\b|nm\b|ms\b|px\b))(?:[，。；、：！？.!?,;）)]*)/giu;
function scientificTokens(text, limit, measure) {
  const out = [];
  let start = 0;
  for (const found of text.matchAll(scientific)) {
    const word = found[0];
    if (measure(word) > limit) continue;
    // Use the same punctuation rules as plain prose next to a protected term.
    const prefix = makeTokens(text.slice(start, found.index), true);
    let value = word;
    if (prefix.length && opening.test(prefix[prefix.length - 1])) value = prefix.pop() + word;
    out.push(...prefix, value);
    start = found.index + word.length;
  }
  out.push(...makeTokens(text.slice(start), true));
  return out;
}
function wrapPart(text, limitEm, measure, balanced, science = false) {
  if (!text || measure(text) <= limitEm) return [text];
  const tokens = [];
  for (const t of science ? scientificTokens(text, limitEm, measure) : makeTokens(text)) {
    if (measure(t) > limitEm) {
      // Only split a long identifier after trying it intact on an empty line.
      for (const ch of glyphs(t)) tokens.push(ch);
    } else tokens.push(t);
  }
  const chinese = science && /\p{Script=Han}/u.test(text);
  const N = tokens.length,
    widths = tokens.map(measure);
  const costs = new Float64Array(N + 1),
    next = new Uint32Array(N);
  for (let i = N - 1; i >= 0; i--) {
    if (!tokens[i].trim()) {
      costs[i] = costs[i + 1];
      next[i] = i + 1;
      continue;
    }
    let len = 0;
    costs[i] = Infinity;
    for (let j = i; j < N; j++) {
      len += widths[j];
      if (len > limitEm + 0.001 && j > i) break;
      if (!tokens[j].trim()) continue;
      const left = (limitEm - len) / limitEm;
      const last = j === N - 1;
      // A nearly full penultimate line followed by two characters is hard to
      // read aloud. Balance even left-aligned list items if their tail is short.
      const tailCost = !balanced && last ? (chinese ? 0.65 : 0.03) : 1;
      let score = (chinese ? 1.4 : 1) + costs[j + 1] + left * left * tailCost;
      if (chinese && last && i && len < limitEm * 0.29) score += 0.72;
      if (chinese && !last && len < limitEm * 0.47) score += 0.48;
      if (last && i > 0 && len < Math.min(3, limitEm * 0.33)) score += 0.95;
      if (!last) {
        if (breaking.test(tokens[j + 1]) || opening.test(tokens[j])) score += 2;
        if (chinese) {
          const end = tokens[j];
          const begin = tokens[j + 1].trim() || tokens[j + 2] || '';
          if (/^[从在对把被使将与和或及用给向再按则由为每第]$/u.test(end)) score += 0.34;
          if (/^[中上下内外里前后时的了地得着过们等于出到][，。！？、；：]?$/u.test(begin))
            score += 0.31;
          if (/^\p{Script=Han}[，。！？、；：]/u.test(begin)) score += 0.52;
          if (/[，。？！；：]$/u.test(end)) score -= 0.12;
          if (/^(?:既要|也要|会|需要|要|可以|可能|能|就能|每次)$/u.test(end)) score += 0.13;
          if (/^(?:每|第|这|那|同|右|左|下|上|前|后|另)$/u.test(end) && /^\p{Script=Han}/u.test(begin))
            score += 0.17;
          if (/^(\d+(?:\.\d+)?[%％]?|第)$/u.test(end) && /^[次张幅块个轮步组项类级层条]/u.test(begin))
            score += 0.5;
        }
        if (/[，。；：、,.!?。！？”]$/u.test(tokens[j])) score -= 0.055;
        if (
          balanced &&
          /^(的|和|与|或|及|已|使|仍|被|在|将|让|把|从|对|由|就|是|到|会|了)$/.test(tokens[j])
        )
          score += 0.12;
        if (balanced && /^(的|了|着|过|们|等|地|得)$/.test(tokens[j + 1] || '')) score += 0.14;
        if (
          tokens[j + 1] === ' ' &&
          /\d$/.test(tokens[j]) &&
          /^(nm|kg|mm|cm|km|px|年|月|天|个|nW|ms|Hz|GB|MB|kW|MW|K|s|m|L|人|次|项|例|倍)$/iu.test(
            tokens[j + 2] || ''
          )
        )
          score += 0.4;
      }
      if (score < costs[i]) {
        costs[i] = score;
        next[i] = j + 1;
      }
    }
  }
  const out = [];
  for (let i = 0; i < N; ) {
    const j = next[i] || i + 1;
    const value = tokens.slice(i, j).join('').trim();
    if (value) out.push(value);
    i = j;
  }
  return out.length ? out : [''];
}

function makeType(fonts, family, heading) {
  const tokenCache = new Map(),
    linesCache = new Map();
  function width(str, opts = {}) {
    const face = opts.face || family;
    const key = face + '\n' + (opts.bold ? '1' : '0') + str;
    if (!tokenCache.has(key)) {
      const em = fonts.measure(str, face, !!opts.bold);
      tokenCache.set(key, Number.isFinite(em) ? em : estimate(str, opts.bold));
    }
    return tokenCache.get(key);
  }
  function lines(text, w, size, opts = {}) {
    const limit = (w * (opts.safe || 0.945)) / size;
    const measure = (s) => width(s, opts);
    const key =
      (opts.face || family) +
      '/' +
      !!opts.bold +
      '/' +
      !!opts.balance +
      '/' +
      !!opts.science +
      '/' +
      limit +
      '/' +
      text;
    if (!linesCache.has(key)) {
      const result = text
        .split('\n')
        .flatMap((row) => wrapPart(row.trim(), limit, measure, !!opts.balance, !!opts.science));
      if (linesCache.size > 2500) linesCache.clear();
      linesCache.set(key, result);
    }
    return linesCache.get(key);
  }
  function set(text, w, size, opts = {}) {
    const data = lines(text, w, size, opts);
    const lineHeight = +(size * (opts.leading || 1.34)).toFixed(2);
    const h = Math.ceil(lineHeight * data.length + size * 0.08);
    return { size, lines: data, lineHeight, h, face: opts.face || family, bold: !!opts.bold };
  }
  function fit(text, w, maxH, maxSize, minSize, opts = {}) {
    const stop = opts.maxLines || Infinity;
    for (let size = maxSize; size >= minSize; size = Math.max(minSize, size - 2)) {
      const shape = set(text, w, size, opts);
      if (
        shape.lines.length <= stop &&
        shape.h <= maxH &&
        shape.lines.every((row) => width(row, opts) * size <= w + 0.1)
      )
        return shape;
      if (size === minSize) break;
    }
    return null;
  }
  return { width, lines, set, fit, heading, family };
}
module.exports = { makeType, estimate, ideograph, makeTokens, wrapPart };
