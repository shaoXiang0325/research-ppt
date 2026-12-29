'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PNG } = require('../vendor/images.cjs').png();
const { compileMath, powerPointMath } = require('./math.cjs');
const { mathPNG } = require('./raster.cjs');
const { supported, unsupported } = require('./math-fixtures.cjs');

test('80 formulas yield bounded self-contained SVG, native Office markup, and nonempty unclipped PNG', async () => {
  assert.equal(supported.length, 80);
  for (const source of supported) {
    const out = compileMath(source, { color: '1264BE' });
    assert.match(out.svg, /^<svg .*viewBox=/, source);
    assert.ok(out.width > 0 && out.height > 0, source);
    assert.doesNotMatch(
      out.svg,
      /<(?:script|use|image|foreignObject|text)\b|currentColor|href=/i,
      source
    );
    assert.match(out.svg, /fill="#1264BE"/, source);
    assert.match(out.omml, /^<m:oMath .*<\/m:oMath>$/, source);
    const data = await mathPNG({ math: out, w: out.width * 24, h: out.height * 24 });
    const png = PNG.sync.read(Buffer.from(data.split(',')[1], 'base64'));
    // A touch here would mean the fallback can truncate a limit, prime, accent etc.
    const alpha = (x, y) => png.data[(x + y * png.width) * 4 + 3];
    for (let x = 0; x < png.width; x++) {
      assert.equal(alpha(x, 0) + alpha(x, png.height - 1), 0, source);
    }
    for (let y = 0; y < png.height; y++) {
      assert.equal(alpha(0, y) + alpha(png.width - 1, y), 0, source);
    }
  }
});

test('20 unsupported or invalid inputs fail closed, with no parser state leakage', () => {
  assert.equal(unsupported.length, 20);
  const before = compileMath(supported[0]);
  for (const bad of unsupported) assert.throws(() => compileMath(bad), /LaTeX:/, bad);
  assert.deepEqual(compileMath(supported[0]), before);
  for (const bad of [
    'x'.repeat(2049),
    '{'.repeat(25) + 'x' + '}'.repeat(25),
    '\\frac{x}{}',
    'x+\\sqrt{}',
    '\\sum'.repeat(300),
    '\\begin{matrix}' + '1&'.repeat(18) + '2\\end{matrix}',
  ])
    assert.throws(() => compileMath(bad), /LaTeX:/);
  assert.throws(() => compileMath('x', { color: 'red' }), /color/);
  assert.throws(() => compileMath('x', { points: NaN }), /point/);
});

test('ViT equation 4 has actual super- and subscripts, not flattened z0L', () => {
  const m = compileMath(supported[0]).omml;
  assert.match(
    m,
    /<m:sSubSup>.*<m:t>z<\/m:t>.*<m:sub>.*<m:t>L<\/m:t>.*<m:sup>.*<m:t>0<\/m:t>.*<\/m:sSubSup>/
  );
  assert.match(m, /<m:sty m:val="b"\/>/);
  assert.doesNotMatch(m, /z0L/);
});

test('structured operators retain operands, limits, roots, accents, matrix shape, and alignment', () => {
  const native = (s) => compileMath(s).omml;
  assert.match(native(supported[23]), /<m:d>.*<m:begChr m:val="\(".*<m:endChr m:val="\)"/);
  assert.match(native(supported[30]), /<m:nary>.*?<m:grow m:val="0".*?<m:nary>/);
  assert.match(native(supported[72]), /<m:nor m:val="1".*?<m:t>Top-1/);
  assert.match(native(supported[23]), /<m:type m:val="noBar"/);
  assert.match(native(supported[20]), /<m:rad>.+<m:deg>.+<m:t>3<\/m:t>/);
  assert.match(
    native(supported[24]),
    /<m:nary>.*<m:chr m:val="∑"\/>.*<m:sub>.*<m:sup>.*<m:e>.*<m:t>a<\/m:t>.*<\/m:nary>/
  );
  assert.match(native(supported[26]), /<m:limLoc m:val="subSup"\/>/);
  assert.match(native(supported[32]), /<m:acc>.*<m:chr m:val="\u20d7"\/>/);
  assert.match(native(supported[39]), /<m:bar>.*<m:pos m:val="bot"\/>/);
  assert.equal(native(supported[46]).split('<m:mr>').length - 1, 3);
  assert.match(native(supported[48]), /<m:mcJc m:val="right"\/>.*<m:mcJc m:val="left"\/>/);
  assert.match(native(supported[51]), /<m:begChr m:val="\{"\/><m:endChr m:val=""\/>/);
  assert.match(native('\\boldsymbol{\\alpha}'), /<m:sty m:val="bi"\/>/);
  assert.match(native('a<b'), /<m:t>&lt;<\/m:t>/);
  assert.match(native(String.raw`\text{</m:t><script/>}`), /&lt;script\/&gt;/);
});

test('a14 math choice preserves picture identity, box and exact original fallback; output sizing wins', () => {
  const id = '<p:cNvPr id="4" name="Formula 1" descr="y &lt; x"></p:cNvPr>';
  const box = '<a:xfrm><a:off x="120" y="300"/><a:ext cx="800" cy="900"/></a:xfrm>';
  const pic =
    '<p:pic><p:nvPicPr>' +
    id +
    '</p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/></p:blipFill><p:spPr>' +
    box +
    '</p:spPr></p:pic>';
  const m = compileMath(supported[0], { color: '112233', points: 24 });
  const xml = powerPointMath(
    pic,
    { ...m, points: 30, color: '1264BE' },
    { points: 31.5, color: '335577' }
  );
  assert.match(xml, /<mc:Choice[^>]+Requires="a14".*<a14:m><m:oMathPara /);
  assert.equal(xml.split(id).length, 3);
  assert.equal(xml.split(box).length, 3);
  assert.ok(xml.endsWith('<mc:Fallback>' + pic + '</mc:Fallback></mc:AlternateContent>'));
  assert.match(xml, /sz="3150"/);
  assert.match(xml, /val="335577"/);
  assert.doesNotMatch(xml, /112233|2400|1264BE/);
  assert.throws(() => powerPointMath('<p:pic/>', m), /incomplete/);
});
