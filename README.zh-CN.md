# Research PPT 1.2.0

把论文证据、Markdown 或 version 2 讲稿转换为可编辑的 PowerPoint。Claude Scholar、Codex 和 Antigravity 负责理解论文、组织汇报，三个入口共用本地引擎和离线 Studio。已有 Studio 项目 ZIP 可继续编辑。

[English](README.md) · [发行文件](https://github.com/shaoXiang0325/research-ppt/releases/tag/v1.2.0) · [U-Net 汇报示例](engine/references/unet.md)

## 首次使用

下载 [离线 Skill](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.2.0/Research-PPT-Offline-1.2.0.zip) 解压后，将 research-ppt 文件夹放进客户端的技能目录。进入该文件夹，在 Node.js 18.18+ 与 npm 环境中运行下列命令。使用轻量 Skill 或从本仓库的 `adapter/skills/research-ppt` 运行时，将首行的 `--offline` 去掉，允许从固定版本的 GitHub Release 下载引擎。安装前会校验内容，默认关闭 npm 生命周期脚本。

```sh
node scripts/render.cjs --setup --offline
node scripts/render.cjs --doctor
ENGINE=$(node scripts/render.cjs --engine-dir)
node scripts/render.cjs "$ENGINE/references/unet.md" unet.pptx --slides 5 --project unet.zip
```

需要公式和编辑器时，下载 [完整版](https://github.com/shaoXiang0325/research-ppt/releases/download/v1.2.0/Research-PPT-1.2.0.zip)。完整安装器使用发行包内的预构建依赖。从 Git 源码构建请先完成下文的开发与发行步骤。

## 1.2.0 更新

- 从文本 PDF 生成证据时，保留旧定位编号，为公式断句和部分实验表格补充上下文。单独标出型号出处，避免把型号当成实验数字。
- 讲稿检查能识别一部分明确的对象、指标、数据划分和单位冲突。中文正文默认每页至多 75 个非空白字符，封面除外。使用 `--max-body N` 可按实际场景指定 1–260。超限会指出具体页码和当前长度，原稿不会被删改。
- 使用 `node scripts/render.cjs --story paper.pdf draft.json talk.json --audit audit.json` 检查讲稿。内容冲突时不会生成排版计划，需核对原文后修改草稿。通过后仍需复查报告中的条件、引用和比较对象。直接渲染 Markdown 或 version 2 计划不会执行讲稿事实检查。

## 沿用的集成方式

- 三个入口共用标准 Skill。Claude 命令、Codex 显示信息属于各自的安装选项。项目内 Codex 和 Antigravity 共享 .agents/skills。用户目录下可独立升级和回退。
- 单独使用 Skill 时，解压 Skill 包到客户端的技能目录，保留 research-ppt 文件夹。轻量包使用独立 TGZ，Offline 包自带同一个 TGZ。进入技能目录运行 `node scripts/render.cjs --probe`，缺少引擎时按[首次使用说明](adapter/skills/research-ppt/references/setup.md)授权安装。默认离线安装只需要 Node.js 与 npm，生成试件并核验后生效。内嵌公式的位图预览另需原生 Canvas。升级引擎须与对应版本的 Skill 配套。
- 发布工具将引擎包的 tar 摘要固定在 Skill 中。只有从可信来源获取 Skill，校验才有意义。使用本地发行文件，无需公共注册表账户。

## 保留的工作流程

- 使用 PDF 与自动优化时，引擎会比较实际图文占位，为含小字的图选择空间更充足的布局。保留原图、来源、图注和可读性提示。
- 编辑器与命令行统一计算公式编号栏的宽度。原生 Office Math 和兼容图片会一起导出。
- 新增 [证据驱动的撰稿与检查](engine/references/story.md)。由宿主模型或用户撰稿，核对 PDF 摘要、证据编号与数字，生成可继续编辑的初稿。科研结论仍需核对原文。
- 发行包可在各系统独立验收。运行 `node release/accept.cjs ../accept.json`，程序在临时项目完成三入口安装和实物导出，核验原生公式、表格、工作簿、讲稿、项目及版本，返回本机报告。请将报告存放在包外并使用新文件名。完整版需要联网安装原生包或先准备好 npm 缓存。

## 快速安装

使用可信发行包，解压后进入本目录。需要 Node.js 18.18+。推荐完整版，需要 npm 和对应平台的 Canvas 原生包，可使用本地 npm 缓存。基础版仅需 Node.js，支持文字、图片、表格和图表，省去公式渲染器和 Studio。

```sh
node install.cjs --verify
node install.cjs all --user --upgrade --dry-run
node install.cjs all --user --upgrade
node install.cjs all --user --status
```

- 只选一个入口时把 `all` 改为 `claude`、`codex` 或 `antigravity`。原 `both` 仍表示 Claude 和 Codex。把 `--user` 改为已有项目目录可限定到该项目。首次安装可省略 `--upgrade`，基础版在安装命令末尾加 `--basic`。
- 重开会话。Claude Scholar 输入 `/ppt 请把 paper.pdf 做成 6 分钟中文组会汇报，保留原图和讲稿`。Antigravity 可用 `/research-ppt`。Codex 输入 `$research-ppt 请把 paper.pdf 做成 6 分钟中文组会汇报，保留原图和讲稿`。
- 个人入口分别位于 `~/.claude/skills/research-ppt` 、`~/.agents/skills/research-ppt` 和 `~/.gemini/config/skills/research-ppt`。Claude 命令在 `~/.claude/commands/ppt.md`。共享引擎位于 `~/.research-ppt/versions/1.2.0/full` 或 `basic`。如设置了 `RESEARCH_PPT_ENGINE`，将优先使用指定的同版本可信引擎绝对路径。
- 只需要命令行时可单独安装 [npm 本地包](release/cli.md)。该包不包含 Studio 和三个宿主入口。

## 在本地验证

macOS 和 Linux 终端可直接执行以下命令。[Windows PowerShell 示例](adapter/skills/research-ppt/references/setup.md) 使用同一个 Node.js 入口。

```sh
SKILL="$HOME/.agents/skills/research-ppt"
CLI="$SKILL/scripts/render.cjs"
ENGINE=$(node "$CLI" --engine-dir)
node "$CLI" --doctor
node "$CLI" --studio-path
node "$CLI" "$ENGINE/references/outline.md" talk.pptx --slides 5 --project talk.zip
```

用浏览器打开上面返回的 HTML 或参考 [离线 Studio 指南](studio/README.md)，载入项目 ZIP，保存项目后导出 PPTX。编辑与导出在本机进行，不同平台的对话处理取决于宿主配置。

[PDF 工作流](engine/references/upgrade.md) 取图与核验需要 Python 和 PyMuPDF。图例识别依赖本地 OCR，Office 校样需要 LibreOffice，PNG 预览需要 Poppler。三个工具均支持[指定可执行文件路径](engine/references/local-tools.md)。输出使用新文件名，可加 `--strict --optimize --preview 新目录 --report 新报告.json`。检查校样报告并人工核对科研结论、读图标注与来源。

## 升级与回退

安装器核对文件清单，暂存并测试引擎，试导出后再备份和切换入口。同版本同类型复用已校验引擎，跨版本或基础版与完整版可并存。备份保存在安装根目录的 `.research-ppt/backups`。安装后记下打印的 Backup ID。恢复时沿用原发行包、原宿主选择和原安装根目录。

```sh
node install.cjs all --user --rollback BACKUP_ID --dry-run
node install.cjs all --user --rollback BACKUP_ID
```

回退将恢复旧入口，并备份切换前的入口。首次安装的入口会被移回备份。若发现备份或当前入口发生变化，安装器会暂停回退，先保留并核对本地修改。旧引擎不会自动删除。摘要可以检测文件损坏，不能独立验证发行者身份。

## 开发与发行

参阅 [引擎](engine/README.md)、[输入格式](engine/references/format.md)、[Studio](studio/README.md)。在干净源目录运行，发行目标目录选在项目外。PDF 测试另需 PyMuPDF 和 Pillow。CI 配置覆盖三个操作系统和 Node 22、24。

```sh
npm ci --prefix engine --include=optional --ignore-scripts
npm ci --prefix studio --include=optional --ignore-scripts
npm test --prefix engine
npm run test:pdf --prefix engine
npm test --prefix studio
node build-runtime.cjs
node release/files.cjs
npm install --prefix ./node_modules/canvas-cache --no-save --no-package-lock --ignore-scripts --include=optional "@napi-rs/canvas@0.1.80"
node --test release/install.test.cjs release/cli.test.cjs release/portable.test.cjs
node release/bundle.cjs ../dist
node release/pack-cli.cjs ../dist
node release/skill.cjs ../dist
```

独立 ZIP 包含源码、锁文件、预构建依赖、离线 Studio 与 RELEASE.json。另一个 TGZ 供 npm 本地安装。两种构建都不会自动发布。教学论文素材不随软件发行。许可见 [LICENSE](LICENSE)、[依赖声明](runtime/THIRD-PARTY-NOTICES.txt) 和 [MathJax](engine/references/math-notices.txt)。
