'use strict';
// Both outputs use the same MathJax tree. No autoload, HTML, external
// references or user-defined commands. See references/math-notices.txt.
const { mathjax, TeX, SVG, liteAdaptor, RegisterHTMLHandler } = require('../vendor/tex.cjs');
const M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const A14 = 'http://schemas.microsoft.com/office/drawing/2010/main';
const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const commands = new Set(
  `
begin end
alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa varkappa lambda mu nu
xi omicron pi varpi rho varrho sigma varsigma tau upsilon phi varphi chi psi omega
Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega
frac dfrac tfrac cfrac sqrt binom dbinom tbinom left right big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr
langle rangle lvert rvert vert Vert lVert rVert lbrace rbrace lceil rceil lfloor rfloor lbrack rbrack
vec hat widehat tilde widetilde bar overline underline dot ddot acute grave breve check
boldsymbol mathbf mathrm mathit mathsf mathtt mathcal mathbb mathfrak mathnormal text textrm textit textbf operatorname
sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth exp log ln lg lim limsup liminf min max arg inf sup det dim ker gcd Pr
sum prod coprod int iint iiint oint bigotimes bigoplus bigcup bigcap bigvee bigwedge limits nolimits
pm mp times cdot cdots dots dotsc dotsb ldots vdots ddots div star ast circ bullet oplus ominus odot otimes
ge le geq leq geqslant leqslant gg ll neq ne not approx equiv sim simeq asymp propto congr
subset supset subseteq supseteq setminus emptyset varnothing cap cup in ni notin
to gets iff implies leftarrow rightarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow
mapsto longrightarrow longleftarrow Longrightarrow Longleftarrow updownarrow uparrow downarrow
infty nabla partial forall exists nexists neg lnot top bot perp parallel mid land lor wedge vee
ell hbar prime Re Im aleph angle triangle degree square circledast
quad qquad enspace thinspace displaystyle textstyle scriptstyle scriptscriptstyle
`
    .trim()
    .split(/\s+/)
);
const environment = /^(?:matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|cases|aligned|gathered)$/;
const error = (msg) => {
  throw new Error('LaTeX: ' + msg);
};
const xml = (str) =>
  String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

function validate(source) {
  if (typeof source !== 'string' || !source.trim() || source.length > 2048)
    error('supply 1–2048 characters');
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\uFFFE\uFFFF]|\p{Cs}/u.test(source))
    error('invalid character');
  const tex = source
    .trim()
    .replace(
      /^\$\$([\s\S]+)\$\$$|^\$([^$]+)\$$|^\\\(([\s\S]+)\\\)$|^\\\[([\s\S]+)\\\]$/,
      (_, a, b, c, d) => a || b || c || d
    );
  let level = 0,
    env = 0,
    rows = 1,
    ops = 0,
    cells = 1;
  for (let i = 0; i < tex.length; i++) {
    const c = tex[i];
    if (c === '\\') {
      const cmd = tex.slice(i + 1).match(/^[a-zA-Z]+|^[^a-zA-Z]/)?.[0];
      if (!cmd || (!commands.has(cmd) && !/^[\\{},;:| !#%&_$]$/.test(cmd)))
        error('unsupported command \\' + (cmd || ''));
      i += cmd.length;
      if (++ops > 256) error('too many operations');
      if (cmd === 'begin' || cmd === 'end') {
        const name = tex.slice(i + 1).match(/^\{([A-Za-z*]+)\}/)?.[1];
        if (!name || !environment.test(name)) error('unsupported environment ' + (name || ''));
        env += cmd === 'begin' ? 1 : -1;
        if (env < 0 || env > 6) error('invalid or deeply nested environment');
      }
      if (cmd === '\\' && (!env || ++rows > 24 || /^\s*\[/.test(tex.slice(i + 1))))
        error(
          'use \\, or an aligned/matrix environment with at most 24 rows, without custom row spacing'
        );
    } else if (c === '{') {
      if (++level > 24) error('expression nested too deeply');
    } else if (c === '}') {
      if (--level < 0) error('unbalanced braces');
    } else if ('%$#'.includes(c)) error('escape the character ' + c);
    else if (c === '&' && ++cells > 384) error('too many alignment cells');
    else if (c === '&' && !env) error('use & only to align cells in a matrix or aligned environment');
  }
  if (level || env) error('unbalanced braces or environments');
  if (/(?:[_^]|\\(?:[dt]?frac|sqrt))\s*\{\s*\}/.test(tex)) error('missing an argument');
  return tex;
}

function style(opts = {}) {
  const color = String(opts.color ?? '10263A')
    .replace(/^#/, '')
    .toUpperCase();
  const points = opts.points ?? 28;
  if (!/^[\dA-F]{6}$/.test(color) || !Number.isFinite(points) || points < 1 || points > 400)
    error('invalid color or point size');
  return { color, points };
}
function runProps({ points, color }) {
  return `<a:rPr lang="en-US" sz="${Math.round(points * 100)}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="Cambria Math"/></a:rPr>`;
}

const tag = (name, body) => `<m:${name}>${body}</m:${name}>`;
const value = (name, v) => `<m:${name} m:val="${xml(v)}"/>`;
const styles = { normal: 'p', bold: 'b', italic: 'i', 'bold-italic': 'bi' };
const scripts = {
  'double-struck': 'double-struck',
  script: 'script',
  '-tex-calligraphic': 'script',
  fraktur: 'fraktur',
  monospace: 'monospace',
  'sans-serif': 'sans-serif',
};
const nary = /^[∑∏∐∫∬∭∮⨂⨁⋃⋂⋁⋀]$/u;
const accChars = {
  '→': '\u20d7',
  '^': '\u0302',
  '~': '\u0303',
  '˜': '\u0303',
  '¯': '\u0305',
  '˙': '\u0307',
  '¨': '\u0308',
  ˇ: '\u030c',
  '˘': '\u0306',
  '´': '\u0301',
  '`': '\u0300',
};
const get = (n, k) => n?.attributes?.get(k);
const children = (n) => n?.childNodes || [];
const text = (n) => (n?.isToken ? n.getText() : '');
function naryData(n) {
  if (nary.test(text(n))) return { character: text(n) };
  if (!/^(msubsup|msup|msub|munderover|mover|munder)$/.test(n?.kind)) return null;
  const [base, lo, hi] = children(n);
  if (!nary.test(text(base))) return null;
  const supOnly = n.kind === 'msup' || n.kind === 'mover';
  return {
    character: text(base),
    lo: supOnly ? null : lo,
    hi: supOnly ? lo : hi,
    limits: /^m[uo]/.test(n.kind),
  };
}

function toOffice(root, options) {
  const rp = runProps(options);
  const ctrl = tag('ctrlPr', rp);
  const run = (s, variant = 'normal', normalText = false) => {
    if (!s) return '';
    if (s === '\u2061') s = '\u2009';
    const script = Object.hasOwn(scripts, variant) ? value('scr', scripts[variant]) : '';
    const sty = Object.hasOwn(styles, variant)
      ? styles[variant]
      : String(variant).includes('bold')
        ? 'b'
        : 'p';
    return tag(
      'r',
      tag('rPr', normalText && sty === 'p' ? value('nor', 1) : script + value('sty', sty)) +
        rp +
        tag('t', xml(s))
    );
  };
  function op(data, operand) {
    const { character, lo, hi, limits } = data;
    const lower = limits ?? '∑∏∐⋃⋂⋁⋀⨂⨁'.includes(character);
    const props =
      value('chr', character) +
      value('limLoc', lower ? 'undOvr' : 'subSup') +
      value('grow', operand.includes('<m:nary>') ? '0' : '1') +
      value('subHide', lo ? '0' : '1') +
      value('supHide', hi ? '0' : '1') +
      ctrl;
    return tag(
      'nary',
      tag('naryPr', props) + tag('sub', convert(lo)) + tag('sup', convert(hi)) + tag('e', operand)
    );
  }
  function row(xs) {
    let out = '';
    for (let i = 0; i < xs.length; i++) {
      const item = xs[i],
        big = naryData(item);
      if (!big) {
        out += convert(item);
        continue;
      }
      let j = i + 1;
      // Preserve the operand of the large operator as an editable argument.
      // Stop at a top-level relationship or binary sign, never inside a group.
      let depth = 0;
      while (j < xs.length) {
        const token = text(xs[j]);
        if (depth === 0 && j > i + 1 && /^[+\-−=≠≤≥<>±∓≈∼∝,;]$/u.test(token)) break;
        if (/^[([{]$/.test(token)) depth++;
        if (/^[)\]}]$/.test(token) && --depth < 0) break;
        j++;
      }
      out += op(big, row(xs.slice(i + 1, j)));
      i = j - 1;
    }
    return out;
  }
  function table(n) {
    const cells = children(n).map((r) => children(r));
    const w = Math.max(...cells.map((c) => c.length));
    if (!w || w > 16 || cells.length > 24) error('matrix is empty or too large');
    const align = String(get(n, 'columnalign') || 'center').split(/\s+/);
    let columns = '';
    for (let c = 0; c < w; c++) {
      const a = align[Math.min(c, align.length - 1)];
      columns += tag(
        'mc',
        tag('mcPr', value('count', 1) + value('mcJc', a === 'left' || a === 'right' ? a : 'center'))
      );
    }
    const props = value('baseJc', 'center') + value('plcHide', '1') + tag('mcs', columns) + ctrl;
    return tag(
      'm',
      tag('mPr', props) +
        cells
          .map((r) => tag('mr', Array.from({ length: w }, (_, j) => tag('e', convert(r[j]))).join('')))
          .join('')
    );
  }
  function convert(n) {
    if (!n) return '';
    const kind = n.kind,
      xs = children(n),
      [a, b, c] = xs;
    const big = naryData(n);
    if (big) return op(big, '');
    switch (kind) {
      case 'math':
      case 'inferredMrow':
      case 'TeXAtom':
      case 'mstyle':
      case 'mtd':
        return row(xs);
      case 'mrow': {
        if (n.getProperty('open') !== undefined && xs.length >= 2) {
          const props =
            value('begChr', n.getProperty('open')) +
            value('endChr', n.getProperty('close') || '') +
            value('grow', '1') +
            ctrl;
          return tag('d', tag('dPr', props) + tag('e', row(xs.slice(1, -1))));
        }
        return row(xs);
      }
      case 'mi':
      case 'mn':
      case 'mo':
      case 'mtext':
        return run(text(n), get(n, 'mathvariant'), kind === 'mtext');
      case 'mspace': {
        const width = parseFloat(get(n, 'width'));
        return width < 0
          ? ''
          : run(
              width >= 2 ? '\u2003\u2003' : width >= 1 ? '\u2003' : width >= 0.5 ? '\u2002' : '\u2009'
            );
      }
      case 'msub':
      case 'msup':
      case 'msubsup': {
        const name = kind === 'msub' ? 'sSub' : kind === 'msup' ? 'sSup' : 'sSubSup';
        return tag(
          name,
          tag(name + 'Pr', ctrl) +
            tag('e', convert(a)) +
            (kind === 'msup' ? '' : tag('sub', convert(b))) +
            (kind === 'msub' ? '' : tag('sup', convert(kind === 'msup' ? b : c)))
        );
      }
      case 'mfrac': {
        const numerator = convert(a),
          denominator = convert(b);
        if (!numerator || !denominator) error('missing a numerator or denominator');
        return tag(
          'f',
          tag('fPr', value('type', parseFloat(get(n, 'linethickness')) === 0 ? 'noBar' : 'bar') + ctrl) +
            tag('num', numerator) +
            tag('den', denominator)
        );
      }
      case 'msqrt':
      case 'mroot':
        return tag(
          'rad',
          tag('radPr', value('degHide', kind === 'msqrt' ? 1 : 0) + ctrl) +
            tag('deg', convert(b)) +
            tag('e', convert(a))
        );
      case 'mover':
      case 'munder':
      case 'munderover': {
        const mark = text(b);
        if ((kind === 'mover' && mark === '―') || (kind === 'munder' && ['―', '_'].includes(mark)))
          return tag(
            'bar',
            tag('barPr', value('pos', kind === 'mover' ? 'top' : 'bot') + ctrl) + tag('e', convert(a))
          );
        if (
          kind === 'mover' &&
          Object.hasOwn(accChars, mark) &&
          (b.getProperty('mathaccent') || get(n, 'accent'))
        )
          return tag('acc', tag('accPr', value('chr', accChars[mark]) + ctrl) + tag('e', convert(a)));
        const limit = (name, base, lim) =>
          tag(name, tag(name + 'Pr', ctrl) + tag('e', base) + tag('lim', convert(lim)));
        if (kind === 'mover') return limit('limUpp', convert(a), b);
        const lo = limit('limLow', convert(a), b);
        return kind === 'munder' ? lo : limit('limUpp', lo, c);
      }
      case 'mtable':
        return table(n);
      case 'merror':
        error(get(n, 'data-mjx-error') || 'invalid expression');
      default:
        error('unsupported mathematical construct ' + kind);
    }
  }
  const out = convert(root);
  if (!out.includes('<m:t>') && !out.includes('<m:nary>')) error('empty expression');
  return `<m:oMath xmlns:m="${M}" xmlns:a="${A}">${out}</m:oMath>`;
}

// MathJax crops stretched glyph paths with nested SVG viewports. Some offline
// rasterizers paint beyond those viewports. Express those crops explicitly.
// References are generated locally, never read from the expression.
function clipGlyphs(svg) {
  let n = 0;
  return svg.replace(/<svg (width="[^>]+)>([\s\S]*?)<\/svg>/g, (_, attrs, child) => {
    const getNum = (key) => Number(attrs.match(new RegExp(key + '="([^"]+)"'))?.[1]);
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(getNum);
    const [vx, vy, vw, vh] = (attrs.match(/viewBox="([^"]+)"/)?.[1] || '').split(/\s+/).map(Number);
    if (![x, y, w, h, vx, vy, vw, vh].every(Number.isFinite) || w !== vw || h !== vh)
      error('unexpected stretched glyph metrics');
    const id = 'eq-crop-' + ++n;
    return (
      '<defs><clipPath id="' +
      id +
      '"><rect x="' +
      x +
      '" y="' +
      y +
      '" width="' +
      w +
      '" height="' +
      h +
      '"/></clipPath></defs>' +
      '<g clip-path="url(#' +
      id +
      ')"><g transform="translate(' +
      (x - vx) +
      ',' +
      (y - vy) +
      ')">' +
      child +
      '</g></g>'
    );
  });
}

// Isolate parser state for each expression. Limiting both the user source and
// MathJax's own expansion buffer keeps this safe to call on imported projects.
function compileMath(latex, opts = {}) {
  const tex = validate(latex);
  const { color, points } = style(opts);
  try {
    const input = new TeX({ packages: ['base', 'ams', 'boldsymbol'], maxMacros: 300, maxBuffer: 4096 });
    const doc = mathjax.document('', { InputJax: input, OutputJax: new SVG({ fontCache: 'none' }) });
    const item = new doc.options.MathItem(tex, input, true);
    item.start.node = adaptor.body(doc.document);
    item.setMetrics(16, 8, 1280, 100000, 1);
    item.convert(doc);
    const omml = toOffice(item.root, { color, points });
    const svgNode = adaptor.firstChild(item.typesetRoot);
    const vb = String(adaptor.getAttribute(svgNode, 'viewBox')).split(/\s+/).map(Number);
    if (
      vb.length !== 4 ||
      vb.some((x) => !Number.isFinite(x)) ||
      vb[2] <= 0 ||
      vb[3] <= 0 ||
      vb[2] > 200000 ||
      vb[3] > 50000
    )
      error('invalid or oversized output');
    // MathJax TeX paths use 1000 design units/em. Include exterior bearings
    // for italic overshoots and radicals when the SVG is rasterized.
    const padX = 120,
      padY = 140;
    const width = (vb[2] + 2 * padX) / 1000,
      height = (vb[3] + 2 * padY) / 1000;
    adaptor.setAttribute(
      svgNode,
      'viewBox',
      [vb[0] - padX, vb[1] - padY, vb[2] + 2 * padX, vb[3] + 2 * padY].join(' ')
    );
    adaptor.setAttribute(svgNode, 'width', String(Math.ceil(width * 64)));
    adaptor.setAttribute(svgNode, 'height', String(Math.ceil(height * 64)));
    adaptor.removeAttribute(svgNode, 'style');
    const svg = adaptor
      .outerHTML(svgNode)
      .replace(/(fill|stroke)="currentColor"/g, '$1="#' + color + '"');
    if (
      !svg.startsWith('<svg ') ||
      /<(?:script|foreignObject|image|use|a)\b|(?:on\w+|href)\s*=|url\(/i.test(svg)
    )
      error('nonlocal or unsafe SVG');
    return { svg: clipGlyphs(svg), width, height, omml, points, color };
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('LaTeX:')) throw e;
    error(String(e?.message || e).slice(0, 200));
  }
}

// [MS-ODRAWXML] section 3.5. Use one selectable shape, with the same nonvisual id
// and box as the original picture in the alternate branch. Math remains live
// in PowerPoint and consumers without a14 support can read the fallback.
function powerPointMath(pic, compiled, options = {}) {
  const current = style({ ...compiled, ...options });
  const nv = pic.match(/<p:cNvPr\b[^>]*?(?:\/>|>[\s\S]*?<\/p:cNvPr>)/)?.[0];
  const xfrm = pic.match(/<a:xfrm\b[^>]*>[\s\S]*?<\/a:xfrm>/)?.[0];
  if (
    !nv ||
    !xfrm ||
    !pic.startsWith('<p:pic>') ||
    !pic.endsWith('</p:pic>') ||
    !compiled.omml?.startsWith('<m:oMath ')
  )
    error('incomplete native formula or fallback shape');
  const rp = runProps(current);
  const omml = compiled.omml.replace(/<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>/g, () => rp);
  const size = Math.round(current.points * 100);
  const math = `<a14:m><m:oMathPara xmlns:m="${M}"><m:oMathParaPr><m:jc m:val="center"/></m:oMathParaPr>${omml}</m:oMathPara></a14:m>`;
  const body = `<p:txBody><a:bodyPr wrap="none" lIns="0" rIns="0" tIns="0" bIns="0" anchor="ctr" anchorCtr="1"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="ctr"><a:defRPr sz="${size}"><a:latin typeface="Cambria Math"/></a:defRPr></a:pPr>${math}<a:endParaRPr lang="en-US" sz="${size}"/></a:p></p:txBody>`;
  const sp = `<p:sp><p:nvSpPr>${nv}<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr>${body}</p:sp>`;
  return `<mc:AlternateContent xmlns:mc="${MC}"><mc:Choice xmlns:a14="${A14}" Requires="a14">${sp}</mc:Choice><mc:Fallback>${pic}</mc:Fallback></mc:AlternateContent>`;
}

module.exports = { compileMath, powerPointMath, normalizeMathSource: validate };
