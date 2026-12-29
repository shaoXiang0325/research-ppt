'use strict';
// Capture only the builder's inert blocks, before any project can be opened.
// Keep the engine's synchronous require contract inside the editor's closure.
const blocks = new Map();
for (const block of document.querySelectorAll('script[type="application/x-studio"]')) {
  block.remove();
  for (const id of block.dataset.modules.split(' ')) blocks.set(id, block);
}
function require(id) {
  const block = blocks.get(id);
  if (!block) throw Error('Unknown Studio module: ' + id);
  if (!block.exports) {
    const script = document.createElement('script');
    script.textContent = block.textContent;
    document.head.appendChild(script);
    script.remove();
    if (!script.exports || !Object.hasOwn(script.exports, id))
      throw Error('Could not load Studio module: ' + id);
    block.exports = script.exports;
    block.textContent = '';
  }
  return block.exports[id];
}
