# Research PPT

[简体中文](README.zh-CN.md) · [Release 1.2.0](https://github.com/shaoXiang0325/research-ppt/releases/tag/v1.2.0) · [U-Net example](engine/references/unet.md)

Turn a paper, experiment report or Markdown outline into an editable PowerPoint deck with sources in the speaker notes. The host agent drafts the story. A local Node.js engine checks the outline and writes the files. You can also run the CLI without an agent or API key.

## Choose a download

| Package | Use it for |
|---|---|
| [Offline Skill](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.2.0/Research-PPT-Offline-1.2.0.zip) | A portable skill with its basic engine included. Requires Node.js 18.18+ and npm. |
| [Skill](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.2.0/Research-PPT-Skill-1.2.0.zip) | A small adapter. Explicit first setup retrieves the pinned engine from this release. |
| [Complete kit](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.2.0/Research-PPT-1.2.0.zip) | A multi-client installer, prebuilt libraries, source, editable math support and offline Studio. Full installation needs npm access or a populated cache for the native Canvas module. |
| [CLI archive](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.2.0/research-ppt-local-1.2.0.tgz) | [Standalone command line](release/cli.md) or a local engine for the lightweight Skill. |

Compare downloaded files with the SHA256SUMS.txt asset. The Skill separately verifies the uncompressed tar against the digest in its own package-pin.json.

## Make your first deck

Extract the offline kit. Place the resulting `research-ppt` folder under your client's skills directory and open a terminal in that folder. If you prefer a Git checkout, start in `adapter/skills/research-ppt` and omit `--offline` on the first line.

```sh
node scripts/render.cjs --setup --offline
node scripts/render.cjs --doctor
ENGINE=$(node scripts/render.cjs --engine-dir)
node scripts/render.cjs "$ENGINE/references/unet.md" unet.pptx --slides 5 --project unet.zip
```

Open the editable table on slide four and check the comparison against the linked paper. Use fresh output paths on later runs. [PowerShell and setup details](adapter/skills/research-ppt/references/setup.md).

The portable adapter only contacts GitHub during an explicit online setup without a local package. The offline flag forbids that download. Optional native dependencies require `--setup --native`. The engine processes papers locally. Your agent may have separate data-handling settings.

## Use a paper

For a selectable-text PDF, install Python and PyMuPDF in your chosen environment. See [local tools](engine/references/local-tools.md) for selecting Python, LibreOffice and Poppler. From the same Skill folder, build the index, then use the paper and [draft format](engine/references/story.md) to write draft.json with your agent or by hand.

```sh
node scripts/render.cjs --evidence paper.pdf evidence.json
node scripts/render.cjs --story paper.pdf draft.json talk.json --audit audit.json
node scripts/render.cjs talk.json --check --strict
node scripts/render.cjs talk.json talk.pptx --project talk.zip --report report.json
```

Read the review flags before presenting. The checks catch some unsupported numbers, label mix-ups and overstated claims. They cannot determine scientific validity. The default body limit for non-cover slides containing Han text is 75 non-space characters. Set `--max-body N` for another target. Direct Markdown or [version 2 plans](engine/references/format.md) bypass the story checks.

Add `--preview proof` for a LibreOffice PDF and, with Poppler, slide previews. Inspect figures, units and equations. The [U-Net example](engine/references/unet.md) uses figures of merit from [Ronneberger, Fischer and Brox (2015)](https://arxiv.org/abs/1505.04597). No research PDFs are bundled.

## Install the complete kit

Unzip the named complete kit from Releases. From that directory run the following. The GitHub-generated source archives need the build steps below first.

```sh
node install.cjs --verify
node install.cjs all --user --dry-run
node install.cjs all --user
node install.cjs all --user --status
```

Replace `all` with `claude`, `codex` or `antigravity` for one client. Replace `--user` with an existing project directory to limit the installation to it. Use `--basic` to skip native math rendering and Studio. For existing managed entries add `--upgrade` to the install and dry run. Save the printed backup ID. Restore with `node install.cjs all --user --rollback BACKUP_ID` using the original kit, targets and scope.

| Host | Personal Skill folder | Invocation after restarting |
|---|---|---|
| Claude Code | `~/.claude/skills/research-ppt` | Request Research PPT. The full installer also supplies `/ppt`. |
| Codex | `~/.agents/skills/research-ppt` | `$research-ppt` |
| Antigravity | `~/.gemini/config/skills/research-ppt` | `/research-ppt` |

Open the HTML returned by `node scripts/render.cjs --studio-path` from a full managed Skill and load the project ZIP. [Studio guide](studio/README.md).

## Build from source

Use a clean checkout. The PDF tests require PyMuPDF and Pillow. Keep generated output outside the repository. The release catalog verifies the built files, so rebuild it after edits.

```sh
npm ci --prefix engine --include=optional --ignore-scripts
npm ci --prefix studio --include=optional --ignore-scripts
npm test --prefix engine
npm run test:pdf --prefix engine
npm test --prefix studio
node build-runtime.cjs
node release/files.cjs
node install.cjs --verify
npm install --prefix ./node_modules/canvas-cache --no-save --no-package-lock --ignore-scripts --include=optional "@napi-rs/canvas@0.1.80"
node --test release/install.test.cjs release/cli.test.cjs release/portable.test.cjs
node release/bundle.cjs ../dist
node release/pack-cli.cjs ../dist
node release/skill.cjs ../dist
```

The source checkout includes the published Skill pin. Building your own archives regenerates it for your local build. Always pair that Skill with its matching package. See [contributing](CONTRIBUTING.md) and [license notices](NOTICE.md).

Research PPT is an independent project designed to integrate with [Claude Scholar](https://github.com/Galaxy-Dawn/claude-scholar).
