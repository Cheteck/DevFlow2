/**
 * pnpm check:docs — vérifie la convention de documentation des composants.
 *
 * Convention : `.project/knowledge/component-documentation-convention.md`.
 * Deux profils : `application` (apps/*, plugins/*) et `library`
 * (packages/*, packages/adapters/*, packages/ports/*).
 *
 * Le script est volontairement hors de `pnpm check` tant que la migration des
 * composants existants n'est pas terminée : il produit un rapport honnête,
 * il ne masque rien et n'invente aucun document.
 *
 * Sortie 0 si tous les composants sont conformes, 1 sinon.
 * `--verbose` affiche toutes les anomalies (par défaut : 4 par composant).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const VERBOSE = process.argv.includes("--verbose");

type Profile = "application" | "library";
type Kind = "app" | "plugin" | "package" | "adapter" | "port";

interface Component {
  readonly kind: Kind;
  readonly profile: Profile;
  readonly slug: string;
  readonly rel: string;
  readonly dir: string;
}

interface Issue {
  readonly severity: "error" | "warning";
  readonly message: string;
}

const PROFILES: Record<Profile, readonly string[]> = {
  application: [
    "README.md",
    "docs/README.md",
    "docs/overview.md",
    "docs/architecture.md",
    "docs/api.md",
    "docs/operations.md",
    "docs/changelog.md",
    "docs/decisions/README.md",
  ],
  library: [
    "README.md",
    "docs/README.md",
    "docs/overview.md",
    "docs/api.md",
    "docs/changelog.md",
    "docs/decisions/README.md",
  ],
};

const CONTENT_DOCS: Record<Profile, Readonly<Record<string, { type: string; suffix: string }>>> = {
  application: {
    "docs/overview.md": { type: "overview", suffix: "overview" },
    "docs/architecture.md": { type: "concept", suffix: "architecture" },
    "docs/api.md": { type: "api-reference", suffix: "api" },
    "docs/operations.md": { type: "guide", suffix: "operations" },
    "docs/changelog.md": { type: "changelog", suffix: "changelog" },
  },
  library: {
    "docs/overview.md": { type: "overview", suffix: "overview" },
    "docs/api.md": { type: "api-reference", suffix: "api" },
    "docs/changelog.md": { type: "changelog", suffix: "changelog" },
  },
};

const COLLECTION: Record<Kind, string> = {
  app: "bacs",
  plugin: "plugins",
  package: "packages",
  adapter: "packages",
  port: "packages",
};

const LIBRARY: Record<Kind, string> = {
  app: "ijideals",
  plugin: "ijideals",
  package: "mosaix",
  adapter: "mosaix",
  port: "mosaix",
};

const ID_RE = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION_RE = /^[0-9]+(?:\.[0-9]+|[xX])*$/;
const ADR_RE = /^ADR-\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
const PLACEHOLDER_RE =
  /(__APP_(?:NAME|ID)__|__DOMAIN__|__PACKAGE__|__COMPONENT__|__DESCRIPTION__|__SOURCE_PATH__|__LIBRARY__|__COLLECTION__)/;
const STATUSES = new Set(["draft", "in-review", "published", "deprecated", "archived"]);
const VISIBILITIES = new Set(["public", "internal", "private"]);
const REQUIRED_FIELDS = [
  "id",
  "title",
  "type",
  "library",
  "collection",
  "section",
  "version.from",
  "status",
  "source.repository",
  "source.path",
  "visibility",
] as const;

const toPosix = (value: string): string => value.split(path.sep).join("/");

function isDirectory(target: string): boolean {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function childDirectories(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => !name.startsWith(".") && name !== "node_modules" && name !== "dist")
      .sort();
  } catch {
    return [];
  }
}

function isComponentDir(dir: string): boolean {
  return existsSync(path.join(dir, "package.json")) || existsSync(path.join(dir, "mosaix.json"));
}

function discover(): Component[] {
  const components: Component[] = [];
  const add = (kind: Kind, profile: Profile, base: string, name: string): void => {
    const rel = `${base}/${name}`;
    components.push({
      kind,
      profile,
      slug: name,
      rel,
      dir: path.join(ROOT, ...rel.split("/")),
    });
  };

  for (const name of childDirectories(path.join(ROOT, "apps"))) {
    if (name === "_template") continue;
    add("app", "application", "apps", name);
  }
  for (const name of childDirectories(path.join(ROOT, "plugins"))) {
    if (!isComponentDir(path.join(ROOT, "plugins", name))) continue;
    add("plugin", "application", "plugins", name);
  }
  for (const name of childDirectories(path.join(ROOT, "packages"))) {
    if (name === "adapters" || name === "ports") continue;
    if (!isComponentDir(path.join(ROOT, "packages", name))) continue;
    add("package", "library", "packages", name);
  }
  for (const family of ["adapters", "ports"] as const) {
    for (const name of childDirectories(path.join(ROOT, "packages", family))) {
      if (!isComponentDir(path.join(ROOT, "packages", family, name))) continue;
      add(family === "adapters" ? "adapter" : "port", "library", `packages/${family}`, name);
    }
  }
  return components;
}

/**
 * Parse un frontmatter YAML minimal : clés de premier niveau et un niveau
 * imbriqué (`version.from`, `source.path`, ...). Aucune dépendance externe.
 */
function parseFrontmatter(text: string): Record<string, string> | null {
  const cleaned = text.replace(/^\uFEFF/, "");
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(cleaned);
  if (!match) return null;

  const flat: Record<string, string> = {};
  let parent = "";
  for (const rawLine of match[1].split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf(":");
    if (separator <= 0) continue;

    const key = trimmed.slice(0, separator).trim();
    const value = trimmed
      .slice(separator + 1)
      .trim()
      .replace(/^"(.*)"$/, "$1")
      .replace(/^'(.*)'$/, "$1");
    const indented = rawLine.startsWith(" ") || rawLine.startsWith("\t");

    if (indented && parent !== "") {
      flat[`${parent}.${key}`] = value;
    } else {
      flat[key] = value;
      parent = value === "" ? key : "";
    }
  }
  return flat;
}

function readFile(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function walkFiles(dir: string, out: string[] = []): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(target, out);
    else if (entry.isFile()) out.push(target);
  }
  return out;
}

function checkTree(component: Component, issues: Issue[]): void {
  const docsDir = path.join(component.dir, "docs");
  if (!isDirectory(docsDir)) return;

  const allowed = new Set(PROFILES[component.profile]);
  for (const file of walkFiles(docsDir)) {
    const rel = toPosix(path.relative(component.dir, file));
    const relInDocs = rel.slice("docs/".length);
    if (allowed.has(rel)) continue;
    if (relInDocs === "assets" || relInDocs.startsWith("assets/")) continue;
    if (rel === "docs/decisions/README.md") continue;
    if (rel.startsWith("docs/decisions/") && ADR_RE.test(rel.slice("docs/decisions/".length))) continue;
    issues.push({ severity: "error", message: `fichier hors arborescence canonique : ${rel}` });
  }

  for (const name of childDirectories(docsDir)) {
    if (name === "decisions" || name === "assets") continue;
    issues.push({ severity: "error", message: `dossier non autorisé dans docs/ : ${name}/` });
  }
}

function checkDocument(
  component: Component,
  rel: string,
  expected: { type: string; suffix: string },
  issues: Issue[],
  ids: Array<{ id: string; file: string }>,
): void {
  const file = path.join(component.dir, ...rel.split("/"));
  const metadata = parseFrontmatter(readFile(file));
  if (metadata === null) {
    issues.push({ severity: "error", message: `${rel} : frontmatter absent ou invalide` });
    return;
  }

  for (const field of REQUIRED_FIELDS) {
    if (!metadata[field] || metadata[field].trim() === "") {
      issues.push({ severity: "error", message: `${rel} : champ requis manquant "${field}"` });
    }
  }

  const library = LIBRARY[component.kind];
  const collection = COLLECTION[component.kind];
  const expectedId = `${library}.${collection}.${component.slug}.${expected.suffix}`;

  const equals = (field: string, value: string): void => {
    const actual = metadata[field];
    if (actual !== undefined && actual !== value) {
      issues.push({
        severity: "error",
        message: `${rel} : ${field} = "${actual}" (attendu "${value}")`,
      });
    }
  };

  equals("type", expected.type);
  equals("library", library);
  equals("collection", collection);
  equals("section", component.slug);
  equals("id", expectedId);
  equals("source.repository", library);
  equals("source.path", `${component.rel}/${rel}`);

  if (metadata["source.ref"] !== undefined && metadata["source.ref"] !== "") {
    issues.push({
      severity: "warning",
      message: `${rel} : source.ref ne doit pas être écrit à la main (renseigné à l'ingestion)`,
    });
  }
  if (metadata.status && !STATUSES.has(metadata.status)) {
    issues.push({ severity: "error", message: `${rel} : status "${metadata.status}" invalide` });
  }
  if (metadata.visibility && !VISIBILITIES.has(metadata.visibility)) {
    issues.push({ severity: "error", message: `${rel} : visibility "${metadata.visibility}" invalide` });
  }
  if (metadata["version.from"] && !VERSION_RE.test(metadata["version.from"])) {
    issues.push({ severity: "error", message: `${rel} : version.from "${metadata["version.from"]}" invalide` });
  }
  if (metadata.id && !ID_RE.test(metadata.id)) {
    issues.push({ severity: "error", message: `${rel} : id "${metadata.id}" ne respecte pas le format stable` });
  }

  if (metadata.id) ids.push({ id: metadata.id, file: `${component.rel}/${rel}` });
}

function checkAdr(
  component: Component,
  file: string,
  rel: string,
  issues: Issue[],
  ids: Array<{ id: string; file: string }>,
): void {
  const metadata = parseFrontmatter(readFile(file));
  if (metadata === null) {
    issues.push({ severity: "error", message: `${rel} : frontmatter absent ou invalide` });
    return;
  }
  const suffix = path.basename(file, ".md").toLowerCase();
  const expectedId = `${LIBRARY[component.kind]}.${COLLECTION[component.kind]}.${component.slug}.${suffix}`;
  for (const field of REQUIRED_FIELDS) {
    if (!metadata[field] || metadata[field].trim() === "") {
      issues.push({ severity: "error", message: `${rel} : champ requis manquant "${field}"` });
    }
  }
  if (metadata.type !== "adr") {
    issues.push({ severity: "error", message: `${rel} : type "${metadata.type}" (attendu "adr")` });
  }
  if (metadata.id !== expectedId) {
    issues.push({ severity: "error", message: `${rel} : id "${metadata.id}" (attendu "${expectedId}")` });
  }
  if (metadata["source.path"] !== `${component.rel}/${rel}`) {
    issues.push({
      severity: "error",
      message: `${rel} : source.path "${metadata["source.path"]}" (attendu "${component.rel}/${rel}")`,
    });
  }
  if (metadata.id) ids.push({ id: metadata.id, file: `${component.rel}/${rel}` });
}

function checkComponent(
  component: Component,
  ids: Array<{ id: string; file: string }>,
): Issue[] {
  const issues: Issue[] = [];

  if (!SLUG_RE.test(component.slug)) {
    issues.push({
      severity: "error",
      message: `slug "${component.slug}" : kebab-case attendu`,
    });
  }

  for (const rel of PROFILES[component.profile]) {
    if (!existsSync(path.join(component.dir, ...rel.split("/")))) {
      issues.push({ severity: "error", message: `${rel} absent` });
    }
  }

  const readme = path.join(component.dir, "README.md");
  if (existsSync(readme)) {
    const content = readFile(readme);
    if (content.trim().length < 80) {
      issues.push({ severity: "error", message: "README.md trop court pour être une vitrine" });
    }
    if (PLACEHOLDER_RE.test(content)) {
      issues.push({ severity: "error", message: "README.md : placeholder non remplacé" });
    }
  }

  for (const [rel, expected] of Object.entries(CONTENT_DOCS[component.profile])) {
    if (existsSync(path.join(component.dir, ...rel.split("/")))) {
      checkDocument(component, rel, expected, issues, ids);
    }
  }

  const decisionsDir = path.join(component.dir, "docs", "decisions");
  if (isDirectory(decisionsDir)) {
    for (const entry of readdirSync(decisionsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !ADR_RE.test(entry.name)) continue;
      const rel = `docs/decisions/${entry.name}`;
      checkAdr(component, path.join(decisionsDir, entry.name), rel, issues, ids);
    }
  }

  checkTree(component, issues);

  for (const rel of PROFILES[component.profile]) {
    const file = path.join(component.dir, ...rel.split("/"));
    if (!existsSync(file)) continue;
    if (PLACEHOLDER_RE.test(readFile(file))) {
      issues.push({ severity: "error", message: `${rel} : placeholder non remplacé` });
    }
  }

  return issues;
}

const components = discover();
const issuesByComponent = new Map<string, Issue[]>();
const ids: Array<{ id: string; file: string }> = [];

for (const component of components) {
  issuesByComponent.set(component.rel, checkComponent(component, ids));
}

const ownersById = new Map<string, string[]>();
for (const { id, file } of ids) {
  ownersById.set(id, [...(ownersById.get(id) ?? []), file]);
}
for (const [id, files] of ownersById) {
  if (files.length <= 1) continue;
  for (const file of files) {
    const owner = components.find((component) => file.startsWith(`${component.rel}/`));
    if (!owner) continue;
    issuesByComponent.get(owner.rel)?.push({
      severity: "error",
      message: `${file} : id "${id}" dupliqué (${files.length} documents)`,
    });
  }
}

const errors = [...issuesByComponent.values()].flat().filter((issue) => issue.severity === "error");
const warnings = [...issuesByComponent.values()].flat().filter((issue) => issue.severity === "warning");
const compliant = components.filter(
  (component) => (issuesByComponent.get(component.rel) ?? []).length === 0,
);

const nonCompliant = components
  .filter((component) => (issuesByComponent.get(component.rel) ?? []).length > 0)
  .sort((a, b) => a.rel.localeCompare(b.rel));

console.log(
  `[check:docs] ${components.length} composant(s) — ${compliant.length} conforme(s), ${nonCompliant.length} non conforme(s)`,
);
console.log(`[check:docs] ${errors.length} erreur(s), ${warnings.length} avertissement(s)`);

if (VERBOSE) {
  for (const component of nonCompliant) {
    console.log(`\n[check:docs] ${component.rel}`);
    for (const issue of issuesByComponent.get(component.rel) ?? []) {
      console.log(`  ${issue.severity === "error" ? "x" : "!"} ${issue.message}`);
    }
  }
} else {
  for (const component of nonCompliant) {
    const issues = issuesByComponent.get(component.rel) ?? [];
    const first = issues
      .slice(0, 4)
      .map((issue) => issue.message)
      .join(" ; ");
    const hidden = issues.length > 4 ? ` ; +${issues.length - 4}` : "";
    console.log(`[check:docs]   ${component.rel} — ${issues.length} anomalie(s) : ${first}${hidden}`);
  }
  console.log("[check:docs] Détail complet : pnpm check:docs --verbose");
}

if (errors.length > 0) {
  console.log(
    "[check:docs] Convention : .project/knowledge/component-documentation-convention.md",
  );
  process.exit(1);
}
console.log("[check:docs] OK — tous les composants respectent la convention.");
