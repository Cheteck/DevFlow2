/**
 * @mosaix/media — manifeste de migration (toujours exécuté, hors base).
 *
 * Vérifie l'identité canonique, les resources d'ownership `media.*` et la
 * compilation PostgreSQL du blueprint (schéma dédié, table qualifiée,
 * index qualifié, JSONB, timestamptz, CHECK visibility) sans connexion.
 * Même patron que `trust-migrations.test.ts`.
 */
import { describe, expect, it } from "vitest";

import {
  MigrationCompiler,
  PostgresGrammar,
  parseMigrationId,
} from "@mosaix/migrations";

import {
  MediaPostgresMigrationProvider,
  createMediaMigrations,
} from "./migrations.js";
import {
  MEDIA_TABLES_MIGRATION_ID,
  MIGRATION_CHECKSUM,
} from "./migrations/20261210100000_create_media_tables.js";

const runtime = {
  dialect: "postgres" as const,
  capabilities: {
    transactions: true,
    lock: { distributed: true, processSafe: true, runtimeSafe: true },
  },
};

describe("MediaPostgresMigrationProvider", () => {
  it("déclare l'identité canonique media.assets.v1.001 et l'ownership media.*", () => {
    const provider = new MediaPostgresMigrationProvider();
    expect(provider.ownerId()).toBe("media");

    const migrations = provider.migrations();
    expect(migrations).toHaveLength(1);
    expect(createMediaMigrations()).toEqual(migrations);

    const [migration] = migrations;
    expect(migration!.id).toBe(MEDIA_TABLES_MIGRATION_ID);
    expect(migration!.id).toBe("media.assets.v1.001_create_media_tables");
    expect(parseMigrationId(migration!.id)).toMatchObject({
      owner: "media",
      module: "assets",
      version: "v1",
      sequence: 1,
      name: "create_media_tables",
    });
    expect(migration!.resources).toEqual(["table:media.assets"]);
    expect(migration!.checksum).toBe(MIGRATION_CHECKSUM);
    expect(migration!.checksum).toMatch(/^[0-9a-f]{64}$/);
  });

  it("compile en PostgreSQL : schéma media, table qualifiée, JSONB, timestamptz, CHECK visibility, index owner/tenant", async () => {
    const [migration] = new MediaPostgresMigrationProvider().migrations();
    const compiler = new MigrationCompiler(
      new PostgresGrammar(),
      "postgres",
      runtime,
    );

    const up = await compiler.compileUpAsync(migration!);
    const sql = up.statements.map((s) => s.sql).join("\n");

    expect(sql).toContain('CREATE SCHEMA IF NOT EXISTS "media"');
    expect(sql).toContain('CREATE TABLE "media"."assets"');
    expect(sql).toContain('"id" TEXT PRIMARY KEY');
    expect(sql).toContain('"owner_namespace" TEXT NOT NULL');
    expect(sql).toContain('"tenant_id" TEXT NOT NULL');
    expect(sql).toContain('"size_bytes" BIGINT NOT NULL');
    expect(sql).toContain('"variants" JSONB NOT NULL');
    expect(sql).toContain('"provenance" JSONB NOT NULL');
    expect(sql).toContain('"visibility" TEXT');
    expect(sql).toContain(`CHECK ("visibility" IN ('public', 'private'))`);
    expect(sql).toContain('"deleted_at" TIMESTAMP WITH TIME ZONE');
    expect(sql).toContain('"created_at" TIMESTAMP WITH TIME ZONE');
    expect(sql).toContain(
      'CREATE INDEX IF NOT EXISTS "idx_media_assets_owner_tenant" ON "media"."assets" ("tenant_id", "owner_namespace", "owner_type", "owner_id")',
    );

    const down = await compiler.compileDownAsync(migration!);
    const downSql = down.statements.map((s) => s.sql).join("\n");
    expect(downSql).toContain('DROP TABLE IF EXISTS "media"."assets"');
  });
});
