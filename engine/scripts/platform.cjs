'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const { estimate } = require('./typography.cjs');
const loaded = new Map();
const familyNames = {
  mac: 'PingFang SC',
  win: 'Microsoft YaHei',
  linux: 'Noto Sans CJK SC',
};
function fileIfPresent(paths) {
  return paths.find((p) => p && fs.existsSync(p));
}
function appleFace(pattern) {
  const base = '/System/Library/AssetsV2';
  if (!fs.existsSync(base)) return undefined;
  try {
    for (const name of fs.readdirSync(base).filter((x) => x.startsWith('com_apple_MobileAsset_Font'))) {
      const dir = path.join(base, name);
      for (const asset of fs.readdirSync(dir)) {
        if (!asset.endsWith('.asset')) continue;
        const file = path.join(dir, asset, 'AssetData', pattern);
        if (fs.existsSync(file)) return file;
      }
    }
  } catch {
    /* The built-in fonts still work on systems with protected MobileAssets. */
  }
}
function locate(face, bold) {
  const mac = process.platform === 'darwin';
  const short = face.toLowerCase().replace(/[\s_-]/g, '');
  const fonts = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts');
  if (mac && short === 'pingfangsc')
    return fileIfPresent(['/System/Library/Fonts/PingFang.ttc']) || appleFace('PingFang.ttc');
  const names = {
    microsoftyahei: [bold ? 'msyhbd.ttc' : 'msyh.ttc'],
    arial: [bold ? 'arialbd.ttf' : 'arial.ttf', bold ? 'Arial Bold.ttf' : 'Arial.ttf'],
    georgia: [bold ? 'georgiab.ttf' : 'georgia.ttf', bold ? 'Georgia Bold.ttf' : 'Georgia.ttf'],
    songtisc: ['Songti.ttc'],
    hiraginosansgb: ['Hiragino Sans GB.ttc'],
    simsun: ['simsun.ttc'],
    notosanscjksc: [bold ? 'NotoSansCJK-Bold.ttc' : 'NotoSansCJK-Regular.ttc'],
    helveticaneue: ['HelveticaNeue.ttc'],
    aptos: ['aptos' + (bold ? 'bold' : '') + '.ttf'],
  };
  const dirs = mac
    ? [
        '/System/Library/Fonts/Supplemental',
        '/System/Library/Fonts',
        '/Library/Fonts',
        path.join(os.homedir(), 'Library/Fonts'),
      ]
    : process.platform === 'win32'
      ? [fonts]
      : ['/usr/share/fonts/opentype/noto', '/usr/share/fonts/truetype/msttcorefonts'];
  const candidates = names[short] || [
    face + (bold ? ' Bold' : '') + '.ttf',
    face + '.ttc',
    face.replace(/ /g, '') + (bold ? '-Bold' : '-Regular') + '.otf',
  ];
  const match = fileIfPresent(dirs.flatMap((dir) => candidates.map((n) => path.join(dir, n))));
  if (match) return match;
  if (process.platform === 'linux') {
    try {
      const font = cp
        .execFileSync('fc-match', ['-f', '%{family}\\n%{file}', '--', face + (bold ? ':bold' : '')], {
          encoding: 'utf8',
          timeout: 1500,
          stdio: ['ignore', 'pipe', 'ignore'],
        })
        .trim()
        .split('\n');
      if (font[0].toLowerCase().includes(face.toLowerCase()) && fs.existsSync(font[1])) return font[1];
    } catch {
      /* an estimate is reported to the user */
    }
  }
}
function loadFile(file) {
  // A long-running Node client may switch projects or replace a font in place.
  try {
    const stat = fs.statSync(file);
    const key = [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('/');
    const cached = loaded.get(file);
    if (cached?.key === key) return cached.faces;
    const book = require('../vendor/fonts.cjs').fontkit().openSync(file);
    const faces = book.fonts || [book];
    if (loaded.size >= 8) loaded.delete(loaded.keys().next().value);
    loaded.set(file, { key, faces });
    return faces;
  } catch { return []; }
}
function systemFonts(files = []) {
  const extras = files.flatMap((file) => {
    if (!fs.existsSync(file)) throw Error('Font file not found: ' + file);
    const matches = loadFile(file);
    if (!matches.length) throw Error('Cannot read font: ' + file);
    return matches;
  });
  const widths = new WeakMap(),
    active = new Map(),
    stats = new Map(),
    fallbackCache = new Map();
  function resolve(face, bold, record = true) {
    const key = face + (bold ? ' Bold' : '');
    if (!active.has(key)) {
      const available = (fonts) =>
        fonts.filter((f) => f.familyName?.toLowerCase() === face.toLowerCase());
      let pool = available(extras);
      if (!pool.length) {
        const file = locate(face, bold);
        if (file) pool = available(loadFile(file));
      }
      const choose = (filters) =>
        filters.map((re) => pool.find((f) => re.test(f.subfamilyName))).find(Boolean);
      const ft =
        choose(
          bold
            ? [/^Bold$/i, /semibold/i, /bold/i, /medium/i, /regular/i]
            : [/regular|book|normal|roman/i, /medium/i]
        ) ||
        pool[0] ||
        null;
      active.set(key, ft);
    }
    if (record && !stats.has(key)) {
      const ft = active.get(key);
      stats.set(key, {
        name: key,
        mode: ft ? 'fontkit' : 'estimate',
        face: ft?.postscriptName || null,
        missing: new Set(),
      });
    }
    return active.get(key);
  }
  // Only use a real installed font with a checked glyph. Avoid splitting
  // ligatures, combining marks, emoji sequences or contextual shaping runs.
  function alternate(code, bold) {
    const key = code * 2 + Number(!!bold);
    if (fallbackCache.has(key)) return fallbackCache.get(key);
    const ch = String.fromCodePoint(code);
    if (!/^[\p{Script=Latin}\p{Script=Greek}\p{Sm}\p{No}\u2070-\u209f]$/u.test(ch)) return null;
    const choices = ['Arial', 'Helvetica Neue', 'Times New Roman', 'DejaVu Sans'];
    for (const family of choices) {
      const font = resolve(family, bold, false);
      if (font?.hasGlyphForCodePoint(code)) {
        const match = { family, width: font.glyphForCodePoint(code).advanceWidth / font.unitsPerEm };
        fallbackCache.set(key, match);
        return match;
      }
    }
    fallbackCache.set(key, null);
    return null;
  }
  function missingGlyph(ch, family, bold) {
    const code = ch.codePointAt(0);
    if (code === 0x200d || code === 0xfe0f || /[\n\r\t]/u.test(ch)) return null;
    const face = resolve(family, bold);
    if (!face || face.hasGlyphForCodePoint(code)) return null;
    return { face: face.postscriptName, fallback: alternate(code, bold)?.family || null };
  }
  function recordGlyphs(entries) {
    // An unchosen candidate may have measured a different font. Report only
    // the glyphs actually needed by the final, paginated composition.
    for (const record of stats.values()) record.missing.clear();
    for (const entry of entries) {
      if (entry.status !== 'missing') continue;
      const record = stats.get(entry.font + (entry.bold ? ' Bold' : ''));
      if (record && record.missing.size < 25) record.missing.add(entry.char);
    }
  }
  return {
    preferred:
      process.platform === 'darwin'
        ? familyNames.mac
        : process.platform === 'win32'
          ? familyNames.win
          : familyNames.linux,
    resolve,
    missingGlyph,
    recordGlyphs,
    measure(str, face, bold) {
      const f = resolve(face, bold);
      if (!f) return estimate(str, bold);
      const rec = stats.get(face + (bold ? ' Bold' : ''));
      let cache = widths.get(f);
      if (!cache) widths.set(f, cache = new Map());
      let w = 0;
      for (const ch of str) {
        const code = ch.codePointAt(0);
        if (ch === '\n' || code === 0x200d || code === 0xfe0f) continue;
        // Only cache successful metrics. Missing glyphs still need per-slide diagnostics.
        if (cache.has(code)) w += cache.get(code);
        else if (f.hasGlyphForCodePoint(code)) {
          const em = f.glyphForCodePoint(code).advanceWidth / f.unitsPerEm;
          if (cache.size < 4096) cache.set(code, em);
          w += em;
        } else {
          if (rec.missing.size < 25) rec.missing.add(ch);
          w += alternate(code, bold)?.width ?? estimate(ch, bold);
        }
      }
      return w;
    },
    status: () => [...stats.values()].map((v) => ({ ...v, missing: [...v.missing].join('') })),
  };
}
function fileImages(root) {
  const known = new Map();
  let total = 0;
  return (file) => {
    if (known.has(file)) return known.get(file);
    if (path.isAbsolute(file) || /^[a-z]+:/i.test(file) || file.includes('\\'))
      throw Error('Use a relative local image path');
    const dir = fs.realpathSync(root);
    const target = fs.realpathSync(path.resolve(dir, file));
    const rel = path.relative(dir, target);
    if (path.isAbsolute(rel) || rel === '..' || rel.startsWith('..' + path.sep))
      throw Error('image escapes the plan folder');
    const stat = fs.statSync(target);
    if (!stat.isFile() || stat.size > 24 * 1024 * 1024)
      throw Error('Image must be a local file up to 24 MiB');
    total += stat.size;
    if (total > 160 * 1024 * 1024)
      throw Error('Images exceed 160 MiB. Use smaller sources or split this deck.');
    const bytes = fs.readFileSync(target);
    const jpg = bytes.subarray(0, 3).toString('hex') === 'ffd8ff';
    if (!(jpg || bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'))
      throw Error('Only PNG and JPEG images are supported.');
    const { width, height, orientation } = require('../vendor/images.cjs').probe().imageSize(bytes);
    if (!width || !height || width * height > 45000000)
      throw Error('Use an image with 1 to 45 million pixels or smaller.');
    if (orientation > 1)
      throw Error('Image has rotation metadata. Export an upright copy to preserve its orientation.');
    let decoded;
    const im = {
      width,
      height,
      data: 'data:image/' + (jpg ? 'jpeg' : 'png') + ';base64,' + bytes.toString('base64'),
      sample(x, y) {
        if (!decoded)
          decoded = jpg
            ? require('../vendor/images.cjs').jpeg().decode(bytes, {
                useTArray: true,
                maxResolutionInMP: 45,
                maxMemoryUsageInMB: 430,
              })
            : require('../vendor/images.cjs').png().PNG.sync.read(bytes);
        const i = (Math.floor(x * width) + Math.floor(y * height) * width) * 4;
        return [decoded.data[i], decoded.data[i + 1], decoded.data[i + 2], decoded.data[i + 3]];
      },
    };
    known.set(file, im);
    return im;
  };
}
module.exports = { fileImages, systemFonts, locate };
