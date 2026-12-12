import { type Migration, type MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM =
  "4b2aabcf633cc79c39099c2b89379b4cc3f02b2188cbb054b2928c857b55c699";
/* checksum:end */

/**
 * avanza.events.v1.005 — Phase 4b (P4b.0, D-B12) : sessions et inscriptions
 * de session. `avanza_sessions` (programme d'une occurrence, colonnes
 * eventId/status/startsAt synchronisées comme les autres tables du BAC) et
 * `avanza_session_registrations` (unicité (sessionId, actorKey) en base —
 * appui de l'idempotence P4b.2). Aucun backfill.
 */
export const migration: Migration = {
  id: "avanza.events.v1.005_create_sessions",
  checksum: MIGRATION_CHECKSUM,
  up: (context: MigrationContext) => {
    context.schema.createTable("avanza_sessions", (table) => {
      table.string("id").primary();
      table.string("eventId");
      table.enum("status", ["draft", "published", "cancelled"]);
      table.timestamp("startsAt").nullable();
      table.json("data");
      table.timestamp("createdAt").nullable();
      table.timestamp("updatedAt").nullable();
      table.foreignKey("eventId", "avanza_events", "id");
      table.index("idx_avanza_sessions_event", ["eventId"]);
      table.index("idx_avanza_sessions_status", ["status"]);
      table.index("idx_avanza_sessions_starts", ["startsAt"]);
    });
    context.schema.createTable("avanza_session_registrations", (table) => {
      table.string("id").primary();
      table.string("sessionId");
      table.string("eventId");
      table.string("actorKey");
      table.enum("registration", ["confirmed", "waitlisted", "cancelled"]);
      table.json("data");
      table.timestamp("createdAt").nullable();
      table.timestamp("updatedAt").nullable();
      table.foreignKey("sessionId", "avanza_sessions", "id");
      table.unique("uniq_avanza_session_registrations_actor", ["sessionId", "actorKey"]);
      table.index("idx_avanza_session_registrations_session", ["sessionId"]);
      table.index("idx_avanza_session_registrations_event", ["eventId"]);
      table.index("idx_avanza_session_registrations_actor", ["actorKey"]);
    });
  },
  downMigration: (context: MigrationContext) => {
    context.schema.dropTable("avanza_session_registrations");
    context.schema.dropTable("avanza_sessions");
  },
  resources: ["table:avanza_sessions", "table:avanza_session_registrations"],
};
