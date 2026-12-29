# Research PPT local CLI

This private npm tarball is for local installation only. Do not publish it to a registry. Use Node.js 18.18 or later with npm. The package contains no install scripts. It runs without a Scholar checkout or browser.

```sh
npm install -g ./research-ppt-local-1.2.0.tgz --include=optional --ignore-scripts --no-audit --no-fund
research-ppt --version
research-ppt --doctor
research-ppt talk.md talk.pptx --report report.json --project project.zip
```

Use the actual path of the tarball. Choose a user-writable npm prefix and include its bin directory in PATH. On Windows npm puts command shims directly in the prefix. Use `npm uninstall -g research-ppt-local` to remove that installation.

## Offline use

The pure JavaScript libraries, including MathJax, are embedded. For the PNG fallback of editable equations npm must install the pinned optional Canvas package and the native binary for your operating system and CPU. Use `--offline` with a prepared npm cache on the target platform. Verify `optional.equations` in the doctor report before exporting equations. For offline installation without that cache, omit the native component explicitly.

```sh
npm install -g ./research-ppt-local-1.2.0.tgz --omit=optional --offline --ignore-scripts --no-audit --no-fund
```

The tarball does not include Python, PyMuPDF, OCR engines, fonts, Office applications or Studio. Text, tables, charts and local image exports work independently of the native Canvas binding. PDF evidence review and preview rendering use separate local tools. Check `research-ppt --doctor` for availability.

## Research files

Find the installation under `research-ppt-local` in the directory printed by `npm root -g`. The installed package includes [input formats](references/format.md), [paper review instructions](references/upgrade.md), [an outline](references/outline.md) and [an example](references/example.json). Use `research-ppt` in place of `node scripts/render.cjs` in those instructions. The local PDF helpers, including `scripts/source_pack.py` and `scripts/figure_review.py`, live beside the renderer. Put source files and new outputs in your working directory.

Use [evidence-backed drafting](references/story.md) with a text PDF. Replace `node scripts/render.cjs` with `research-ppt`. The commands have no model credentials or remote service dependency.
