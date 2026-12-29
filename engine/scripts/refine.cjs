"use strict";
// Read the rendered file, not the predicted boxes alone. A failed or partial
// conversion always leaves the best unchanged source available for export.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { runPython, failure } = require("./local-tools.cjs");
const { compile } = require("./layout.cjs");
const { makePreview } = require("./preview.cjs");
const { exportDeck } = require("./pptx.cjs");
function audit(pptx, pdf, diagnostic = {}) {
  try {
    const r = runPython("proof", [pptx, pdf, "--json"], {
      maxBuffer: 3000000, timeout: 70000,
    });
    // A completed review with issues intentionally exits with status 1.
    if (!r.error && [0, 1].includes(r.status)) {
      const q = JSON.parse(r.stdout);
      if (Array.isArray(q.issues)) return q;
    }
    diagnostic.reason = failure(r);
  } catch (error) {
    diagnostic.reason = error.message;
  }
  return null;
}
function improve(plan, deck, issues, mode) {
  const next = structuredClone(plan);
  let changed = false;
  for (const { page } of issues) {
    const p = deck.pages[page - 1];
    if (!p?.visual) continue;
    const a = next.slides[p.sourceIndex];
    if (
      a.locked ||
      a.variant ||
      mode === p.visual.selected ||
      !p.visual.candidates.some((c) => c.id === mode && c.score != null)
    )
      continue;
    a.variant = mode;
    changed = true;
  }
  return changed ? next : null;
}
async function refine(plan, deck, root, fonts, dest) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "research-review-"));
  const history = [];
  let best;
  try {
    for (const mode of ["initial", "airy", "compact"]) {
      if (best && (!best.audit || !best.audit.issues.length)) break;
      const candidate =
        mode === "initial"
          ? plan
          : improve(plan, deck, best.audit.issues, mode);
      if (!candidate) continue;
      try {
        const d =
          candidate === plan ? deck : compile(candidate, root, { fonts });
        if (
          d.pages.length !== deck.pages.length ||
          d.pages.some((p, i) => p.sourceIndex !== deck.pages[i].sourceIndex)
        )
          continue;
        const bytes = await exportDeck(d);
        const file = path.join(dir, mode + ".pptx"),
          folder = path.join(dir, mode);
        fs.writeFileSync(file, bytes);
        const preview = makePreview(file, folder, d);
        const diagnostic = {};
        const check = audit(file, path.join(folder, preview.pdf), diagnostic);
        history.push({ mode, issues: check?.issues.length ?? null, ...diagnostic });
        const remaining = check?.issues || [];
        // A better count is insufficient if an unrelated region broke.
        const key = (i) => String(i.page) + "/" + String(i.object);
        if (
          !best ||
          (check &&
            remaining.length < best.audit.issues.length &&
            remaining.every((i) =>
              best.audit.issues.some((t) => key(t) === key(i)),
            ))
        )
          best = {
            plan: candidate,
            deck: d,
            bytes,
            folder,
            preview,
            audit: check,
            mode,
          };
      } catch (e) {
        if (!best) throw e;
        history.push({ mode, reason: e.message.slice(0, 240) });
      }
    }
    fs.mkdirSync(path.dirname(path.resolve(dest)), { recursive: true });
    fs.mkdirSync(dest);
    for (const name of fs.readdirSync(best.folder))
      fs.copyFileSync(
        path.join(best.folder, name),
        path.join(dest, name),
        fs.constants.COPYFILE_EXCL,
      );
    best.deck.report.preview = best.preview;
    best.deck.report.review = {
      history,
      selected: best.mode,
      verified: !!best.audit && best.audit.issues.length === 0,
      ...best.audit,
      scope: "rendered text regions; math and images require separate checks",
    };
    return best;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
module.exports = { refine, improve, audit };
