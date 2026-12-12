import { type Migration, type MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM =
  "a3666d91abe571bb6287aa69b53ef1f7704982219b88d8dfee5d1fc6d2229c95";
/* checksum:end */

/**
 * avanza.events.v1.007 — Phase 5 P5.4 (D-P5-4) : liens événement↔incident
 * Solidarity (références opaques N-N, unicité par paire). Solidarity reste
 * seul propriétaire des incidents ; cette table ne copie aucune donnée
 * d'incident et ne purge jamais ses références mortes.
 */
export const migration: Migration = {
  id: "avanza.events.v1.007_create_incident_links",
  checksum: MIGRATION_CHECKSUM,
  up: (context: MigrationContext) => {
    context.schema.createTable("avanza_event_incident_links", (table) => {
      table.string("id").primary();
      table.string("eventId");
      table.string("incidentRef");
      table.json("data");
      table.timestamp("createdAt").nullable();
      table.timestamp("updatedAt").nullable();
      table.foreignKey("eventId", "avanza_events", "id");
      table.unique("uniq_avanza_incident_links_pair", ["eventId", "incidentRef"]);
      table.index("idx_avanza_incident_links_event", ["eventId"]);
    });
  },
  downMigration: (context: MigrationContext) => {
    context.schema.dropTable("avanza_event_incident_links");
  },
  resources: ["table:avanza_event_incident_links"],
};
