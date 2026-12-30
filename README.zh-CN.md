<h1 align="center">Research PPT</h1>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong> ·
  <a href="https://github.com/shaoXiang0325/research-ppt/releases/tag/v1.4.2">v1.4.2</a> ·
  <a href="LICENSE">MIT</a>
</p>

**Research PPT 是一款开源的学术演示文稿制作工具。** 它能把论文、实验结果或已有提纲做成**可编辑的 PowerPoint 文件（.pptx）**，适合组会、答辩和课堂报告。幻灯片上展示关键结论和图表，演讲者备注里保留讲稿和出处。

手里有论文 PDF？可以让 **Claude Code、Codex 或 Antigravity** 帮你读论文、写初稿。已经有提纲？在浏览器里打开 **Studio 离线编辑器**，就能排版和导出。

[下载完整版](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/Research-PPT-1.4.2.zip) · [适合谁](#适合谁用) · [试用 Studio](#试做第一份-ppt) · [AI 读论文](#用-ai-读论文) · [命令行](#从命令行导出)

## PEAR 论文组会 · 10 分钟，10 页

**只在仿真里练习，能让模型学会操控真实机器人吗？** 这份中文汇报从[论文](https://arxiv.org/pdf/2611.18562v2)里的一个类比讲起。模型操作电脑时，看完屏幕再决定点哪里。换成机械臂，它该输出什么动作？如果一开始几乎每次都失败，又该怎么训练？

我们在 Claude Code 中使用 **Claude Opus 5.5**，只输入了下面这条指令。Research PPT 1.4.2 导出的原稿包含逐页讲稿、论文出处、4 张可编辑示意图和 1 张表格。

```text
/ppt https://arxiv.org/pdf/2611.18562v2 中文组会 10分钟
```

**[下载 PPTX 原稿](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/PEAR-Opus-5.5-zh-CN.pptx)** · [下载 PDF](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/PEAR-Opus-5.5-zh-CN.pdf) · [下载 Studio 工程](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/PEAR-Opus-5.5-zh-CN.zip)

<p align="center">
  <a href="docs/demo/pear-opus-01.png"><img src="docs/demo/pear-opus-01.png" width="49%" alt="第 1 页。开源推理模型能只在仿真里学会用真机吗？"></a>
  <a href="docs/demo/pear-opus-03.png"><img src="docs/demo/pear-opus-03.png" width="49%" alt="第 3 页。论文原图对比操作电脑与操作机器人。两者都需要观察、推理，再执行动作。"></a>
</p>
<p align="center">
  <a href="docs/demo/pear-opus-06.png"><img src="docs/demo/pear-opus-06.png" width="49%" alt="第 6 页。PEAR 复用前缀计算，让轨迹采样和模型更新并行。"></a>
  <a href="docs/demo/pear-opus-09.png"><img src="docs/demo/pear-opus-09.png" width="49%" alt="第 9 页。真机抓取成功 12 次，共 20 次。积木对齐成功 6 次，共 10 次。"></a>
</p>

上面是第 1、3、6、9 页，点击图片可放大。第 9 页的 **18/30** 有一个关键条件。模型在仿真中已经练过抓取物体和对齐积木，在真机上换了机器人，任务类型保持不变。详见[论文图 7](https://arxiv.org/pdf/2611.18562v2#page=8)和[逐次试验记录](https://arxiv.org/pdf/2611.18562v2#page=19)。

<details>
<summary>展开其余 6 页，查看研究动机、动作接口、训练课程、对照实验和局限</summary>

<p align="center">
  <a href="docs/demo/pear-opus-02.png"><img src="docs/demo/pear-opus-02.png" width="49%" alt="第 2 页。对比三种让视觉语言模型控制机器人的方式，以及它们对动作选择的限制。"></a>
  <a href="docs/demo/pear-opus-04.png"><img src="docs/demo/pear-opus-04.png" width="49%" alt="第 4 页。模型只输出末端位姿的变化量，逆运动学和控制由各台机器人处理。"></a>
</p>
<p align="center">
  <a href="docs/demo/pear-opus-05.png"><img src="docs/demo/pear-opus-05.png" width="49%" alt="第 5 页。教学示意解释为什么同一组试验中既有成功也有失败，策略才能得到学习信号。"></a>
  <a href="docs/demo/pear-opus-07.png"><img src="docs/demo/pear-opus-07.png" width="49%" alt="第 7 页。在用于训练的 LIBERO 仿真任务上，成功率从 1.6% 升至 74.4%。"></a>
</p>
<p align="center">
  <a href="docs/demo/pear-opus-08.png"><img src="docs/demo/pear-opus-08.png" width="49%" alt="第 8 页。LIBERO-Pro 测试在相同场景中更换任务指令后，模型的表现如何变化。"></a>
  <a href="docs/demo/pear-opus-10.png"><img src="docs/demo/pear-opus-10.png" width="49%" alt="第 10 页。用表格总结推理耗时、对长推理的依赖和上下文长度的限制。"></a>
</p>

</details>

想自己改一页？在 [Studio](#试做第一份-ppt) 点击 **打开**，直接选择上面的工程 ZIP，无需解压。可以修改第 6 页的流程图，也可以给首页[换一种封面布局](engine/references/upgrade.md)，再导出 PPTX。

## 用 3 分钟讲一篇论文

怎样向第一次接触 [U-Net](https://arxiv.org/abs/1505.04597) 的同学介绍它？这份汇报从两个紧贴的细胞讲起，用一个公式解释训练方法，再用一张图比较实验结果，最后留一个问题给大家讨论。

<p align="center">
  <a href="docs/demo/unet.zh-CN-1.png"><img src="docs/demo/unet.zh-CN-1.png" width="49%" alt="第 1 页。U-Net 如何分开紧贴的细胞？"></a>
  <a href="docs/demo/unet.zh-CN-2.png"><img src="docs/demo/unet.zh-CN-2.png" width="49%" alt="第 2 页。用论文公式解释为什么细胞边界附近的像素权重更高。"></a>
</p>
<p align="center">
  <a href="docs/demo/unet.zh-CN-3.png"><img src="docs/demo/unet.zh-CN-3.png" width="49%" alt="第 3 页。柱状图对比 U-Net 和两个数据集上当年第二名的平均交并比。"></a>
  <a href="docs/demo/unet.zh-CN-4.png"><img src="docs/demo/unet.zh-CN-4.png" width="49%" alt="第 4 页。要单独衡量边界加权的贡献，还需要什么对照实验？"></a>
</p>

点击图片可以放大查看。第 2 页的公式和第 3 页的图表都能在 PowerPoint 里修改。你也可以打开[中文示例](docs/demo/unet.zh-CN.json)或[英文示例](docs/demo/unet.en.json)，从头试一遍。

## 适合谁用

| 谁在用 | 能做什么 |
| --- | --- |
| **研究生** | 组会分享时，从论文里选一张关键图，先讲整张图，再放大难读的部分。把图号、页码和讲解写进备注，方便回答提问。 |
| **研究团队** | 做实验周报时，用自己的数据生成可编辑的图表，对比新方法和基线。下周有了新结果，打开项目改数据即可。 |
| **答辩人** | 准备开题或毕业答辩时，根据总时长分配每页的讲解时间。把贡献和局限写在页面上，把推导细节放进备注里，排练时再调整。 |
| **教师** | 把 Markdown 教案做成幻灯片，穿插公式、例图和讨论题，课后还能在 PowerPoint 里改。 |

## 试做第一份 PPT

**只需要浏览器。** 你可以先改几处示例，试试导出效果。无需安装 Node.js、登录 AI 账号或配置 API 密钥。

1. 下载并解压 [Research-PPT-1.4.2.zip](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/Research-PPT-1.4.2.zip)。在 `studio` 文件夹里，双击 `Research-PPT-Studio.html`。
2. 可以直接改内置示例。想试 U-Net 四页短讲，先到[中文示例文件页](docs/demo/unet.zh-CN.json)，点击右上角的 **Download raw file**（下载原始文件），将 JSON 文件保存在解压目录外，再在 Studio 里点 **打开**，选中它。
3. 选中第 3 页，在右侧修改标题或图表数据。下方可以写讲稿、查看来源。
4. 点 **导出 PPTX** 得到 PowerPoint 文件。再点 **保存项目** 得到 ZIP，下次在 Studio 里打开这个 ZIP 就能接着改。

<details>
<summary>查看 Studio 编辑第 3 页时的实际界面</summary>

![Studio 中间是幻灯片预览，右侧是可修改的数据表，下方是讲者备注和来源。](docs/demo/studio.zh-CN.png)

</details>

换成自己的材料时，点 **新建** 选择论文精读、实验复盘或学位答辩，也可以点 **打开** 导入 [Markdown 提纲](engine/references/unet.md)。手里只有论文 PDF 时，请用下面的 AI 工作流。

## 用 AI 读论文

Research PPT 提供一个可以安装到 AI 助手里的技能（Skill）。助手负责读材料、选择重点和撰写讲稿，Research PPT 在本机排版、检查并写出文件。可以独立使用，也可以配合 [Claude Scholar](https://github.com/Galaxy-Dawn/claude-scholar)。

### 1. 安装到你常用的助手

准备好 [Node.js](https://nodejs.org/) 18.18 或更高版本和 npm。使用 PDF 取图和引用检查还需要 Python 和 PyMuPDF。在助手使用的 Python 虚拟环境中运行 `python -m pip install PyMuPDF`。

解压上面的**完整版**，在包含 `install.cjs` 的文件夹里打开终端。先运行 `node install.cjs --verify`，再从下表选一行安装。首次安装会通过 npm 获取公式渲染组件，已有本地缓存时可以离线安装。只需基础排版时，可在安装命令末尾加上 `--basic`，跳过公式组件和 Studio。

| 你使用的助手 | 在终端运行一次 | 重开对话后，用这条指令开头 |
| --- | --- | --- |
| Claude Code（含 Claude Scholar 用户） | `node install.cjs claude --user` | `/ppt` |
| Codex | `node install.cjs codex --user` | `$research-ppt` |
| Antigravity | `node install.cjs antigravity --user` | `/research-ppt` |

同时安装到三个助手可运行 `node install.cjs all --user`。已安装过的用户请先看[升级与回退](#升级与回退)。

### 2. 告诉助手你要讲给谁听

把 `paper.pdf` 放在助手能读取的项目目录里。下面以 Codex 为例，使用其他助手时只需替换开头的指令。

```text
$research-ppt 请把 paper.pdf 做成 6 分钟的中文组会汇报，含封面最多 6 页。
听众了解机器学习，但没读过这篇论文。先讲作者想解决的问题，
再用一张原图解释方法，用一张表比较实验结果，最后说明结论的适用范围。
把每页的讲稿和原文页码写进备注，导出 talk.pptx 和可继续编辑的 talk.zip。
```

### 3. 打开成品，核对关键结论

用 PowerPoint 打开 `talk.pptx`，检查原图小字、数字单位和比较对象。比如 U-Net 示例第 3 页的分数来自[论文表 2](https://arxiv.org/pdf/1505.04597#page=7)，它能说明整套方法的表现。要知道边界加权单独贡献了多少，还需要对照实验。

如果 PDF 中的文字可以选中，[讲稿检查](engine/references/story.md)可以标出找不到出处的数字和部分指标错配。遇到扫描件或复杂表格，需要手动核对数据。结论是否成立也要对照原文判断。直接导入提纲会跳过讲稿检查。

**处理未公开材料前**，请确认所用 AI 助手的数据设置。Studio 和本地导出引擎在你的电脑上运行，助手读到的材料可能会发送给它使用的模型服务。

## 从命令行导出

已有 Markdown 提纲，或者想批量生成文件时，可以直接用命令行。下载[离线技能包](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/Research-PPT-Offline-1.4.2.zip)并解压，在里面的 `research-ppt` 文件夹打开终端。需要 Node.js 18.18 或更高版本和 npm。

```sh
node scripts/render.cjs --setup --offline
node scripts/render.cjs --doctor
node scripts/render.cjs "$(node scripts/render.cjs --engine-dir)/references/unet.md" unet.pptx --slides 5 --project unet.zip
```

以上命令用[随包附带的英文提纲](engine/references/unet.md)生成 5 页 PPT。打开第 4 页，就能修改结果表格。换成自己的提纲时，在同一目录放入 `talk.md`，运行下面的命令。再次导出请换一个新文件名。

```sh
node scripts/render.cjs talk.md talk.pptx --project talk.zip
```

<details>
<summary>其他安装方式、公式支持和校样工具</summary>

- [轻量技能包](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/Research-PPT-Skill-1.4.2.zip)适合手动安装。解压后将 `research-ppt` 文件夹放入下文列出的[客户端技能目录](#升级与回退)，在该文件夹运行 `node scripts/render.cjs --setup`。缺少本地安装包时会下载并校验指定版本的引擎。详见[安装指南](adapter/skills/research-ppt/references/setup.md)。
- 便携版命令行要生成可编辑公式，请运行 `node scripts/render.cjs --setup --native` 安装 Canvas，需要网络或预先准备的 npm 缓存。单独安装命令行工具请看 [CLI 指南](release/cli.md)。
- 使用 `--preview proof` 时，LibreOffice 可生成 PDF 校样，安装 Poppler 后还会生成逐页 PNG。[本地工具配置](engine/references/local-tools.md)包含 Windows 和 macOS/Linux 的路径示例。
- 用 [SHA256SUMS.txt](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.4.2/SHA256SUMS.txt) 核对发行文件。请将自己的文稿和输出放在完整版解压目录外，以免影响安装器的文件校验。

</details>

## 升级与回退

<details>
<summary>用完整版安装器检查版本、升级或恢复旧版本</summary>

在完整版目录运行。以下示例针对三个助手，单个助手请把 `all` 换成安装时使用的名称。`--dry-run` 只预览改动。升级后请保存命令输出中的 Backup ID。

```sh
node install.cjs all --user --status
node install.cjs all --user --upgrade --dry-run
node install.cjs all --user --upgrade
```

需要恢复时，使用执行此次升级的安装包和相同的安装范围，将 `BACKUP_ID` 换成上一步记录的编号。

```sh
node install.cjs all --user --rollback BACKUP_ID --dry-run
node install.cjs all --user --rollback BACKUP_ID
```

仅为某个项目安装时，将 `--user` 换成已有的项目目录。Codex 和 Antigravity 共用项目内的 `.agents/skills`。用户级安装的技能目录分别是 Claude Code 的 `~/.claude/skills`、Codex 的 `~/.agents/skills` 和 Antigravity 的 `~/.gemini/config/skills`。

</details>

## 从源码构建

<details>
<summary>开发者安装、测试与打包命令</summary>

在干净的源码目录运行。GitHub 自动生成的源码压缩包需要先构建。PDF 测试另需 PyMuPDF 和 Pillow。打包时请使用仓库外的新目录。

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

打包会生成与当前引擎匹配的技能校验信息。请配套使用同一次构建的技能和引擎。

</details>

[输入格式](engine/references/format.md) · [原图与排版](engine/references/upgrade.md) · [Studio](studio/README.md) · [贡献指南](CONTRIBUTING.md) · [开源许可](LICENSE) · [第三方声明](NOTICE.md)
