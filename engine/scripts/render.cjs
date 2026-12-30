#!/usr/bin/env node
'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const pkg = require('../package.json');
const { version } = pkg;
const command = pkg.name === 'research-ppt-local' ? 'research-ppt' : 'node scripts/render.cjs';
const usage = [
  'Research PPT ' + version + '  ·  editable 16:9 presentations',
  command + ' INPUT.json|INPUT.md OUTPUT.pptx [options]',
  command + ' INPUT.json|INPUT.md --check [options]',
  command + ' --doctor',
  command + ' --evidence PAPER.pdf evidence.json [--pages 2,5,7]',
  command + ' --plan PAPER.pdf logic.json draft.json [--visual]',
  command + ' --story PAPER.pdf draft.json talk.json [--max-body N] [--audit NEW.json]',
  '',
  '--theme atlas|folio|orbit       --accent HEX      --density standard|talk',
  '--font FAMILY                  --heading-font FAMILY    --font-file PATH (repeatable)',
  '--slides N                     --max-slides N    --minutes N',
  '--project FILE.zip             round-trip the plan and local images with Studio',
  '--report FILE.json             --preview NEW_DIR (requires LibreOffice, optional Poppler)',
  '--optimize / --original        compare layout candidates or preserve original placement',
  '--screen 720|1080|2160         assess real projected image sizes',
  '--paper PDF                    audit source_pack crops, re-extract and fit figure details',
  '--source-pdf PDF               optional local edition for verified photo panels, requires --paper',
  "--expand-figures               allow detail pages beyond a plan's exact count (maxSlides still applies)",
  '--narrative AUDIT.json         verify planned cues, transitions and timing after layout',
  '--strict                       fail on missing fonts, unsupported glyphs or time warnings',
  'Existing outputs are never replaced.',
].join('\n');
const exportDeck = (...args) => require('./pptx.cjs').exportDeck(...args);
function parseArgs(args) {
  const options = {},
    pos = [],
    fonts = [],
    overrides = {};
  const fields = {
    '--screen': 'screen',
    '--theme': 'theme',
    '--density': 'density',
    '--accent': 'accent',
    '--font': 'font',
    '--heading-font': 'headingFont',
    '--slides': 'slideCount',
    '--minutes': 'minutes',
    '--max-slides': 'maxSlides',
  };
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a === '--optimize' || a === '--original') {
      overrides.optimize = a === '--optimize';
      continue;
    }
    if (a === '--check' || a === '--strict' || a === '--expand-figures') {
      options[a.slice(2)] = true;
      continue;
    }
    if (!a.startsWith('--')) {
      pos.push(a);
      continue;
    }
    if (
      !Object.hasOwn(fields, a) &&
      !['--report', '--preview', '--font-file', '--project', '--paper', '--source-pdf', '--narrative'].includes(a)
    )
      throw Error('Unknown option ' + a + '\n' + usage);
    if (k + 1 >= args.length || args[k + 1].startsWith('--')) throw Error('Missing value for ' + a);
    const value = args[++k];
    if (a === '--font-file') fonts.push(value);
    else if (Object.hasOwn(fields, a))
      overrides[fields[a]] = ['--slides', '--minutes', '--max-slides', '--screen'].includes(a)
        ? Number(value)
        : value;
    else options[a.slice(2)] = value;
  }
  if (pos.length !== (options.check ? 1 : 2)) throw Error(usage);
  const [input, output] = pos;
  if (output && !/\.pptx$/i.test(output)) throw Error('Output must end with .pptx');
  if (options.project && !/\.zip$/i.test(options.project)) throw Error('Project must end with .zip');
  if (options.report && !/\.json$/i.test(options.report)) throw Error('Report must end with .json');
  if (options['source-pdf'] && !options.paper)
    throw Error('--source-pdf requires --paper and a verified local PDF');
  if (options.preview && options.check) throw Error('--preview needs a PowerPoint output path');
  for (const p of [output, options.report, options.preview, options.project].filter(Boolean)) {
    if (fs.lstatSync(p, { throwIfNoEntry: false }))
      throw Error('Output already exists: ' + p + '. Choose a new name.');
  }
  return { input, output, options, fonts, overrides };
}
function hasEquations() {
  try {
    require('../vendor/tex.cjs');
    return typeof require('@napi-rs/canvas').createCanvas === 'function';
  } catch {
    return false;
  }
}
async function doctor() {
  // Run optional local probes concurrently with fonts and equations.
  const diagnosis = require('./local-tools.cjs').diagnose();
  const fonts = require('./platform.cjs').systemFonts();
  fonts.measure('研究 ABC 2.2%', fonts.preferred, false);
  const deps = pkg.runtime ? ['fonts','images','office'].map(n => '../vendor/' + n + '.cjs') : Object.keys(pkg.dependencies);
  const missing = deps.filter((n) => {
    try {
      require.resolve(n);
      return false;
    } catch {
      return true;
    }
  });
  const equations = hasEquations();
  const tools = await diagnosis;
  const fixes = {};
  if (!equations) fixes.equations = pkg.runtime === 'basic' ? 'Install the full runtime for equations.'
    : pkg.name === 'research-ppt-local' ? 'Reinstall the tarball with npm install --include=optional.'
    : 'Run npm ci --include=optional in the engine directory.';
  if (tools.python.reason) fixes.pdf = 'Install PyMuPDF in your selected Python environment (' +
    (process.platform === 'win32' ? 'py -3' : 'python3') +
    ' -m pip install PyMuPDF) or set RESEARCH_PPT_PYTHON to its executable.';
  if (tools.soffice.reason) fixes.LibreOffice = 'Install LibreOffice or set RESEARCH_PPT_SOFFICE to its executable.';
  if (tools.pdftoppm.reason) fixes.Poppler = 'Install Poppler or set RESEARCH_PPT_PDFTOPPM to pdftoppm.';
  console.log(
    JSON.stringify(
      {
        engine: version,
        runtime: pkg.runtime || 'source',
        node: process.version,
        platform: process.platform,
        defaultFonts: fonts.status(),
        missingDependencies: missing,
        optional: {
          equations,
          pdf: !tools.python.reason,
          LibreOffice: !tools.soffice.reason,
          Poppler: !tools.pdftoppm.reason,
        },
        tools,
        fixes,
        ...(Object.keys(fixes).length && { recheck: command + ' --doctor' }),
      },
      null,
      2
    )
  );
  if (missing.length) process.exitCode = 1;
}
async function run(args) {
  if (args.length === 1 && ['-h', '--help'].includes(args[0])) return console.log(usage);
  if (args.length === 1 && args[0] === '--doctor') return doctor();
  if (args.length === 1 && args[0] === '--version') return console.log(version);
  if (['--evidence', '--story', '--plan'].includes(args[0])) {
    const sizes = { '--story': [4,6,8], '--plan': [4,5], '--evidence': [3,5] };
    const flagsOK = args[0] === '--plan' ? args[4] === '--visual' : args[3] === '--pages';
    if (!sizes[args[0]].includes(args.length) || (args.length === 5 && !flagsOK))
      throw Error(usage);
    const { runPython, failure } = require('./local-tools.cjs');
    const r = runPython('story', args[0] === '--plan' ? args : args.slice(1), {timeout: 120000});
    if (r.status !== 0) throw Error(failure(r));
    return console.log(r.stdout.trim());
  }
  const request = parseArgs(args);
  return require('./pipeline.cjs').generate(request, console);
}
async function main(args) {
  try { await run(args); } catch (e) {
    if (e.code === 'MODULE_NOT_FOUND')
      console.error('A module is missing. Reinstall the release or run npm ci --ignore-scripts in the source engine.');
    else console.error(e.message);
    process.exitCode = 1;
  }
}
if (require.main === module) main(process.argv.slice(2));
module.exports = { exportDeck, run, parseArgs, main };
