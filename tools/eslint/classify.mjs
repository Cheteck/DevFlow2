/**
 * @mosaix/eslint-plugin — classification architecturale par identité de package.
 *
 * Source de vérité des frontières : l'identité réelle des packages (nom npm,
 * répertoire workspace, couche, identité BAC, type d'entrée public/interne),
 * jamais la seule reconnaissance syntaxique d'un specifier.
 *
 * Fonctions pures (aucun accès disque) sauf buildWorkspaceIndex, qui scanne
 * les package.json du workspace une seule fois (cache par racine), trie les
 * entrées (déterminisme) et échoue explicitement sur identité ambiguë.
 * Ne dépend ni de dist/, ni du cwd du processus : la racine est un paramètre.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function toPosix(p) {
  return p.replaceAll("\\", "/");
}

/** Minimatch réduit : `**` (plusieurs segments), `*` (un segment), `?`. */
export function globMatch(pattern, rel) {
  const escape = (s) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  let regex = "";
  const parts = pattern.split("**");
  parts.forEach((part, i) => {
    if (i > 0) regex += ".*";
    regex += escape(part).replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]");
  });
  return new RegExp(`^${regex}$`).test(rel);
}

export function matchesAny(rel, patterns) {
  return (patterns ?? []).some((p) => globMatch(p, rel));
}

const EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;

/** Retire l'extension de code finale (`.js` NodeNext -> fichier source `.ts`). */
export function stripExtension(rel) {
  return rel.replace(EXT_RE, "");
}

function normalizePosix(pathname) {
  const isAbsolute = pathname.startsWith("/");
  const out = [];
  for (const seg of pathname.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (out.length > 0 && out[out.length - 1] !== "..") out.pop();
      else if (!isAbsolute) out.push("..");
      continue;
    }
    out.push(seg);
  }
  return (isAbsolute ? "/" : "") + out.join("/");
}

function dirnamePosix(rel) {
  const i = rel.lastIndexOf("/");
  return i < 0 ? "" : rel.slice(0, i);
}

/**
 * Chemin repo-relatif POSIX d'un fichier linté.
 * rootPath explicite (jamais le cwd implicite) ; si filename est déjà
 * relatif, il est utilisé tel quel (tests RuleTester).
 */
export function getRelPath(filename, rootPath) {
  const file = toPosix(filename);
  if (!rootPath) return file.replace(/^\.\//, "");
  const root = toPosix(rootPath).replace(/\/$/, "");
  if (root && file.startsWith(root + "/")) return file.slice(root.length + 1);
  if (root && file === root) return file;
  // filename absolu hors racine (fixtures temporaires) : on garde le suffixe
  // reconnaissable par nos patterns, sinon le chemin complet normalisé.
  const markers = ["/packages/", "/apps/", "/src/", "/plugins/", "/bootstrap/", "/scripts/", "/tests/", "/bacs/", "/tools/"];
  for (const m of markers) {
    const i = file.indexOf(m);
    if (i >= 0) return file.slice(i + 1);
  }
  return file.replace(/^\//, "");
}

const APP_LAYER_TYPES = {
  domain: "app-domain",
  application: "app-application",
  infrastructure: "app-infrastructure",
  presentation: "app-presentation",
  // Dossiers racine historiques portant de l'orchestration applicative
  // (handlers de commandes, workflows) : classés application, pas general.
  commands: "app-application",
  workflows: "app-application",
};

/**
 * Classe un chemin repo-relatif.
 * Retour : { rel, zone, type, packageDir, packageName, bac }
 * zone: packages | apps | plugins | project | scripts | tests | legacy | exempt
 */
export function classifyPath(relInput, index, packageTypes) {
  const rel = toPosix(relInput).replace(/^\.\//, "");
  const seg = rel.split("/");
  const base = { rel, packageDir: null, packageName: null, bac: null };
  const nameByDir = (dir) => index?.byDir?.[dir] ?? null;

  const packageResult = (dir, type, zone = "packages") => ({
    ...base,
    zone,
    type,
    packageDir: dir,
    packageName: nameByDir(dir),
  });

  if (seg[0] === "packages" && seg.length >= 2) {
    if (seg[1] === "adapters" && seg[2]) return packageResult(`packages/adapters/${seg[2]}`, "adapter");
    if (seg[1] === "ports" && seg[2]) return packageResult(`packages/ports/${seg[2]}`, "port");
    const dir = `packages/${seg[1]}`;
    const type = packageTypes?.[seg[1]] ?? "exempt";
    return packageResult(dir, type);
  }

  if (seg[0] === "apps" && seg[1]) {
    const bac = seg[1];
    const dir = `apps/${bac}`;
    const result = { ...base, zone: "apps", packageDir: dir, bac, packageName: nameByDir(dir) ?? `@ijideals/${bac}` };
    const noExt = stripExtension(rel);
    if (noExt === `${dir}/src/composition-root` || noExt === `${dir}/src/index`) {
      return { ...result, type: "app-public" };
    }
    // Migration modules are declarative descriptors: type-only imports from
    // the engine (@mosaix/migrations), SchemaBuilder DSL statements, no
    // runtime database access. They are the public composition surface the
    // project migration registry consumes — classified app-public like the
    // composition roots above, NOT app-infrastructure.
    if (
      seg[2] === "src" &&
      seg[3] === "infrastructure" &&
      (seg[4] === "migrations" || seg[4]?.startsWith("migrations."))
    ) {
      return { ...result, type: "app-public" };
    }
    if (seg[2] === "src" && seg[3] && APP_LAYER_TYPES[seg[3]]) {
      return { ...result, type: APP_LAYER_TYPES[seg[3]] };
    }
    return { ...result, type: "app-general" };
  }

  if (seg[0] === "plugins" && seg[1]) return packageResult(`plugins/${seg[1]}`, "plugin", "plugins");
  if (seg[0] === "bacs" && seg[1]) return packageResult(`bacs/${seg[1]}`, "legacy-bac", "legacy");

  if (seg[0] === "src") {
    if (seg[1] === "test") return { ...base, zone: "tests", type: "exempt" };
    if (seg[1] === "server") return { ...base, zone: "project", type: "server" };
    if (seg[1] === "shell") return { ...base, zone: "project", type: "project-shell" };
    if (rel === "src/start.ts" || rel === "src/start.tsx") return { ...base, zone: "project", type: "server" };
    return { ...base, zone: "project", type: "project-shell" };
  }
  if (seg[0] === "bootstrap") return { ...base, zone: "project", type: "project-shell" };
  if (seg[0] === "scripts") return { ...base, zone: "scripts", type: "exempt" };
  if (seg[0] === "tests") return { ...base, zone: "tests", type: "exempt" };
  return { ...base, zone: "exempt", type: "exempt" };
}

// ---------------------------------------------------------------------------
// Index workspace : scan déterministe des package.json (une fois, caché).
// ---------------------------------------------------------------------------

const indexCache = new Map();

function readPackageJson(dir) {
  const file = join(dir, "package.json");
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function declaredSubpaths(pkg) {
  const ex = pkg?.exports;
  if (!ex) return ["."];
  if (typeof ex === "string") return ["."];
  const keys = Object.keys(ex);
  return keys.length > 0 ? keys.sort() : ["."];
}

/** Première cible string exploitable d'une entrée exports (import > default > toute chaîne). */
function exportTargetValue(value) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    for (const key of ["import", "default"]) {
      if (typeof value[key] === "string") return value[key];
    }
    for (const nested of Object.values(value)) {
      const target = exportTargetValue(nested);
      if (target) return target;
    }
  }
  return null;
}

/** Map subpath déclaré -> cible fichier déclarée (valeurs brutes, wildcards conservés). */
function declaredExportTargets(pkg) {
  const ex = pkg?.exports;
  const targets = {};
  if (!ex || typeof ex !== "object") return targets;
  for (const [key, value] of Object.entries(ex)) {
    const target = exportTargetValue(value);
    if (target) targets[key] = target;
  }
  return targets;
}

function scanGroup(rootDir, groupRel, out) {
  const abs = join(rootDir, ...groupRel.split("/"));
  if (!existsSync(abs)) return;
  for (const entry of readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const dir = `${groupRel}/${entry.name}`;
    const pkg = readPackageJson(join(rootDir, ...dir.split("/")));
    if (pkg?.name) {
      out.push({ name: pkg.name, dir, subpaths: declaredSubpaths(pkg), targets: declaredExportTargets(pkg) });
    } else if (groupRel === "apps") {
      // BAC sans package.json (ex. experience-manager) : identité synthétique.
      out.push({ name: `@ijideals/${entry.name}`, dir, subpaths: ["."] });
    } else {
      out.push({ name: null, dir, subpaths: [] });
    }
  }
}

/**
 * Construit (et met en cache) l'index identité des packages du workspace.
 * Échoue explicitement si deux répertoires portent le même nom npm
 * (identité ambiguë) : mieux vaut un échec de chargement de config visible
 * qu'une frontière silencieusement fausse. Les submodules non initialisés
 * (répertoire absent) sont simplement absents de l'index.
 */
export function buildWorkspaceIndex(rootDir, packageTypes = {}) {
  const key = toPosix(rootDir).replace(/\/$/, "");
  if (indexCache.has(key)) return indexCache.get(key);

  const found = [];
  scanGroup(key, "packages", found);
  scanGroup(key, "packages/adapters", found);
  scanGroup(key, "packages/ports", found);
  scanGroup(key, "apps", found);
  scanGroup(key, "plugins", found);

  const byName = {};
  const byDir = {};
  const unclassified = [];
  for (const p of found) {
    byDir[p.dir] = p.name;
    if (!p.name) continue;
    if (byName[p.name]) {
      throw new Error(
        `[mosaix-eslint] Identité de package ambiguë : "${p.name}" désigne à la fois ` +
          `${byName[p.name].dir} et ${p.dir}. Corrigez le workspace avant de lancer ESLint.`,
      );
    }
    byName[p.name] = { dir: p.dir, subpaths: p.subpaths, targets: p.targets ?? {} };
    const top = p.dir.split("/");
    if (top[0] === "packages" && top.length === 2 && !(top[1] in packageTypes)) {
      unclassified.push(p.dir);
    }
  }
  unclassified.sort();

  const index = { byName, byDir, unclassified };
  indexCache.set(key, index);
  return index;
}

// ---------------------------------------------------------------------------
// Résolution de specifier -> identité cible + type d'entrée.
// ---------------------------------------------------------------------------

const WORKSPACE_SCOPES = ["@mosaix/", "@mosaix-plugin/", "@ijideals/"];

function parseBareSpecifier(spec) {
  const parts = spec.split("/");
  if (spec.startsWith("@") && parts.length >= 2) {
    return { name: `${parts[0]}/${parts[1]}`, subpath: parts.length > 2 ? `./${parts.slice(2).join("/")}` : "." };
  }
  return { name: parts[0], subpath: parts.length > 1 ? `./${parts.slice(1).join("/")}` : "." };
}

function subpathDeclared(pkg, subpath) {
  if (subpath === ".") return pkg.subpaths.includes(".");
  return pkg.subpaths.some((key) => key === subpath || (key.endsWith("/*") && subpath.startsWith(key.slice(0, -1))));
}

/**
 * Mappe un sous-chemin bare déclaré vers sa cible fichier réelle.
 * Retourne { target } | { traversal: true } | null (aucune cible exploitable).
 * Un suffixe wildcard contenant "..", un séparateur initial ou un antislash
 * est un traversal : jamais instancié.
 */
function mapExportTarget(targets, subpath) {
  if (!targets) return null;
  if (Object.prototype.hasOwnProperty.call(targets, subpath)) {
    // Valeurs déjà normalisées (buildWorkspaceIndex) ou brutes (index synthétiques).
    return { target: exportTargetValue(targets[subpath]) };
  }
  for (const [key, value] of Object.entries(targets)) {
    if (!key.endsWith("/*")) continue;
    const prefix = key.slice(0, -1);
    if (!subpath.startsWith(prefix)) continue;
    const suffix = subpath.slice(prefix.length);
    if (
      !suffix ||
      suffix.startsWith("/") ||
      suffix.includes("\\") ||
      suffix.split("/").includes("..")
    ) {
      return { traversal: true };
    }
    const pattern = exportTargetValue(value);
    return { target: pattern ? pattern.replace("*", suffix) : null };
  }
  return null;
}

/**
 * Résout un specifier depuis un fichier source repo-relatif.
 * Retour :
 *  { kind: "external"|"absolute"|"unknown-workspace"|"bare"|"relative",
 *    name?, subpath?, declared?, targetRel?, target (classification), entryType }
 * entryType: "public" (entrée déclarée / contrat public BAC),
 *            "internal" (profond non déclaré, relatif cross-package...),
 *            "unknown" (externe / zone exempte).
 */
export function resolveSpecifier(sourceRel, spec, index, packageTypes) {
  if (typeof spec !== "string" || spec.length === 0) return { kind: "external", entryType: "unknown" };
  if (spec.startsWith("/")) return { kind: "absolute", entryType: "unknown" };

  if (spec.startsWith("./") || spec.startsWith("../") || spec === "." || spec === "..") {
    const targetRel = normalizePosix(`${dirnamePosix(sourceRel)}/${spec}`);
    const target = classifyPath(targetRel, index, packageTypes);
    return { kind: "relative", targetRel, target, entryType: target.type === "app-public" ? "public" : "internal" };
  }

  const { name, subpath } = parseBareSpecifier(spec);
  const pkg = index?.byName?.[name];
  if (!pkg) {
    if (WORKSPACE_SCOPES.some((s) => name.startsWith(s))) {
      return { kind: "unknown-workspace", name, subpath, entryType: "unknown" };
    }
    return { kind: "external", name, subpath, entryType: "unknown" };
  }
  let declared = subpathDeclared(pkg, subpath);
  // Cible réelle déclarée dans les exports quand elle est exploitable
  // (R1/E4c) ; sinon repli historique sur l'entrée du package. Une cible
  // absolue ou sortant du package est rejetée (repli + non déclaré).
  let targetRel = `${pkg.dir}/src/index.ts`;
  const mapped = declared ? mapExportTarget(pkg.targets, subpath) : null;
  if (mapped?.traversal) {
    declared = false;
  } else if (mapped?.target && !mapped.target.startsWith("/")) {
    const rel = normalizePosix(`${pkg.dir}/${mapped.target}`);
    if (rel.startsWith(`${pkg.dir}/`)) targetRel = rel;
    else declared = false;
  }
  const target = classifyPath(targetRel, index, packageTypes);
  // L'identité du package cible prime sur la classification par chemin du
  // fichier d'entrée : un import bare vise toujours l'entrée déclarée du package.
  return {
    kind: "bare",
    name,
    subpath,
    declared,
    targetRel,
    target: { ...target, packageName: name, packageDir: pkg.dir },
    entryType: declared ? "public" : "internal",
  };
}

/**
 * Évalue un import contre la matrice.
 * Retourne au plus une violation (priorité : cross-BAC > matrice > profond),
 * ou null si l'import est conforme / hors gouvernance (source ou cible
 * exemptes, externe, même package).
 */
/**
 * Frontières intra-BAC entre couches (même package, imports relatifs) :
 * presentation -> application -> domain ; infrastructure -> application/domain.
 * La composition (app-public/app-general : composition-root.ts, index.ts,
 * loader) peut tout atteindre. Tolérance unique : les imports TYPE-ONLY
 * presentation -> domain (types d'entités = DTO de sortie tolérés).
 */
const INTRA_LAYER_ALLOWED = {
  "app-domain": ["app-domain"],
  "app-application": ["app-domain", "app-application"],
  "app-presentation": ["app-application", "app-presentation"],
  "app-infrastructure": ["app-domain", "app-application", "app-infrastructure"],
  "app-public": [
    "app-domain", "app-application", "app-infrastructure", "app-presentation", "app-general", "app-public",
  ],
  "app-general": [
    "app-domain", "app-application", "app-infrastructure", "app-presentation", "app-general", "app-public",
  ],
};

export function evaluateImport(sourceRel, spec, ctx, opts = {}) {
  const { index, packageTypes, matrix, exceptions = [] } = ctx;
  const source = classifyPath(sourceRel, index, packageTypes);
  if (source.type === "exempt") return null;

  const resolved = resolveSpecifier(sourceRel, spec, index, packageTypes);
  if (resolved.kind === "external" || resolved.kind === "absolute") return null;
  if (resolved.kind === "unknown-workspace") {
    return { messageId: "unknownWorkspace", data: { name: resolved.name, specifier: spec } };
  }

  const target = resolved.target;
  if (!target || target.type === "exempt") return null;

  // Même BAC : circulation libre SAUF frontières entre couches app-*.
  if (source.packageDir && target.packageDir === source.packageDir) {
    if (
      source.bac &&
      target.bac === source.bac &&
      source.type.startsWith("app-") &&
      target.type.startsWith("app-") &&
      source.type !== target.type
    ) {
      if (opts.typeOnly && source.type === "app-presentation" && target.type === "app-domain") {
        return null;
      }
      const allowedIntra = INTRA_LAYER_ALLOWED[source.type];
      if (allowedIntra && !allowedIntra.includes(target.type)) {
        return {
          messageId: "forbiddenType",
          data: {
            fromType: source.type,
            toType: target.type,
            fromPackage: source.packageName ?? source.packageDir ?? sourceRel,
            toPackage: target.packageName ?? target.packageDir ?? resolved.targetRel ?? spec,
            specifier: spec,
          },
        };
      }
    }
    return null;
  }

  // Frontière inter-BAC : identité distincte, quel que soit le type d'entrée.
  if (source.bac && target.bac && source.bac !== target.bac) {
    return { messageId: "crossBac", data: { fromBac: source.bac, toBac: target.bac, specifier: spec } };
  }

  // Exceptions ciblées et documentées (préfixe de chemin source + cible).
  for (const ex of exceptions) {
    const pathOk = !ex.fromPathPrefix || sourceRel.startsWith(ex.fromPathPrefix);
    const specOk = !ex.toSpecifierPrefix || spec.startsWith(ex.toSpecifierPrefix);
    const typeOk = !ex.toType || target.type === ex.toType;
    if (pathOk && specOk && typeOk) return null;
  }

  const allowed = matrix?.[source.type];
  if (allowed && source.type !== target.type && !allowed.includes(target.type)) {
    return {
      messageId: "forbiddenType",
      data: {
        fromType: source.type,
        toType: target.type,
        fromPackage: source.packageName ?? source.packageDir ?? sourceRel,
        toPackage: target.packageName ?? target.packageDir ?? resolved.targetRel ?? spec,
        specifier: spec,
      },
    };
  }

  // Import profond : sous-chemin bare non déclaré, ou relatif sortant du
  // package propriétaire vers un autre package (contourne les exports).
  if (resolved.kind === "bare" && resolved.subpath !== "." && !resolved.declared) {
    return {
      messageId: "deepImport",
      data: { specifier: spec, packageName: resolved.name, subpath: resolved.subpath },
    };
  }
  // Exception d'entrée publique : les zones projet (src/server, src/shell,
  // bootstrap) atteignent les composition roots des BAC par relatif court —
  // c'est le contrat public historique, pas un contournement. Seules les
  // entrées internes cross-package sont profondes.
  if (
    resolved.kind === "relative" &&
    resolved.entryType !== "public" &&
    target.packageDir &&
    (!source.packageDir || target.packageDir !== source.packageDir)
  ) {
    return {
      messageId: "deepImportRelative",
      data: { specifier: spec, targetPackage: target.packageName ?? target.packageDir, targetRel: resolved.targetRel },
    };
  }

  return null;
}
