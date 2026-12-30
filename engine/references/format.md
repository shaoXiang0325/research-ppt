# Research PPT input contract

The CLI accepts UTF-8 JSON and a small Markdown subset. JSON is the canonical editable format. Existing v1 plans still work. The renderer validates the field names, bounds, images and chart data before writing the file.

## Minimal JSON

```json
{
  "version": 2,
  "language": "zh-CN",
  "theme": "atlas",
  "minutes": 3,
  "slides": [
    {"type": "cover", "title": "地球的夜晚在变亮吗？"},
    {
      "type": "metric",
      "title": "照明范围在扩大",
      "value": "2.2%",
      "label": "全球室外照明面积年均增幅",
      "body": "比较 2012 年与 2016 年的卫星夜光观测。",
      "sources": ["Kyba 等，2017，第 1 页摘要，doi.org/10.1126/sciadv.1701528"],
      "notes": "这是照明面积的年均增幅。持续照明区的辐亮度是另一项指标。"
    }
  ]
}
```

## Editable diagrams (1.4+)

Use `type: "diagram"`, a short `summary` and a `diagram` object with `kind` and `rows`. See the [three supported forms](story.md#visual-journal-club-default-for-the-skill). Connectors, example marks and text remain editable in PowerPoint. Binary teaching examples always carry a visible key.

## Document options

| Field | Value |
| --- | --- |
| `slides` | Required array of 1–250 inputs. The limit also applies after pagination. |
| `version` | `1`, `2` or omitted. |
| `title`, `author` | Optional document metadata. Title defaults to the first slide heading. |
| `language` | BCP 47 language tag, e.g. `zh-CN` (default) or `en-US`. |
| `theme` | `atlas` for cool blue, `folio` for warm paper or `orbit` for dark backgrounds. |
| `accent` | Optional six-digit RGB such as `#175EAB`. The renderer adjusts the accent on low-contrast backgrounds. |
| `density` | `standard` or `talk`. Body and table minimums are 18 and 24 pt respectively. Slide titles are at least 32.25 pt. Chart labels, photo credits, captions, bylines and folios use separate size ranges. |
| `font`, `headingFont` | Optional installed font family names. Chinese defaults to PingFang SC on macOS, Microsoft YaHei on Windows or Noto Sans CJK SC on Linux. English defaults to Arial with Georgia display type in Folio. Font files are not embedded. |
| `footer` | Optional one-line source or footer for content pages. |
| `slideCount`, `maxSlides` | Exact or maximum number of output pages, including cover, sections and closing. If a split exceeds the budget, revise the content or relax the limit. |
| `minutes` | Optional integer 1–600. The renderer allocates remaining time across pages and reports suggested seconds. These are rehearsal targets, not automatic playback timings. |

## Slide fields

Every slide needs `type` and `title`. Use `\n` for an intentional line break. Every content slide needs a nonempty `sources` array with specific, human-readable locators. `cover`, `section` and `closing` may omit sources. The renderer cannot establish that a citation actually supports a claim. `notes` is a speaker script. `duration` reserves a positive integer number of seconds for the input, shared across any automatic continuation pages. `credit` overrides the footer and is included in the notes on title-style pages.

Each content slide supports an optional `summary` below the title and `caption` below the evidence. Both must fit in two lines. Keep full references in `sources`.

| Type | Required beyond common fields | Optional |
| --- | --- | --- |
| `cover` | — | `paper` for a paper talk or `subtitle` and `author` for a generic cover. Both allow `coverStyle`, `image` with `alt` and `placement`. |
| `section` | — | `subtitle` |
| `text` | `paragraphs`, 1–80 strings | First paragraph is emphasized. Dense prose can span pages. |
| `metric` | `value` and `label` strings | `body`, `image` with `alt` |
| `steps` | `steps`, 2–32 objects with `heading` and `body` | Continuous numbering across splits |
| `comparison` | `left` and `right`, each with `heading` and `body` | Two parallel questions, methods or conditions |
| `figure` | `image` and `alt` | `body` plus `side` set to `auto`, `left` or `right` |
| `pair` | `figures`, two objects with `image`, `label` and `alt` | Two uncropped, separately captioned images |
| `table` | `rows` with 2–14 columns and one header plus 1–200 body rows | `widths`, `align`, `highlightRow` |
| `chart` | `chart` object below | `insight` with `heading` and `body` for a short interpretation |
| `closing` | — | `subtitle`, `author`, `image` with `alt`, `placement` |

### Paper covers

A paper cover uses a short `title` (one or two lines) and a `paper` object. See the [example](story.md#paper-identity). Required `name` is one method, model or paper name (up to 90 characters). `institution` and `venue` are optional short labels (up to 36 characters each). Give the four-digit `year` separately. The renderer joins available labels on one line, skipping a name already used as the heading. Use concise verified names that fit the available width. A single optional `paper.keyLine` fits beneath this line, up to 28 non-space characters for Chinese or 80 for English. Put the byline, identifiers and experiment details in `notes` or `sources`. A scientific image is fitted in full.

Leave `coverStyle` unset or use `auto` to get a light paper cover. A short method name takes the theme accent. Body slides retain the chosen theme, even in a dark deck.

| First slide setting | Effect on a structured paper cover |
| --- | --- |
| `auto` | Fit a wide image under the centered title, or place a tall or square image on the right. Center the text if there is no image. |
| `center` | Center the title above any image. |
| `banner` | Align the title and credit line to the left above any image. |
| `columns` | Prefer a left title and right image. A narrow strip or crowded title triggers a stacked layout and `cover-layout-fallback`. |
| `classic` | Restore the 1.4.1 dark paper cover. |

Inspect `pages[0].layout` and `pages[0].cover` in the report to see the chosen arrangement, tone, alignment and line counts. In Studio, select the first slide and change **论文封面**. A deliberately full-bleed photograph requires both `imageUse: "decorative"` and `placement: "full"` on a structured paper cover.

### Image assets

Serve evidence as local PNG or JPEG files inside the plan directory or its subfolders. File paths use forward slashes. Give all images meaningful alternative descriptions. Use images up to 24 MiB each, 45 megapixels and 160 MiB combined. Normalize EXIF rotation before use. Scientific figures are fitted without cropping. For a photographic cover, `placement` can be `auto`, `split` or `full`. A full image uses a center crop, and low contrast triggers a split layout even with `full`.

## Chart and table examples

```json
{
  "type": "chart",
  "title": "照明范围扩大，持续照明区也在变亮",
  "summary": "2012 至 2016 年全球三项夜光指标的年均增幅",
  "chart": {
    "kind": "column",
    "labels": ["照明面积", "总辐亮度", "持续照明区辐亮度"],
    "series": [{"name": "年均增幅", "values": [0.022, 0.018, 0.022]}],
    "format": "0.0%",
    "highlight": 3
  },
  "insight": {"heading": "四年累计增长 9.1%", "body": "这项增幅指持续照明区的辐亮度。"},
  "sources": ["Kyba et al. (2017), pp. 1–3. doi.org/10.1126/sciadv.1701528"]
}
```

Choose `column` or `bar` for 2–60 categories, `line` for 2–160 ordered points. Supply 1–4 named series of equal length and finite raw numbers. `format` accepts `General`, `0`, `0.00`, `#,##0`, `0.0%` and similar formats with up to 8 decimal places. 2.2% is stored as `0.022`. Optional `highlight` selects one bar or column by 1-based index in a single-series chart. `showValues` can be an explicit boolean or omitted for automatic placement. `axisMin` and `axisMax` must contain the data and include zero for bars. Long labels may switch columns to bars. Split charts share one scale. A dense line chart can skip tick labels while keeping all data.

```json
{
  "type": "table",
  "title": "空白的证据栏仍能通过结构检查",
  "rows": [["笔记", "Evidence 标题", "校验结果"], ["A", "保留", "通过"], ["B", "删除", "报错"]],
  "widths": [1, 2, 2],
  "align": ["left", "left", "left"],
  "highlightRow": 1,
  "sources": ["scripts/reproduce.py, local tests A and B"]
}
```

Use optional relative column weights in `widths`. Each `align` is `left`, `center` or `right`. `highlightRow` starts at 1 after the header. The renderer sizes columns by measured content, keeps cells intact, repeats the header on continuation pages and right-aligns numeric columns. Use strings to preserve trailing zeros and units. Split an overly wide table into comparable column groups with the same identifier column. Blank cells should be explicit, for example `—` with an explanation.

## Markdown workflow

[The sample outline](outline.md) uses `#` for the cover and `##` for each following slide. Use blank lines or dash bullets for paragraphs. A block of numbered lines with a colon after each short heading becomes steps. A standard pipe table becomes a native table. A standalone `![description](images/figure.png)` followed by text becomes a figure. An empty final heading becomes a closing slide. Place `> 来源：...` or `> Source: ...` after the slide's visible content, then an optional `> 备注：...` or `> Notes: ...`. All text after the notes marker belongs to the notes.

A missing Markdown citation is labeled with the supplied outline filename and section. Replace it with a primary locator before presenting empirical claims. The parser treats other constructs as plain text. It does not run HTML, fetch external media, or interpret unstructured papers.

## Command line

```sh
node scripts/render.cjs --doctor
node scripts/render.cjs references/example.json --check --report preflight.json
node scripts/render.cjs references/outline.md meeting.pptx --theme folio --minutes 6 --slides 5 --project meeting.zip
node scripts/render.cjs presentation.json talk.pptx --density talk --max-slides 12 --preview proof --report results.json
python3 scripts/check_proof.py talk.pptx proof/proof.pdf --json
```

Command-line flags override the corresponding JSON options. `--font-file` may be repeated for local TTF, OTF or TTC files. Also specify `--font` or `--heading-font` using the font’s actual family name. Install matching fonts on the destination computer. `--strict` turns font fallback, missing glyphs and time budget warnings into errors. Choose new output paths. To reopen a project, load its ZIP in Studio, or extract it into a new folder and use `presentation.json` in the CLI. A report describes the measured layout, interval of table rows, split decisions, suggested times and warnings. The optional image gallery shows an independent rendering of the exported PowerPoint.

Studio can also save an unfinished outline. Its three guided starters are editable drafts. Replace every field marked `〔待填〕` or `〔待填·…〕` with a real value and add the missing sources before exporting, including when using the CLI.
