/**
 * @scripts/setup-sqlite — Database setup (Laravel `migrate --seed`).
 *
 * Resolves the driver from `.env` (`DB_CONNECTION` / `DB_*` / `DATABASE_URL`,
 * default `sqlite:data/mosaix.sqlite`), awaits the connect hook, applies
 * pending migrations through the engine, runs the baseline seeders, then
 * reports table counts. The only sanctioned writer of schema + demo data.
 * Schema and seeds stay delegated (migrations engine + seeders); the
 * verification reads below (catalog listing, row counts) go through
 * `@mosaix/orm`'s QueryBuilder.
 */
import { QueryBuilder } from "@mosaix/orm";
import type { DatabasePort } from "@mosaix/ports-database";
import { createCliApplication } from "../bootstrap/index.js";
import { runShellMigrations } from "../src/shell/migrations.js";
import { runDatabaseSeeds } from "../src/shell/seeders/database-seeder.js";

/** Names of every table in the database, alphabetically (system catalogs). */
async function listTableNames(db: DatabasePort): Promise<string[]> {
  const dialect = db.capabilities.dialect;
  const qb =
    dialect === "postgres"
      ? QueryBuilder.table("pg_tables", dialect)
          .select("tablename AS name")
          .where("schemaname", "=", "public")
          .orderBy("tablename", "ASC")
      : QueryBuilder.table("sqlite_master", dialect)
          .select("name")
          .where("type", "=", "table")
          .orderBy("name", "ASC");
  const { sql, params } = qb.toSQL();
  const rows = await db.query<{ name: string }>(sql, params);
  return rows.map((t) => t.name);
}

/** Row count of one table (`COUNT(*)` aggregate via the ORM builder). */
async function tableCount(db: DatabasePort, table: string): Promise<number> {
  const { sql, params } = QueryBuilder.table(table, db.capabilities.dialect)
    .count()
    .toSQL();
  const rows = await db.query<{ count: number | string }>(sql, params);
  return Number(rows[0]?.count ?? 0);
}

async function main() {
  const app = await createCliApplication({
    skipSecurity: true,
    skipComposition: true,
  });

  console.log("==================================================");
  console.log("   MosaiX Platform — Initialisation base de données");
  console.log("==================================================");

  const { dbAdapter, config } = app;
  const where =
    config.connection === "sqlite"
      ? `sqlite:${config.database}`
      : `pgsql:${config.connectionString}`;
  console.log(
    `✓ Pilote résolu depuis .env [${where}] (WAL, foreign keys, busy timeout)`,
  );

  const migrated = await runShellMigrations(dbAdapter);
  console.log(
    migrated.applied.length > 0
      ? `✓ Migrations appliquées (${migrated.applied.length}) : ${migrated.applied.join(", ")}`
      : "✓ Migrations à jour (rien à appliquer)",
  );

  const seeded = await runDatabaseSeeds(dbAdapter);
  console.log(
    seeded.length > 0
      ? `✓ Seeds insérés : ${seeded.join(", ")}`
      : "✓ Seeds à jour (tables non vides, rien à insérer)",
  );

  // Verify tables
  const tables = await listTableNames(dbAdapter);

  console.log(`✓ Tables vérifiées (${tables.length} tables opérationnelles) :`);
  tables.forEach((name) => console.log(`   - ${name}`));

  // Check counts
  const feedCount = await tableCount(dbAdapter, "shell_feed");
  const prodCount = await tableCount(dbAdapter, "commerce_products");
  const portCount = await tableCount(dbAdapter, "portfolio_items");
  const spaceCount = await tableCount(dbAdapter, "spaces");

  console.log("\n✓ Enregistrements opérationnels :");
  console.log(`   - Publications Sociales : ${feedCount || 0}`);
  console.log(`   - Produits Boutique     : ${prodCount || 0}`);
  console.log(`   - Créations Portfolio   : ${portCount || 0}`);
  console.log(`   - Espaces de Travail    : ${spaceCount || 0}`);

  console.log("\n🎉 Base de données prête et opérationnelle !");
}

main().catch((err) => {
  console.error("Erreur lors de l'initialisation :", err);
  process.exit(1);
});
