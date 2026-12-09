/**
 * pnpm check:coherence — structural coherence of top-level library packages
 * (Lot 4A, fondations MosaiX).
 *
 * Scope: immediate `packages/*` directories that carry a package.json and a
 * src/ tree (adapters/ports nested packages are a documented extension).
 * Textual scan of TypeScript files under src/ at any depth (tests, .d.ts
 * and comment lines excluded):
 * static import/export-from specifiers `@scope/name[/subpath]`; the package
 * name is the first two segments, so subpath and tsconfig alias imports are
 * attributed to their owning package before any "undeclared" conclusion.
 *
 * Errors (exit 1):
 *  E1 - src/ present but no src/index.ts entry point. (No src/ at all is
 *       warning W0, a documented layout exception for scaffolder packages.)
 *  E2 - `@mosaix/*` import in src/ not declared in dependencies
 *       (devDependencies do not count for published runtime code).
 *  E3 - exports["."].import points at a missing ./src/* file
 *       (./dist/* targets are accepted when a build script exists).
 * Warnings (exit 0, reported only):
 *  W1 - no responsibilities.md at package root.
 *  W2 - workspace dependency declared but never imported in src/.
 *  W3 - test script/files mismatch (script without files, or files without script).
 *
 * Usage: tsx scripts/check-package-coherence.ts [--json]
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const AS_JSON = process.argv.includes("--json");

interface PkgInfo {
  dir: string;
  rel: string;
  name: string;
  deps: Set<string>;
  devDeps: Set<string>;
  hasTestScript: boolean;
  exportsImport: string | undefined;
  hasBuildScript: boolean;
}

interface Finding {
  pkg: string;
  kind: string;
  detail: string;
}

const errors: Finding[] = [];
const warnings: Finding[] = [];

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
}

function walkSrc(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkSrc(full));
    else if (
      entry.isFile() &&
      entry.name.endsWith(".ts") &&
      !entry.name.endsWith(".d.ts") &&
      !entry.name.endsWith(".test.ts") &&
      !entry.name.endsWith(".spec.ts")
    ) {
      out.push(full);
    }
  }
  return out;
}

function join(...parts: string[]): string {
  return path.join(...parts);
}

const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](@[a-z0-9._-]+\/[a-z0-9._-]+(?:\/[^"']*)?)["']/gi;

function scanImports(files: string[]): Set<string> {
  const used = new Set<string>();
  for (const file of files) {
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
      for (const m of line.matchAll(IMPORT_RE)) {
        const spec = m[1];
        const pkgName = spec.split("/").slice(0, 2).join("/");
        used.add(pkgName);
      }
    }
  }
  return used;
}

function exportsImportTarget(pkgJson: Record<string, unknown>): string | undefined {
  const exportsField = pkgJson["exports"] as Record<string, unknown> | undefined;
  const dot = exportsField?.["."] as Record<string, unknown> | string | undefined;
  if (typeof dot === "string") return dot;
  const imp = dot?.["import"];
  return typeof imp === "string" ? imp : undefined;
}

const packagesDir = join(ROOT, "packages");
const pkgDirs = readdirSync(packagesDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => join(packagesDir, d.name))
  .filter((dir) => existsSync(join(dir, "package.json")))
  .sort();

for (const dir of pkgDirs) {
  const rel = path.relative(ROOT, dir);
  const pkgJson = readJson(join(dir, "package.json"));
  const name = String(pkgJson["name"] ?? rel);
  const deps = new Set(Object.keys((pkgJson["dependencies"] as Record<string, unknown>) ?? {}));
  const devDeps = new Set(Object.keys((pkgJson["devDependencies"] as Record<string, unknown>) ?? {}));
  const scripts = (pkgJson["scripts"] as Record<string, unknown>) ?? {};
  const info: PkgInfo = {
    dir,
    rel,
    name,
    deps,
    devDeps,
    hasTestScript: typeof scripts["test"] === "string",
    exportsImport: exportsImportTarget(pkgJson),
    hasBuildScript: typeof scripts["build"] === "string",
  };

  const srcDir = join(dir, "src");
  const hasSrc = existsSync(srcDir) && statSync(srcDir).isDirectory();

  // E1: entry point. src/ present without index.ts is an error; no src/
  // at all is W0 (documented layout exception, e.g. scaffolder packages).
  if (!hasSrc) {
    warnings.push({ pkg: name, kind: "W0 no-src-tree", detail: `${rel}: no src/ directory (documented layout exception)` });
  } else if (!existsSync(join(srcDir, "index.ts"))) {
    errors.push({ pkg: name, kind: "E1 no-src-index", detail: `${rel}: src/index.ts missing` });
  }

  // E3: exports["."].import target
  if (info.exportsImport) {
    const target = info.exportsImport;
    if (target.startsWith("./src/") || target.startsWith("src/")) {
      if (!existsSync(join(dir, target))) {
        errors.push({ pkg: name, kind: "E3 exports-target-missing", detail: `${rel}: exports import '${target}' not found` });
      }
    } else if (target.startsWith("./dist/") || target.startsWith("dist/")) {
      if (!info.hasBuildScript) {
        errors.push({ pkg: name, kind: "E3 exports-target-missing", detail: `${rel}: exports import '${target}' (dist) but no build script` });
      }
    }
  }

  const files = hasSrc ? walkSrc(srcDir) : [];
  const used = scanImports(files);

  // E2: undeclared workspace imports from src/
  for (const usedPkg of [...used].sort()) {
    if (usedPkg === name) continue;
    if (!usedPkg.startsWith("@mosaix/") && !usedPkg.startsWith("@ijideals/")) continue;
    if (!deps.has(usedPkg)) {
      const where = devDeps.has(usedPkg) ? " (only in devDependencies)" : "";
      errors.push({ pkg: name, kind: "E2 undeclared-import", detail: `${rel}: imports '${usedPkg}'${where} not in dependencies` });
    }
  }

  // W1: responsibilities.md
  if (!existsSync(join(dir, "responsibilities.md"))) {
    warnings.push({ pkg: name, kind: "W1 no-responsibilities", detail: `${rel}: responsibilities.md absent` });
  }

  // W2: declared workspace dependency never imported in src/
  for (const dep of [...deps].sort()) {
    if ((dep.startsWith("@mosaix/") || dep.startsWith("@ijideals/")) && dep !== name && !used.has(dep)) {
      warnings.push({ pkg: name, kind: "W2 unused-dependency", detail: `${rel}: declares '${dep}' but src/ never imports it` });
    }
  }

  // W3: test script/files mismatch
  const hasTestFiles =
    hasSrc && readdirSync(srcDir, { recursive: true }).some((f) => String(f).endsWith(".test.ts"));
  if (info.hasTestScript && !hasTestFiles) {
    warnings.push({ pkg: name, kind: "W3 test-script-no-files", detail: `${rel}: test script declared but no *.test.ts in src/` });
  }
  if (!info.hasTestScript && hasTestFiles) {
    warnings.push({ pkg: name, kind: "W3 test-files-no-script", detail: `${rel}: *.test.ts present in src/ but no test script` });
  }
}

if (AS_JSON) {
  console.log(JSON.stringify({ errors, warnings }, null, 2));
} else {
  const byKind = (list: Finding[]) => {
    const map = new Map<string, Finding[]>();
    for (const f of list) map.set(f.kind, [...(map.get(f.kind) ?? []), f]);
    return map;
  };
  console.log(`[check:coherence] packages scannés: ${pkgDirs.length}`);
  for (const [kind, items] of byKind(errors)) {
    console.log(`[check:coherence] ERREUR ${kind} (${items.length})`);
    for (const f of items) console.log(`[check:coherence]   ${f.detail}`);
  }
  for (const [kind, items] of byKind(warnings)) {
    console.log(`[check:coherence] warning ${kind} (${items.length})`);
    for (const f of items) console.log(`[check:coherence]   ${f.detail}`);
  }
  console.log(
    `[check:coherence] Résultat: ${errors.length} erreur(s), ${warnings.length} warning(s) — ${errors.length === 0 ? "OK" : "ÉCHEC"}`,
  );
}

process.exit(errors.length === 0 ? 0 : 1);
