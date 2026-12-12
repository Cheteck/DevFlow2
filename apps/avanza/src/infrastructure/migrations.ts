import {
  type Migration,
  type MigrationContext,
  type MigrationProvider,
} from "@mosaix/migrations";

export const AVANZA_MIGRATION_ID = "avanza.events.v1.001_create_avanza_tables";

/* checksum:begin */
export const MIGRATION_CHECKSUM =
  "179f0a6a342d48b39e28aa9dd02629786bfc2178471bffcb78be9d79e93032c2";
/* checksum:end */

/**
 * @ijideals/avanza — migration PostgreSQL v1 (dogfooding @mosaix/migrations :
 * DSL SchemaBuilder, aucun SQL porté par la migration).
 * Tables : avanza_events, avanza_participations (unique eventId+actorKey),
 * avanza_audit_log. Les ENUM sont alignés sur les unions du domaine
 * (avanza.model.ts) réellement écrites par le repository ORM.
 */
export class AvanzaPostgresMigrationProvider implements MigrationProvider {
  ownerId(): string {
    return "avanza";
  }

  migrations(): readonly Migration[] {
    return [
      {
        id: AVANZA_MIGRATION_ID,
        checksum: MIGRATION_CHECKSUM,
        up: (context: MigrationContext) => {
          context.schema.createTable("avanza_events", (table) => {
            table.string("id").primary();
            table.enum("status", [
              "draft",
              "published",
              "ongoing",
              "completed",
              "cancelled",
              "postponed",
              "archived",
            ]);
            table.string("category");
            table.timestamp("startsAt").nullable();
            table.json("data");
            table.timestamp("createdAt").nullable();
            table.timestamp("updatedAt").nullable();
            table.index("idx_avanza_events_status", ["status"]);
            table.index("idx_avanza_events_category", ["category"]);
            table.index("idx_avanza_events_starts", ["startsAt"]);
          });

          context.schema.createTable("avanza_participations", (table) => {
            table.string("id").primary();
            table.string("eventId");
            table.string("actorKey");
            table.enum("registration", [
              "none",
              "pending",
              "confirmed",
              "waitlisted",
              "rejected",
              "cancelled",
            ]);
            table.json("data");
            table.timestamp("createdAt").nullable();
            table.timestamp("updatedAt").nullable();
            table.foreignKey("eventId", "avanza_events", "id");
            table.unique("uniq_avanza_participations_actor", ["eventId", "actorKey"]);
            table.index("idx_avanza_participations_event", ["eventId"]);
            table.index("idx_avanza_participations_registration", ["registration"]);
          });

          context.schema.createTable("avanza_audit_log", (table) => {
            table.string("id").primary();
            table.string("eventId").nullable();
            table.string("action");
            table.json("data");
            table.timestamp("createdAt").nullable();
            table.index("idx_avanza_audit_event", ["eventId"]);
          });
        },
        downMigration: (context: MigrationContext) => {
          context.schema.dropTable("avanza_audit_log");
          context.schema.dropTable("avanza_participations");
          context.schema.dropTable("avanza_events");
        },
        resources: [
          "table:avanza_events",
          "table:avanza_participations",
          "table:avanza_audit_log",
        ],
      },
    ];
  }
}
