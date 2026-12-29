'use strict';
// A deliberately small, non-executable Markdown subset. Normalized results can
// be saved as JSON and round-tripped between the CLI and the visual editor.
const lines = (s) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
function textBlocks(s) {
  return s
    .trim()
    .split(/\n\s*\n|\n(?=[-*+] )/)
    .map((p) => p.replace(/^[-*+] /, '').trim())
    .filter(Boolean);
}
function splitRow(row) {
  // Scan escaped pipes without relying on regular expression lookbehind.
  const line = row.trim().replace(/^\|/, '');
  const cells = [''];
  for (let k = 0; k < line.length; k++) {
    if (line[k] === '\\' && line[k + 1] === '|') {
      cells[cells.length - 1] += '|';
      k++;
    } else if (line[k] === '|') {
      if (k !== line.length - 1) cells.push('');
    } else cells[cells.length - 1] += line[k];
  }
  return cells.map((s) => s.trim());
}
function parseOutline(input, sourceName = 'outline.md') {
  const text = input
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim();
  if (!text.startsWith('# '))
    throw Error('Start the Markdown outline with # Title and use ## for each slide.');
  const [front, ...sections] = text.split(/^## /m);
  const [title, ...sub] = lines(front.slice(2));
  if (!title) throw Error('Missing cover title');
  const cover = { type: 'cover', title };
  if (sub.length) cover.subtitle = sub.join(' ');
  const zh = /[\u3400-\u9fff]/u.test(text);
  const slides = [cover];
  sections.forEach((section, index) => {
    const [heading, ...rest] = section.split('\n');
    const [body, ...notes] = rest.join('\n').split(/^> (?:Notes?|备注|讲稿)[：:]\s*/im);
    const data = [],
      sources = [];
    for (const line of body.split('\n')) {
      const ref = line.match(/^> (?:Sources?|来源|出处)[：:]\s*(.*)$/i);
      if (ref) {
        if (ref[1]) sources.push(ref[1]);
      } else data.push(line);
    }
    const s = { title: heading.trim(), sources };
    if (!sources.length)
      s.sources.push(
        (zh ? '用户提供的提纲　' : 'Supplied outline · ') + sourceName + '  #' + (index + 1)
      );
    if (notes.length) s.notes = notes.join('\n').trim();
    const content = data.join('\n').trim();
    const rows = lines(content);
    const fig = content.match(/^!\[([^\]]+)\]\(([^)\n]+)\)(?:\s*\n([\s\S]*))?$/);
    if (
      rows.length >= 2 &&
      rows[0].includes('|') &&
      splitRow(rows[1]).every((x) => /^:?-{3,}:?$/.test(x))
    ) {
      s.type = 'table';
      s.rows = rows.filter((_, i) => i !== 1).map(splitRow);
    } else if (fig) {
      s.type = 'figure';
      s.image = fig[2];
      s.alt = fig[1];
      if (fig[3]) s.body = fig[3].trim();
    } else if (rows.length >= 2 && rows.every((v) => /^\d+[.)、]\s*[^：:]+[：:]\s*.+/.test(v))) {
      s.type = 'steps';
      s.steps = rows.map((v) => {
        const [, heading, body] = v.match(/^\d+[.)、]\s*([^：:]+)[：:]\s*(.+)/);
        return { heading, body };
      });
    } else if (!content) {
      s.type = index === sections.length - 1 ? 'closing' : 'section';
    } else {
      s.type = 'text';
      s.paragraphs = textBlocks(content);
    }
    slides.push(s);
  });
  return { version: 2, title, language: zh ? 'zh-CN' : 'en-US', slides };
}
function parseDocument(raw, name) {
  if (/\.(md|markdown)$/i.test(name)) return parseOutline(raw, name);
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw Error('Invalid JSON. ' + e.message);
  }
}
module.exports = { parseOutline, parseDocument };
