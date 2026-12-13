/**
 * @shell — Database connection bootstrap (Laravel-style `config/database.php`).
 *
 * Doctrine (mirrors Laravel + artisan):
 * - This module only **connects**: it resolves the driver from env
 *   (`DB_CONNECTION`, `DB_*`, `DATABASE_URL`) through `@mosaix/database`
 *   `resolveDatabaseConfig()` and builds the `DatabasePort` through the
 *   injected driver factory. Ports stay decoupled from drivers.
 * - **No DDL, no seeds at boot.** Schema comes from versioned migrations
 *   (`mosaix migrate`, see `src/shell/migration-registry.ts`), demo data
 *   from seeders (`mosaix db:seed`, see `src/shell/seeders/`).
 * - SQLite PRAGMAs (WAL, foreign keys, busy timeout) are **awaited** in the
 *   connect hook: `databaseReady()` resolves only once they are applied.
 *   Without this ordering, integrity/concurrency guarantees silently vanish.
 */
import { SQLiteDatabaseAdapter } from "@mosaix/adapter-database-sqlite";
import { SQLiteIdentityStoreAdapter } from "@mosaix/adapter-identity-store-sqlite";
import { PostgresIdentityStoreAdapter } from "@mosaix/adapter-identity-store-postgres";
import { createPostgresDatabasePort } from "@mosaix/adapter-database-postgres";
import type { IdentityStore } from "@mosaix/ports-identity-store";
import {
  applySqlitePragmas,
  DatabaseManager,
  resolveDatabaseConfig,
  type DatabaseConfig,
  type DatabaseEngine,
  type PersistenceContext,
} from "@mosaix/database";
import { ConsoleLogger } from "@mosaix/core";
import type { DatabasePort } from "@mosaix/ports-database";
import * as fs from "node:fs";
import * as path from "node:path";

const logger = new ConsoleLogger("warn", { component: "database" });

export interface DatabaseBootstrapOptions {
  /** Defaults to `process.cwd()`. Relative SQLite paths resolve under it. */
  rootDir?: string;
  /** Defaults to `process.env`. */
  env?: Record<string, string | undefined>;
}

export interface DatabaseBootstrapResult {
  dbAdapter: DatabasePort;
  identityStore: IdentityStore;
  manager: DatabaseManager;
  config: DatabaseConfig;
  /** Resolved engine (ADR-0044), derived from the connection config. */
  engine: DatabaseEngine;
}

/**
 * Build the `PersistenceContext` (ADR-0044 §3.2) the Shell injects into BAC
 * composition roots: the resolved engine + the live `DatabasePort`.
 */
export function persistenceContext(
  result: DatabaseBootstrapResult,
): PersistenceContext {
  return { engine: result.engine, db: result.dbAdapter };
}

function engineOf(config: DatabaseConfig): DatabaseEngine {
  return config.connection === "pgsql" ? "postgres" : "sqlite";
}

let cachedBootstrap: { key: string; result: DatabaseBootstrapResult } | null = null;
let readyPromise: Promise<DatabaseBootstrapResult> | null = null;

function configKey(config: DatabaseConfig): string {
  return config.connection === "sqlite"
    ? `sqlite:${config.database}`
    : `pgsql:${config.connectionString}`;
}

function sqliteFactory(databasePath: string): DatabasePort {
  if (databasePath !== ":memory:") {
    const dir = path.dirname(databasePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  return new SQLiteDatabaseAdapter(databasePath);
}

/** Awaited connect hook: fail fast if integrity PRAGMAs cannot apply. */
async function onConnect(
  db: DatabasePort,
  config: DatabaseConfig,
): Promise<void> {
  if (config.connection !== "sqlite") return;
  await applySqlitePragmas(db);
}

function readConfig(
  rootDir: string,
  env: Record<string, string | undefined>,
): DatabaseConfig {
  return resolveDatabaseConfig(
    {
      dbConnection: env.DB_CONNECTION,
      databaseUrl: env.MOSAIX_DATABASE_URL ?? env.DATABASE_URL,
      dbDatabase: env.DB_DATABASE,
      dbHost: env.DB_HOST,
      dbPort: env.DB_PORT,
      dbUsername: env.DB_USERNAME,
      dbPassword: env.DB_PASSWORD,
    },
    rootDir,
  );
}

/**
 * Resolve the driver and build the (sync) connection. Cheap and side-effect
 * free besides creating the SQLite directory. Await `databaseReady()` before
 * issuing queries so PRAGMAs are guaranteed applied.
 *
 * The cache is keyed on the resolved config: if the environment changes
 * between calls (e.g. a module-level `initDatabase()` ran during ESM import
 * evaluation, before the entrypoint's `loadEnvFile()`), the stale bootstrap
 * is closed and rebuilt instead of silently serving the wrong database.
 */
export function initDatabase(
  options: DatabaseBootstrapOptions = {},
): DatabaseBootstrapResult {
  const rootDir = options.rootDir ?? process.cwd();
  const env =
    options.env ?? (process.env as Record<string, string | undefined>);
  const config = readConfig(rootDir, env);
  const key = configKey(config);
  if (cachedBootstrap && cachedBootstrap.key === key) {
    return cachedBootstrap.result;
  }
  if (cachedBootstrap) {
    const stale = cachedBootstrap.result;
    cachedBootstrap = null;
    readyPromise = null;
    void Promise.resolve()
      .then(() => stale.manager.close())
      .catch((err) => {
        logger.warn("[database] failed to close stale connection:", {
          error: err instanceof Error ? err.message : String(err),
        });
      });
  }
  const manager = new DatabaseManager(
    config,
    {
      sqlite: sqliteFactory,
      pgsql: (connectionString) => createPostgresDatabasePort(connectionString),
    },
    { onConnect },
  );
  const dbAdapter = manager.connection();
  const identityStore: IdentityStore =
    config.connection === "pgsql"
      ? new PostgresIdentityStoreAdapter(dbAdapter)
      : new SQLiteIdentityStoreAdapter(dbAdapter);

  const result: DatabaseBootstrapResult = {
    dbAdapter,
    identityStore,
    manager,
    config,
    engine: engineOf(config),
  };
  cachedBootstrap = { key, result };
  return result;
}

/** Await the connect hook (PRAGMAs). Boot and CLI must await this. */
export function databaseReady(): Promise<DatabaseBootstrapResult> {
  const current = initDatabase();
  if (!readyPromise) {
    readyPromise = current.manager.ready().then(() => current).catch(async (err) => {
      // DB connection failed or is hanging — close stale cache and rethrow
      await closeDatabase();
      throw err;
    });
  }
  return readyPromise;
}

/** Close connections and reset the cache (tests / shutdown). */
export async function closeDatabase(): Promise<void> {
  if (cachedBootstrap) {
    await cachedBootstrap.result.manager.close();
  }
  cachedBootstrap = null;
  readyPromise = null;
}
