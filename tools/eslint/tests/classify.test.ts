import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildWorkspaceIndex,
  classifyPath,
  evaluateImport,
  globMatch,
  resolveSpecifier,
} from "../classify.mjs";
import { EXCEPTIONS, MATRIX, PACKAGE_TYPES } from "../architecture-data.mjs";

const syntheticIndex = {
  byName: {
    "@mosaix/types": { dir: "packages/types", subpaths: ["."] },
    "@mosaix/contracts": { dir: "packages/contracts", subpaths: [".", "./bac"] },
    "@mosaix/ports-database": { dir: "packages/ports/database", subpaths: ["."] },
    "@mosaix/ports-logging": { dir: "packages/ports/logging", subpaths: ["."] },
    "@mosaix/database": {
      dir: "packages/database",
      subpaths: [".", "./sql"],
      targets: {
        ".": "./src/index.ts",
        "./sql": { types: "./src/sql/index.d.ts", import: "./src/sql/index.ts", default: "./dist/sql.js" },
      },
    },
    "@mosaix/ui": {
      dir: "packages/ui",
      subpaths: [".", "./components/*"],
      targets: { ".": "./src/index.ts", "./components/*": "./src/components/*/index.ts" },
    },
    "@mosaix/evil": {
      dir: "packages/evil",
      subpaths: ["."],
      targets: { ".": "./../../../etc/passwd" },
    },
    "@mosaix/orm": { dir: "packages/orm", subpaths: ["."] },
    "@mosaix/sdk": { dir: "packages/sdk", subpaths: ["."] },
    "@ijideals/commerce": { dir: "apps/commerce", subpaths: ["."] },
    "@ijideals/citadelle": { dir: "apps/citadelle", subpaths: ["."] },
  },
  byDir: {
    "packages/types": "@mosaix/types",
    "packages/contracts": "@mosaix/contracts",
    "packages/ports/database": "@mosaix/ports-database",
    "packages/ports/logging": "@mosaix/ports-logging",
    "packages/database": "@mosaix/database",
    "packages/ui": "@mosaix/ui",
    "packages/evil": "@mosaix/evil",
    "packages/orm": "@mosaix/orm",
    "packages/sdk": "@mosaix/sdk",
    "apps/commerce": "@ijideals/commerce",
    "apps/citadelle": "@ijideals/citadelle",
  },
};

const ctx = { index: syntheticIndex, packageTypes: PACKAGE_TYPES, matrix: MATRIX, exceptions: EXCEPTIONS };

describe("globMatch", () => {
  it("matche ** multi-segments et * intra-segment", () => {
    expect(globMatch("apps/*/src/domain/**", "apps/solara/src/domain/models/user.ts")).toBe(true);
    expect(globMatch("apps/*/src/domain/**", "apps/solara/src/infrastructure/x.ts")).toBe(false);
    expect(globMatch("**/*.test.ts", "packages/core/src/kernel.test.ts")).toBe(true);
    expect(globMatch("packages/server/src/start-mosaix.ts", "packages/server/src/start-mosaix.ts")).toBe(true);
  });
});

describe("classifyPath — identité par segments", () => {
  const cases: Array<[string, string, string | null]> = [
    ["packages/adapters/cache-redis/src/index.ts", "adapter", "packages/adapters/cache-redis"],
    ["packages/ports/database/src/index.ts", "port", "packages/ports/database"],
    ["packages/orm/src/repository.ts", "primitive", "packages/orm"],
    ["packages/server/src/start-mosaix.ts", "runtime-entry", "packages/server"],
    ["packages/sdk/src/index.ts", "sdk", "packages/sdk"],
    ["packages/cli/src/run.ts", "dev-tooling", "packages/cli"],
    ["apps/solara/src/domain/models/user.ts", "app-domain", "apps/solara"],
    ["apps/solara/src/application/social.service.ts", "app-application", "apps/solara"],
    ["apps/solara/src/infrastructure/repo.ts", "app-infrastructure", "apps/solara"],
    ["apps/solara/src/infrastructure/migrations.ts", "app-public", "apps/solara"],
    ["apps/solara/src/infrastructure/migrations/20260926093000_create_social_tables.ts", "app-public", "apps/solara"],
    ["apps/portfolio/src/infrastructure/migrations/20261010080000_normalize_pim_to_dedicated_tables.ts", "app-public", "apps/portfolio"],
    ["apps/solara/src/composition-root.ts", "app-public", "apps/solara"],
    ["apps/solara/src/composition-root.js", "app-public", "apps/solara"],
    ["apps/solara/src/index.ts", "app-public", "apps/solara"],
    ["apps/solara/src/routes/feed.get.ts", "app-general", "apps/solara"],
    ["apps/citadelle/frontend/src/index.ts", "app-general", "apps/citadelle"],
    ["src/server/routes/mcp-routes.ts", "server", null],
    ["src/shell/http-pipeline.ts", "project-shell", null],
    ["src/start.ts", "server", null],
    ["bootstrap/app.ts", "project-shell", null],
    ["scripts/validate-manifests.ts", "exempt", null],
    ["tests/architecture/x.test.ts", "exempt", null],
    ["bacs/payment-processing/src/infrastructure/repo.ts", "legacy-bac", "bacs/payment-processing"],
  ];
  it.each(cases)("classifie %s -> %s", (rel, type, packageDir) => {
    const c = classifyPath(rel, syntheticIndex, PACKAGE_TYPES);
    expect(c.type).toBe(type);
    if (packageDir) expect(c.packageDir).toBe(packageDir);
  });

  it("retient l'identité du BAC", () => {
    const c = classifyPath("apps/solara/src/domain/x.ts", syntheticIndex, PACKAGE_TYPES);
    expect(c.bac).toBe("solara");
    expect(c.packageName).toBe("@ijideals/solara");
  });
});

describe("resolveSpecifier — type d'entrée public/interne", () => {
  it("bare racine = public", () => {
    const r = resolveSpecifier("apps/solara/src/domain/x.ts", "@mosaix/orm", syntheticIndex, PACKAGE_TYPES);
    expect(r.kind).toBe("bare");
    expect(r.entryType).toBe("public");
    expect(r.target?.packageName).toBe("@mosaix/orm");
    expect(r.target?.type).toBe("primitive");
  });

  it("bare sous-chemin déclaré = public (@mosaix/database/sql)", () => {
    const r = resolveSpecifier("packages/server/src/start.ts", "@mosaix/database/sql", syntheticIndex, PACKAGE_TYPES);
    expect(r.declared).toBe(true);
    expect(r.entryType).toBe("public");
  });

  it("E4c cible réelle d'export : condition import prioritaire, targetRel du fichier déclaré", () => {
    const r = resolveSpecifier("packages/server/src/start.ts", "@mosaix/database/sql", syntheticIndex, PACKAGE_TYPES);
    expect(r.targetRel).toBe("packages/database/src/sql/index.ts");
    expect(r.target?.packageName).toBe("@mosaix/database");
  });

  it("E4c wildcard instancié vers la cible réelle", () => {
    const r = resolveSpecifier("apps/commerce/src/domain/x.ts", "@mosaix/ui/components/Button", syntheticIndex, PACKAGE_TYPES);
    expect(r.declared).toBe(true);
    expect(r.entryType).toBe("public");
    expect(r.targetRel).toBe("packages/ui/src/components/Button/index.ts");
    expect(r.target?.type).toBe("utility");
  });

  it("E4c traversal dans un suffixe wildcard : jamais instancié, non déclaré", () => {
    const r = resolveSpecifier("apps/commerce/src/domain/x.ts", "@mosaix/ui/components/../secret", syntheticIndex, PACKAGE_TYPES);
    expect(r.declared).toBe(false);
    expect(r.entryType).toBe("internal");
    expect(r.targetRel).toBe("packages/ui/src/index.ts");
  });

  it("E4c cible sortant du package : rejetée, repli sur l'entrée du package", () => {
    const r = resolveSpecifier("apps/commerce/src/domain/x.ts", "@mosaix/evil", syntheticIndex, PACKAGE_TYPES);
    expect(r.targetRel).toBe("packages/evil/src/index.ts");
  });

  it("bare sous-chemin non déclaré = interne/profond", () => {
    const r = resolveSpecifier("apps/solara/src/infrastructure/x.ts", "@mosaix/orm/src/repository.js", syntheticIndex, PACKAGE_TYPES);
    expect(r.declared).toBe(false);
    expect(r.entryType).toBe("internal");
  });

  it("relatif .js résolu par calcul de chemin (sans fs)", () => {
    const r = resolveSpecifier("src/server/wiring.ts", "../../apps/citadelle/src/composition-root.js", syntheticIndex, PACKAGE_TYPES);
    expect(r.kind).toBe("relative");
    expect(r.target?.type).toBe("app-public");
    expect(r.target?.bac).toBe("citadelle");
  });

  it("package workspace inconnu = unknown-workspace (pas externe silencieux)", () => {
    const r = resolveSpecifier("src/server/start.ts", "@mosaix/gateway", syntheticIndex, PACKAGE_TYPES);
    expect(r.kind).toBe("unknown-workspace");
  });

  it("dépendance externe npm = external", () => {
    const r = resolveSpecifier("packages/orm/src/x.ts", "zod", syntheticIndex, PACKAGE_TYPES);
    expect(r.kind).toBe("external");
  });
});

describe("evaluateImport — matrice", () => {
  it("même package : toujours autorisé", () => {
    expect(evaluateImport("packages/orm/src/repository.ts", "./query-builder.js", ctx)).toBeNull();
    expect(evaluateImport("packages/orm/src/repository.ts", "@mosaix/orm", ctx)).toBeNull();
  });

  it("exception ciblée contracts -> ports-logging", () => {
    expect(evaluateImport("packages/contracts/src/bac/bac-contract.ts", "@mosaix/ports-logging", ctx)).toBeNull();
  });

  it("domain -> orm = forbiddenType", () => {
    const v = evaluateImport("apps/solara/src/domain/models/user.ts", "@mosaix/orm", ctx);
    expect(v?.messageId).toBe("forbiddenType");
  });

  it("inter-BAC = crossBac, même via l'entrée publique", () => {
    const v = evaluateImport("apps/commerce/src/infrastructure/x.ts", "@ijideals/citadelle", ctx);
    expect(v?.messageId).toBe("crossBac");
  });

  it("scripts = zone exempte (outillage dev)", () => {
    expect(evaluateImport("scripts/seed.ts", "../packages/adapters/database-postgres/src/index.js", ctx)).toBeNull();
  });
});

describe("buildWorkspaceIndex — workspace réel", () => {
  const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));

  it("indexe les packages réels (sans build ni dist)", () => {
    const index = buildWorkspaceIndex(repoRoot, PACKAGE_TYPES);
    expect(index.byName["@mosaix/orm"]?.dir).toBe("packages/orm");
    expect(index.byName["@mosaix/database"]?.subpaths).toContain("./sql");
    expect(index.byName["@mosaix/server"]?.dir).toBe("packages/server");
  });

  it("aucun package top-level réel sans couche assignée", () => {
    const index = buildWorkspaceIndex(repoRoot, PACKAGE_TYPES);
    expect(index.unclassified).toEqual([]);
  });

  it("identité ambiguë : échec explicite", () => {
    const tmp = mkdtempSync(join(tmpdir(), "mosaix-index-"));
    try {
      for (const dir of ["packages/a", "packages/b"]) {
        mkdirSync(join(tmp, ...dir.split("/")), { recursive: true });
        writeFileSync(join(tmp, ...dir.split("/"), "package.json"), JSON.stringify({ name: "@mosaix/doublon" }));
      }
      expect(() => buildWorkspaceIndex(tmp, PACKAGE_TYPES)).toThrow(/ambiguë/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
