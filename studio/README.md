# Research PPT Studio

Open `Research-PPT-Studio.html` locally in a modern browser. Edit a draft, import a Markdown outline or reopen a project ZIP. Save the ZIP to keep editing and export a PPTX for PowerPoint. The editor runs offline. A saved version 2 project carries its UTF-8 `presentation.json` and relative image assets.

## Build the editor

Use Node.js 18.18+ and npm. Studio and the full engine must have the same version. The default engine directory is `../engine` relative to this package. To use an independent checkout, set `RESEARCH_PPT_ENGINE` to its absolute directory.

Run these commands from the Studio directory in a POSIX shell.

```sh
export RESEARCH_PPT_ENGINE="${RESEARCH_PPT_ENGINE:-$PWD/../engine}"
npm ci --prefix "$RESEARCH_PPT_ENGINE" --include=optional --ignore-scripts --no-fund --no-audit
npm ci --ignore-scripts --no-fund --no-audit
npm test
npm run format:check
```

`npm run build` writes the single HTML file. `npm test` rebuilds it and runs local DOM tests for editing, project round trips and native PowerPoint objects. Full builds use MathJax. DOM tests also use the engine's native Canvas adapter. The browser uses its own Canvas. Studio needs neither Python nor a Scholar installation.

## Offline loading in 0.8.0

The starter deck uses chart thumbnails. The initial script includes the Chart.js components needed for columns, horizontal bars and lines. Two other bundles stay in the HTML as inert text.

- MathJax loads the first time the engine lays out an equation, including when you open a project with equations.
- JSZip and PptxGenJS load together on the first ZIP import, project save, theme import or PowerPoint export. They share one copy of JSZip.

The editor caches both bundles after first use. The browser still reads the entire HTML file, and the first formula or Office action incurs the deferred JavaScript work. There is no network request. The loader captures only the bundled blocks before opening a project. Imported documents supply data only. The original content security policy continues to block `eval` and external scripts.

## Interface and data

- `claude-scholar-research-ppt/browser` is the single engine interface for the editor. It supplies validation, Markdown import, page layout, preview helpers, project packaging and PowerPoint export.
- `studio/engine.cjs` checks the engine identity and version for builds and tests. `studio/build.cjs` embeds the scripts, styles, example and third-party notices. The starter example comes from the engine's `references/example.json`.
- For an additional local example put a trusted `presentation.json`, its relative images and source credits under `examples/night-lights`. Only redistribute materials cleared for the intended use.
- Browser font metrics and chart ticks can differ from PowerPoint. Review slide boundaries, text, captions, source notes, table continuations and chart values in the target Office viewer before presenting.
