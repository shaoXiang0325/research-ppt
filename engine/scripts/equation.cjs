"use strict";
const { frame, putImage, box, pushText } = require("./frame.cjs");
const { estimate } = require("./typography.cjs");

// The number column sets both the formula scale and its line breaks. Use the
// original reference face's decimal advances (1/1000 em, PingFang SC Regular)
// in both renderers. Canvas may otherwise widen the same number via fallback.
const digitWidths = [600, 401, 600, 600, 600, 600, 600, 547, 600, 600];
const numberSize = 26;
function numberColumn(number) {
  if (!number) return 0;
  const estimated = estimate("(" + number + ")");
  const advance = /^\d+$/.test(number)
    ? (666 + [...number].reduce((sum, ch) => sum + digitWidths[ch], 0)) / 1000
    : estimated;
  // One em of separation. Keep enough space for a substituted font on
  // long labels even when the reference face has many narrow digits.
  return Math.ceil(numberSize * Math.max(advance + 1, estimated * 1.1));
}

// A line may break at a top-level equality. Never split a group, exponent or matrix.
function breakAfterEqual(expr) {
  if (/\\(?:begin|left|right)|\\\\/.test(expr)) return [];
  let d = 0,
    parts = [],
    last = 0;
  for (let i = 0; i < expr.length; i++) {
    if (expr[i] === "\\") {
      i++;
      continue;
    }
    if ("{[(".includes(expr[i])) d++;
    if ("}])".includes(expr[i])) d--;
    if (expr[i] === "=" && d === 0 && i > 0) {
      parts.push(expr.slice(last, i));
      last = i;
    }
  }
  if (!parts.length || parts.length > 6) return [];
  parts.push(expr.slice(last));
  return parts;
}
const encoded = (svg) =>
  "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
function equationPage(ctx, s) {
  const { theme: T, type, bodyMin, images } = ctx;
  const first = frame(ctx, s, "equation"),
    { area } = first;
  const margin = 42;
  const picture = s.image && images(s.image);
  const ref = s.sourceCrop && images(s.sourceCrop);
  const num = s.eqNumber && "(" + s.eqNumber + ")";
  const numW = numberColumn(s.eqNumber);
  let lines = [],
    info = "",
    clip = !s.verified;
  const color = T.accent;
  // Results are strings and dimensions only. No parser or macro state crosses expressions.
  const compile = (latex) => {
    const key = color + "/" + latex;
    const cache = ctx.equations;
    if (cache?.has(key)) return cache.get(key);
    const value = require("./math.cjs").compileMath(latex, { color });
    if (cache && cache.size < 32 && value.svg.length + (value.omml?.length || 0) < 131072)
      cache.set(key, value);
    return value;
  };
  if (!clip) {
    try {
      const base = compile(s.latex);
      lines = [{ ...base, latex: s.latex }];
      if (
        (!ctx.plan.optimize || s.locked) &&
        base.width * bodyMin > area.w - numW - 10
      ) {
        const parts = breakAfterEqual(s.latex);
        if (parts.length)
          lines = parts.map((latex) => ({ ...compile(latex), latex }));
      }
      if (!lines.every((m) => m.omml) && s.mathMode === "native")
        throw Error("This formula needs a compatible image.");
    } catch (e) {
      if (!ref || s.mathMode === "native") {
        if (e.code === "MODULE_NOT_FOUND")
          throw Error("Equation support needs MathJax. Install the full Research PPT package or use npm ci --include=optional --ignore-scripts in a source checkout.");
        throw e;
      }
      clip = true;
      info = e.message;
    }
  }
  if (clip && !ref)
    throw Error(
      "Supply the formula crop to preserve an unverified expression.",
    );
  function layoutsFor(lines, includeBody) {
    const layouts = [];
    const widths = picture ? [0.53, 0.48, 0.43, 0.38, 0.32] : [0];
    for (const fraction of widths) {
      const pw = area.w * fraction,
        ox = area.x + (fraction ? pw + margin : 0);
      const width = area.x + area.w - ox,
        fW = width - numW - 12;
      if (fW < 50) continue;
      const body =
        includeBody && s.body
          ? type.fit(
              s.body,
              width,
              area.h * 0.65,
              Math.max(34, bodyMin),
              bodyMin,
              {
                balance: true,
                science: ctx.plan.optimize && !s.locked,
              },
            )
          : null;
      if (includeBody && s.body && !body) continue;
      const gap = body ? 36 : 0,
        space = area.h - gap - (body?.h || 0);
      if (space < 60) continue;
      const maxW = clip ? ref.width : Math.max(...lines.map((m) => m.width));
      const sumH = clip
        ? ref.height
        : lines.reduce((a, m) => a + Math.max(1.32, m.height), 0);
      const size = clip
        ? Math.min(fW / maxW, space / sumH)
        : Math.floor(
            Math.min(
              picture ? 46 : 54,
              fW / (maxW * 1.12),
              (space - 14 * (lines.length - 1)) / (sumH * 1.14),
            ),
          );
      if (!clip && size < bodyMin) continue;
      const formulaH = clip
        ? sumH * size
        : sumH * size * 1.14 + 14 * (lines.length - 1);
      const weight =
        (picture
          ? Math.min(pw, (area.h * picture.width) / picture.height) / 12
          : 0) +
        (clip ? Math.min(50, formulaH / 2) : size) +
        (body?.size || 0);
      layouts.push({ pw, ox, width, fW, body, gap, size, formulaH, weight });
    }
    return layouts.sort((a, b) => b.weight - a.weight);
  }
  const original = layoutsFor(lines, true);
  let groups = [lines],
    reflowed = false;
  if (!original.length && !clip && ctx.plan.optimize && !s.locked) {
    const { wrapRows, paginateMath } = require("./formula-flow.cjs");
    const { normalizeMathSource } = require("./math.cjs");
    const room = area.w - (picture ? area.w * 0.32 + margin : 0) - numW - 12;
    const parts = wrapRows(
      normalizeMathSource(s.latex).trim(),
      room / (1.12 * bodyMin),
      compile,
    );
    if (
      parts?.length > 1 &&
      (s.mathMode !== "native" || parts.every((m) => m.omml))
    ) {
      const split = paginateMath(
        parts,
        (seq, first) => layoutsFor(seq, first)[0],
      );
      if (split) {
        groups = split;
        reflowed = true;
      }
    }
  }
  if (!original.length && !reflowed)
    throw Error(
      ctx.zh
        ? "公式超出可用区域。请在独立等式或加减项之间手动分段，并检查是否有过宽的矩阵或不可拆分的括号组。"
        : "Formula exceeds the available area. Separate complete steps or shorten oversized groups and matrices.",
    );
  return groups.map((lines, idx) => {
    const page = idx ? frame(ctx, s, "equation").page : first.page;
    const layouts = reflowed ? layoutsFor(lines, idx === 0) : original;
    const { pw, ox, width, fW, body, gap, size, formulaH } = layouts[0];
    if (picture) {
      putImage(page, picture, s.alt, box(area.x, area.y, pw, area.h));
      page.layout = "equation-figure";
    }
    const top = area.y + (area.h - formulaH - gap - (body?.h || 0)) / 2;
    let y = top;
    if (clip) {
      putImage(
        page,
        ref,
        "Original equation " + (s.eqNumber || ""),
        box(ox, top, fW, formulaH),
        "contain",
        "formula-source",
      );
      page.warnings.push(
        s.verified ? "math-unsupported-original" : "math-review-original",
      );
    } else {
      const widest = Math.max(...lines.map((m) => m.width)) * size;
      for (const m of lines) {
        const h = m.height * size,
          w = m.width * size,
          lineH = Math.max(1.32, m.height) * size * 1.14;
        const native = s.mathMode !== "image" && !!m.omml;
        const x = reflowed
          ? ox +
            (width - numW - widest) / 2 +
            (m.kind === "operator" ? Math.min((widest - w) / 2, 4 * size) : 0)
          : ox + (width - numW - w) / 2;
        page.items.push({
          type: "image",
          role: "formula",
          ...box(x, y + (lineH - h) / 2, w, h),
          pixelWidth: w * 3,
          pixelHeight: h * 3,
          data: encoded(m.svg),
          fit: "contain",
          alt: m.latex,
          math: { ...m, native, points: size * 0.75, color },
        });
        y += lineH + 14;
      }
      if (lines.some((m) => !m.omml) && s.mathMode !== "image")
        page.warnings.push("math-svg-only");
    }
    if (num) {
      const style = type.fit(num, numW, 50, numberSize, 24, { maxLines: 1 });
      if (!style) throw Error("Equation number does not fit. Shorten the label.");
      pushText(
        page,
        "caption",
        ox + width - numW,
        top + (formulaH - style.h) / 2,
        numW,
        style,
        T.muted,
        "right",
      );
    }
    if (body)
      pushText(page, "body", ox, top + formulaH + gap, width, body, T.text);
    page.imageLayout = picture
      ? {
          evaluated: layouts.length,
          screen: ctx.plan.screen,
          reason: "equation-column",
          originalScale: +(
            (Math.min(area.w / picture.width, area.h / picture.height) *
              ctx.plan.screen) /
            720
          ).toFixed(3),
          scale: +(
            (Math.min(pw / picture.width, area.h / picture.height) *
              ctx.plan.screen) /
            720
          ).toFixed(3),
        }
      : undefined;
    const mode = clip
      ? "original"
      : lines.every((m) => m.omml) && s.mathMode !== "image"
        ? "native"
        : "image";
    page.formula = {
      mode,
      verified: s.verified,
      latex: s.latex,
      number: s.eqNumber,
      sourcePage: s.sourcePage,
      sourceBox: s.sourceBox,
      reason: info,
      lines: lines.length,
      points: clip ? undefined : size * 0.75,
    };
    if (reflowed) {
      const split = groups.length > 1;
      page.formula.flow = {
        part: idx + 1,
        parts: groups.length,
        rows: lines.map((m) => m.row),
        fragments: lines.map((m) => m.latex),
        breaks: lines.map((m) => m.kind),
      };
      page.warnings.push(split ? "math-auto-split" : "math-auto-wrap");
    }
    if (!clip)
      page.notes = [
        page.notes,
        (ctx.zh ? "公式源码" : "LaTeX") + "\n" + s.latex,
      ]
        .filter(Boolean)
        .join("\n\n");
    return page;
  });
}
module.exports = { equationPage, breakAfterEqual };
