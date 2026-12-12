import { equals, type Migration, type MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM = "b80dc8e85fe619c08b69ddf8ef29861138988a965ea81ef0432e27d561c3e3e6";
/* checksum:end */

/**
 * avanza.events.v1.002 — Phase 2 : invitations individuelles et follows.
 * Tables : avanza_invitations (statut aligné sur InvitationStatus),
 * avanza_event_follows (unicité (eventId, actorKey) en base).
 * Le schéma est déclaré avec le DSL SchemaBuilder : aucun SQL littéral.
 */
export const migration: Migration = {
  id: "avanza.events.v1.002_create_invitations_follows",
  checksum: MIGRATION_CHECKSUM,
  up: (context: MigrationContext) => {
    context.schema.createTable("avanza_invitations", (table) => {
      table.string("id").primary();
      table.string("eventId");
      table.string("inviteeKey");
      table.enum("status", ["pending", "accepted", "declined", "revoked", "expired"]);
      table.json("data");
      table.timestamp("createdAt").nullable();
      table.timestamp("updatedAt").nullable();
      table.foreignKey("eventId", "avanza_events", "id");
      table.index("idx_avanza_invitations_event", ["eventId"]);
      table.index("idx_avanza_invitations_invitee", ["inviteeKey"]);
      table.index("idx_avanza_invitations_status", ["status"]);
    });
    // Unicité d'invitation ACTIVE (pending) par événement+destinataire,
    // garantie en base (le verrou applicatif reste en défense en profondeur).
    context.schema.createIndex(
      "avanza_invitations",
      "uniq_avanza_invitations_pending",
      ["eventId", "inviteeKey"],
      { unique: true, where: equals("status", "pending") },
    );

    context.schema.createTable("avanza_event_follows", (table) => {
      table.string("id").primary();
      table.string("eventId");
      table.string("actorKey");
      table.json("data");
      table.timestamp("createdAt").nullable();
      table.foreignKey("eventId", "avanza_events", "id");
      table.unique("uniq_avanza_event_follows_actor", ["eventId", "actorKey"]);
      table.index("idx_avanza_event_follows_actor", ["actorKey"]);
    });
  },
  downMigration: (context: MigrationContext) => {
    context.schema.dropTable("avanza_event_follows");
    context.schema.dropTable("avanza_invitations");
  },
  resources: ["table:avanza_invitations", "table:avanza_event_follows"],
};
