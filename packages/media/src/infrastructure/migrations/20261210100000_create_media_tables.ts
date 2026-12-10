import type { Migration, MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM = "0dc2e10b1ad992e45ef02ecbf47ef7ee0032cf52ebe8e54055f3c80794d51e3f";
/* checksum:end */

/**
 * media.assets.v1.001_create_media_tables — Media-2 lot 3B (ADR-0055).
 *
 * Creates the dedicated `media` schema and its single table:
 * - `media.assets` — generic media metadata (the package's own
 *   `MediaMetadataStore` port): owner subject decomposed into
 *   namespace/type/id columns, tenant, MIME and byte size, the full
 *   `variants` and `provenance` shapes as JSONB, visibility guarded by
 *   an inline CHECK, and the tombstone column `deleted_at` (NULL while
 *   the asset is live). `created_at` is derived at insert time from
 *   `provenance.at` when it parses as a date (NULL otherwise); the
 *   JSONB `provenance` column remains the authoritative, verbatim
 *   record — the asset is reconstructed field by field from these
 *   columns, never from `created_at`.
 *
 * Ownership follows the BAC matrix convention (`table:<schema>.<table>`,
 * cf. `trust.statements.v1.001` resources): this migration owns exactly
 * `media.assets`.
 *
 * The owner/tenant index is declared through a qualified `createIndex`
 * call, NOT inside `createTable` (same verified convention as Trust:
 * indexes declared in the table builder compile to unqualified
 * `ON "table"` statements that fail outside the schema search_path).
 *
 * No `legacyChecksums`: this is a new migration, never applied under a
 * historical identity.
 */

export const MEDIA_TABLES_MIGRATION_ID = "media.assets.v1.001_create_media_tables";

export const migration: Migration = {
  id: MEDIA_TABLES_MIGRATION_ID,
  checksum: MIGRATION_CHECKSUM,
  resources: ["table:media.assets"],
  up: (context: MigrationContext) => {
    context.schema.createSchema("media");

    context.schema.createTable(
      "assets",
      (table) => {
        table.text("id").primary();
        table.text("owner_namespace");
        table.text("owner_type");
        table.text("owner_id");
        table.text("tenant_id");
        table.text("mime");
        table.bigInteger("size_bytes");
        table.json("variants");
        table.json("provenance");
        table
          .text("visibility")
          .check(`"visibility" IN ('public', 'private')`);
        table.timestamp("deleted_at").nullable();
        table.timestamp("created_at").nullable();
      },
      { schema: "media" },
    );
    context.schema.createIndex(
      { schema: "media", name: "assets" },
      "idx_media_assets_owner_tenant",
      ["tenant_id", "owner_namespace", "owner_type", "owner_id"],
      { ifNotExists: true },
    );
  },
  downMigration: (context: MigrationContext) => {
    context.schema.dropTable(
      { schema: "media", name: "assets" },
      { ifExists: true },
    );
  },
};
