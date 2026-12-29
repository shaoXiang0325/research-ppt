# Planning a research presentation

## Start from what the audience needs to decide

Record each important claim alongside its exact location, its scope, any uncertainty, original value, any display conversion and the visual that will support it. Keep original files separate from presentation assets. When a Zotero item or project note is present, check what you can actually access and preserve its short key or project evidence ID. A title or abstract is insufficient for reconstructing experimental results or original images.

### Journal club

Start with the question the paper answers and the size of its main result. Explain how the authors chose the cohort, sites or dataset. Define the outcome before asking the audience to interpret a graph. Give the strongest counterexample or measurement limit its own page when it changes the conclusion. End with a question that could guide future work.

A useful eight-page sequence is cover, main result, measurement, comparison, original figure, alternative explanation, assessment and conclusion. Add a ninth discussion page when the source leaves a good open question. For example, a measurement across two years may mix changes in the area observed with changes at the same sites. Label those quantities separately even if their reported values coincide.

### Experiment update

State what decision the lab faces. Show how the baseline, data split, seeds, hardware and code revision compare. Place the main metric and its direction in the title or caption. Keep the actual unit on the slide. Show variation or confidence intervals as reported. Include an ablation, a failed condition or a failure example before recommending the next experiment. Preserve the original experiment path and run ID in the notes.

For six pages, try cover, baseline and question, protocol, primary comparison, unresolved issue and next decision. Use native tables for small exact comparisons. A line requires a meaningful order. Do not connect arbitrary model categories with a line. When a chart omits error bars available in the paper, use the source figure or a table with explicit intervals instead.

### Defense or conference

Explain the problem in language the audience shares. Separate prior work from the candidate's own contribution. Give each contribution a concrete mechanism, evidence and limitation. Use short section slides only at a genuine change of topic. End by answering the original question. Put anticipated technical questions in an appendix only when the slide budget allows it.

For a 12-page defense, a starting allocation is one cover, two pages on the problem and gap, three on contributions and method, three on key results, one on robustness, one on limits and one on the conclusion. Change the allocation when the evidence calls for it. Use the time budget to rehearse and revise. Suggestions in the layout report do not measure actual speaking speed.

## Prepare assets from local PDFs

Use the host's PDF tools. Alternatively, with PyMuPDF already installed, use the optional helper below. It creates a new folder and never fetches documents.

```sh
python3 "$ENGINE/scripts/source_pack.py" paper.pdf evidence --pages 1-3,6 --thumbnails --images
python3 "$ENGINE/scripts/source_pack.py" paper.pdf panels --pages 2 --figure 2:0.08,0.12,0.94,0.54
```

Coordinates are fractions from the top left in the order left, top, right, bottom. Page numbering starts at PDF page 1. The second command illustrates the syntax. Determine actual bounds visually for each source. An embedded bitmap often lacks the overlaid scale bar, axis or panel letter. Inspect each figure beside its original page and use the whole panel when annotations matter. Preserve image credits and license terms. If a scan has no text, use an available OCR tool and verify numbers against the page image.

## Acceptance review

- Could a listener summarize the main result in one sentence after looking at the titles?
- Do any two adjacent pages make the same point? Combine them or show a genuinely different piece of evidence.
- Are the denominators and years identical for compared rates? Is a percentage distinct from a percentage-point change?
- Can a reader find the original source or experimental run from each slide's notes?
- Does each chart start where the actual data warrants? Do all split parts retain a comparable scale?
- Can the audience read the figure and its legend from the back of the room? For small multi-panel figures, add a second view with the relevant panel and preserve its labels.
- If the evidence is tentative, does the slide communicate that uncertainty? If only the abstract is available, clearly mark the scope.

### Audit the draft before layout

In a second reading pass, hide the author's rationale and check each result against the original methods, table caption, row headers and footnotes. Keep a record of the slide number, claim, source page, potential mismatch and correction. Use the same evidence for all versions of a talk.

For each numeric claim, read the subject, metric, value, unit and condition together. Trace it to one row and column or one passage. Use nearby context only to guide reading. Do not turn a model identifier into measurement evidence. Check that an uncertain or conditional result stays conditional in the title. Before enriching a checked talk with figures or tables, preserve the audit and check any newly added claims against the full page. Direct image-rich plans require a separate reading pass.

1. Match the dataset split, evaluation server, comparison group, model size and single-model or ensemble setting. Name any difference that affects the conclusion. Avoid implying a controlled experiment across different test sets.
2. Match metric definitions, direction, units and aggregation. Distinguish an absolute difference from a relative change, average task score from accuracy, and maximum improvement from typical performance.
3. Check that any theorem states the object being optimized and its assumptions. Separate a proposed mechanism from a demonstrated causal effect. Mark the speaker's interpretation explicitly.
4. If the indexed passages omit a crucial qualifier, read the full page. Narrow the claim or complete it manually with exact page and table references. Do not invent a passage ID. Recheck the revised draft and keep the original draft for comparison.
