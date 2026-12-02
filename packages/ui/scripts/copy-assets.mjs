import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(packageRoot, 'src', 'styles');
const target = path.join(packageRoot, 'dist', 'styles');

if (!existsSync(source)) {
  console.error('[ui] src/styles introuvable — rien à copier.');
  process.exit(1);
}

mkdirSync(target, { recursive: true });
const copied = readdirSync(source).filter((file) => file.endsWith('.css'));
for (const file of copied) {
  copyFileSync(path.join(source, file), path.join(target, file));
}

if (copied.length === 0) {
  console.error('[ui] aucun fichier .css dans src/styles — exports ./styles/* cassés.');
  process.exit(1);
}

console.log(`[ui] ${copied.length} feuille(s) de style copiée(s) vers dist/styles/: ${copied.join(', ')}`);
