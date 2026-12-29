'use strict';
// The Studio contract stays independent of Node fonts, files, PDF workers and the CLI.
const { exportDeck, cellStyle, chartColors } = require('./scripts/pptx.cjs');
const { parseOutline, parseDocument } = require('./scripts/outline.cjs');
module.exports = {
  version: require('./package.json').version,
  compilePlan: require('./scripts/core.cjs').compilePlan,
  validate: require('./scripts/schema.cjs').validate,
  themes: require('./scripts/style.cjs').themes,
  formatNumber: require('./scripts/data.cjs').formatNumber,
  estimate: require('./scripts/typography.cjs').estimate,
  projectArchive: require('./scripts/project.cjs').projectArchive,
  exportDeck,
  cellStyle,
  chartColors,
  parseOutline,
  parseDocument,
};
