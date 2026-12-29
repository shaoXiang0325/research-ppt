'use strict';
// Explicit opt-in for an ornamental photograph. This is intentionally separate
// from normal rendering, which never filters the pixels in a scientific image.
const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('../vendor/images.cjs').png();
const { validate } = require('./schema.cjs');
const { fileImages } = require('./platform.cjs');

const decorative = (slide) =>
  slide.imageUse === 'decorative' && ['cover', 'closing'].includes(slide.type);
function unsharp(bytes, jpg) {
  const original = jpg
    ? require('../vendor/images.cjs').jpeg().decode(bytes, {
        useTArray: true,
        maxResolutionInMP: 6,
        maxMemoryUsageInMB: 175,
      })
    : PNG.sync.read(bytes);
  const { width, height, data } = original;
  const result = Buffer.from(data);
  const lum = new Float32Array(width * height);
  for (let k = 0, j = 0; k < data.length; k += 4, j++) {
    if (data[k + 3] !== 255) throw Error('Select an opaque decorative photograph.');
    lum[j] = (54 * data[k] + 183 * data[k + 1] + 19 * data[k + 2]) / 256;
  }
  // Subtract a 3×3 Gaussian approximation from luminance, ignoring very
  // small differences to avoid amplifying sensor noise or JPEG ringing.
  let changed = 0;
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const blurred =
        (4 * lum[i] +
          2 * (lum[i - 1] + lum[i + 1] + lum[i - width] + lum[i + width]) +
          lum[i - width - 1] +
          lum[i - width + 1] +
          lum[i + width - 1] +
          lum[i + width + 1]) /
        16;
      const delta = lum[i] - blurred;
      if (Math.abs(delta) < 3) continue;
      const change = Math.max(-7, Math.min(7, Math.round(delta * 0.45)));
      for (let c = 4 * i; c < 4 * i + 3; c++) {
        result[c] = Math.max(0, Math.min(255, data[c] + change));
        if (result[c] !== data[c]) changed++;
      }
    }
  if (!changed) throw Error('No suitable details found. Keep the original photograph.');
  return PNG.sync.write({ width, height, data: result });
}
function enhance(file, out, number) {
  if (!Number.isInteger(number) || number < 1) throw Error('Supply a one-based slide number.');
  if (!fs.statSync(file).isFile() || fs.statSync(file).size > 12 * 1024 * 1024)
    throw Error('Use a local presentation JSON file (12 MiB max).');
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  validate(plan);
  const target = plan.slides[number - 1];
  if (!target || !target.image || target.locked || !decorative(target))
    throw Error(
      'Only an unlocked cover or closing photograph explicitly marked imageUse=decorative is eligible.'
    );
  const assets = fileImages(path.dirname(file)),
    main = assets(target.image);
  if (main.width * main.height > 6000000 || Math.min(main.width, main.height) < 32)
    throw Error('Choose a photograph of 32 px per edge or larger (6 MP max).');
  // Re-key every asset before writing. No source path becomes an output path.
  const files = new Map();
  function relocate(obj, key, protectedImage) {
    const original = obj[key],
      item = assets(original);
    if (protectedImage && item.data === main.data)
      throw Error('This photograph is also used as evidence. Keep both source and result unchanged.');
    if (!files.has(original)) {
      const jpg = item.data.startsWith('data:image/jpeg;');
      const name = 'asset-' + (files.size + 1) + (jpg ? '.jpg' : '.png');
      files.set(original, { name, jpg, data: Buffer.from(item.data.split(',')[1], 'base64') });
    }
    obj[key] = files.get(original).name;
    return files.get(original);
  }
  let source;
  for (const slide of plan.slides) {
    if (slide.image) {
      const asset = relocate(slide, 'image', !decorative(slide));
      if (slide === target) source = asset;
    }
    if (slide.locator) relocate(slide, 'locator', true);
    if (slide.sourceCrop) relocate(slide, 'sourceCrop', true);
    for (const fig of slide.figures || []) relocate(fig, 'image', true);
  }
  const processed = unsharp(source.data, source.jpg);
  const replacement = 'photo-page-' + number + '.png';
  const report = {
    page: number,
    original: source.name,
    processed: replacement,
    width: main.width,
    height: main.height,
    method: 'Bounded luminance sharpening, 3x3 kernel, no enlargement',
    maxChannelDelta: 7,
  };
  const originalJson = JSON.stringify(plan, null, 2);
  target.image = replacement;
  const english = plan.language && !plan.language.startsWith('zh');
  const trace = english
    ? 'Decorative photograph: mild sharpening, original dimensions preserved.'
    : '装饰照片经轻微锐化，保留原始分辨率。';
  target.notes = [target.notes, trace].filter(Boolean).join('\n\n');
  validate(plan);
  if ([...files.values()].reduce((t, a) => t + a.data.length, processed.length) > 160 * 1024 ** 2)
    throw Error('Project too large to retain the original photograph.');
  fs.mkdirSync(out);
  const write = (name, bytes) => fs.writeFileSync(path.join(out, name), bytes, { flag: 'wx' });
  for (const item of files.values()) write(item.name, item.data);
  write(replacement, processed);
  write('photo-history.json', JSON.stringify(report, null, 2));
  write('presentation-original.json', originalJson);
  write('presentation.json', JSON.stringify(plan, null, 2));
  write(
    'compare.html',
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>装饰照片核对</title>' +
      '<style>body{max-width:1160px;margin:36px auto;padding:0 18px;font:17px/1.6 system-ui;color:#17324c}main{display:flex;gap:3vw}figure{margin:0;flex:1}img{display:block;width:100%;margin-top:12px}h1{font-size:28px}</style>' +
      '<h1>装饰照片核对</h1><p>轻微锐化只调整边缘，不恢复丢失细节。两张图片均为 ' +
      main.width +
      ' × ' +
      main.height +
      ' 像素。单击图片查看原尺寸。</p><main>' +
      '<figure>原图 · presentation-original.json<a href="' +
      source.name +
      '"><img alt="原图" src="' +
      source.name +
      '"></a></figure>' +
      '<figure>处理后 · presentation.json<a href="' +
      replacement +
      '"><img alt="锐化图" src="' +
      replacement +
      '"></a></figure></main></html>'
  );
  return report;
}
if (require.main === module) {
  try {
    const [file, dir, key, num, ...rest] = process.argv.slice(2);
    if (!file || !dir || key !== '--page' || !num || rest.length)
      throw Error('Usage: node photo_enhance.cjs presentation.json NEW_DIR --page 1');
    console.log(JSON.stringify(enhance(file, dir, Number(num))));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
module.exports = { enhance };
