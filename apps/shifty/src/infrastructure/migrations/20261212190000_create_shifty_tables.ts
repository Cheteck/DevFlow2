import { type Migration, type MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM =
  "8ae1a56b2a81a1d32fcac29c16613bf3e4348223f365c1ec3825d7370635a277";
/* checksum:end */

/**
 * shifty.payments.v1.001 — Phase 5 P5.3.2 : les repositories ORM de Shifty
 * (stores JSON id + tenant_id + data) présument leurs tables, mais aucune
 * migration ne les créait : en base réelle, toute lecture/écriture
 * d'intention échouait (« relation shifty.payment_intents does not
 * exist »). Cette migration crée le schéma et les tables du BAC dans leur
 * forme exacte consommée par `infrastructure/orm-repositories.ts` — aucun
 * changement de comportement, uniquement la persistance que le code
 * supposait déjà.
 */
export const migration: Migration = {
  id: "shifty.payments.v1.001_create_shifty_tables",
  checksum: MIGRATION_CHECKSUM,
  up: (context: MigrationContext) => {
    context.schema.createSchema("shifty");
    const tables = [
      "payment_intents",
      "refunds",
      "wallets",
      "escrow_holds",
      "payouts",
      "webhook_events",
      "financial_entries",
    ] as const;
    for (const name of tables) {
      context.schema.createTable(
        name,
        (table) => {
          table.string("id").primary();
          table.string("tenant_id").nullable();
          table.json("data");
          table.timestamp("createdAt").nullable();
          table.timestamp("updatedAt").nullable();
        },
        { schema: "shifty" },
      );
      context.schema.createIndex({ schema: "shifty", name }, `idx_shifty_${name}_tenant`, [
        "tenant_id",
      ]);
    }
  },
  downMigration: (context: MigrationContext) => {
    for (const name of [
      "payment_intents",
      "refunds",
      "wallets",
      "escrow_holds",
      "payouts",
      "webhook_events",
      "financial_entries",
    ] as const) {
      context.schema.dropTable({ schema: "shifty", name });
    }
  },
  resources: [
    "table:shifty.payment_intents",
    "table:shifty.refunds",
    "table:shifty.wallets",
    "table:shifty.escrow_holds",
    "table:shifty.payouts",
    "table:shifty.webhook_events",
    "table:shifty.financial_entries",
  ],
};
