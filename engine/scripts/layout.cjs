'use strict';
const { compilePlan } = require('./core.cjs');
const { systemFonts, fileImages } = require('./platform.cjs');
function compile(plan, root = process.cwd(), opts = {}) {
  return compilePlan(plan, {
    fonts: systemFonts(opts.fonts || []),
    images: opts.images || fileImages(root),
    equations: opts.equations,
  });
}
module.exports = { compile };
