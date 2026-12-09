import { RuleTester } from "eslint";
import tsParser from "@typescript-eslint/parser";
import { describe, expect, it } from "vitest";
import plugin from "../index.mjs";

const tsLanguage = { languageOptions: { parser: tsParser } };

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 2022, sourceType: "module" },
});

const drv = [{ rootPath: "/repo" }];
const sql = [{ rootPath: "/repo", checkSql: true }];

describe("mosaix/no-bypass-orm — drivers", () => {
  it("interdit les drivers directs hors adapters habilités", () => {
    ruleTester.run("no-bypass-orm-drivers", plugin.rules["no-bypass-orm"]!, {
      valid: [
        { code: `import { Pool } from "pg";`, filename: "/repo/packages/adapters/database-postgres/src/index.ts", options: drv },
        { code: `import { DatabaseSync } from "node:sqlite";`, filename: "/repo/packages/adapters/database-sqlite/src/index.ts", options: drv },
        { code: `import { Pool } from "pg";`, filename: "/repo/packages/events/src/outbox.test.ts", options: drv },
        { code: `import { DatabasePort } from "@mosaix/ports-database";`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: drv },
      ],
      invalid: [
        { code: `import { Pool } from "pg";`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: drv, errors: [{ messageId: "directDriver" }] },
        { code: `import { Pool as P } from "pg";`, filename: "/repo/packages/core/src/db.ts", options: drv, errors: [{ messageId: "directDriver" }] },
        { code: `import { DatabaseSync } from "node:sqlite";`, filename: "/repo/src/shell/database-bootstrap.ts", options: drv, errors: [{ messageId: "directDriver" }] },
        { code: `await import("better-sqlite3");`, filename: "/repo/apps/commerce/src/index.ts", options: drv, errors: [{ messageId: "directDriver" }] },
        { code: `const db = require("kysely");`, filename: "/repo/packages/server/src/start.ts", options: drv, errors: [{ messageId: "directDriver" }] },
        { code: `export { Pool } from "pg";`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: drv, errors: [{ messageId: "directDriver" }] },
      ],
    });
    expect(true).toBe(true);
  });
});

describe("mosaix/no-bypass-orm — imports ORM profonds et symboles SDK (remédiation)", () => {
  it("interdit les imports profonds @mosaix/orm/* et les symboles ORM via le SDK", () => {
    ruleTester.run("no-bypass-orm-deep", plugin.rules["no-bypass-orm"]!, {
      valid: [
        { code: `import { Repository } from "@mosaix/orm";`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: drv },
        { code: `import { Router } from "@mosaix/sdk";`, filename: "/repo/apps/commerce/src/domain/order.ts", options: drv },
      ],
      invalid: [
        { code: `import { QueryBuilder } from "@mosaix/orm/src/query-builder.js";`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: drv, errors: [{ messageId: "deepOrmImport" }] },
        { code: `import { Model } from "@mosaix/sdk";`, filename: "/repo/apps/commerce/src/domain/order.ts", options: drv, errors: [{ messageId: "sdkOrmSymbol" }] },
        { code: `import { Repository } from "@mosaix/sdk";`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: drv, errors: [{ messageId: "sdkOrmSymbol" }] },
      ],
    });
    expect(true).toBe(true);
  });

  it("interdit traducteurs locaux de placeholders et casts DatabasePort forcés", () => {
    ruleTester.run("no-bypass-orm-local", plugin.rules["no-bypass-orm"]!, {
      valid: [
        { code: `sql.replace(/_/g, "-")`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: drv },
        // Adapter habilité : la traduction ?→$n reste transitoirement son rôle.
        { code: `sql.replace(/\\?/g, () => "$1")`, filename: "/repo/packages/adapters/database-postgres/src/index.ts", options: drv },
        { code: `const x = y as unknown as string;`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: drv, ...tsLanguage },
      ],
      invalid: [
        { code: `sql.replace(/\\?/g, () => "$1")`, filename: "/repo/apps/subscription/src/infrastructure/coupon-repository.ts", options: drv, errors: [{ messageId: "placeholderTranslator" }] },
        { code: `const r = new Repository(txConn as unknown as DatabasePort, M);`, filename: "/repo/apps/demo/src/infrastructure/repo.ts", options: drv, errors: [{ messageId: "txCast" }], ...tsLanguage },
      ],
    });
    expect(true).toBe(true);
  });
});

describe("mosaix/no-bypass-orm — SQL littéral (checkSql)", () => {
  it("DatabasePort.query/execute par variable = légitime ; littéral = signalé", () => {
    ruleTester.run("no-bypass-orm-sql", plugin.rules["no-bypass-orm"]!, {
      valid: [
        // SQL généré (QueryBuilder.toSQL) -> variable : contrat officiel, pas un bypass
        { code: `const { sql, params } = qb.toSQL(); await db.execute(sql, params);`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: sql },
        // Collision de nom : un const sql template ailleurs dans le fichier ne doit
        // pas transformer un sql issu de qb.toSQL() en faux positif (portée ignorée).
        {
          code: `function a(db){ const sql = "SELECT 1"; return db; } function b(db, qb){ const { sql, params } = qb.toSQL(); return db.query(sql, params); }`,
          filename: "/repo/apps/geon/src/infrastructure/postgres-repository.ts",
          options: sql,
        },
        { code: `await db.query(sql, params);`, filename: "/repo/apps/commerce/src/domain/order.ts", options: sql },
        // méthode homonyme sans SQL littéral
        { code: `router.execute("init");`, filename: "/repo/apps/commerce/src/domain/order.ts", options: sql },
        // allowlist ciblée : sonde de santé api-dispatcher
        { code: `await db.query("SELECT 1 AS health_check");`, filename: "/repo/src/server/api-dispatcher.ts", options: [{ rootPath: "/repo", checkSql: true, sqlAllowFiles: ["src/server/api-dispatcher.ts"] }] },
      ],
      invalid: [
        { code: `await db.query("SELECT * FROM orders WHERE id = ?");`, filename: "/repo/apps/commerce/src/domain/order.ts", options: sql, errors: [{ messageId: "rawSql" }] },
        { code: "await db.execute(`INSERT INTO t VALUES (?)`);", filename: "/repo/apps/solara/src/application/social.service.ts", options: sql, errors: [{ messageId: "rawSql" }] },
        { code: `await tx.execute("BEGIN");`, filename: "/repo/apps/citadelle/src/infrastructure/postgres-mfa-repository.ts", options: sql, errors: [{ messageId: "rawSql" }] },
        { code: `await db.raw("DELETE FROM t");`, filename: "/repo/src/server/routes/x.ts", options: sql, errors: [{ messageId: "rawSql" }] },
        // Concaténation commençant par un littéral SQL.
        { code: `await db.query("SELECT * FROM t WHERE x = " + param);`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: sql, errors: [{ messageId: "rawSql" }] },
        // Constante locale SQL du même fichier.
        { code: `const q = "SELECT * FROM t"; await db.query(q);`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: sql, errors: [{ messageId: "rawSql" }] },
        // Tagged templates.
        { code: "await db.query`SELECT * FROM t`;", filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: sql, errors: [{ messageId: "rawSql" }] },
        { code: "await sql`DELETE FROM t`;", filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: sql, errors: [{ messageId: "rawSql" }] },
        { code: `await db.execute("RELEASE SAVEPOINT s1");`, filename: "/repo/packages/adapters/database-postgres/src/index.ts", options: sql, errors: [{ messageId: "rawSql" }] },
      ],
    });
    expect(true).toBe(true);
  });

  it("E4b portées et réassignations : blocs, var fonctionnel, AssignmentExpression", () => {
    ruleTester.run("no-bypass-orm-scopes", plugin.rules["no-bypass-orm"]!, {
      valid: [
        // Réassignation vers du SQL généré : l'ancienne valeur littérale est empoisonnée.
        { code: `let sql = "SELECT * FROM t"; sql = build(); await db.query(sql);`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: sql },
        // Constante SQL confinée à un bloc masquant une variable externe propre :
        // après le bloc, la valeur externe (générée) est restaurée.
        { code: `const sql = build(); { const sql = "SELECT * FROM t"; } await db.query(sql);`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: sql },
        // Réassignation depuis un bloc vers la variable externe propriétaire.
        { code: `let sql = "SELECT * FROM t"; { sql = build(); } await db.query(sql);`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: sql },
        // Affectation composée : empoisonnement systématique.
        { code: `let sql = "SELECT * FROM t"; sql += suffix; await db.query(sql);`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: sql },
      ],
      invalid: [
        // Réassignation vers un littéral SQL : signalée.
        { code: `let q = "noop"; q = "SELECT * FROM t"; await db.query(q);`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: sql, errors: [{ messageId: "rawSql" }] },
        // Constante SQL utilisée dans son propre bloc : signalée.
        { code: `{ const q = "SELECT * FROM t"; await db.query(q); }`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: sql, errors: [{ messageId: "rawSql" }] },
        // var a portée fonctionnelle : déclarée dans le bloc, visible après -> signalée.
        { code: `{ var q = "SELECT * FROM t"; } await db.query(q);`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: sql, errors: [{ messageId: "rawSql" }] },
      ],
    });
    expect(true).toBe(true);
  });

  it("baseline ratchet : jusqu'à max sites tolérés par fichier, le suivant est une erreur", () => {
    const baseline = [{ rootPath: "/repo", checkSql: true, sqlBaseline: [{ file: "apps/demo/src/infrastructure/legacy.ts", max: 1 }] }];
    ruleTester.run("no-bypass-orm-baseline", plugin.rules["no-bypass-orm"]!, {
      valid: [
        { code: `await db.query("SELECT 1");`, filename: "/repo/apps/demo/src/infrastructure/legacy.ts", options: baseline },
        // Autre fichier : la baseline ne s'applique pas.
        { code: `await db.query(sqlVar);`, filename: "/repo/apps/demo/src/infrastructure/other.ts", options: baseline },
      ],
      invalid: [
        {
          code: `await db.query("SELECT 1"); await db.query("SELECT 2");`,
          filename: "/repo/apps/demo/src/infrastructure/legacy.ts",
          options: baseline,
          errors: [{ messageId: "rawSql" }],
        },
        {
          code: `await db.query("SELECT 1");`,
          filename: "/repo/apps/demo/src/infrastructure/other.ts",
          options: baseline,
          errors: [{ messageId: "rawSql" }],
        },
      ],
    });
    expect(true).toBe(true);
  });
});
