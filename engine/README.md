# Research PPT Engine 1.4.2

This source package runs without a Scholar installation or a Studio checkout. Use Node.js 18.18+ and npm in this directory. Install and test the full edition with the following commands.

```sh
npm ci --include=optional --ignore-scripts --no-audit --no-fund
npm test
node scripts/render.cjs --doctor
node scripts/render.cjs references/outline.md talk.pptx --slides 5 --report report.json
```

Use `npm ci --omit=optional --ignore-scripts` for a basic install without MathJax and the native Canvas binding. A verified equation requiring those packages fails explicitly if it has no compatible source crop. Install the full edition to run the full Node test suite. Local PDF workflows require Python 3 and PyMuPDF. Run `npm run test:pdf` to check them. OCR, office rendering and page previews have separate local prerequisites. See [format](references/format.md) and [paper review](references/upgrade.md).

## Deployment
The 1.4.2 distribution has a separate release build. The root installer replaces the development loaders in vendor/ with prebuilt JS families. The installed basic edition has no npm dependency. The full edition adds the compiled TeX family, native Canvas through npm, and a separate offline editor. Use the source package for development and rebuilding the editor. A deployed engine includes a runtime field in package.json and cannot substitute for the build-time dependency tree.

## Node interface

```js
const ppt = require('./');
const plan = ppt.parseDocument('# Findings\n\n## Result\nMeasured.\n> Source: Table 2', 'talk.md');
ppt.render(plan).then(({bytes, report}) => console.log(report.slideCount, bytes.length));
```

Use `compile(plan, root, {fonts})` for measured page data and `await exportDeck(deck)` for an editable package. `render(plan, {root, fonts})` combines both steps. Use the CLI for local PDF review, proof rendering, archives and exclusive file creation. The separate browser entry supplies Studio with portable compilation and writing functions. Only the package root, `./browser` and package metadata are exported. The presentation JSON stays at version 2. Never load executable extensions from input files.

The npm registry is not required for distribution of this source archive. Dependency installation needs a populated npm cache or access to the package registry. Generation uses local files. Third-party notices for formula rendering are in [the engine notices](references/math-notices.txt).

Use the [evidence-backed drafting workflow](references/story.md) to check a host-written draft against passages in a local PDF.
