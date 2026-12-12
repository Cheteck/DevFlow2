import { type Migration, type MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM =
  "58f565464a64c4e9dab0d9d42e29741636d445477bc5665fbbadd9622a3f8f1b";
/* checksum:end */

/**
 * avanza.events.v1.006 — Phase 4c (P4c.0, D-C2/D-C6) : engagements de
 * ressources Booking par session déléguée + traces durables de compensation.
 * `avanza_resource_commitments` : lien canonique unique par session.
 * `avanza_booking_compensations` : progression durable des compensations
 * (reprise sans répétition aveugle — traitement P4c.3).
 */
export const migration: Migration = {
  id: "avanza.events.v1.006_create_commitments_compensations",
  checksum: MIGRATION_CHECKSUM,
  up: (context: MigrationContext) => {
    context.schema.createTable("avanza_resource_commitments", (table) => {
      table.string("id").primary();
      table.string("sessionId");
      table.enum("status", ["suspended", "active", "release_pending", "released"]);
      table.json("data");
      table.timestamp("createdAt").nullable();
      table.timestamp("updatedAt").nullable();
      table.foreignKey("sessionId", "avanza_sessions", "id");
      table.unique("uniq_avanza_commitments_session", ["sessionId"]);
      table.index("idx_avanza_commitments_status", ["status"]);
    });
    context.schema.createTable("avanza_booking_compensations", (table) => {
      table.string("id").primary();
      table.string("sessionId");
      table.enum("status", ["pending", "done", "failed"]);
      table.json("data");
      table.timestamp("createdAt").nullable();
      table.timestamp("updatedAt").nullable();
      table.foreignKey("sessionId", "avanza_sessions", "id");
      table.index("idx_avanza_compensations_session", ["sessionId"]);
      table.index("idx_avanza_compensations_status", ["status"]);
    });
  },
  downMigration: (context: MigrationContext) => {
    context.schema.dropTable("avanza_booking_compensations");
    context.schema.dropTable("avanza_resource_commitments");
  },
  resources: ["table:avanza_resource_commitments", "table:avanza_booking_compensations"],
};
