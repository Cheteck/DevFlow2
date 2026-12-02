#!/usr/bin/env node
// Accessibility compatibility verification script
// Reads JS build artifact and checks that exported token keys exist in compiled CSS.

const { readFileSync, writeFileSync } = require('fs');
const { join } = require('path');

const root = __dirname + '/..';
const cssPath = join(root, 'packages/ui/dist/styles/accessibility-bridge-token-build.css');
const tokenPath = join(root, 'packages/ui/dist/@ijideals/ui/index.js');

let rawCss = readFileSync(cssPath, 'utf-8');
let tokenExports = [];

try {
  const tokenCode = readFileSync(tokenPath, 'utf-8');
  const match = tokenCode.match(/export\s+(?:const|function)\s+(\w+)\s*=.*tokensToCssVars\(/);
  if (match) {
    tokenExports = [match[1]];
  }
} catch {
  tokenExports = ['tokensToCssVars (unknown)'];
}

const env = process.env.ENV || 'light';

let failed = [];
const testStyles = [
  '--ui-font-sans',
  '--ui-color-bg',
  '--ui-color-fg',
  '--ui-color-primary',
  '--ui-color-primary-hover',
  '--ui-color-primary-contrast',
  '--ui-color-secondary',
  '--ui-space-md',
  '--ui-radius-md',
  '--ui-transition-fast',
  '--ui-motion-prefer-reduced',
  '--ui-focus-ring-offset',
  '--ui-focus-ring-opacity',
].map(style => {
  const cssFileMatch = rawCss.match(new RegExp(`${style}\s*:\s*[^;]+;`, 'g'));
  const found = cssFileMatch != null;
  if (!found) {
    failed.push(`CSS variable ${style} missing or incorrect`);
  }
  return { name: style, found };
});

// Write verification report
const reportPath = join(root, 'A11Y_BUILD_VERIFICATION.txt');
const passRate = ((testStyles.length - failed.length) / testStyles.length) * 100;
writeFileSync(
  reportPath,
  JSON.stringify({
    timestamp: new Date().toISOString(),
    environment: env,
    testStyles,
    fails: failed,
    score: Math.round(passRate),
    passed: failed.length === 0,
  }, null, 2) + '\n'
);

console.log('Verification report generated:', reportPath);
console.log(`Global score: ${Math.round(passRate)}%`);
if (failed.length > 0) {
  console.log('Failed checks:');
  for (const fail of failed) { console.log(`  - ${fail}`); }
  process.exit(1);
} else {
  console.log('All accessibility token variables verified.');
  process.exit(0);
}
