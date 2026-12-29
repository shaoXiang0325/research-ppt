'use strict';
// Public Node API. Loading the API itself never launches external tools or opens a document.
const { version } = require('./package.json');
const parseDocument = (...args) => require('./scripts/outline.cjs').parseDocument(...args);
const compile = (...args) => require('./scripts/layout.cjs').compile(...args);
const exportDeck = (...args) => require('./scripts/pptx.cjs').exportDeck(...args);
async function render(plan, { root = process.cwd(), fonts = [] } = {}) {
  const deck = compile(plan, root, { fonts });
  return { bytes: await exportDeck(deck), report: deck.report };
}
module.exports = { version, parseDocument, compile, exportDeck, render };
