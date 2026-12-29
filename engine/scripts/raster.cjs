"use strict";
// Only rasterize the local, trusted output of the formula renderer.
// No SVG input or remote URLs are accepted as project assets.
async function mathPNG(item) {
  const w = Math.ceil(item.w * 3),
    h = Math.ceil(item.h * 3);
  if (!(w > 0 && h > 0 && w * h < 9e6)) throw Error("Invalid equation extent");
  const svg = item.math.svg.replace(/<svg\b[^>]*>/, (open) =>
    open
      .replace(/\s(?:width|height)="[^"]*"/g, "")
      .replace("<svg", '<svg width="' + w + '" height="' + h + '"'),
  );
  let canvas, img;
  if (typeof window === "undefined") {
    let binding;
    try {
      binding = module.require("@napi-rs/canvas");
    } catch (e) {
      throw Error("Equation PNG needs @napi-rs/canvas. Run npm ci --include=optional --ignore-scripts in the engine. " + e.message);
    }
    canvas = binding.createCanvas(w, h);
    img = await binding.loadImage(Buffer.from(svg));
  } else {
    canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    img = new Image();
    img.src =
      "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));
    await img.decode();
  }
  const c = canvas.getContext("2d");
  c.drawImage(img, 0, 0, w, h);
  if (!c.getImageData(0, 0, w, h).data.some((v, i) => i % 4 === 3 && v > 10))
    throw Error("Equation fallback would be empty. Check its LaTeX source.");
  return canvas.toDataURL("image/png");
}
module.exports = { mathPNG };
