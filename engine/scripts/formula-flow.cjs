"use strict";
// Analyze only expressions already accepted by the restricted MathJax parser.
// Only a top-level aligned/gathered environment may be unpacked. Interior
// matrices, cases, exponents, radicals and arbitrary command arguments stay intact.
const relation =
  /^(?:=|\\(?:simeq|approx|equiv|leq?|geq?|neq?|propto|implies|iff)(?![a-zA-Z]))$/;
const boundary = /^(?:[+−-]|\\(?:pm|mp))$/;
const opens = new Map([
  ["(", ")"],
  ["[", "]"],
  ["\\{", "\\}"],
  ["\\langle", "\\rangle"],
  ["\\lbrace", "\\rbrace"],
  ["\\lvert", "\\rvert"],
  ["\\lVert", "\\rVert"],
  ["\\lbrack", "\\rbrack"],
  ["\\lceil", "\\rceil"],
  ["\\lfloor", "\\rfloor"],
]);
const closes = new Set(opens.values());
const next = /\\(?:begin|end)\{[a-zA-Z]+\}|\\[a-zA-Z]+|\\[\s\S]|[\s\S]/gu;
function topLevel(text) {
  const positions = [];
  let braces = 0,
    env = 0,
    scaled = 0;
  const fences = [];
  const iter = text.matchAll(next);
  for (const token of iter) {
    const [t] = token;
    if (t === "{") {
      braces++;
      continue;
    }
    if (t === "}") {
      braces--;
      continue;
    }
    if (braces) continue;
    if (t.startsWith("\\begin{")) {
      env++;
      continue;
    }
    if (t.startsWith("\\end{")) {
      env--;
      continue;
    }
    if (env) continue;
    // A declaration could silently revert to display style on a later row.
    if (/^\\(?:text|script|scriptscript)style$/.test(t)) return null;
    if (t === "\\left" || t === "\\right") {
      scaled += t === "\\left" ? 1 : -1;
      if (scaled < 0) return null;
      let delimiter;
      do {
        delimiter = iter.next().value?.[0];
      } while (delimiter && /^\s$/.test(delimiter));
      if (!delimiter) return null;
      continue;
    }
    if (scaled) continue;
    if (opens.has(t)) {
      fences.push(opens.get(t));
      continue;
    }
    if (closes.has(t)) {
      if (fences.pop() !== t) return null;
      continue;
    }
    if (["|", "\\|", "\\vert", "\\Vert"].includes(t)) {
      if (fences.at(-1) === t) fences.pop();
      else if (!fences.length) fences.push(t);
      continue;
    }
    if (fences.length) continue;
    if (t === "\\\\" || t === "&" || boundary.test(t) || relation.test(t))
      positions.push({ start: token.index, t });
  }
  return braces || env || scaled || fences.length ? null : positions;
}

function sourceRows(tex) {
  const outer = tex.match(
    /^\\begin\{(aligned|gathered)\}([\s\S]*)\\end\{\1\}$/,
  );
  if (!outer) return [tex];
  const body = outer[2],
    marks = topLevel(body);
  if (!marks) return null;
  const texts = [];
  let start = 0,
    align = -1;
  for (const m of marks.concat({ start: body.length, t: "end" })) {
    if (m.t === "&") {
      // Reject independent columns. Elide a single alignment tab only if
      // doing so cannot fuse command names or collapse separate expressions.
      if (align >= 0 || outer[1] !== "aligned") return null;
      align = m.start;
    }
    if (m.t !== "\\\\" && m.t !== "end") continue;
    const before = body.slice(start, align >= 0 ? align : m.start);
    const after = align >= 0 ? body.slice(align + 1, m.start) : "";
    if (
      align >= 0 &&
      before.trim() &&
      !/^\s*(?:[=+−-]|\\(?:simeq|approx|equiv|leq?|geq?|neq?|propto|implies|iff|pm|mp)\b)/.test(
        after,
      )
    )
      return null;
    const row = (before + after).trim();
    if (!row) return null;
    texts.push(row);
    start = m.start + 2;
    align = -1;
  }
  return texts;
}

function opportunities(tex) {
  const marks = topLevel(tex);
  if (!marks) return [];
  return marks.filter(({ start, t }) => {
    if (t === "&" || t === "\\\\") return false;
    const left = tex.slice(0, start).trimEnd();
    const tail = tex.slice(start + t.length).trimStart();
    if (!left || !tail || /[=+\-−*/^_,;:<>!]$/.test(left)) return false;
    // Preserve the sign on scientific notation, e.g. 1.0e-7.
    if (/[\d.]([eE])$/.test(left) && /^[+\-−]$/.test(t) && /^\d/.test(tail))
      return false;
    // Unbraced scripts, unary signs and multi-character operators stay whole.
    if (
      /^[=+\-−<>]/.test(tail) ||
      /\\(?:pm|mp|times|cdot|div|ne|sim|approx|leq?|geq?|not|to)$/.test(left)
    )
      return false;
    return true;
  });
}

// Measure actual glyphs instead of counting characters. A bounded binary
// search avoids a quadratic number of MathJax compilations on long series.
function wrapRows(tex, maxWidth, compile) {
  const rows = sourceRows(tex);
  if (!rows) return null;
  const fragments = [],
    cache = new Map();
  function measure(latex) {
    if (cache.has(latex)) return cache.get(latex);
    if (cache.size >= 128) return null;
    let item;
    try {
      item = { ...compile(latex), latex };
    } catch {
      item = null;
    }
    cache.set(latex, item);
    return item;
  }
  for (let r = 0; r < rows.length; r++) {
    const first = fragments.length;
    let expr = rows[r],
      kind = r ? "row" : "start";
    while (expr) {
      if (fragments.length >= 32) return null;
      const whole = measure(expr);
      if (!whole) return null;
      if (whole.width <= maxWidth) {
        fragments.push({ ...whole, row: r + 1, kind });
        break;
      }
      const candidates = opportunities(expr);
      let lo = 0,
        hi = candidates.length - 1,
        best = null;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const { start } = candidates[mid];
        const prefix = measure(expr.slice(0, start));
        if (prefix && prefix.width <= maxWidth) {
          best = prefix;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      if (!best) return null;
      fragments.push({ ...best, row: r + 1, kind });
      expr = expr.slice(best.latex.length);
      kind = "operator";
    }
    if (fragments.length > first + 1) {
      // Reject a split if MathJax changed any native operand, script, style
      // or glyph. Ignore only the independent outer Office equation wrappers.
      const body = (m) =>
        m.omml.replace(/^<m:oMath [^>]*>/, "").replace(/<\/m:oMath>$/, "");
      const original = measure(rows[r]);
      if (!original?.omml || fragments.slice(first).some((m) => !m.omml))
        return null;
      if (fragments.slice(first).map(body).join("") !== body(original))
        return null;
    }
  }
  return fragments;
}

// Minimize page count, prefer breaks between source rows, then balance
// the remaining space. Each page fits at or above the plan's minimum type.
function paginateMath(lines, measure) {
  const n = lines.length,
    cost = Array(n + 1).fill(Infinity),
    end = Array(n).fill(-1);
  cost[n] = 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j <= n; j++) {
      const layout = measure(lines.slice(i, j), i === 0);
      if (!layout) break;
      const penalty =
        (j < n && lines[j].kind === "operator" ? 4 : 0) +
        1 / layout.size +
        (j - i) ** 2 / 100;
      const candidate = cost[j] + 1000 + penalty;
      if (candidate < cost[i]) {
        cost[i] = candidate;
        end[i] = j;
      }
    }
  }
  if (!Number.isFinite(cost[0])) return null;
  const chunks = [];
  for (let i = 0; i < n; i = end[i]) chunks.push(lines.slice(i, end[i]));
  return chunks;
}
module.exports = { wrapRows, paginateMath, sourceRows, opportunities };
