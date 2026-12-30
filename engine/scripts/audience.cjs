'use strict';
// Check what survived layout. Sources, hidden notes and alt text cannot stand in for projected explanations.
const fs = require('node:fs');
const { paperLine } = require('./schema.cjs');
const norm = s => s.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
function inspect(deck, file, paper) {
  if (fs.statSync(file).size > 4 * 1024 * 1024) throw Error('Story audit exceeds 4 MiB');
  const audit = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { pages, audience, kind, review, deferred } = audit?.narrative || {};
  if (audit?.passed !== true || !Array.isArray(pages) || !pages.length ||
      !/^[a-f0-9]{64}$/.test(audit.sha256)) throw Error('Use the passed --story audit of a planned draft.');
  if (paper && require('node:crypto').createHash('sha256').update(fs.readFileSync(paper)).digest('hex') !== audit.sha256)
    throw Error('Narrative audit is for another PDF.');
  const errors = [], readback = [], transitions = [], checks = [];
  if (pages.length !== deck.pages.length) errors.push('Page count changed. Review any split or missing pages.');
  const terms = new Set(), visuals = [], definitions = [], contributions = [];
  const teaching = audit.narrative.visual;
  const introduced = new Set();
  const zh = deck.language.startsWith('zh');
  for (const [i, expected] of pages.entries()) {
    const page = deck.pages[i], label = 'Page ' + (i + 1);
    if (!page) break;
    const { id, title, cue, bridge, duration } = expected;
    if (![id, title, cue, bridge].every(s => typeof s === 'string') || !norm(cue))
      throw Error(label + ': invalid narrative record');
    const visible = page.items.filter(x => x.type === 'text' && !['folio','credit','byline'].includes(x.role))
      .map(x => x.lines.join('')).join(' ');
    if (i === 0 && audit.narrative.paper) {
      const info = audit.narrative.paper;
      const line = paperLine(info, title);
      const printed = page.items.filter(x => x.type === 'text' && x.role !== 'title');
      const wanted = [line, info.keyLine].filter(Boolean);
      if (page.type !== 'cover' || printed.length !== wanted.length ||
          printed.some((x, j) => x.lines.length !== 1 || norm(x.value) !== norm(wanted[j])))
        errors.push('Page 1: restore the paper identification line and optional key sentence or replan.');
    }
    if (teaching) {
      const visual = expected.diagram;
      const measured = page.items.filter(a => ['image','table','chart'].includes(a.type));
      if (visual) {
        const cells = visual.rows.flatMap(row => visual.kind === 'example'
          ? [row[0], ...row[1], row[2]] : row);
        const rendered = page.items.filter(x => ['action','effect','condition','success','failure'].includes(x.role))
          .map(x => x.type === 'text' ? x.lines.join('') : x.role === 'success' ? '+' : '-');
        if (page.layout !== 'diagram-' + visual.kind || cells.length !== rendered.length ||
            cells.some((s, j) => norm(s) !== norm(rendered[j])))
          errors.push(label + ': keep diagram relations and marks or recheck the draft');
      } else if ((id === 'gap' || id === 'idea' || id.startsWith('methods[')) && !measured.length) {
        errors.push(label + ': illustrate this step with the source figure, chart, table, equation or a planned diagram');
      }
      if (expected.caption && !norm(visible).includes(norm(expected.caption)))
        errors.push(label + ': restore visible contribution and explanation: ' + expected.caption);
      for (const c of audit.narrative.contributions.filter(c => c.at === id))
        contributions.push({ page: i + 1, name: c.name, ref: c.ref, meaning: c.meaning });
      for (const term of audit.narrative.terms) {
        const escaped = term.name.replace(/[.*+?^${}()[\]\\]/g, '\\$&');
        const appears = new RegExp('(?<![A-Za-z0-9])' + escaped + '(?![A-Za-z0-9])', 'i').test(visible);
        if (term.page === i + 1 && (!norm(visible).includes(norm(term.text)) || introduced.has(term.name)))
          errors.push(label + ': keep the first-use explanation ' + term.text);
        if (appears && !introduced.has(term.name)) {
          definitions.push({page: i + 1, text: term.text});
          introduced.add(term.name);
        }
      }
      visuals.push({page: i + 1, type: page.type, layout: page.layout,
        shapes: page.items.filter(a => a.type === 'shape').length});
    }
    if (norm(page.title) !== norm(title)) errors.push(label + ': restore planned title and order');
    if (!norm(visible).includes(norm(cue))) errors.push(label + ': restore visible explanation: ' + cue);
    if (page.duration !== duration) errors.push(label + ': restore duration ' + duration);
    for (const ref of audit.cards?.[i]?.refs || []) {
      const marker = ' · ' + ref + ' · SHA256 ' + audit.sha256.slice(0, 12);
      if (!page.sources.some(x => x.includes(marker)))
        errors.push(label + ': keep the source entry from the draft for ' + ref);
    }
    const speech = page.speech || '';
    if (!speech.trim() || (bridge && !norm(speech).includes(norm(bridge))))
      errors.push(label + ': restore notes and transition: ' + bridge);
    if (bridge) transitions.push({ from: i + 1, question: bridge, next: pages[i + 1]?.title });
    readback.push({ page: i + 1, id, title, cue });
    if (!teaching) for (const token of visible.match(/\b[A-Z][A-Z0-9-]{2,}\b/g) || []) {
      if (!terms.has(token)) checks.push({ page: i + 1, defineOnFirstUse: token });
      terms.add(token);
    }
    const units = zh ? speech.replace(/\s/g, '').length : speech.trim().split(/\s+/).length;
    if (units > duration * (zh ? 5 : 3)) checks.push({ page: i + 1, rehearse: true, units, duration });
  }
  const teachingReport = teaching ? { visuals, contributions, definitions, unusedTerms: audit.narrative.unusedTerms } : {};
  return { audience, kind, errors, readback, transitions, deferred, checks, review, ...teachingReport,
    prompts: zh ? ['旧办法在什么条件下失效？', '哪个观察让新方法成为可能？', '哪项证据回答了开场问题？还不能推出什么？']
      : ['Where does prior work fail?', 'What observation makes the approach possible?',
        'Which comparison answers the opening question? Where does the answer stop?'] };
}
module.exports = { inspect };

