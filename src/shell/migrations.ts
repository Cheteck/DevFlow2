/**
 * @shell — Migration execution + verification.
 *
 * - `runShellMigrations()` plans the aggregated shell registry
 *   (`createShellMigrationRegistry()`) against the persistent ledger and
 *   applies the delta (setup script + tests; the CLI `mosaix migrate`
 *   builds the same registry with the same callback).
 * - `getPendingMigrationIds()` is the boot verifier called by
 *   `bootstrap/app.ts` (ApplicationBuilder) before serving: pure read,
 *   creates nothing. A missing ledger means a fresh database → every
 *   desired migration is pending.
 *
 * Both paths inject the server composition-root callback
 * (`registerBacMigrations`): on PostgreSQL the registry must include the
 * BAC providers, otherwise the planner rejects ledger entries applied by
 * `mosaix migrate` as missing from the registry (boot crash).
 */
import { ConsoleLogger } from "@mosaix/core";
import type { DatabasePort } from "@mosaix/ports-database";
import { tableExists } from "@mosaix/database";
import {
  MigrationPlanner,
  MigrationRunner,
  SqlMigrationStore,
  type MigrationRuntime,
  type RunResult,
} from "@mosaix/migrations";
import { createShellMigrationRegistry } from "./migration-registry.js";
import { registerBacMigrations } from "../server/bac-migrations.js";

const logger = new ConsoleLogger("info", { component: "migrations" });

/**
 * Runtime passed to the Planner: the Planner compiles the migrations, it
 * therefore needs the dialect and the capabilities of the adapter that will
 * execute the compiled statements.
 */
function runtimeOf(db: DatabasePort): MigrationRuntime {
  return {
    dialect: db.capabilities.dialect,
    capabilities: {
      transactions: db.capabilities.transactions,
      lock: db.capabilities.lock,
    },
  };
}

/**
 * Apply pending shell migrations. Idempotent: a second call with no new
 * migrations applies nothing.
 */
export async function runShellMigrations(db: DatabasePort): Promise<RunResult> {
  const registry = createShellMigrationRegistry(
    db.capabilities.dialect,
    registerBacMigrations,
  );
  const store = new SqlMigrationStore(db);
  const planner = new MigrationPlanner(registry, store, runtimeOf(db));
  const plan = await planner.plan();
  const runner = new MigrationRunner(db, store);
  const result = await runner.run(plan);
  if (result.applied.length > 0) {
    logger.info(
      `[migrations] applied: ${result.applied.join(", ")} (batch ${result.batchId})`,
    );
  }
  return result;
}

const MIGRATION_LEDGER_TABLE = "mosaix_migrations";

async function ledgerExists(db: DatabasePort): Promise<boolean> {
  try {
    return await tableExists(db, MIGRATION_LEDGER_TABLE);
  } catch {
    return false;
  }
}

/**
 * IDs of desired migrations not yet recorded in the ledger. Read-only:
 * creates no table, applies nothing. Throws on planner errors (checksum
 * mismatch, resource collision) — those are real problems, not "pending".
 */
export async function getPendingMigrationIds(
  db: DatabasePort,
): Promise<string[]> {
  const registry = createShellMigrationRegistry(
    db.capabilities.dialect,
    registerBacMigrations,
  );
  if (!(await ledgerExists(db))) {
    return registry.all().map((m) => m.id);
  }
  const store = new SqlMigrationStore(db);
  const planner = new MigrationPlanner(registry, store, runtimeOf(db));
  const plan = await planner.plan();
  return plan.operations
    .filter((o) => o.operation === "up")
    .map((o) => o.migration.id);
}
