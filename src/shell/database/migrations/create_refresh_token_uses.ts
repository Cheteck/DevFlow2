import { type Migration, type MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM = "e0088de7ec6e07c83a7075f8b677864c474471a6239d81e797f3df3d3de9be56";
/* checksum:end */

/**
 * shell.mobile.v1.002_create_refresh_token_uses
 *
 * `refresh_token_uses` (audit trail des refresh tokens déjà consommés,
 * anti-rejeu) était créée uniquement par le schéma de test du rotator :
 * en production la rotation échouait sur table absente. Migration
 * additive `IF NOT EXISTS` — idempotente sur les bases déjà migrées.
 */

export const migration: Migration = {
  id: "shell.mobile.v1.002_create_refresh_token_uses",
  checksum: MIGRATION_CHECKSUM,
  up: (context: MigrationContext) => {
    context.schema.createTable(
      "refresh_token_uses",
      (table) => {
        table.text("token").primary();
        table.text("session_id");
        table.text("family_id");
        table.integer("used_at");
      },
      { ifNotExists: true },
    );
    context.schema.createIndex(
      "refresh_token_uses",
      "idx_refresh_token_uses_session",
      ["session_id"],
      { ifNotExists: true },
    );
  },
  downMigration: (context: MigrationContext) => {
    context.schema.dropTable("refresh_token_uses", { ifExists: true });
  },
  resources: ["table:refresh_token_uses"],
};
