#!/usr/bin/env node
/**
 * build-publish-manifest.mjs — Creates a minimal package.json inside dist/ for npm publish
 *
 * Usage:
 *   node scripts/build-publish-manifest.mjs <submodule-path>
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

const SUBMODULE_REL = process.argv[2];

if (!SUBMODULE_REL) {
  console.error('❌ Usage: node scripts/build-publish-manifest.mjs <submodule-path>');
  process.exit(1);
}

const pkgPath = path.join(SUBMODULE_REL, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

// Create minimal manifest in dist/
const distPkg = {
  name: pkg.name,
  version: pkg.version,
  description: pkg.description,
  license: pkg.license,
  type: pkg.type || 'module',
  main: pkg.main?.replace('./dist/', './') || './src/index.js',
  types: pkg.types?.replace('./dist/', './') || './src/index.d.ts',
  ...(pkg.exports && { exports: pkg.exports }),
};

const distPath = path.join(SUBMODULE_REL, 'dist');
fs.mkdirSync(distPath, { recursive: true });
fs.writeFileSync(
  path.join(distPath, 'package.json'),
  JSON.stringify(distPkg, null, 2) + '\n',
  'utf8'
);

console.log(`✅ Created dist/package.json for ${distPkg.name}@${distPkg.version}`);
console.log(`   main: ${distPkg.main}`);
console.log(`   types: ${distPkg.types}`);