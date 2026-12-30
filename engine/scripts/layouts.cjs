'use strict';
// Explicit imports keep the browser bundle static. Only validated slide types reach this registry.
const title = () => require('./composition.cjs').titlePage;
const layouts = {
  cover: title, closing: title, section: title,
  text: () => require('./composition.cjs').textPages,
  metric: () => require('./composition.cjs').metricPage,
  comparison: () => require('./composition.cjs').comparisonPage,
  diagram: () => require('./diagram.cjs').diagramPage,
  steps: () => require('./composition.cjs').stepsPages,
  figure: () => require('./figures.cjs').figurePage,
  pair: () => require('./figures.cjs').pairPage,
  chart: () => require('./data.cjs').chartPagePlans,
  table: () => require('./data.cjs').tablePagePlans,
  equation: () => require('./equation.cjs').equationPage,
};
function layoutFor(type) {
  if (!Object.hasOwn(layouts, type)) throw Error('Unsupported slide type: ' + type);
  return layouts[type]();
}
module.exports = { layoutFor };
