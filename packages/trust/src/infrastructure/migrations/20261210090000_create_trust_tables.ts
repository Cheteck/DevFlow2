import type { Migration, MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM = "81d8a80c7bb528f3993f269097cdbfd645517da3e9cc5498fc552f63db4ffd26";
/* checksum:end */

/**
 * trust.statements.v1.001_create_trust_tables — Trust lot 3 phase 2 (ADR-0053).
 *
 * Creates the dedicated `trust` schema and its three tables:
 * - `trust.statements` — claimed facts (append-only; `supersedes_id` is a
 *   nullable self-FK: the corrected statement supersedes the previous one,
 *   which is preserved intact as provenance);
 * - `trust.challenges` — contestations of a statement; `resolution` is the
 *   ONLY column ever updated after insert (open → resolved, once);
 * - `trust.journal` — append-only hash-chained journal; `seq`/`prev_hash`/
 *   `hash` are derived by the store under the journal advisory lock, never
 *   supplied by callers.
 *
 * Ownership follows the BAC matrix convention (`table:<schema>.<table>`,
 * cf. `solara.social.v1.004` resources): this migration owns exactly the
 * three `trust.*` tables.
 *
 * Indexes are declared through qualified `createIndex` calls, NOT inside
 * `createTable`: indexes declared in the table builder compile to
 * unqualified `ON "table"` statements that fail outside the schema
 * search_path (verified convention from solara v1.004). Foreign keys use
 * the qualified inline `references()` form (the `foreignKey()` table form
 * compiles unqualified `REFERENCES "table"`).
 *
 * No `legacyChecksums`: this is a new migration, never applied under a
 * historical identity.
 */

export const TRUST_TABLES_MIGRATION_ID = "trust.statements.v1.001_create_trust_tables";

export const migration: Migration = {
  id: TRUST_TABLES_MIGRATION_ID,
  checksum: MIGRATION_CHECKSUM,
  resources: [
    "table:trust.statements",
    "table:trust.challenges",
    "table:trust.journal",
  ],
  up: (context: MigrationContext) => {
    context.schema.createSchema("trust");

    context.schema.createTable(
      "statements",
      (table) => {
        table.text("id").primary();
        table.text("subject_namespace");
        table.text("subject_type");
        table.text("subject_id");
        table.text("kind");
        table.text("claimed_by");
        table.json("evidence");
        table.timestamp("observed_at");
        table.timestamp("expires_at").nullable();
        table.json("provenance");
        table
          .text("supersedes_id")
          .nullable()
          .references({ schema: "trust", name: "statements" }, "id");
      },
      { schema: "trust" },
    );
    context.schema.createIndex(
      { schema: "trust", name: "statements" },
      "idx_trust_statements_subject",
      ["subject_namespace", "subject_type", "subject_id"],
      { ifNotExists: true },
    );
    context.schema.createIndex(
      { schema: "trust", name: "statements" },
      "idx_trust_statements_supersedes",
      ["supersedes_id"],
      { ifNotExists: true },
    );

    context.schema.createTable(
      "challenges",
      (table) => {
        table.text("id").primary();
        table
          .text("statement_id")
          .references({ schema: "trust", name: "statements" }, "id");
        table.text("raised_by");
        table.text("reason");
        table.timestamp("raised_at");
        table.json("resolution").nullable();
      },
      { schema: "trust" },
    );
    context.schema.createIndex(
      { schema: "trust", name: "challenges" },
      "idx_trust_challenges_statement",
      ["statement_id"],
      { ifNotExists: true },
    );

    context.schema.createTable(
      "journal",
      (table) => {
        table.bigInteger("seq").primary();
        table.text("prev_hash");
        table.text("hash").uniqueInline();
        table.text("type");
        table.text("actor_id");
        table.timestamp("at");
        table.text("correlation_id");
        table.json("refs");
      },
      { schema: "trust" },
    );
  },
  downMigration: (context: MigrationContext) => {
    context.schema.dropTable(
      { schema: "trust", name: "journal" },
      { ifExists: true },
    );
    context.schema.dropTable(
      { schema: "trust", name: "challenges" },
      { ifExists: true },
    );
    context.schema.dropTable(
      { schema: "trust", name: "statements" },
      { ifExists: true },
    );
  },
};
