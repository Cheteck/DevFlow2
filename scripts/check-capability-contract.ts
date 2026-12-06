/**
 * Capability Contract conformance runner (ADR-0043 G0.2).
 *
 * Static only: reads manifests, MCP tool descriptors and sources. Runtime
 * rules (C-02b/C-03/C-04) live in tests/conformance because they need a
 * booted kernel and the apps' executors, which the dev-tooling boundary
 * forbids here.
 *
 * Usage:
 *   pnpm check:capability-contract
 *   pnpm check:capability-contract --update-baseline
 */

import * as fs from "node:fs";
import * as path from "node:path";
import {
  AppToolProvider,
  IntelligenceToolProvider,
  MCPPromptRegistry,
  MCPResourceRegistry,
  MCPToolRegistry,
  PLATFORM_CAPABILITIES,
  PlatformToolProvider,
  registerCommerceTools,
  registerPortfolioTools,
  registerSpacesTools,
  WorkflowToolProvider,
} from "../packages/mcp/src/index.js";
import {
  applyBaseline,
  buildBaseline,
  countByRule,
  runStaticConformance,
  type AppSnapshot,
  type Baseline,
  type ContractSnapshot,
  type DeclaredCapability,
  type SourceFile,
  type ToolSnapshot,
} from "../packages/conformance/src/index.js";
import { CapabilityRegistry as IntelligenceCapabilityRegistry } from "../packages/intelligence/src/index.js";

const ROOT = process.cwd();
const BASELINE_PATH = path.join(
  ROOT,
  "packages",
  "conformance",
  "capability-contract.baseline.json",
);
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  ".git",
  ".mosaix",
  "coverage",
  ".turbo",
]);
const SOURCE_ROOTS = [
  "src",
  "tests",
  "scripts",
  "packages",
  "apps",
  "bacs",
  "plugins",
];
const SCAN_EXCLUDES = [
  "packages/conformance/src/suites/capability-contract/",
  "packages/conformance/capability-contract.baseline.json",
];

function toPosix(value: string): string {
  return value.split(path.sep).join("/");
}

function walk(dir: string, acc: string[] = []): string[] {
  const absolute = path.join(ROOT, dir);
  if (!fs.existsSync(absolute)) return acc;
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.posix.join(dir, entry.name), acc);
      continue;
    }
    if (!entry.name.endsWith(".ts")) continue;
    if (entry.name.endsWith(".d.ts")) continue;
    const rel = path.posix.join(dir, entry.name);
    if (SCAN_EXCLUDES.some((prefix) => rel.startsWith(prefix))) continue;
    acc.push(rel);
  }
  return acc;
}

function isTestFile(relPath: string): boolean {
  return /\.(test|spec)\.ts$/.test(relPath);
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item;
      if (item && typeof item === "object" && "permission" in item) {
        const permission = (item as { permission?: unknown }).permission;
        return typeof permission === "string" ? permission : "";
      }
      return "";
    })
    .filter((item) => item.length > 0);
}

function normaliseCapabilities(
  raw: Record<string, unknown>,
  ownerApp: string,
): DeclaredCapability[] {
  const declared: DeclaredCapability[] = [];
  const capabilities = Array.isArray(raw["capabilities"])
    ? raw["capabilities"]
    : [];
  for (const entry of capabilities) {
    if (typeof entry === "string") {
      declared.push({
        id: entry,
        version: "1.0.0",
        ownerApp,
        permissions: [],
        permissionMode: "all",
      });
      continue;
    }
    if (!entry || typeof entry !== "object") continue;
    const cap = entry as Record<string, unknown>;
    const id = typeof cap["id"] === "string" ? cap["id"] : "";
    if (!id) continue;
    declared.push({
      id,
      version: typeof cap["version"] === "string" ? cap["version"] : "1.0.0",
      ownerApp,
      permissions: stringList(cap["permissions"]),
      permissionMode: cap["permissionMode"] === "any" ? "any" : "all",
    });
  }
  return declared;
}

function loadApps(): AppSnapshot[] {
  const apps: AppSnapshot[] = [];
  for (const base of ["apps", "bacs"]) {
    const absolute = path.join(ROOT, base);
    if (!fs.existsSync(absolute)) continue;
    for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith("_")) continue;
      if (entry.name.startsWith("test-")) continue;
      const dir = `${base}/${entry.name}`;
      const manifestPath = `${dir}/mosaix.json`;
      if (!fs.existsSync(path.join(ROOT, manifestPath))) continue;
      let raw: Record<string, unknown>;
      try {
        raw = JSON.parse(
          fs.readFileSync(path.join(ROOT, manifestPath), "utf8"),
        ) as Record<string, unknown>;
      } catch (error) {
        console.error(
          `[CapabilityContract] invalid JSON in ${manifestPath}:`,
          error instanceof Error ? error.message : String(error),
        );
        process.exit(1);
      }
      const id = typeof raw["id"] === "string" ? raw["id"] : entry.name;
      const domainRaw = raw["domain"];
      const domain =
        domainRaw && typeof domainRaw === "object" && "name" in domainRaw
          ? (domainRaw as { name?: unknown }).name
          : undefined;
      apps.push({
        id,
        dir,
        ...(typeof domain === "string" ? { domain } : {}),
        declared: normaliseCapabilities(raw, id),
        catalogue: stringList(raw["permissions"]),
      });
    }
  }
  return apps;
}

function loadTools(): ToolSnapshot[] {
  const tools = new MCPToolRegistry();
  PlatformToolProvider.register(tools, new MCPResourceRegistry());
  AppToolProvider.register(tools, {
    commerceOrders: {},
    beam: {},
    booking: {},
    citadelle: {},
  } as never);
  IntelligenceToolProvider.register(tools);
  WorkflowToolProvider.register(tools, new MCPPromptRegistry());
  registerPortfolioTools(tools, {} as never);
  registerSpacesTools(tools, {} as never);
  registerCommerceTools(tools, {} as never);

  return tools.listTools().map((descriptor) => ({
    name: descriptor.name,
    ...(descriptor.capability ? { capability: descriptor.capability } : {}),
    permissions:
      descriptor.authorization.permissions.length > 0
        ? [...descriptor.authorization.permissions]
        : descriptor.requiredPermission
          ? [descriptor.requiredPermission]
          : [],
    scope: descriptor.authorization.scope,
    ownerApp: descriptor.ownerApp,
  }));
}

function loadSources(): SourceFile[] {
  const files: string[] = [];
  for (const root of SOURCE_ROOTS) files.push(...walk(root));
  return files.map((rel) => ({
    path: rel,
    content: fs.readFileSync(path.join(ROOT, rel), "utf8"),
  }));
}

function readBaseline(): Baseline {
  if (!fs.existsSync(BASELINE_PATH)) {
    return { version: 1, generatedAt: "", entries: [] };
  }
  return JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8")) as Baseline;
}

/**
 * Prints the MCP tool permission inventory as markdown.
 *
 * This is decision support for ADR-0043 G2 (grant coverage), not a gate: it is
 * emitted on demand with `--inventory` and mirrors
 * `.project/knowledge/capability-grants-inventory.md`.
 */
function printToolInventory(tools: readonly ToolSnapshot[]): void {
  const rows = [...tools].sort((a, b) => a.name.localeCompare(b.name));
  const byPermission = new Map<string, string[]>();
  for (const row of rows) {
    for (const permission of row.permissions) {
      const names = byPermission.get(permission) ?? [];
      names.push(row.name);
      byPermission.set(permission, names);
    }
  }

  console.log(`<!-- tools=${rows.length} permissions=${byPermission.size} -->`);
  console.log("\n### Tools\n");
  console.log("| Tool | Capability | Permission(s) | Scope | Owner |");
  console.log("|---|---|---|---|---|");
  for (const row of rows) {
    const permissions = row.permissions.length
      ? row.permissions.map((permission) => `\`${permission}\``).join("<br>")
      : "—";
    console.log(
      `| \`${row.name}\` | ${row.capability ? `\`${row.capability}\`` : "—"} | ${permissions} | ${row.scope ?? "?"} | ${row.ownerApp || "—"} |`,
    );
  }

  console.log("\n### Permissions\n");
  console.log("| Permission | Scope | Tool(s) |");
  console.log("|---|---|---|");
  for (const [permission, names] of [...byPermission.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(
      `| \`${permission}\` | ${permission.split(":")[3] ?? "?"} | ${names.map((name) => `\`${name}\``).join(", ")} |`,
    );
  }

  const withoutPermission = rows.filter((row) => row.permissions.length === 0);
  console.log(`\n### Tools without declared permission (${withoutPermission.length})\n`);
  for (const row of withoutPermission) console.log(`- \`${row.name}\``);
}

function main(): void {
  if (process.argv.includes("--inventory")) {
    printToolInventory(loadTools());
    process.exit(0);
  }

  const updateBaseline = process.argv.includes("--update-baseline");
  const snapshot: ContractSnapshot = {
    apps: loadApps(),
    tools: loadTools(),
  };
  const findings = runStaticConformance({
    snapshot,
    externalCapabilities: [
      ...PLATFORM_CAPABILITIES.map((cap) => cap.name),
      ...IntelligenceCapabilityRegistry.getInstance()
        .list()
        .map((cap) => cap.name),
    ],
    sources: loadSources(),
    isTestFile,
  });

  const counts = countByRule(findings);
  console.log(
    `[CapabilityContract] ${snapshot.apps.length} app(s), ${snapshot.tools.length} tool(s) — ${findings.length} finding(s) across ${Object.keys(counts).length} rule(s).`,
  );
  for (const [rule, count] of Object.entries(counts).sort()) {
    console.log(`  ${rule}: ${count}`);
  }

  if (updateBaseline) {
    const baseline = buildBaseline(findings, {
      generatedAt: new Date().toISOString().slice(0, 10),
    });
    fs.writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify(baseline, null, 2)}\n`,
      "utf8",
    );
    console.log(
      `[CapabilityContract] baseline updated: ${baseline.entries.length} entr(ies) -> ${toPosix(path.relative(ROOT, BASELINE_PATH))}`,
    );
    process.exit(0);
  }

  const result = applyBaseline(findings, readBaseline());
  if (result.tolerated.length > 0) {
    console.log(
      `[CapabilityContract] ${result.tolerated.length} tolerated by baseline.`,
    );
  }
  if (result.staleEntries.length > 0) {
    console.error(
      `[CapabilityContract] ${result.staleEntries.length} stale baseline entr(ies) — shrink the baseline:`,
    );
    for (const entry of result.staleEntries.slice(0, 20)) {
      console.error(`  - ${entry.rule} ${entry.subject}: ${entry.message}`);
    }
  }
  if (result.newFindings.length > 0) {
    console.error(
      `[CapabilityContract] ${result.newFindings.length} new violation(s):`,
    );
    for (const finding of result.newFindings.slice(0, 50)) {
      console.error(
        `  - ${finding.rule} ${finding.subject}: ${finding.message}`,
      );
    }
  }
  if (result.newFindings.length > 0 || result.staleEntries.length > 0) {
    process.exit(1);
  }
  console.log("[CapabilityContract] OK — no new violation, baseline is exact.");
  process.exit(0);
}

main();
