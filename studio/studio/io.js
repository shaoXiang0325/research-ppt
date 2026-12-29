'use strict';
const { parseDocument, validate, projectArchive } = require('claude-scholar-research-ppt/browser');

const MB = 1024 * 1024;
const imagesUsed = (plan) => [
  ...new Set(
    plan.slides.flatMap((s) =>
      [s.image, s.locator, s.sourceCrop, ...(s.figures || []).map((f) => f.image)].filter(Boolean)
    )
  ),
];
const nameOnly = (s) => s.split('/').at(-1);
function safePath(p) {
  if (
    typeof p !== 'string' ||
    p.length > 512 ||
    /^[a-z]+:|^\/|\\|[\x00-\x1f]/i.test(p) ||
    p.split('/').some((v) => !v || v === '.' || v === '..')
  )
    throw Error('图片需要位于项目目录中，请使用相对路径。');
  return p;
}
async function readBounded(entry, cap) {
  if (!entry) throw Error('项目包缺少资源文件。');
  return new Promise((resolve, reject) => {
    const pieces = [];
    let n = 0;
    const stream = entry.internalStream('uint8array');
    stream.on('data', (buf) => {
      n += buf.length;
      if (n > cap) {
        stream.pause();
        reject(Error('解压后的资源过大。请压缩图片或拆分项目。'));
        return;
      }
      pieces.push(buf);
    });
    stream.on('error', reject);
    stream.on('end', () => resolve(new Blob(pieces)));
    stream.resume();
  });
}
function pngOrJpg(bytes) {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => v === bytes[i])) return 'image/png';
  throw Error('请选择 PNG 或 JPEG 照片。');
}
function toDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
async function decodeImage(value) {
  let data;
  if (typeof value === 'string') data = value;
  else {
    if (value.size > 24 * MB) throw Error('单张图片不能超过 24 MB。');
    const bytes = new Uint8Array(await value.arrayBuffer());
    const mime = pngOrJpg(bytes);
    data = await toDataURL(new Blob([bytes], { type: mime }));
  }
  if (!/^data:image\/(jpeg|png);base64,/.test(data)) throw Error('请使用本地 PNG 或 JPEG。');
  const img = new Image();
  img.src = data;
  try {
    await img.decode();
  } catch {
    throw Error('无法解码图片。请确认文件完整。');
  }
  const width = img.naturalWidth,
    height = img.naturalHeight;
  if (!width || !height || width * height > 45000000) throw Error('图片的像素总数须在 4500 万以内。');
  let buf, w, h;
  return {
    width,
    height,
    data,
    sample(x, y) {
      if (!buf) {
        const f = Math.min(1, 1600 / Math.max(width, height));
        w = Math.max(1, Math.round(width * f));
        h = Math.max(1, Math.round(height * f));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, w, h);
        buf = ctx.getImageData(0, 0, w, h).data;
      }
      const i = (Math.floor(x * w) + Math.floor(y * h) * w) * 4;
      return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
    },
  };
}
async function loadExample(examples, key) {
  const { plan, images = {} } = examples[key];
  const assets = new Map();
  for (const [p, v] of Object.entries(images)) assets.set(p, await decodeImage(v));
  return { plan: structuredClone(plan), assets };
}
async function importFiles(files) {
  const docs = files.filter((f) => /\.(zip|md|markdown|json)$/i.test(f.name));
  if (docs.length !== 1)
    throw Error('请选择一个项目 ZIP 包，或同时选择一份 JSON 或 Markdown 和它引用的本地图片。');
  const file = docs[0];
  if (file.size > 165 * MB) throw Error('项目文件过大。');
  let src, zip;
  if (/\.zip$/i.test(file.name)) {
    zip = await require('jszip').loadAsync(await file.arrayBuffer());
    if (!zip.file('presentation.json'))
      throw Error('项目包根目录需要包含 presentation.json。请使用“保存项目”下载的 ZIP。');
    src = await readBounded(zip.file('presentation.json'), 12 * MB);
  } else src = file;
  if (src.size > 12 * MB) throw Error('文稿文本超过 12 MB，请拆分文稿。');
  const plan = parseDocument(await src.text(), file.name);
  validate(plan, { allowMissingSources: true });
  const assets = new Map();
  let total = 0;
  for (const p of imagesUsed(plan)) {
    safePath(p);
    const values = files.filter((f) => f.name === nameOnly(p));
    if (!zip && values.length !== 1)
      throw Error('缺少或无法区分 ' + p + '，请将文稿与图片一同选中或使用项目包。');
    const input = zip ? await readBounded(zip.file(p), 24 * MB) : values[0];
    total += input.size;
    if (total > 160 * MB) throw Error('图片总大小超过 160 MB。');
    assets.set(p, await decodeImage(input));
  }
  return { plan, assets };
}
async function bundle(plan, assets) {
  return projectArchive(plan, (p) => assets.get(p), 'blob');
}
async function readPalette(file) {
  if (file.size > 96 * MB) throw Error('请使用小于 96 MB 的 PPTX。');
  const zip = await require('jszip').loadAsync(await file.arrayBuffer());
  const xml = await (await readBounded(zip.file('ppt/theme/theme1.xml'), 2 * MB)).text();
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('不支持该主题格式。');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const accent = doc
    .getElementsByTagNameNS('*', 'accent1')[0]
    ?.getElementsByTagNameNS('*', 'srgbClr')[0]
    ?.getAttribute('val');
  if (!/^[\da-f]{6}$/i.test(accent)) throw Error('该模板没有明确的首选 RGB 强调色。请手动选择。');
  return accent.toUpperCase();
}
function saveBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.download = name.replace(/[\/\\:*?"<>|\x00-\x1f]/g, '-');
  a.href = url;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 90000);
}
module.exports = { loadExample, decodeImage, importFiles, bundle, readPalette, saveBlob, imagesUsed };
