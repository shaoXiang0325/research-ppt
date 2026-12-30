'use strict';

function fail(msg) {
  throw new Error(msg);
}
function fields(obj, allowed, where) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail(where + ' must be an object');
  for (const key of Object.keys(obj))
    if (!allowed.includes(key)) fail(where + ' has unknown field ' + key);
}
function str(v, key, max = 3000) {
  if (typeof v !== 'string' || !v.trim() || /[\x00-\x08\x0b-\x1f\x7f\uFFFE\uFFFF]|\p{Cs}/u.test(v))
    fail(key + ' needs non-empty text without control characters');
  if (v.length > max) fail(key + ' exceeds ' + max + ' characters. Split the content.');
  return v.trim().replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
}
const opt = (v, k, max) => (v === undefined ? '' : str(v, k, max));
function oneOf(v, choices, name) {
  if (!choices.includes(v)) fail(name + ' must be ' + choices.join(' / '));
  return v;
}
function count(v, k, min, max) {
  if (!Number.isInteger(v) || v < min || v > max)
    fail(k + ' must be an integer from ' + min + ' to ' + max);
  return v;
}
function list(v, k, min = 1, max = 100) {
  if (!Array.isArray(v) || v.length < min || v.length > max)
    fail(k + ' needs ' + min + '–' + max + ' entries');
  return v;
}
function fontName(v) {
  if (typeof v !== 'string' || !/^[\p{L}\p{N} ._-]{1,80}$/u.test(v) || !v.trim())
    fail('Invalid font family');
  return v.trim();
}
function marker(i, n, k) {
  if (i === undefined) return;
  return count(i, k, 1, n);
}
function chartData(raw) {
  fields(
    raw,
    ['kind', 'labels', 'series', 'format', 'highlight', 'axisMin', 'axisMax', 'showValues'],
    'chart'
  );
  const kind = oneOf(raw.kind, ['column', 'line', 'bar'], 'chart.kind');
  const labels = list(raw.labels, 'labels', 2, kind === 'line' ? 160 : 60).map((x, i) =>
    str(x, 'labels[' + i + ']', 140)
  );
  if (labels.some((v) => v.includes('\n'))) fail('Use a single line for each chart category.');
  const series = list(raw.series, 'series', 1, 4).map((s, i) => {
    fields(s, ['name', 'values'], 'series entry');
    const name = str(s.name, 'series.name', 100);
    if (name.includes('\n')) fail('Use a single line for each series name.');
    if (
      !Array.isArray(s.values) ||
      s.values.length !== labels.length ||
      !s.values.every(Number.isFinite)
    )
      fail('Each series needs one finite number per category. Check ' + name);
    if (s.values.some((v) => v !== 0 && (Math.abs(v) > 1e100 || Math.abs(v) < 1e-100)))
      fail('Rescale extreme chart values to meaningful units.');
    return { name, values: s.values.slice() };
  });
  const format = raw.format === undefined ? 'General' : str(raw.format, 'format');
  if (!/^(General|(?:#,##)?0(\.0{1,8})?%?)$/.test(format))
    fail('Invalid number format. Use 0, 0.00, 0.0%, #,##0 or General.');
  const low = raw.axisMin,
    high = raw.axisMax,
    vals = series.flatMap((s) => s.values);
  if (
    low !== undefined &&
    (!Number.isFinite(low) || low > Math.min(...vals) || (kind !== 'line' && low > 0))
  )
    fail('axisMin excludes data or the bar chart baseline');
  if (
    high !== undefined &&
    (!Number.isFinite(high) || high < Math.max(...vals) || (kind !== 'line' && high < 0))
  )
    fail('axisMax excludes data or the bar chart baseline');
  if (
    [low, high].some((v) => v !== undefined && v !== 0 && (Math.abs(v) > 1e100 || Math.abs(v) < 1e-100))
  )
    fail('Use practical axis units.');
  if (low !== undefined && high !== undefined && low >= high) fail('axisMin must be below axisMax');
  if (raw.showValues !== undefined && typeof raw.showValues !== 'boolean')
    fail('chart.showValues must be true or false');
  if (raw.highlight !== undefined && (kind === 'line' || series.length > 1))
    fail('highlight is for one series of bars or columns');
  const highlight = marker(raw.highlight, labels.length, 'highlight');
  return {
    kind,
    labels,
    series,
    format,
    highlight,
    axisMin: low,
    axisMax: high,
    showValues: raw.showValues,
  };
}

// A paper's identity is typography, not a second abstract. Raw author lists stay in the notes.
function paperFields(raw) {
  fields(raw, ['name', 'institution', 'venue', 'year', 'keyLine'], 'paper');
  const p = {};
  for (const [key, limit] of Object.entries({name:90, institution:36, venue:36, year:4, keyLine:100})) {
    if (key !== 'name' && raw[key] === undefined) continue;
    const v = key === 'year' && Number.isInteger(raw[key]) ? String(raw[key]) : raw[key];
    const value = str(v, 'paper.' + key, limit);
    if (/[\r\n;；]|https?:\/\/|\d\s*(?:[%％]|\/\s*\d)/i.test(value))
      fail('Paper cover: move detailed results, links and extra sentences to notes.');
    if (key !== 'keyLine' && /[。！？]|\d{4}\.\d{4,5}|10\.\d{4,}\//.test(value))
      fail('Paper cover: use short bibliographic labels, no identifiers.');
    p[key] = value.replace(/\s+/g, ' ');
  }
  if (/[,，、|]/.test(p.institution || '')) fail('Use one lead institution on the paper cover.');
  if (p.year && !/^[12][0-9]{3}$/.test(p.year)) fail('Use a four-digit paper.year.');
  if (/\b[12][0-9]{3}\b/.test(p.venue || '')) fail('Keep paper.year separate from venue.');
  const line = p.keyLine || '';
  if (/[。！？!?]\s*\S|\.\s+\S/.test(line) ||
      line.replace(/\s/g, '').length > (/\p{Script=Han}/u.test(line) ? 28 : 80))
    fail('Paper cover: keep one short key sentence or move it to notes.');
  return p;
}
function paperLine(p, title) {
  const normalize = s => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  const heading = normalize(title), label = normalize(p.name);
  const repeated = heading === label ||
    (heading.startsWith(label) && /^[ :，,、—–]/.test(heading.slice(label.length)));
  const name = repeated ? '' : p.name;
  return [name, p.institution, [p.venue, p.year].filter(Boolean).join(' ')].filter(Boolean).join('   ·   ');
}

const options = {
  cover: ['paper', 'coverStyle', 'coverAsset', 'subtitle', 'author', 'image', 'alt', 'placement'],
  section: ['subtitle'],
  text: ['paragraphs'],
  closing: ['subtitle', 'image', 'alt', 'placement', 'author'],
  metric: ['value', 'label', 'body', 'image', 'alt'],
  comparison: ['left', 'right'],
  diagram: ['diagram'],
  steps: ['steps'],
  table: ['rows', 'widths', 'align', 'highlightRow'],
  equation: [
    'latex',
    'eqNumber',
    'body',
    'mathMode',
    'verified',
    'image',
    'alt',
    'sourceCrop',
    'sourcePage',
    'sourceBox',
  ],
  figure: ['image', 'alt', 'body', 'side', 'figureReview', 'locator'],
  pair: ['figures', 'figureReview'],
  chart: ['chart', 'insight'],
};
const known = Object.keys(options);
function noteImage(s) {
  return { image: str(s.image, 'image', 512), alt: str(s.alt, 'alt', 1000) };
}
function block(s, k) {
  fields(s, ['heading', 'body'], k);
  return {
    heading: str(s.heading, k + '.heading', 180),
    body: str(s.body, k + '.body', 1200),
  };
}
function validateSlide(raw, { allowMissingSources = false } = {}) {
  const t = oneOf(raw?.type, known, 'type');
  const opening = ['cover', 'section', 'closing'].includes(t);
  fields(
    raw,
    [
      'type',
      'locked',
      'variant',
      'imageUse',
      'title',
      'notes',
      'sources',
      'duration',
      'credit',
      ...(!opening ? ['summary', 'caption'] : []),
      ...options[t],
    ],
    'slide'
  );
  const s = {
    type: t,
    title: str(raw.title, 'title', 380),
    notes: opt(raw.notes, 'notes', 30000),
    sources: list(
      raw.sources === undefined ? [] : raw.sources,
      'sources',
      opening || allowMissingSources ? 0 : 1,
      50
    ).map((v, i) => str(v, 'source ' + (i + 1), 1500)),
  };
  if (raw.locked !== undefined && typeof raw.locked !== 'boolean') fail('locked must be a boolean');
  s.locked = !!raw.locked;
  if (raw.figureReview !== undefined)
    s.figureReview = require('./evidence.cjs').checkReview(raw.figureReview);
  if (raw.locator !== undefined) {
    if (!s.figureReview?.[0]?.context) fail('A locator needs the original figure context');
    s.locator = str(raw.locator, 'locator', 512);
  }
  s.imageUse = oneOf(raw.imageUse ?? 'evidence', ['evidence', 'decorative'], 'imageUse');
  if (raw.variant !== undefined)
    s.variant = oneOf(raw.variant, ['balanced', 'focus', 'airy', 'compact', 'original'], 'variant');
  s.caption = opt(raw.caption, 'caption', 600);
  s.summary = opt(raw.summary, 'summary', 500);
  s.credit = opt(raw.credit, 'credit', 180);
  if (raw.duration !== undefined) s.duration = count(raw.duration, 'duration', 1, 7200);
  if (raw.image !== undefined) Object.assign(s, noteImage(raw));
  if (raw.image === undefined && raw.alt !== undefined) fail('alt requires an image');
  if (t === 'cover') {
    if (raw.paper !== undefined) {
      if (raw.subtitle !== undefined || raw.author !== undefined)
        fail('Paper cover: use paper.keyLine only. Move the author list and old subtitle to notes.');
      s.paper = paperFields(raw.paper);
      if (s.paper.keyLine && [s.title, s.paper.name].some(text =>
          text.replace(/[\s。.!！?？]/g, '') === s.paper.keyLine.replace(/[\s。.!！?？]/g, '')))
        fail('Paper cover: remove the repeated key sentence.');
    }
    if (raw.coverStyle !== undefined)
      s.coverStyle = oneOf(
        raw.coverStyle,
        ['auto', 'classic', 'banner', 'center', 'columns', 'plate'],
        'coverStyle'
      );
    if (raw.coverAsset !== undefined) {
      const a = raw.coverAsset;
      if (
        !s.image ||
        !a ||
        !Number.isSafeInteger(a.page) ||
        a.page < 1 ||
        !/^\d{1,3}[A-Za-z]?$/.test(a.figure) ||
        typeof a.part !== 'string' ||
        a.part.length > 80 ||
        typeof a.sha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(a.sha256)
      )
        fail('Invalid source cover panel');
      s.coverAsset = { page: a.page, figure: a.figure, part: a.part, sha256: a.sha256 };
    }
  }
  if (opening) {
    s.subtitle = opt(raw.subtitle, 'subtitle', 450);
    s.author = opt(raw.author, 'author', 180);
    s.placement = oneOf(raw.placement || 'auto', ['auto', 'split', 'full'], 'placement');
    if (raw.placement && !s.image) fail('placement needs an image');
  }
  switch (t) {
    case 'equation':
      s.latex = opt(raw.latex, 'latex', 2048);
      s.eqNumber = opt(raw.eqNumber, 'eqNumber', 35);
      s.body = opt(raw.body, 'body', 700);
      s.mathMode = oneOf(raw.mathMode ?? 'auto', ['auto', 'native', 'image'], 'mathMode');
      if (raw.verified !== undefined && typeof raw.verified !== 'boolean')
        fail('verified must be a boolean');
      s.sourceCrop = opt(raw.sourceCrop, 'sourceCrop', 512);
      if (raw.sourcePage !== undefined) s.sourcePage = count(raw.sourcePage, 'sourcePage', 1, 99999);
      if (raw.sourceBox !== undefined) {
        const r = list(raw.sourceBox, 'sourceBox', 4, 4);
        if (r.some((v) => !Number.isFinite(v) || v < 0 || v > 1) || r[2] <= r[0] || r[3] <= r[1])
          fail('sourceBox requires x0,y0,x1,y1 as fractions');
        s.sourceBox = r;
      }
      s.verified = raw.verified ?? !s.sourceCrop;
      if (!s.verified && !s.sourceCrop) fail('Unconfirmed math needs a sourceCrop for review.');
      if (!s.latex && s.verified) fail('Enter the LaTeX expression.');
      if (!s.verified && s.mathMode === 'native')
        fail('Confirm the original before requiring editable math.');
      break;
    case 'text':
      s.paragraphs = list(raw.paragraphs, 'paragraphs', 1, 80).map((v) => str(v, 'paragraph', 10000));
      break;
    case 'metric':
      s.value = str(raw.value, 'value', 48);
      s.label = str(raw.label, 'label', 140);
      s.body = opt(raw.body, 'body', 720);
      break;
    case 'diagram': {
      fields(raw.diagram, ['kind', 'rows'], 'diagram');
      const kind = oneOf(raw.diagram.kind, ['parallel', 'flow', 'example'], 'diagram.kind');
      const flow = kind === 'flow', cols = flow ? 2 : 3;
      const rows = list(raw.diagram.rows, 'diagram.rows', flow ? 3 : 2, flow ? 4 : 3).map((row, i) =>
        list(row, 'diagram row ' + (i + 1), cols, cols).map(v => str(v, 'diagram cell', 100)));
      if (kind === 'example' && rows.some(row => !/^[+-]{2,12}$/.test(row[1]) || row[1].length !== rows[0][1].length))
        fail('Example rows need equally many + or - marks (2–12).');
      s.diagram = { kind, rows };
      break;
    }
    case 'steps':
      s.steps = list(raw.steps, 'steps', 2, 32).map((v, i) => block(v, 'steps[' + i + ']'));
      break;
    case 'comparison':
      s.left = block(raw.left, 'left');
      s.right = block(raw.right, 'right');
      break;
    case 'figure':
      Object.assign(s, noteImage(raw));
      s.body = opt(raw.body, 'body', 850);
      s.side = oneOf(raw.side || 'auto', ['auto', 'left', 'right'], 'side');
      break;
    case 'pair':
      s.figures = list(raw.figures, 'figures', 2, 2).map((item) => {
        fields(item, ['image', 'alt', 'label'], 'figures item');
        return { ...noteImage(item), label: str(item.label, 'label', 120) };
      });
      break;
    case 'chart':
      s.chart = chartData(raw.chart);
      if (raw.insight) s.insight = block(raw.insight, 'insight');
      break;
    case 'table': {
      const n = list(list(raw.rows, 'rows', 2, 201)[0], 'table header', 2, 14).length;
      s.rows = raw.rows.map((r, i) =>
        list(r, 'row ' + (i + 1), n, n).map((val) =>
          Number.isFinite(val) ? String(val) : str(val, 'cell', 1000)
        )
      );
      if (raw.widths !== undefined) {
        s.widths = list(raw.widths, 'widths', n, n);
        if (s.widths.some((x) => !Number.isFinite(x) || x < 0.001 || x > 10000))
          fail('widths must use positive, relative column weights');
      }
      if (raw.align !== undefined)
        s.align = list(raw.align, 'align', n, n).map((x) =>
          oneOf(x, ['left', 'center', 'right'], 'column alignment')
        );
      s.highlightRow = marker(raw.highlightRow, s.rows.length - 1, 'highlightRow');
      break;
    }
  }
  return s;
}
function validate(plan, { allowMissingSources = false } = {}) {
  fields(
    plan,
    [
      'version',
      'seriesColors',
      'optimize',
      'screen',
      'language',
      'font',
      'headingFont',
      'theme',
      'accent',
      'slides',
      'slideCount',
      'maxSlides',
      'footer',
      'density',
      'title',
      'author',
      'minutes',
    ],
    'deck'
  );
  if (plan.version !== undefined && ![1, 2].includes(plan.version)) fail('Unsupported plan version');
  const language = plan.language === undefined ? 'zh-CN' : str(plan.language, 'language');
  if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(language)) fail('Invalid language tag');
  const slides = list(plan.slides, 'slides', 1, 250).map((s, i) => {
    try {
      return validateSlide(s, { allowMissingSources });
    } catch (e) {
      fail('Slide ' + (i + 1) + ': ' + e.message);
    }
  });
  if (plan.theme !== undefined) oneOf(plan.theme, ['atlas', 'folio', 'orbit'], 'theme');
  if (
    plan.accent !== undefined &&
    (typeof plan.accent !== 'string' || !/^#?[\da-f]{6}$/i.test(plan.accent))
  )
    fail('accent must be a six-digit RGB color');
  const input = {
    slides,
    language,
    title: opt(plan.title, 'title', 360) || slides[0].title.replace(/\n/g, ' '),
    author: opt(plan.author, 'author', 240),
    footer: opt(plan.footer, 'footer', 130),
    theme: plan.theme || 'atlas',
    density: oneOf(plan.density || 'standard', ['standard', 'talk'], 'density'),
    accent: plan.accent,
  };
  if (plan.optimize !== undefined && typeof plan.optimize !== 'boolean')
    fail('optimize must be a boolean');
  input.optimize = plan.optimize ?? false;
  if (plan.seriesColors !== undefined)
    input.seriesColors = require('./direction.cjs').checkColors(plan.seriesColors);
  input.screen = oneOf(plan.screen ?? 720, [720, 1080, 2160], 'screen');
  if (plan.font !== undefined) input.font = fontName(plan.font);
  if (plan.headingFont !== undefined) input.headingFont = fontName(plan.headingFont);
  for (const k of ['slideCount', 'maxSlides', 'minutes'])
    if (plan[k] !== undefined) input[k] = count(plan[k], k, 1, k === 'minutes' ? 600 : 250);
  if (input.maxSlides < input.slideCount) fail('maxSlides cannot be smaller than slideCount');
  return input;
}
module.exports = {
  validate,
  validateSlide,
  paperLine,
  known,
  options,
  fail,
  fontName,
  str,
};
