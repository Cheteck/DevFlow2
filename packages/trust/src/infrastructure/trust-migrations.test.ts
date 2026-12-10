/**
 * @mosaix/trust — manifeste de migration (toujours exécuté, hors base).
 *
 * Vérifie l'identité canonique, les resources d'ownership `trust.*` et la
 * compilation PostgreSQL du blueprint (schéma dédié, tables qualifiées,
 * FK qualifiées, index qualifiés) sans aucune connexion.
 */
import { describe, expect, it } from "vitest";

import {
  MigrationCompiler,
  PostgresGrammar,
  parseMigrationId,
} from "@mosaix/migrations";

import {
  TrustPostgresMigrationProvider,
  createTrustMigrations,
} from "./migrations.js";
import {
  MIGRATION_CHECKSUM,
  TRUST_TABLES_MIGRATION_ID,
} from "./migrations/20261210090000_create_trust_tables.js";

const runtime = {
  dialect: "postgres" as const,
  capabilities: {
    transactions: true,
    lock: { distributed: true, processSafe: true, runtimeSafe: true },
  },
};

describe("TrustPostgresMigrationProvider", () => {
  it("déclare l'identité canonique trust.statements.v1.001 et l'ownership trust.*", () => {
    const provider = new TrustPostgresMigrationProvider();
    expect(provider.ownerId()).toBe("trust");

    const migrations = provider.migrations();
    expect(migrations).toHaveLength(1);
    expect(createTrustMigrations()).toEqual(migrations);

    const [migration] = migrations;
    expect(migration!.id).toBe(TRUST_TABLES_MIGRATION_ID);
    expect(migration!.id).toBe("trust.statements.v1.001_create_trust_tables");
    expect(parseMigrationId(migration!.id)).toMatchObject({
      owner: "trust",
      module: "statements",
      version: "v1",
      sequence: 1,
      name: "create_trust_tables",
    });
    expect(migration!.resources).toEqual([
      "table:trust.statements",
      "table:trust.challenges",
      "table:trust.journal",
    ]);
    expect(migration!.checksum).toBe(MIGRATION_CHECKSUM);
    expect(migration!.checksum).toMatch(/^[0-9a-f]{64}$/);
  });

  it("compile en PostgreSQL : schéma trust, tables/FK/index qualifiés, BIGINT seq, JSONB, timestamptz", async () => {
    const [migration] = new TrustPostgresMigrationProvider().migrations();
    const compiler = new MigrationCompiler(new PostgresGrammar(), "postgres", runtime);

    const up = await compiler.compileUpAsync(migration!);
    const sql = up.statements.map((s) => s.sql).join("\n");

    expect(sql).toContain('CREATE SCHEMA IF NOT EXISTS "trust"');
    expect(sql).toContain('CREATE TABLE "trust"."statements"');
    expect(sql).toContain('CREATE TABLE "trust"."challenges"');
    expect(sql).toContain('CREATE TABLE "trust"."journal"');
    expect(sql).toContain('"evidence" JSONB');
    expect(sql).toContain('"provenance" JSONB');
    expect(sql).toContain('"observed_at" TIMESTAMP WITH TIME ZONE');
    expect(sql).toContain('"expires_at" TIMESTAMP WITH TIME ZONE');
    expect(sql).toContain('"seq" BIGINT PRIMARY KEY');
    expect(sql).toContain('"hash" TEXT NOT NULL UNIQUE');
    expect(sql).toContain('REFERENCES "trust"."statements" ("id")');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS "idx_trust_statements_subject" ON "trust"."statements" ("subject_namespace", "subject_type", "subject_id")');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS "idx_trust_statements_supersedes" ON "trust"."statements" ("supersedes_id")');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS "idx_trust_challenges_statement" ON "trust"."challenges" ("statement_id")');

    const down = await compiler.compileDownAsync(migration!);
    const downSql = down.statements.map((s) => s.sql).join("\n");
    expect(downSql).toContain('DROP TABLE IF EXISTS "trust"."journal"');
    expect(downSql).toContain('DROP TABLE IF EXISTS "trust"."challenges"');
    expect(downSql).toContain('DROP TABLE IF EXISTS "trust"."statements"');
  });
});
