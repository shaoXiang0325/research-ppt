# Research PPT 1.2.0

本版继续读取 version 2 讲稿。带图源测量或系列配色的新项目请用 1.2.0 打开。保留升级前的原始稿件。

## 1.2.0 使用指南

将 `ENGINE` 设为引擎根目录，例如在解压后的引擎目录运行 `export ENGINE="$PWD"`。在 Claude Scholar 中也可通过 `node "$SKILL/scripts/render.cjs" --engine-dir` 查询。仅在运行 PDF 相关命令时需要 Python 和 PyMuPDF。自动校样另需 LibreOffice，逐页图片另需 Poppler。

### 原图与数据的两种处理

- **有作者发布的其他本地版本**。在 `--paper` 后加 `--source-pdf 作者版.pdf`。先核对论文身份、页面图注和裁图位置，再按原文照片拼图各格比较覆盖与像素相似度。通过核验才会采用新版图块。原图若经 JPEG 压缩，匹配为近似同源。报告 `analysis.alternateSource` 记录文件摘要、匹配依据、改进与未改进块数。画幅大不代表每一格都更清晰。若没有另一版可省略此参数，程序不会自行下载。
- **图中数据还出现在表格中**。首版支持含 zero/one/few-shot 三种条件、百分比准确率和多档模型表头的折线图。使用 PDF 中的表格数据，同时验证原图、列位置、任务名、K、第二张表和计划中已有的数据。只在证据完整且允许加页时，保留原图并追加可编辑分类折线图。模型类别等间距，不能按斜率解读单位参数的收益。检查 `analysis.tableRecovery`、`tableAdded` 及来源备注。手工改动后请再次核验。原图模糊警示仍会保留。
- **连续小图**。原图总览标注讲稿指定的行与采样列，局部页保留原像素和行列位置。若投影时同时满足原生分辨率和可读尺寸有困难，检查面板会保留放大提示。

```sh
S="$ENGINE/scripts"
node "$S/render.cjs" plan.json talk.pptx --paper paper.pdf --optimize --strict --expand-figures --project talk.zip --report talk.json
# 有经核实的作者版 PDF 时，另加 --source-pdf author.pdf
```

### 封面与排版

- 以简短英文模型名和中文问句开头的讲稿可在 Studio「设计」里切换封面构图。封面字段 `coverStyle` 支持 `auto`、`classic`、`columns`、`center`、`banner`、`plate`。原文图版需要可验证的图源，宽图与方图分别适配横幅和左右图文。版式放不下文字时回退到可容纳内容的布局。明确指定的图片、手工版式与锁定页优先。
- 自动题图候选来自已验证 PDF 中具有样本或定性结果图注的未用面板。仅处理前 72 页匹配的英文图注。图片仍需人工确认是否合适。检查出处和子图标号。切到文字构图时原文素材保留在项目中，便于撤销。老版含手工图片的封面沿用原有图片。

### 图例与线型

保留本地 OCR 及 PDF 文字位置，补充横排、多列、近端直标和矢量虚线核验。`analysis.legend.entries` 中的 `layout` 记录图例布局，`verification` 标明 PDF 路径或像素，`direction.series` 记录实际采用的颜色和折线样式。只有完整、可靠的同色异线组合才允许共用颜色。柱图、冲突和含糊的系列名保持保守回退。可在 Studio 手动指定颜色，另核对原始标签。OCR 缺失时不做未经证实的数据重绘。

## 沿用 0.5.0 的功能

1. **原始像素核验**。对需要放大的单层位图，在同一份 PDF 内检查可见的 2、4、8 倍候选。仅接受完整、无叠层、缩回后逐通道一致且没有歧义的原图。裁切、遮罩、纯复制放大和多候选冲突都会放弃替换。对有明确行号的规则序列，验证可见范围后取六个阶段，保留原列号、原始像素尺寸和整数复制倍率。生成的像素对照页可以帮助看清顺序，无法增加分辨率。
2. **结构图局部**。保留总览，分析文字位置、跨区虚线和稀疏连线，在空间允许时追加成对局部。缩略图标出当前位置，放大图沿用原始内容。可检查 `figureReview[].context`、`gain` 与 `locator`。增益不足、无法确定分隔或剩余页数不足时保留总览。位图没有文字层时请目检节点名称。删除某个局部后也请检查其余页。
3. **问句封面**。以简短英文模型名和中文问题组成的标题可拆为两段可编辑文字，原讲稿保持完整。自动选图跳过邻页重图、独立证据不足的成对图、图例与技术示意图。用户提供的题图、固定版式、锁定和关闭优化优先。封面的实际行数记录在 `pages[0].cover.lines`。
4. **本地图例识别**。优先使用 PDF 文字，位图可用 macOS 的 Swift 与 Apple Vision，或本机 Tesseract。识别水平标签左侧成组排列的彩色色标。核对 `analysis.legend` 中的颜色、位置和线型，以及 `direction.series` 中的实际采用结果。`reason=legend` 表示从原图读取，`source` 表示讲稿的颜色说明，`author` 表示手工指定。支持明确的系列名及 zero/one/few-shot 等中英文对应。重名、同色同线型、线型歧义或说明冲突时请手动指定。颜色为达到对比度要求可能调整。图例识别不提取实验数值。

### 操作和兼容性

- 沿用 version 2 讲稿。请用 1.2.0 打开包含定位图或新图例记录的项目。切换分辨率时最好重新运行原始讲稿和 PDF，重新测量每个子图的放大比例。
- `SCHOLAR_LEGEND_OCR=auto` 为默认值，可选 `off`、`vision` 或 `tesseract`。关闭系统 OCR 仍读取 PDF 原生文字。OCR 在本机执行，仅处理通过来源核验的裁图。无可用引擎时保留讲稿和主题配色。置信分为筛选指标，不能解释为识别准确率。
- 仅 Studio 打开已打包的证据不需要 OCR。导入后检查原图和定位图。替换图像会清除该页的旧测量值与定位图。需要对新图重新取证时请用原始 PDF 和新坐标执行命令行。


## 操作指南

### 论文原图与局部放大

先用 `source_pack.py` 从原文按区域提取图片，将 `source.json` 留在裁图目录。让讲稿的 `image` 字段引用真实裁图，`--paper` 指向同一份 PDF。命令行会核对来源，按投影分辨率重取矢量与混合图，检查可提取文字、重复刻度与各内嵌位图的倍率。原始数据、原文与输入稿都保持不变。整个流程离线运行，需要 Python 3 与 PyMuPDF。

```sh
S="$ENGINE"
node "$S/scripts/render.cjs" plan.json --check --optimize --paper paper.pdf --report estimated.json
node "$S/scripts/render.cjs" plan.json talk.pptx --paper paper.pdf --screen 720 --optimize --strict --project talk.zip --report qa.json --preview proof
```

- 有明确页数时保持 `slideCount`，候选局部页会记入检查报告。没有精确页数时，工具在 `maxSlides` 允许范围内，按可验证的空白、连接线通道或规则网格追加局部页。原图总览始终保留。若明确允许扩展一份已有固定页数的计划，可以加 `--expand-figures`，命令行 `--slides` 与该选项不能同时使用。锁定页不做重取或分组。
- 图片不足时先考虑原始信息量。纯位图无法补回已经丢失的细节。系统不会伪造实验像素。核对局部图标题、图例和跨区连接。新项目会保留检测结果，导入 Studio 即可查看。替换图像时需从 PDF 重新检测。缺少来源记录时不替换素材。
- 以 720p 为参考，文字字号中位数低于 12 像素或规律刻度低于 8 像素时提示复核。单层位图放大超过约 1.18 倍时，在不影响小字的前提下调整显示尺寸。输出 `pages[].pictures[].analysis` 含裁图范围、PDF 页、文字统计、子图倍率和来源摘要。检查不包含全面 OCR。版式评分只比较候选，不代表内容核验通过。
- 新版自动择取适合的图作为未指定题图的封面配图。需要纯文字封面时可锁定封面或指定版式。项目中可删除题图，图像出处保留在备注里。

### 公式与可读性

- 仅对已核对的可编辑公式自动折行。长等式优先在高层运算符换行，仍放不下时按完整项或对齐行拆页。共享原式号，备注保留完整来源与 LaTeX，`formula.flow` 记录页号、原始行及片段。复杂矩阵、嵌套括号或无法验证等价的拆分仍会提示处理。严守精确页数、字号与锁定约束。
- 优化模式在可用时使用中文分词与学术词组边界，重点处理术语、数字单位和短尾行。命令行对独立文本框中能确认覆盖的单字符应用备用字体，不改变 Unicode。未能解决的字仍由 `--strict` 拦截。查看 `glyphs` 了解页面、字段、字码和字体。表格、图表以及浏览器里的字体回退仍需在目标设备复核。
- 同名系列在整套文稿中保持配色。工具结合来源图例与讲稿中的明确颜色说明进行匹配。作者可以在 Studio 的设计面板或计划根字段 `"seriesColors":[{"name":"方法 A","color":"167450"}]` 指明颜色。单系列图表在标题、说明或图例保留指标名。检查 `direction` 与 `pageWarnings` 可定位各页选择和残留风险。
- Studio 在浏览器中载入已经生成的报告数据、原图和局部图，不直接运行 Python。切换屏幕分辨率会重算尺寸。要从原始 PDF 取回更高分辨率，需要重新运行命令行。原生公式请在 PowerPoint 中再次确认。



## 版式与投影

在新项目根部设 `"optimize": true, "screen": 720`。也可用 `--optimize --screen 1080`，支持 720、1080、2160 三种画面高度。用 `--original` 比较旧排法。`locked: true` 的页面使用原始布局，原始素材与数据保留。设计面板可并排查看当前页、切换布局、撤销。图文、数据、比较、正文等支持 `variant`（balanced、focus、airy、compact、original）。指定版式不合适时自动选择可用方案，在检查报告列出原因。

`node "$S/scripts/render.cjs" paper/presentation.json talk.pptx --optimize --preview review --project project.zip --report review.json --strict`

候选按阅读、留白、层级、证据与对齐规则打分，分数只用于同页排序。页面越界、覆盖文字、改变内容或分页的方案淘汰。对普通幻灯片尝试 5 种排法。照片和公式另按有效尺寸计算。自动优化不擅自改写结论。命令行安装了 LibreOffice 和 PyMuPDF 时，--preview 检查导出后的文字区域，若有遗漏，最多再尝试两次不同排版，并保留改进的版本。图表刻度、公式语义和科学图像仍需目视核对。Studio 可独立运行，不在浏览器中调用 LibreOffice。

## 图片

`python3 "$S/scripts/source_pack.py" paper.pdf extracted --pages 3,7 --target-px 1800 --figure 3:0.23,0.097,0.602,0.311 --images`

坐标是相对页面左上角的 x0,y0,x1,y1。--target-px 与 --dpi 二选一。先提取原图，矢量与复合图按展示需要重新渲染。原始图像不足时减小展示面积或改变排列，并报告剩余放大倍数。高分辨率重渲染只改善可重新绘制的部分。实验图片和配对照片默认 `imageUse: "evidence"`。不得对实验结果做生成式补全或为排版裁掉图例。

装饰性封面和尾页可显式设 `imageUse: "decorative"`，另运行 `node "$S/scripts/photo_enhance.cjs" paper/presentation.json enhanced --page 1`。轻量边缘锐化只在新目录生成副本，保留原图、compare.html 和处理历史。与证据共用的照片、锁定页、普通实验图不接受这一处理。

## 公式

```json
{
  "version": 2, "optimize": true, "density": "talk", "screen": 720,
  "slides": [
    {
      "type": "equation", "title": "模型如何完成分类",
      "latex": "\\mathbf y=\\operatorname{LN}(\\mathbf z_L^0)",
      "eqNumber": "4", "mathMode": "native",
      "body": "最后一层分类标记的输出经归一化后送入分类头。",
      "sources": ["Dosovitskiy et al., ICLR 2021, p.4, Eq. 4"]
    }
  ]
}
```

可选 `image` 与 `alt` 同时给出时，公式右侧解释与左侧原图同页展示。`sourceCrop` 指公式原式裁图。使用 `python3 "$S/scripts/formula_source.py" paper.pdf equation --page 4 --box 0.25,0.19,0.52,0.21 --number 4` 可保存原式、字形基线位置和待核对的 JSON。坐标应按实际页面选择，不要包含重复式号。可另传 --latex 输入候选转写。Studio 打开该 JSON 时同时选择 original.png，或先用命令行导出项目 ZIP。

有原图的式子在 `verified: true` 前保留原图。没有 sourceCrop 时只能提交已核对的源码。auto 模式优先写入 Office 原生 OMML，附带高清 PNG 兼容分支。native 强制原生，无法转换就报告错误。image 模式保留高清图和项目中的可编辑源码。无法解析且有原图时 auto 模式回退原图并提示，没有原图则报错。公式源码同步写入备注。

支持独立公式、分式、积分、矩阵、希腊字母、上下标、对齐和分段函数等常用语法。源公式最多 2048 字符，最多 24 行、16 列。无法安全拆分时，需手动拆解推导步骤。不加载外部宏、包或链接。未经核对的 PDF 纯文本可能丢失上下标。使用演示电脑上的 PowerPoint 复核，网页与 Office 的字距会略有差异。
