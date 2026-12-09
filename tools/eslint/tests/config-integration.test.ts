import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * Preuve d'intégration contre la vraie eslint.config.mjs du repo :
 * lintText avec un filePath virtuel (le fichier n'a pas besoin d'exister —
 * la résolution du plugin est un calcul de chemins + l'index package.json,
 * aucun dist/ requis). Couvre les jalons 1 et 2 de l'audit :
 *  1. les anciennes interdictions (bloc serveur) sont reproduites ;
 *  2. les angles morts de l'ancien système sont désormais détectés.
 */
const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const eslint = new ESLint({ cwd: repoRoot });

// Premier lintText = chargement complet de la config (scan workspace +
// presets TS) : chauffer une fois avec un budget large dédié.
beforeAll(async () => {
  await eslint.lintText("export const warmup = 1;", { filePath: join(repoRoot, "src/server/__warmup.ts") });
}, 120000);

async function lint(code: string, rel: string) {
  const [result] = await eslint.lintText(code, { filePath: join(repoRoot, rel) });
  return result?.messages ?? [];
}
const has = (msgs: Awaited<ReturnType<typeof lint>>, ruleId: string) =>
  msgs.some((m) => m.ruleId === ruleId);

describe("config réelle — jalon 1 (anciennes protections reproduites)", () => {
  it("src/server -> interne BAC interdit (statique)", async () => {
    const msgs = await lint(
      `import { u } from "../../apps/citadelle/src/domain/user-service.js"; console.log(u);`,
      "src/server/__integration_probe.ts",
    );
    expect(has(msgs, "mosaix/element-types")).toBe(true);
  });

  it("src/server -> composition root BAC autorisé", async () => {
    const msgs = await lint(
      `import { u } from "../../apps/citadelle/src/composition-root.js"; console.log(u);`,
      "src/server/__integration_probe.ts",
    );
    expect(msgs.filter((m) => m.ruleId === "mosaix/element-types")).toEqual([]);
  });

  it("src/server -> routes BAC interdit (trou de l'ancien bloc)", async () => {
    const msgs = await lint(
      `import { u } from "../../apps/experience-manager/src/routes/profiles.get.js"; console.log(u);`,
      "src/server/__integration_probe.ts",
    );
    expect(has(msgs, "mosaix/element-types")).toBe(true);
  });
});

describe("config réelle — jalon 2 (angles morts désormais détectés)", () => {
  it("src/shell -> infrastructure BAC (hors migrations) interdit", async () => {
    const msgs = await lint(
      `import { repo } from "../../apps/beam/src/infrastructure/beam-repository.js"; console.log(repo);`,
      "src/shell/__integration_probe.ts",
    );
    expect(has(msgs, "mosaix/element-types")).toBe(true);
  });

  it("src/server -> modules de migration BAC autorisés (descripteurs declaratifs, arbitrage B)", async () => {
    const msgs = await lint(
      `import { mig } from "../../apps/beam/src/infrastructure/migrations/20240101_create_tables.js"; console.log(mig);`,
      "src/server/__integration_probe.ts",
    );
    expect(msgs.filter((m) => m.ruleId === "mosaix/element-types")).toEqual([]);
  });

  it("packages/cli -> src/shell interdit", async () => {
    const msgs = await lint(
      `import { seed } from "../../../../src/shell/seeders/database-seeder.js"; console.log(seed);`,
      "packages/cli/src/commands/__integration_probe.ts",
    );
    expect(has(msgs, "mosaix/element-types")).toBe(true);
  });

  it("domain -> @mosaix/orm direct interdit, via façade SDK (Model) aussi", async () => {
    const direct = await lint(
      `import { Repository } from "@mosaix/orm"; console.log(Repository);`,
      "apps/commerce/src/domain/__integration_probe.ts",
    );
    expect(has(direct, "mosaix/element-types")).toBe(true);
    const facade = await lint(
      `import { Model } from "@mosaix/sdk"; console.log(Model);`,
      "apps/commerce/src/domain/__integration_probe.ts",
    );
    expect(has(facade, "mosaix/element-types")).toBe(true);
  });

  it("driver pg direct interdit hors adapter ; node:sqlite confiné à son adapter", async () => {
    const bad = await lint(
      `import { Pool } from "pg"; console.log(Pool);`,
      "apps/commerce/src/infrastructure/__integration_probe.ts",
    );
    expect(has(bad, "mosaix/no-bypass-orm")).toBe(true);
    const ok = await lint(
      `import { Pool } from "pg"; console.log(Pool);`,
      "packages/adapters/database-postgres/src/__integration_probe.ts",
    );
    expect(has(ok, "mosaix/no-bypass-orm")).toBe(false);
  });

  it("new InMemory* détecté aussi en .tsx (ancien trou)", async () => {
    const msgs = await lint(
      `const x = new InMemoryThingStore(); console.log(x);`,
      "apps/commerce/src/domain/__integration_probe.tsx",
    );
    expect(has(msgs, "no-restricted-syntax")).toBe(true);
  });

  it("ratchet ORM : SQL littéral = error (sévérité 2) en infrastructure et en zone catch-all", async () => {
    const infra = await lint(
      `declare const db: { query(s: string): Promise<unknown> }; await db.query("SELECT * FROM t");`,
      "apps/commerce/src/infrastructure/__integration_probe.ts",
    );
    const infraHit = infra.find((m) => m.ruleId === "mosaix/no-bypass-orm" && m.messageId === "rawSql");
    expect(infraHit?.severity).toBe(2);

    const pkg = await lint(
      `declare const db: { query(s: string): Promise<unknown> }; await db.query("DELETE FROM t");`,
      "packages/core/src/__integration_probe.ts",
    );
    const pkgHit = pkg.find((m) => m.ruleId === "mosaix/no-bypass-orm" && m.messageId === "rawSql");
    expect(pkgHit?.severity).toBe(2);
  });

  it("frontière DatabasePort : interdit en présentation, autorisé en infrastructure", async () => {
    const presentation = await lint(
      `import type { DatabasePort } from "@mosaix/ports-database"; declare const db: DatabasePort; void db;`,
      "apps/citadelle/src/presentation/__integration_probe.ts",
    );
    const hit = presentation.find(
      (m) => m.ruleId === "mosaix/no-bypass-orm" && m.messageId === "directDatabasePort",
    );
    expect(hit?.severity).toBe(2);

    const infra = await lint(
      `import type { DatabasePort } from "@mosaix/ports-database"; declare const db: DatabasePort; void db;`,
      "apps/citadelle/src/infrastructure/__integration_probe.ts",
    );
    expect(
      infra.some((m) => m.ruleId === "mosaix/no-bypass-orm" && m.messageId === "directDatabasePort"),
    ).toBe(false);
  });

  it("lib Provider (pino) interdite hors adapter propriétaire", async () => {
    const msgs = await lint(
      `import pino from "pino"; console.log(pino);`,
      "packages/core/src/__integration_probe.ts",
    );
    expect(has(msgs, "no-restricted-imports")).toBe(true);
  });
});
