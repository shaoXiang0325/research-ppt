'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { compile } = require('./layout.cjs');
function writeNew(file, bytes) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, bytes, { flag: 'wx' });
}
async function generate({ input, output, options, fonts, overrides }, { log, warn }) {
  if (!/\.(json|md|markdown)$/i.test(input))
    throw Error(
      'Use a JSON plan or a Markdown outline. Read the source paper before composing the plan.'
    );
  if (fs.statSync(input).size > 12 * 1024 * 1024) throw Error('Plan exceeds 12 MiB.');
  const plan = require('./outline.cjs').parseDocument(fs.readFileSync(input, 'utf8'), path.basename(input));
  if (options['expand-figures'] && (!options.paper || overrides.slideCount !== undefined))
    throw Error('--expand-figures requires --paper and cannot override an explicit --slides limit');
  const temp = options.paper
    ? fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'scholar-paper-'))
    : null;
  try {
    let root = path.dirname(path.resolve(input));
    const { fileImages } = require('./platform.cjs');
    const equations = new Map();
    let images = fileImages(root);
    let finalPlan = { ...plan, ...overrides },
      deck = compile(finalPlan, root, { fonts, images, equations }),
      report = deck.report,
      review,
      paper;
    if (options.paper) {
      const prepared = require('./paper.cjs').reviewFigures(
        finalPlan,
        input,
        options.paper,
        report,
        temp,
        options['expand-figures'],
        options['source-pdf']
      );
      finalPlan = prepared.plan;
      root = prepared.root;
      images = fileImages(root);
      paper = prepared.summary;
      deck = compile(finalPlan, root, { fonts, images, equations });
      report = deck.report;
      log(
        'PDF figures: ' +
          paper.measured +
          ' · higher resolution: ' +
          paper.recovered +
          ' · detail pages: ' +
          paper.additional
      );
    }
    const all = [
      ...report.warnings.filter((w) => !report.pageWarnings.some((q) => q.code === w)),
      ...report.pages.flatMap((p) => p.warnings.map((w) => 'p.' + p.page + ' ' + w)),
    ];
    if (all.length) warn('Review: ' + all.join(', '));
    for (const note of require('./diagnostics.cjs').messages(report.glyphs, report.pages))
      warn(note);
    const saveReport = () => {
      if (paper) report.paper = paper;
      if (options.report) writeNew(options.report, JSON.stringify(report, null, 2) + '\n');
    };
    if (
      options.strict &&
      report.warnings.some((w) =>
        [
          'font-fallback-estimate',
          'missing-glyphs',
          'over-time-budget',
          'insufficient-time-budget',
        ].includes(w)
      )
    ) {
      saveReport();
      throw Error('Review the font or time warnings. Use --report to inspect details.');
    }
    if (output && options.preview && finalPlan.optimize) {
      try {
        review = await require('./refine.cjs').refine(finalPlan, deck, root, fonts, options.preview);
        finalPlan = review.plan;
        deck = review.deck;
        report = deck.report;
        if (!review.audit) warn('No text proof checker available. ' + (report.review.history[0].reason || 'Review the slides visually.'));
        else
          log(
            'Proof text regions: ' +
              review.audit.regions +
              ' · review: ' +
              review.audit.issues.length +
              ' · passes: ' +
              report.review.history.length
          );
      } catch (e) {
        warn('Automatic proof unavailable: ' + e.message);
      }
    }
    if (options.narrative) {
      const result = require('./audience.cjs').inspect(deck, options.narrative, options.paper);
      report.narrative = result;
      if (result.errors.length) {
        saveReport();
        throw Error(result.errors.join('\n'));
      }
      log('Story structure checked. Review the audience questions in the report.');
    }
    if (options.project) {
      const project = await require('./project.cjs').projectArchive(finalPlan, images);
      writeNew(options.project, project);
      log('Studio project: ' + path.resolve(options.project));
      report.project = { bytes: project.length };
    }
    if (output) {
      const bytes = review?.bytes || (await require('./pptx.cjs').exportDeck(deck));
      writeNew(output, bytes);
      report.package = { bytes: bytes.length, checked: true };
      log('Created ' + path.resolve(output) + ' (' + deck.pages.length + ' slides)');
      if (options.preview && !review) {
        try {
          report.preview = require('./preview.cjs').makePreview(output, options.preview, deck);
          log(
            'Proof: ' + path.resolve(options.preview, report.preview.gallery || report.preview.pdf)
          );
          if (report.preview.note) warn(report.preview.note);
        } catch (e) {
          report.preview = { error: e.message };
          saveReport();
          throw Error('PowerPoint was created. Preview failed: ' + e.message);
        }
      }
    } else log('Plan checked, ' + deck.pages.length + ' slides.');
    saveReport();
    if (options.strict && review?.audit?.issues.length)
      throw Error('Review the reported text regions before presenting.');
    return report;
  } finally {
    if (temp) fs.rmSync(temp, { recursive: true, force: true });
  }
}
module.exports = { generate };
