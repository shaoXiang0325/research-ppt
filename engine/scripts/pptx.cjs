'use strict';
// Shared by the browser editor and the command line. All geometry up to this
// point uses a 1280×720 reference canvas at 96 pixels per inch.
const { mix } = require('./style.cjs');

const inches = (a) => ({ x: a.x / 96, y: a.y / 96, w: a.w / 96, h: a.h / 96 });
const pt = (px) => Math.round(px * 75) / 100;
function chartColors(a, T) {
  if (a.highlight)
    return a.labels.map((_, i) =>
      i + 1 === a.highlight ? a.colors?.[0] || T.plot[0] : mix(T.muted, T.paper, 0.18)
    );
  return a.colors || T.plot.slice(0, a.series.length);
}
function cellStyle(a, i, T) {
  return {
    fill: i === 0 ? T.header : i === a.highlight ? T.light : T.paper,
    color: i === 0 ? T.onDark : i === a.highlight ? T.ink : T.text,
    bold: i === 0 || i === a.highlight,
  };
}
function pushChart(slide, a, T, types, opts) {
  const line = a.kind === 'line',
    horizontal = a.kind === 'bar';
  const input = a.series.map((s) => ({
    name: s.name,
    labels: a.labels.slice(),
    values: s.values.slice(),
  }));
  const size = pt(a.labelSize);
  const { low, high, unit, axisFormat } = a.scale;
  const format = a.format;
  const options = {
    ...opts,
    chartColors: chartColors(a, T),
    showTitle: false,
    showLegend: a.series.length > 1 || !!a.showSeries,
    legendPos: 'b',
    legendFontFace: a.face,
    legendFontSize: size,
    legendColor: T.text,
    catAxisLabelFontFace: a.face,
    catAxisLabelFontSize: size,
    catAxisLabelColor: T.text,
    catAxisMajorTickMark: 'none',
    catAxisLabelFrequency: a.step,
    catAxisLabelPos: 'low',
    catAxisLineShow: true,
    catAxisLineColor: T.rule,
    catAxisLineSize: 0.75,
    valAxisLabelFontFace: a.face,
    valAxisLabelFontSize: size - 1,
    valAxisLabelColor: T.muted,
    valAxisLineShow: false,
    valAxisMajorTickMark: 'none',
    valGridLine: a.showValues && a.kind !== 'line' ? { style: 'none' } : { color: T.rule, size: 0.75 },
    valAxisLabelFormatCode: axisFormat,
    valAxisMinVal: low,
    valAxisMaxVal: high,
    valAxisMajorUnit: unit,
    showValue: a.showValues,
    dataLabelFormatCode: format,
    dataLabelPosition: line ? 't' : 'outEnd',
    dataLabelColor: T.ink,
    dataLabelFormatBold: true,
    dataLabelFontBold: true,
    dataLabelFontFace: a.face,
    dataLabelFontSize: size + 1,
    lineSmooth: false,
    lineDataSymbol: a.labels.length > 30 ? 'none' : 'circle',
    lineDataSymbolSize: 7,
    lineSize: 3,
    showCatName: false,
    showSerName: false,
    showCatNameInLegend: false,
    showMarker: true,
  };
  if (!line)
    Object.assign(options, {
      barDir: horizontal ? 'bar' : 'col',
      barGrouping: 'clustered',
      barGapWidthPct: Math.max(48, Math.min(130, 315 / a.labels.length)),
    });
  if (horizontal)
    Object.assign(options, {
      catAxisOrientation: 'maxMin',
      catAxisCrossesAt: 'max',
      valAxisLabelPos: 'low',
    });

  slide.addChart(line ? types.line : types.bar, input, options);
}
function draw(slide, a, deck, types, index) {
  const T = deck.theme;
  const pos = {
    ...inches(a),
    lang: deck.language,
    objectName: a.role === 'title' ? 'Title' : a.role + ' ' + index,
  };
  switch (a.type) {
    case 'shape':
      slide.addShape(a.preset, { ...pos, fill: { color: a.color }, line: { transparency: 100 } });
      break;
    case 'text':
      slide.addText(a.fontRuns || a.value, {
        ...pos,
        fontFace: a.face,
        fontSize: pt(a.size),
        color: a.color,
        bold: a.bold,
        align: a.align,
        valign: 'middle',
        margin: 0,
        paraSpaceBefore: 0,
        paraSpaceAfter: 0,
        lineSpacing: pt(a.lineHeight),
        wrap: false,
        breakLine: false,
      });
      break;
    case 'image': {
      const sizing =
        a.fit === 'cover'
          ? {
              w: a.pixelWidth / 96,
              h: a.pixelHeight / 96,
              sizing: { type: 'cover', w: pos.w, h: pos.h },
            }
          : {};
      slide.addImage({ ...pos, ...sizing, data: a.data, altText: a.alt });
      break;
    }
    case 'table': {
      const invisible = { type: 'none', pt: 0 };
      const separator = { type: 'solid', pt: 0.75, color: T.rule };
      const rows = a.values.map((row, i) => {
        const style = cellStyle(a, i, T);
        return row.map((text, j) => ({
          text,
          options: {
            fill: { color: style.fill },
            color: style.color,
            bold: style.bold,
            align: a.align[j],
            valign: 'middle',
            border: [invisible, invisible, separator, invisible],
            margin: [0.01, a.pad / 96, 0.01, a.pad / 96],
          },
        }));
      });
      slide.addTable(rows, {
        ...pos,
        autoPage: false,
        align: 'left',
        valign: 'middle',
        rowH: a.heights.map((h) => h / 96),
        colW: a.widths.map((w) => w / 96),
        margin: [0.01, a.pad / 96, 0.01, a.pad / 96],
        fontFace: a.face,
        fontSize: pt(a.size),
        paraSpaceAfter: 0,
        paraSpaceBefore: 0,
        border: invisible,
        verbose: false,
      });
      break;
    }
    case 'chart':
      pushChart(slide, a, T, types, pos);
      break;
    default:
      throw Error('Unknown element type ' + a.type);
  }
}
function addMetadata(xml, page) {
  // A real title placeholder supports native outline and assistive navigation.
  // Keep the explicit font and transform rather than inheriting template metrics.
  xml = xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g, (part) =>
    part.includes('name="Title"')
      ? part.replace(/<p:nvPr\s*\/>|<p:nvPr>\s*<\/p:nvPr>/, '<p:nvPr><p:ph type="title"/></p:nvPr>')
      : part
  );
  if (page.type === 'table')
    xml = xml.replace(/<a:tblPr\b([^>]*)>/, (all, props) =>
      props.includes('firstRow=')
        ? all.replace(/firstRow="\d+"/, 'firstRow="1"')
        : '<a:tblPr firstRow="1"' + props + '>'
    );
  return require('./diagnostics.cjs').normalizeParagraphs(xml, page);
}
// PptxGenJS 4 applies one dash style to the whole chart. Keep the native
// series, labels, caches and workbook. Only update the series stroke in
// the generated part, never a marker outline, gridline or axis.
async function lineStrokes(archive, pageNumber, item) {
  if (!item?.lineStyles?.includes('dashed') || item.kind !== 'line') return;
  const rels = await archive.file('ppt/slides/_rels/slide' + pageNumber + '.xml.rels').async('string');
  const target = rels.match(/Target="(?:\/ppt\/|\.\.\/)(charts\/chart\d+\.xml)"/)?.[1];
  const part = target && archive.file('ppt/' + target);
  if (!part || item.lineStyles.length !== item.series.length)
    throw Error('Missing native chart for per-series line styles');
  const seen = new Set();
  const xml = (await part.async('string')).replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (row) => {
    const index = Number(row.match(/<c:idx val="(\d+)"/)?.[1]);
    const style = item.lineStyles[index];
    if (!['solid', 'dashed'].includes(style) || seen.has(index))
      throw Error('Unexpected chart series index');
    seen.add(index);
    if (style === 'solid') return row;
    const updated = row.replace(/<c:spPr>[\s\S]*?<\/c:spPr>/, (props) =>
      props.replace(/<a:prstDash val="solid"\s*\/>/, '<a:prstDash val="dash"/>')
    );
    if (updated === row) throw Error('Could not apply native series dash');
    return updated;
  });
  if (seen.size !== item.series.length) throw Error('Missing native line series');
  archive.file('ppt/' + target, xml);
}
async function packageCheck(archive, deck) {
  const parts = Object.keys(archive.files);
  const count = (re) => parts.filter((p) => re.test(p)).length;
  const charts = deck.pages.filter((p) => p.items.some((a) => a.type === 'chart')).length;
  if (
    !archive.file('ppt/presentation.xml') ||
    count(/^ppt\/slides\/slide\d+\.xml$/) !== deck.pages.length ||
    count(/^ppt\/charts\/chart\d+\.xml$/) !== charts ||
    count(/^ppt\/embeddings\/.*\.xlsx$/) !== charts
  )
    throw Error('Unexpected PowerPoint package contents');
  for (const [i, page] of deck.pages.entries()) {
    const name = 'ppt/slides/slide' + (i + 1) + '.xml';
    const part = archive.file(name);
    if (!part || (page.notes && !archive.file('ppt/notesSlides/notesSlide' + (i + 1) + '.xml')))
      throw Error('Missing slide or notes at page ' + (i + 1));
    const xml = addMetadata(await part.async('string'), page);
    await lineStrokes(
      archive,
      i + 1,
      page.items.find((e) => e.type === 'chart')
    );
    for (const [type, tag] of Object.entries({
      chart: '<c:chart ',
      table: '<a:tbl>',
      image: '<p:pic>',
      text: '<p:sp>',
    })) {
      const want = page.items.filter((e) => e.type === type || (type === 'text' && e.type === 'shape')).length;
      if (xml.split(tag).length - 1 !== want) throw Error('Missing ' + type + ' on page ' + (i + 1));
    }
    // Count logical objects before wrapping a native equation and its fallback.
    const pictures = page.items.filter((a) => a.type === 'image');
    let idx = 0,
      replaced = 0;
    const packed = xml.replace(/<p:pic>[\s\S]*?<\/p:pic>/g, (part) => {
      const a = pictures[idx++];
      if (!a?.math?.native) return part;
      replaced++;
      return require('./math.cjs').powerPointMath(part, a.math, {
        points: a.math.points,
        color: a.math.color,
      });
    });
    if (replaced !== pictures.filter((a) => a.math?.native).length)
      throw Error('Missing Office equation');
    archive.file(name, packed);
  }
  // 4.0.1 emits a content type for a master per slide even when sharing one.
  const manifest = '[Content_Types].xml';
  const types = await archive.file(manifest).async('string');
  archive.file(
    manifest,
    types.replace(
      /<Override PartName="\/(ppt\/slideMasters\/slideMaster\d+\.xml)"[^>]*\/>/g,
      (tag, file) => (archive.file(file) ? tag : '')
    )
  );
}
async function exportDeck(deck, outputType = 'nodebuffer') {
  if (
    deck.pages.some((p) => p.warnings.some((w) => w === 'unfinished-starter' || w === 'source-required'))
  ) {
    throw Error('Complete the draft content and sources before exporting.');
  }
  const { pptx, zip } = require('../vendor/office.cjs');
  const Pptx = pptx(), Zip = zip();
  const ppt = new Pptx();
  ppt.layout = 'LAYOUT_WIDE';
  ppt.title = deck.title;
  ppt.author = deck.author || 'Research PPT';
  ppt.theme = {
    headFontFace: deck.heading,
    bodyFontFace: deck.font,
    lang: deck.language,
  };
  for (const p of deck.pages) {
    const slide = ppt.addSlide();
    slide.background = { color: p.background };
    for (const [i, a] of p.items.entries()) {
      const item = a.math ? { ...a, data: await require('./raster.cjs').mathPNG(a) } : a;
      draw(slide, item, deck, ppt.ChartType, i + 1);
    }
    if (p.notes) slide.addNotes(p.notes);
  }
  const data = await ppt.write({
    outputType: 'uint8array',
    compression: false,
  });
  const archive = await Zip.loadAsync(data, { checkCRC32: true });
  await packageCheck(archive, deck);
  return archive.generateAsync({
    type: outputType,
    compression: 'DEFLATE',
    compressionOptions: { level: 5 },
  });
}
module.exports = { exportDeck, chartColors, cellStyle, packageCheck };
