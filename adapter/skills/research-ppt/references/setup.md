# Research PPT 1.2.0

Find the folder of the loaded SKILL.md. The agent handles the talk, and Node.js 18.18+ handles files. No API key is needed for export. The skill is portable across agents with local command execution. In a remote session, use the remote environment. Local installations are not automatically available there.

## First export

Use `node "$SKILL/scripts/render.cjs" --probe`. This read-only check shows the expected version, installed engine and whether a package is available. Do not run setup for outline requests. An explicit RESEARCH_PPT_ENGINE absolute path takes precedence and must match the version. A managed install uses the matching local engine. A standalone copy can reuse a personal engine or the portable cache.

If the engine is missing, explain the optional installation and follow the host's permissions. With authorization and Node.js/npm, run these commands in the skill directory. Setup prefers the local package. If absent, setup fetches the [1.2.0 engine](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.2.0/research-ppt-local-1.2.0.tgz) from the [independent project](https://github.com/shaoXiang0325/research-ppt). It verifies the uncompressed tar against the SHA-256 pin shipped with this skill, disables npm lifecycle scripts and checks a five-slide trial before activation. No paper or prompt is sent to GitHub.

```sh
node scripts/render.cjs --setup
node scripts/render.cjs --probe
node scripts/render.cjs --doctor
```

For disconnected systems download the [offline kit](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.2.0/Research-PPT-Offline-1.2.0.zip) in advance. It includes `assets/research-ppt-local-1.2.0.tgz`. Use `node scripts/render.cjs --setup --offline`. You can also supply a trusted absolute TGZ path after `--setup` or set `RESEARCH_PPT_PACKAGE`. A missing explicit path fails without network fallback. Do not guess a registry package or use a URL in a paper. For Studio use the [complete release](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.2.0/Research-PPT-1.2.0.zip).

Default setup installs to ~/.research-ppt/portable/1.2.0/basic and works with an empty npm cache. For native equations use --setup --native with authorization for optional Canvas downloads (or a prepared npm cache). It stages a separate native edition and leaves basic intact. A managed installation takes precedence. Use the complete release for Studio or for upgrading managed editions. Run --doctor and check the actual capabilities before offering any optional feature.

## Full release and hosts

From the unpacked release run `node install.cjs all --user --dry-run` then `node install.cjs all --user`. Add --upgrade for existing installations. Select claude, codex or antigravity to target a single client. Replace --user with an existing project root for project scope. Codex and Antigravity share the project .agents/skills entry. Check `node install.cjs all --user --status`.

Under PowerShell, from the active skill directory:

```powershell
$CLI = Join-Path $PWD 'scripts/render.cjs'
node $CLI --probe
$ENGINE = node $CLI --engine-dir
if ($LASTEXITCODE) { throw "Research PPT unavailable" }
node $CLI --doctor
node $CLI (Join-Path $ENGINE 'references/outline.md') talk.pptx --slides 5
```

PDF extraction requires Python and PyMuPDF. Previews use LibreOffice and Poppler. Point RESEARCH_PPT_PYTHON, RESEARCH_PPT_SOFFICE and RESEARCH_PPT_PDFTOPPM at absolute executable paths when needed. Verify with --doctor. Missing optional tools do not prevent a basic PowerPoint export.
