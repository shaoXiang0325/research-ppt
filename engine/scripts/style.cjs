'use strict';
const themes = {
  atlas: {
    name: '远山',
    paper: 'F8FAFC',
    ink: '10263A',
    text: '233C52',
    muted: '4F6477',
    accent: '005B96',
    dark: '102943',
    onDark: 'FBFCFF',
    bright: '98DDFF',
    light: 'E4F1FA',
    rule: 'C3D1DC',
    header: '102943',
    plot: ['00639F', 'B44822', '1C7462', '7A4A99'],
    heading: 50,
    margin: 72,
    align: 'left',
  },
  folio: {
    name: '书页',
    paper: 'FBF8F1',
    ink: '292820',
    text: '3C3931',
    muted: '635F54',
    accent: '98402A',
    dark: '362C25',
    onDark: 'FEF8EA',
    bright: 'FFCC8D',
    light: 'F4E6D7',
    rule: 'D9CBBB',
    header: '362C25',
    plot: ['A44628', '1D625C', '484D86', '806204'],
    heading: 53,
    margin: 80,
    align: 'left',
  },
  orbit: {
    name: '极夜',
    paper: '0E1928',
    ink: 'F4F8FE',
    text: 'DCE5F0',
    muted: 'ACBDCE',
    accent: '72E1CF',
    dark: '091322',
    onDark: 'FCFDFF',
    bright: '80E6D6',
    light: '1A3441',
    rule: '355066',
    header: '1E374B',
    plot: ['71DBCB', 'FFC57D', 'ABBAFF', 'F0A5C4'],
    heading: 50,
    margin: 72,
    align: 'left',
  },
};
function rgb(hex) {
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
function luminance(values) {
  const [r, g, b] = values.map((x) => {
    const c = x / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
function contrast(a, b) {
  return ratio(luminance(rgb(a)), luminance(rgb(b)));
}
function mix(a, b, k) {
  const vals = rgb(b);
  return rgb(a)
    .map((v, i) =>
      Math.round((1 - k) * v + k * vals[i])
        .toString(16)
        .padStart(2, '0')
    )
    .join('')
    .toUpperCase();
}
// A white canvas absorbs the margins already present in most paper figures.
// Recheck against the cover itself: orbit's bright text is meant for dark slides.
function coverPalette(theme, image) {
  const base = image ? 'FFFFFF' : theme.key === 'folio' ? 'FCFAF5' : 'FAFBFC';
  const ink = theme.key === 'folio' ? '27251F' : '151F2D';
  const hue = theme.requestedAccent || theme.accent;
  let accent = hue;
  for (let step = 1; step <= 10 && contrast(accent, base) < 4.5; step++)
    accent = mix(hue, ink, step / 10);
  return { base, ink, accent, text: '364455', muted: '525D6B' };
}
function chooseTheme(name, accent) {
  if (!Object.hasOwn(themes, name)) throw Error('Unknown theme. Choose atlas, folio or orbit.');
  const t = { ...themes[name], plot: [...themes[name].plot], key: name };
  if (accent !== undefined) {
    if (typeof accent !== 'string' || !/^#?[\da-f]{6}$/i.test(accent))
      throw Error('accent must be a six-digit RGB color');
    const hex = accent.replace('#', '').toUpperCase();
    let final = hex;
    for (let step = 1; contrast(final, t.paper) < 4.5 && step <= 10; step++)
      final = mix(hex, t.ink, step / 10);
    t.requestedAccent = hex;
    t.accent = final;
    t.plot[0] = final;
    t.light = mix(t.paper, hex, 0.12);
    t.bright = mix(hex, 'FFFFFF', 0.67);
    if (contrast(t.bright, t.dark) < 4.5) t.bright = t.onDark;
    t.dark = mix(t.dark, hex, 0.18);
    t.header = t.dark;
  }
  return t;
}
// A photographic background is opt-in. Inspect the area under the actual text,
// using the same center crop and background color as the exported slide.
function imageContrast(asset, box, fg, bg) {
  if (!asset.sample) return 0;
  const scale = Math.max(1280 / asset.width, 720 / asset.height);
  const sw = scale * asset.width,
    sh = scale * asset.height,
    back = rgb(bg),
    front = luminance(rgb(fg));
  const contrasts = [];
  for (let y = box.y + 1; y < box.y + box.h; y += 6)
    for (let x = box.x + 1; x < box.x + box.w; x += 6) {
      const [r, g, b, a = 255] = asset.sample(
        Math.min(0.999999, (x + (sw - 1280) / 2) / sw),
        Math.min(0.999999, (y + (sh - 720) / 2) / sh)
      );
      const lum = luminance([r, g, b].map((v, i) => v * (a / 255) + back[i] * (1 - a / 255)));
      contrasts.push(ratio(front, lum));
    }
  contrasts.sort((a, b) => a - b);
  return +(contrasts[Math.floor(0.03 * contrasts.length)] || 0).toFixed(2);
}
module.exports = { themes, contrast, mix, chooseTheme, coverPalette, imageContrast };
