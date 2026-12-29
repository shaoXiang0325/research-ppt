'use strict';
// Portable projects have exactly one JSON root. Give assets canonical names
// so the ZIP is independent of drive letters, directories and source filenames.
async function projectArchive(input, resolve, outputType = 'nodebuffer') {
  const Zip = require('../vendor/office.cjs').zip();
  const plan = structuredClone(input);
  const zip = new Zip(),
    names = new Map();
  let bytes = 0;
  for (const s of plan.slides) {
    const list = (s.image ? [s] : s.figures || []).map((obj) => [obj, 'image']);
    if (s.locator) list.push([s, 'locator']);
    if (s.sourceCrop) list.push([s, 'sourceCrop']);
    for (const [obj, key] of list) {
      const source = obj[key];
      if (!names.has(source)) {
        const image = resolve(source);
        const data = image?.data;
        if (!data || !/^data:image\/(png|jpeg);base64,/.test(data))
          throw Error('Missing local image: ' + source);
        const base64 = data.slice(data.indexOf(',') + 1);
        bytes += base64.length * 0.75;
        if (bytes > 160 * 1024 * 1024 + 8) throw Error('Image budget exceeds 160 MiB.');
        const path =
          'images/asset-' +
          String(names.size + 1).padStart(3, '0') +
          (data.startsWith('data:image/png') ? '.png' : '.jpg');
        zip.file(path, base64, { base64: true, compression: 'STORE' });
        names.set(source, path);
      }
      obj[key] = names.get(source);
    }
  }
  const json = JSON.stringify(plan, null, 2) + '\n';
  if (new TextEncoder().encode(json).length > 12 * 1024 * 1024)
    throw Error('Project JSON exceeds 12 MiB.');
  zip.file('presentation.json', json);
  return zip.generateAsync({ type: outputType, compression: 'DEFLATE' });
}
module.exports = { projectArchive };
