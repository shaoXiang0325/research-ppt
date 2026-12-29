'use strict';
// Shared only by the builder and DOM tests. Never copied into the browser bundle.
const { createRequire } = require('node:module');
const path = require('node:path');
const { version } = require('../package.json');
const root = path.resolve(process.env.RESEARCH_PPT_ENGINE || path.join(__dirname, '../../engine'));
const manifest = path.join(root, 'package.json');
if (!require('node:fs').existsSync(manifest))
  throw Error(
    `Set RESEARCH_PPT_ENGINE to a Research PPT ${version} engine directory. Missing ${manifest}`
  );
const pkg = require(manifest);
if (pkg.name !== 'claude-scholar-research-ppt' || pkg.version !== version)
  throw Error(
    `Studio ${version} requires the matching engine. Found ${pkg.name} ${pkg.version} in ${root}`
  );
module.exports = createRequire(manifest);
