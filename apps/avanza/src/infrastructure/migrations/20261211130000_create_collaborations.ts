import { equals, type Migration, type MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM = "8f9c4487d6e5b0b06e63d61f901b6ed4548603fb56c4be068da0f0f6f1ee3f87";
/* checksum:end */

/**
 * avanza.events.v1.003 — Phase 3 : collaborations inter-Spaces.
 * Table avanza_collaborations (statut aligné sur CollaborationStatus).
 * Unicité des collaborations ACTIVES par (eventId, spaceKey) garantie en
 * base par trois index partiels (pending_invitation, pending_request,
 * accepted) ; le verrou applicatif reste en défense en profondeur.
 */
export const migration: Migration = {
  id: "avanza.events.v1.003_create_collaborations",
  checksum: MIGRATION_CHECKSUM,
  up: (context: MigrationContext) => {
    context.schema.createTable("avanza_collaborations", (table) => {
      table.string("id").primary();
      table.string("eventId");
      table.string("spaceKey");
      table.enum("status", [
        "pending_invitation",
        "pending_request",
        "accepted",
        "declined",
        "revoked",
      ]);
      table.json("data");
      table.timestamp("createdAt").nullable();
      table.timestamp("updatedAt").nullable();
      table.foreignKey("eventId", "avanza_events", "id");
      table.index("idx_avanza_collaborations_event", ["eventId"]);
      table.index("idx_avanza_collaborations_space", ["spaceKey"]);
      table.index("idx_avanza_collaborations_status", ["status"]);
    });
    for (const status of ["pending_invitation", "pending_request", "accepted"] as const) {
      context.schema.createIndex(
        "avanza_collaborations",
        `uniq_avanza_collaborations_${status}`,
        ["eventId", "spaceKey"],
        { unique: true, where: equals("status", status) },
      );
    }
  },
  downMigration: (context: MigrationContext) => {
    context.schema.dropTable("avanza_collaborations");
  },
  resources: ["table:avanza_collaborations"],
};
