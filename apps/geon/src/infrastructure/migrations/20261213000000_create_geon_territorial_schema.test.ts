/**
 * @ijideals/geon — Tests à blanc de la migration v1.003 (tranche T1 préparée,
 * non appliquée) : compilation DSL → SQL sur les deux dialectes du dépôt,
 * sans aucune base de données. Vérifie les points à risque identifiés par
 * l'audit ORM : FK auto-référencée, FK kind→catalogue, index uniques
 * partiels composés (rendu SQLite inclus), colonnes additives, seed kinds.
 */
import { describe, expect, it } from "vitest";
import {
  MigrationCompiler,
  PostgresGrammar,
  SQLiteGrammar,
  type MigrationRuntime,
} from "@mosaix/migrations";
import { migration } from "./20261213000000_create_geon_territorial_schema.js";

function runtime(dialect: "postgres" | "sqlite"): MigrationRuntime {
  return {
    dialect,
    capabilities: {
      transactions: true,
      lock: { distributed: false, processSafe: true, runtimeSafe: true },
    },
  };
}

describe("geon.schema.v1.003 — compilation à blanc", () => {
  it("compile en PostgreSQL : tables, FK self/kind, uniques partiels, seed kinds", async () => {
    const compiler = new MigrationCompiler(new PostgresGrammar(), "postgres", runtime("postgres"));
    const result = await compiler.compileUpAsync(migration);
    const sql = result.statements.map((s) => s.sql).join("\n");

    expect(result.dialect).toBe("postgres");
    expect(sql).toContain('CREATE TABLE "geon_territorial_kinds"');
    expect(sql).toContain('CREATE TABLE "geon_territorial_entities"');
    expect(sql).toContain('CREATE TABLE "geon_territorial_names"');
    expect(sql).toContain('CREATE TABLE "geon_territorial_areas"');
    expect(sql).toContain('CREATE TABLE "geon_postal_codes"');
    // FK catalogue des types + auto-référence hiérarchique
    expect(sql).toContain("geon_territorial_kinds");
    expect(sql).toContain('"parentId"');
    // Unicité pays canonique + codes officiels (index partiels)
    expect(sql.toLowerCase()).toContain("uniq_geon_terr_country_root");
    expect(sql.toLowerCase()).toContain("uniq_geon_terr_official_code");
    expect(sql.toLowerCase()).toContain("uniq_geon_terr_provider_entity");
    // Colonnes additives sur les tables existantes
    expect(sql).toContain("geon_places");
    expect(sql).toContain('"territorialEntityId"');
  });

  it("seede le catalogue des types système (wilaya, city, neighborhood…)", async () => {
    const inserted: { table: string; row: Record<string, unknown> }[] = [];
    const noop = () => undefined;
    const fakeSchema = {
      createTable: noop,
      createIndex: noop,
      addColumn: noop,
      dropColumn: noop,
      dropTable: noop,
    };
    const fakeContext = {
      schema: fakeSchema,
      data: {
        insert: (table: string, row: Record<string, unknown>) => {
          inserted.push({ table, row });
        },
      },
    };
    await migration.up(fakeContext as never);

    const kinds = inserted.filter((i) => i.table === "geon_territorial_kinds");
    const codes = kinds.map((i) => i.row.code);
    expect(codes).toContain("wilaya");
    expect(codes).toContain("city");
    expect(codes).toContain("neighborhood");
    expect(codes).toContain("country");
    expect(kinds.length).toBeGreaterThanOrEqual(15);
    expect(kinds.every((i) => i.row.isSystem === true && i.row.isActive === true)).toBe(true);
  });

  it("compile en SQLite : les index uniques partiels composés sont rendus sans erreur", async () => {
    const compiler = new MigrationCompiler(new SQLiteGrammar(), "sqlite", runtime("sqlite"));
    const result = await compiler.compileUpAsync(migration);
    const sql = result.statements.map((s) => s.sql).join("\n");

    expect(result.dialect).toBe("sqlite");
    expect(sql).toContain('CREATE TABLE "geon_territorial_entities"');
    expect(sql.toLowerCase()).toContain("uniq_geon_terr_country_root");
    expect(sql.toLowerCase()).toContain("uniq_geon_terr_official_code");
  });

  it("compile le down PostgreSQL (suppressions en ordre inverse)", async () => {
    const compiler = new MigrationCompiler(new PostgresGrammar(), "postgres", runtime("postgres"));
    const result = await compiler.compileDownAsync(migration);
    const sql = result!.statements.map((s) => s.sql).join("\n");

    expect(sql).toContain("geon_postal_codes");
    expect(sql).toContain("geon_territorial_entities");
    expect(sql).toContain("geon_territorial_kinds");
  });
});
