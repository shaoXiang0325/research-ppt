<h1 align="center">Research PPT</h1>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> ·
  <a href="https://github.com/shaoXiang0325/research-ppt/releases/tag/v1.4.2">v1.4.2</a> ·
  <a href="LICENSE">MIT</a>
</p>

**Research PPT turns papers, experiment results and outlines into editable PowerPoint files (.pptx).** It’s an open-source tool for journal clubs, lab meetings, thesis defenses and lectures. Put the main finding and its evidence on the slide, with the explanation and sources in the speaker notes.

Starting with a PDF? **Claude Code, Codex or Antigravity** can read the paper and draft the talk. Already have an outline? Open **Studio**, the offline editor, in your browser to edit and export slides.

[Download](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/Research-PPT-1.4.2.zip) · [Who it’s for](#who-is-it-for) · [Try Studio](#try-studio) · [Use a PDF](#start-from-a-paper) · [CLI](#use-the-command-line)

## PEAR in 10 slides

**Can a model learn to operate a real robot by practicing only in simulation?** This talk starts with an analogy from [the paper](https://arxiv.org/pdf/2611.18562v2). A model using a computer looks at a screenshot and decides where to click. What should it send to a robot arm? How can it learn if almost every early attempt fails?

We gave **Claude Opus 5.5** in Claude Code the single prompt below, asking for a ten-minute journal club talk in Chinese. Research PPT 1.4.2 exported the original Chinese slides with speaker notes, sources, four editable diagrams and a table.

```text
/ppt https://arxiv.org/pdf/2611.18562v2 中文组会 10分钟
```

**[Download the original PPTX](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/PEAR-Opus-5.5-zh-CN.pptx)** · [Download the PDF](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/PEAR-Opus-5.5-zh-CN.pdf) · [Download the Studio project](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/PEAR-Opus-5.5-zh-CN.zip)

<p align="center">
  <a href="docs/demo/pear-opus-01.png"><img src="docs/demo/pear-opus-01.png" width="49%" alt="Slide 1. Can an open reasoning model learn to control a real robot using only simulation?"></a>
  <a href="docs/demo/pear-opus-03.png"><img src="docs/demo/pear-opus-03.png" width="49%" alt="Slide 3. The paper compares using a computer with operating a robot. Both involve observing, reasoning and acting."></a>
</p>
<p align="center">
  <a href="docs/demo/pear-opus-06.png"><img src="docs/demo/pear-opus-06.png" width="49%" alt="Slide 6. PEAR reuses earlier computations and runs rollouts and model updates in parallel."></a>
  <a href="docs/demo/pear-opus-09.png"><img src="docs/demo/pear-opus-09.png" width="49%" alt="Slide 9. The final model succeeds in 12 of 20 pickup trials and 6 of 10 block alignment trials on a real robot."></a>
</p>

Click slides 1, 3, 6 and 9 to enlarge them. The **18 successes in 30 trials** on slide 9 measure transfer to a new robot. The model had already practiced both tasks in simulation, picking up objects and lining up blocks. See [Figure 7](https://arxiv.org/pdf/2611.18562v2#page=8) and the [trial log](https://arxiv.org/pdf/2611.18562v2#page=19).

<details>
<summary>Show the other six slides on motivation, robot control, training, comparisons and limitations</summary>

<p align="center">
  <a href="docs/demo/pear-opus-02.png"><img src="docs/demo/pear-opus-02.png" width="49%" alt="Slide 2. Three ways for a vision-language model to control a robot and how each affects its range of actions."></a>
  <a href="docs/demo/pear-opus-04.png"><img src="docs/demo/pear-opus-04.png" width="49%" alt="Slide 4. The model specifies the desired change in end-effector pose. Each robot handles its own inverse kinematics and control."></a>
</p>
<p align="center">
  <a href="docs/demo/pear-opus-05.png"><img src="docs/demo/pear-opus-05.png" width="49%" alt="Slide 5. A teaching example shows why a mixture of successes and failures gives the policy a learning signal."></a>
  <a href="docs/demo/pear-opus-07.png"><img src="docs/demo/pear-opus-07.png" width="49%" alt="Slide 7. LIBERO success rises from 1.6% to 74.4% on the simulation benchmark used in training."></a>
</p>
<p align="center">
  <a href="docs/demo/pear-opus-08.png"><img src="docs/demo/pear-opus-08.png" width="49%" alt="Slide 8. LIBERO-Pro tests what happens when the instructions specify a different task in a familiar scene."></a>
  <a href="docs/demo/pear-opus-10.png"><img src="docs/demo/pear-opus-10.png" width="49%" alt="Slide 10. The closing table lists inference time, dependence on long reasoning and context limits."></a>
</p>

</details>

To edit the diagram on slide 6, download the project ZIP. In [Studio](#try-studio), click **打开** (Open) and select the ZIP without unpacking it. You can also [change the cover layout](engine/references/format.md#paper-covers) before exporting a new PPTX.

## A three-minute paper talk

How would you explain [U-Net](https://arxiv.org/abs/1505.04597) to someone who has never read the paper? Start with two touching cells, explain one equation, compare the results and leave the group with a question.

<p align="center">
  <a href="docs/demo/unet.en-1.png"><img src="docs/demo/unet.en-1.png" width="49%" alt="Slide 1. How does U-Net separate touching cells?"></a>
  <a href="docs/demo/unet.en-2.png"><img src="docs/demo/unet.en-2.png" width="49%" alt="Slide 2. The weighting equation explains why errors in narrow gaps cost more."></a>
</p>
<p align="center">
  <a href="docs/demo/unet.en-3.png"><img src="docs/demo/unet.en-3.png" width="49%" alt="Slide 3. A column chart compares U-Net with the runner-up on two cell segmentation datasets."></a>
  <a href="docs/demo/unet.en-4.png"><img src="docs/demo/unet.en-4.png" width="49%" alt="Slide 4. What experiment would isolate the effect of border weighting?"></a>
</p>

Click a slide to enlarge it. You can edit the equation on slide 2 and the chart on slide 3 in PowerPoint. Try the [English example](docs/demo/unet.en.json) or the [Chinese example](docs/demo/unet.zh-CN.json) in Studio.

## Who is it for?

| Who | What you can do |
| --- | --- |
| **Graduate students** | For journal club, show a paper figure in full, then zoom in on the hard-to-read panels. Keep the figure number and page reference in your notes for questions. |
| **Research teams** | For a weekly lab meeting, plot your measurements against a baseline. Reopen the project next week and update the numbers in the chart. |
| **Thesis candidates** | Rehearse your defense with suggested timing for each slide. Keep contributions and limitations visible and move the detailed derivation into your notes. |
| **Instructors** | Turn a Markdown lesson plan into slides with equations, illustrations and discussion questions. Revise them in PowerPoint later. |

## Try Studio

**All you need is a browser.** Studio works offline, without Node.js, an AI account or an API key. The controls are in Chinese. The labels below match the buttons on screen.

1. Download and unzip [Research-PPT-1.4.2.zip](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/Research-PPT-1.4.2.zip). Open `studio/Research-PPT-Studio.html` in your browser.
2. Edit the built-in example, or try the four-slide U-Net example. On the [English example page](docs/demo/unet.en.json), click **Download raw file** to save the JSON file outside the kit folder. In Studio, click **打开** (Open) and select it.
3. Select slide 3. Try changing the title or chart data on the right. The speaker notes and sources appear below the slide.
4. Click **导出 PPTX** (Export PPTX) to get your PowerPoint file. Click **保存项目** (Save project) to get a ZIP you can reopen in Studio.

<details>
<summary>See slide 3 in the Studio editor</summary>

![Studio shows the slide in the center, an editable data grid on the right and speaker notes below.](docs/demo/studio.en.png)

</details>

For your own talk, choose **新建** (New) to start a paper review, experiment update or thesis defense. You can also open a [Markdown outline](engine/references/unet.md). If you only have a paper PDF, use the workflow below.

## Start from a paper

Research PPT includes a **Skill**, a set of instructions and tools that your AI assistant can use. The assistant reads the material and drafts the talk. Research PPT checks the draft, lays out the slides and writes the files on your computer. You can use it on its own or alongside [Claude Scholar](https://github.com/Galaxy-Dawn/claude-scholar).

### 1. Install the Skill for your assistant

You'll need [Node.js](https://nodejs.org/) 18.18 or later and npm. To extract paper figures and check references against a PDF, you'll also need Python and PyMuPDF. Run `python -m pip install PyMuPDF` in the Python environment your assistant uses.

Unzip the **complete kit** linked above. Open a terminal in the folder containing `install.cjs` and run `node install.cjs --verify`. Choose one row below. The installer uses npm to fetch the equation renderer's native component unless it's already cached. For a basic installation without the equation renderer or Studio, add `--basic` to the install command.

| Assistant | Run once in your terminal | Start your request in a new session with |
| --- | --- | --- |
| Claude Code, including Claude Scholar users | `node install.cjs claude --user` | `/ppt` |
| Codex | `node install.cjs codex --user` | `$research-ppt` |
| Antigravity | `node install.cjs antigravity --user` | `/research-ppt` |

To install for all three assistants, run `node install.cjs all --user`. If you already have a managed installation, see [upgrades and rollback](#upgrades-and-rollback).

### 2. Tell the assistant who will be listening

Put `paper.pdf` in a project folder the assistant can read. This example uses Codex. For another assistant, replace the first word with the command from its row.

```text
$research-ppt Turn paper.pdf into a six-minute lab talk in English.
Use at most six slides, including the title. The audience knows machine
learning but hasn't read the paper. Start with the research question.
Explain the method with one original figure, compare results in a table
and state where the conclusions apply. Put a script and page references
in the notes for each slide. Export talk.pptx and a Studio project, talk.zip.
```

### 3. Check the claims before you present

Open `talk.pptx` in PowerPoint and check the figure labels, units and comparison groups. For example, [Table 2 in the U-Net paper](https://arxiv.org/pdf/1505.04597#page=7) supports the scores on slide 3 of the U-Net example. To tell how much border weighting alone helped, you would need a controlled comparison.

For PDFs with selectable text, the [draft checker](engine/references/story.md) flags numbers missing from the cited passages and some mismatches between values and metrics. Check scans, complex tables and the interpretation of results yourself. Opening an outline directly skips this check.

**Working with unpublished material?** Studio and the export engine run locally. Your assistant may send the material it reads to a model provider. Check its data settings before sharing a draft.

## Use the command line

If you already have a Markdown outline or want to automate exports, download the [offline Skill](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/Research-PPT-Offline-1.4.2.zip). Unzip it and open a terminal in the extracted `research-ppt` folder. This example only needs Node.js 18.18 or later and npm.

```sh
node scripts/render.cjs --setup --offline
node scripts/render.cjs --doctor
node scripts/render.cjs "$(node scripts/render.cjs --engine-dir)/references/unet.md" unet.pptx --slides 5 --project unet.zip
```

The command turns the [bundled English outline](engine/references/unet.md) into a five-slide deck. Try editing the results table on slide 4. To use your own outline, save it as `talk.md` in the same folder and run the command below. Choose new output names when you rerun it.

```sh
node scripts/render.cjs talk.md talk.pptx --project talk.zip
```

<details>
<summary>Other installation options, equations and slide previews</summary>

- For a manual install, unpack the [lightweight Skill](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/Research-PPT-Skill-1.4.2.zip) into your assistant's [skills directory](#upgrades-and-rollback). Run `node scripts/render.cjs --setup` inside `research-ppt`. If the local archive is absent, setup downloads and verifies the pinned engine. See the [setup guide](adapter/skills/research-ppt/references/setup.md).
- For editable equations in the portable CLI, run `node scripts/render.cjs --setup --native` to install Canvas. This needs network access or a prepared npm cache. For a standalone command, see the [CLI guide](release/cli.md).
- Add `--preview proof` to an export to render a PDF with LibreOffice. Poppler adds PNGs for each slide. See [local tool paths](engine/references/local-tools.md) for Windows, macOS and Linux.
- Check downloads against [SHA256SUMS.txt](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/SHA256SUMS.txt). Keep your own files outside the complete kit's folder so its installer can verify the package.

</details>

## Upgrades and rollback

<details>
<summary>Check versions, upgrade or restore an earlier installation</summary>

Run these commands from the complete kit. Replace `all` with the assistant you selected if you installed just one. Preview changes with `--dry-run`. Save the Backup ID printed after the upgrade.

```sh
node install.cjs all --user --status
node install.cjs all --user --upgrade --dry-run
node install.cjs all --user --upgrade
```

To restore the previous installation, use the same kit and scope you used for the upgrade. Substitute the recorded ID for `BACKUP_ID`.

```sh
node install.cjs all --user --rollback BACKUP_ID --dry-run
node install.cjs all --user --rollback BACKUP_ID
```

For a project installation, replace `--user` with an existing project directory. Codex and Antigravity share the project's `.agents/skills`. Personal skill directories are `~/.claude/skills` for Claude Code, `~/.agents/skills` for Codex and `~/.gemini/config/skills` for Antigravity.

</details>

## Build from source

<details>
<summary>Install dependencies, run tests and build release packages</summary>

Start in a clean checkout. GitHub's automatic source archives also need these build steps. PDF tests require PyMuPDF and Pillow. Use a new output directory outside the repository.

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

Packaging generates the Skill's integrity check for this engine build. Always use the Skill and engine from the same build.

</details>

[Input formats](engine/references/format.md) · [Figures and layout](engine/references/upgrade.md) · [Studio](studio/README.md) · [Contributing](CONTRIBUTING.md) · [License](LICENSE) · [Third-party notices](NOTICE.md)
