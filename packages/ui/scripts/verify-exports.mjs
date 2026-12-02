import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = path.join(packageRoot, 'package.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
const errors = [];

if (manifest.type !== 'module') {
  errors.push('"type" doit valoir "module" (sortie ESM uniquement).');
}

if (manifest.sideEffects === false) {
  errors.push('"sideEffects" ne peut pas être false : les feuilles CSS doivent être marquées comme effet de bord.');
}

const sideEffects = Array.isArray(manifest.sideEffects) ? manifest.sideEffects : [];
if (!sideEffects.some((pattern) => pattern.includes('.css'))) {
  errors.push('"sideEffects" doit inclure un motif .css.');
}

// Échantillons pour résoudre les exports à joker.
const wildcardSamples = {
  'components/*': 'forms',
  'styles/*': 'globals.css',
};

function concreteTarget(target, subpath) {
  const sampleKey = Object.keys(wildcardSamples).find((key) => subpath.endsWith(key));
  const sample = sampleKey ? wildcardSamples[sampleKey] : null;
  return sample && target.includes('*') ? target.replace('*', sample) : target;
}

let checked = 0;
for (const [subpath, definition] of Object.entries(manifest.exports ?? {})) {
  if (typeof definition === 'string') {
    const candidate = concreteTarget(definition, subpath);
    const resolved = path.join(packageRoot, candidate);
    if (!existsSync(resolved)) errors.push(`${subpath} → ${candidate} introuvable (lancer "pnpm --filter @ijideals/ui build" ?)`);
    checked += 1;
    continue;
  }

  if (definition.require) {
    errors.push(`${subpath} déclare une condition "require" : le package doit rester ESM-only.`);
  }
  if (!definition.import) errors.push(`${subpath} ne déclare pas de condition "import".`);
  if (!definition.types && subpath !== './package.json') {
    errors.push(`${subpath} ne déclare pas de condition "types".`);
  }

  for (const condition of ['import', 'types']) {
    const target = definition[condition];
    if (!target) continue;

    const concrete = concreteTarget(target, subpath);
    const resolved = path.join(packageRoot, concrete);
    if (!existsSync(resolved)) {
      errors.push(`${subpath} (${condition}) → ${concrete} introuvable (lancer "pnpm --filter @ijideals/ui build" ?)`);
    }
    checked += 1;
  }
}

for (const entry of manifest.files ?? []) {
  if (!existsSync(path.join(packageRoot, entry))) {
    errors.push(`"files" référence ${entry} introuvable.`);
  }
}

if (errors.length > 0) {
  console.error(`[ui] Validation des exports échouée (${errors.length} erreur(s)) :`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(`[ui] Exports valides : ${checked} cible(s) résolue(s), ESM uniquement, CSS déclarés comme effets de bord.`);
