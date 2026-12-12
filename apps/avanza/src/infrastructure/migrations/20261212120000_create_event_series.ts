import { type Migration, type MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM =
  "d2022e51d6b387ad771fe138f586271c0ff67da79aa5a0c1caf1940930fcbf03";
/* checksum:end */

/**
 * avanza.events.v1.004 — Phase 4 (P4.0, D-P4-12) : séries récurrentes.
 * Table `avanza_series` (agrégat générateur ; occurrences = lignes
 * `avanza_events` existantes) + colonne `seriesId` nullable synchronisée
 * et indexée sur `avanza_events` (même patron que status/category/startsAt).
 * Aucun backfill : les événements ponctuels gardent `seriesId = NULL`.
 */
export const migration: Migration = {
  id: "avanza.events.v1.004_create_event_series",
  checksum: MIGRATION_CHECKSUM,
  up: (context: MigrationContext) => {
    context.schema.createTable("avanza_series", (table) => {
      table.string("id").primary();
      table.enum("status", ["active", "cancelled"]);
      table.json("data");
      table.timestamp("createdAt").nullable();
      table.timestamp("updatedAt").nullable();
      table.index("idx_avanza_series_status", ["status"]);
    });
    context.schema.addColumn("avanza_events", "seriesId", "string", (col) =>
      col.nullable(),
    );
    context.schema.createIndex("avanza_events", "idx_avanza_events_series", [
      "seriesId",
    ]);
  },
  downMigration: (context: MigrationContext) => {
    context.schema.dropColumn("avanza_events", "seriesId");
    context.schema.dropTable("avanza_series");
  },
  resources: ["table:avanza_series", "table:avanza_events"],
};
