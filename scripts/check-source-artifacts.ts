/**
 * pnpm check:artifacts — refuse les sorties de compilation écrites dans `src/`.
 *
 * Un `tsc` lancé avec le mauvais `outDir` (ou sans `-p`) dépose `src/index.js`
 * à côté de `src/index.ts`. Ces fichiers sont gitignorés mais prioritaires à
 * la résolution : Node/Vitest chargent le `.js` existant plutôt que le `.ts`,
 * donc tests et runtime exécutent du code périmé sans le signaler.
 *
 * Règle : un `.js` ou `.d.ts` ne doit jamais cohabiter avec un `.ts`/`.tsx`
 * du même nom. Sortie 1 si c'est le cas.
 */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

const SCOPES = ["src", "packages", "apps", "bootstrap", "plugins"];
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".mosaix",
  "dist",
  "build",
  "coverage",
]);
/** `index.js` et `index.d.ts` sont des sorties ; `index.d.ts.map` n'a pas d'effet runtime. */
const ARTIFACT_NAME = /^(.+)\.(js|d\.ts)$/;

function walk(dir: string, out: string[] = []): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name), out);
    } else if (entry.isFile()) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

const findings: string[] = [];
for (const scope of SCOPES) {
  if (!existsSync(scope)) continue;
  for (const file of walk(scope)) {
    const base = path.basename(file);
    const match = ARTIFACT_NAME.exec(base);
    if (!match) continue;
    const stem = match[1];
    const dir = path.dirname(file);
    const hasSource =
      existsSync(path.join(dir, `${stem}.ts`)) ||
      existsSync(path.join(dir, `${stem}.tsx`));
    if (!hasSource) continue;
    findings.push(path.relative(process.cwd(), file).replaceAll("\\", "/"));
  }
}

if (findings.length === 0) {
  console.log("[check:artifacts] OK — aucune sortie de compilation dans les sources");
} else {
  console.error(
    `[check:artifacts] FAIL — ${findings.length} sortie(s) de compilation dans les sources :`,
  );
  for (const finding of findings.sort()) {
    console.error(`[check:artifacts]   ${finding}`);
  }
  console.error(
    "[check:artifacts] Supprimer ces fichiers (gitignorés, régénérés par `pnpm build` dans .mosaix/build).",
  );
  process.exit(1);
}
