'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const Zip = require('../vendor/office.cjs').zip();
const { compilePlan } = require('./core.cjs');
const { diagnose, messages, normalizeParagraphs } = require('./diagnostics.cjs');
const { estimate, makeType } = require('./typography.cjs');
const { exportDeck } = require('./pptx.cjs');

test('An unavailable legend reader flags the affected page once without warning on opt-out', () => {
  const pic = (status) => ({ analysis: { legend: { status } } });
  const notes = messages([], [
    { page: 1, pictures: [{}, pic('disabled'), pic('detected'), pic('no-match')] },
    { page: 3, pictures: [pic('unavailable'), pic('unavailable')] },
  ]);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /p\.3 .*图例.*补充图/);
});

const fixture = {
  preferred: 'Example',
  measure: (text, face, bold) => estimate(text, bold),
  status: () => [],
  missingGlyph: (char) =>
    char === 'ᵢ'
      ? { face: 'Example-Regular', fallback: 'Arial' }
      : char === '☂'
        ? { face: 'Example-Regular', fallback: null }
        : null,
};
const prose = (text) => ({
  type: 'text',
  role: 'body',
  value: text,
  lines: text.split('\n'),
  face: 'Example',
});
const compact = (text) => text.replace(/\s/gu, '');

test('Chinese phrase and punctuation boundaries across widths preserve source characters', () => {
  const type = makeType(fixture, 'Example', 'Example');
  const sentences = [
    ['下一句来自语料库，机器预测词元和数据集的类别。', ['下一句', '语料库', '词元', '数据集']],
    ['从一句话到图像，零样本准确率达到 76.2%。', ['一句话', '图像', '零样本', '准确率', '76.2%']],
    ['把每个输入编码成 16 × 16 像素的图块。', ['16 × 16 像素']],
  ];
  for (const [sentence, words] of sentences)
    for (const width of [240, 286, 361, 430, 575]) {
      const lines = type.lines(sentence, width, 24, { science: true, balance: true });
      assert.equal(compact(lines.join('')), compact(sentence));
      assert.ok(lines.every((v) => type.width(v) * 24 <= width + 0.1 && !/^[，。、！？]/u.test(v)));
      for (const word of words)
        assert.ok(
          lines.some((v) => v.includes(word)),
          lines.join(' / ')
        );
    }
});

test('A short last line is rebalanced in step descriptions without overriding manual breaks', () => {
  const type = makeType(fixture, 'Example', 'Example');
  const source = '解码器根据这组坐标，估计各像素可能取到的值。';
  const lines = type.lines(source, 686.19, 32, { science: true, balance: false });
  assert.equal(lines.join(''), source);
  assert.ok(lines.at(-1).length >= 7);
  const forced = type.lines('一个完整段落。\n短行', 686.19, 32, { science: true });
  assert.deepEqual(forced, ['一个完整段落。', '短行']);
});

test('Fallback applies only to missing glyphs and never changes Latin or Chinese substrings', async () => {
  const source = '中文ABCᵢxyzᵢ验证。\nᵢ排在开头。';
  const deck = compilePlan(
    {
      version: 2,
      language: 'zh-CN',
      optimize: true,
      slides: [
        {
          type: 'text',
          title: '原文',
          paragraphs: [source],
          sources: ['Paper p. 12'],
        },
      ],
    },
    { fonts: fixture }
  );
  const glyph = deck.report.glyphs[0];
  assert.equal(glyph.field, 'paragraphs[0]');
  assert.equal(glyph.code, 'U+1D62');
  assert.equal(glyph.fallback, 'Arial');
  assert.match(messages(deck.report.glyphs)[0], /p\.1 .*Example-Regular.*ᵢ.*Arial/u);
  const runs = deck.pages[0].items.find((a) => a.fontRuns).fontRuns;
  assert.equal(runs.map((r) => r.text + (r.options.breakLine ? '\n' : '')).join(''), source);
  assert.equal(
    runs
      .filter((r) => r.options.fontFace === 'Arial')
      .map((r) => r.text)
      .join(''),
    'ᵢᵢᵢ'
  );
  const zip = await Zip.loadAsync(await exportDeck(deck));
  const xml = await zip.file('ppt/slides/slide1.xml').async('string');
  for (const para of xml.match(/<a:p>[\s\S]*?<\/a:p>/g))
    assert.ok((para.match(/<a:pPr\b/g) || []).length <= 1);
  const textRuns = xml.match(/<a:r>[\s\S]*?<\/a:r>/g);
  const subs = textRuns.filter((r) => r.includes('ᵢ'));
  assert.equal(subs.length, 3);
  assert.ok(subs.every((r) => r.includes('typeface="Arial"') && r.includes('<a:t>ᵢ</a:t>')));
  const formatted = '<a:p><a:pPr val="1"/><a:pPr val="2"/></a:p>';
  assert.equal(normalizeParagraphs(formatted, deck.pages[0]), formatted);
});

test('Unresolved symbols and table cells do not get a spurious successful fallback', () => {
  const page = {
    sourceIndex: 0,
    pageNumber: 3,
    warnings: [],
    items: [
      { ...prose('错误☂'), role: 'comparison-body' },
      { ...prose('测试ᵢ'), role: 'comparison-body' },
      { type: 'table', role: 'data', firstRow: 5, face: 'Example', values: [['标题'], ['Tᵢ']] },
      { type: 'chart', role: 'data', face: 'Example', labels: ['类别☂'], series: [{ name: 'Y' }] },
    ],
  };
  const more = diagnose([page], { slides: [{}] }, fixture);
  assert.deepEqual(
    more.map((d) => [d.page, d.field, d.status]),
    [
      [3, 'left.body', 'missing'],
      [3, 'right.body', 'fallback'],
      [3, 'rows[5][0]', 'missing'],
      [3, 'chart.labels[0]', 'missing'],
    ]
  );
  assert.ok(page.warnings.includes('missing-glyphs'));
});

test('PDF radical matching is narrow, counted and audited', (t) => {
  const python = require('./local-tools.cjs').locate('python');
  if (python.reason) return t.skip(python.reason);
  const run = spawnSync(
    python.path,
    [
      ...python.args,
      '-B',
      '-c',
      [
        'from check_proof import compare',
        'a,b=compare("汽车 食物","汽⻋ ⻝物")',
        'assert not a and len(b)==2',
        'assert compare("车车","⻋")[0]["车"]==1',
        'assert compare("食物","食材")[0]["物"]==1',
        'assert compare("Tᵢ","Ti")[0]["ᵢ"]==1',
      ].join('\n'),
    ],
    { cwd: __dirname, encoding: 'utf8' }
  );
  if (run.error?.code === 'ENOENT') return t.skip('Python not installed');
  assert.equal(run.status, 0, run.stderr);
});
