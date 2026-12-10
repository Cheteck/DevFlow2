import type { Migration, MigrationProvider } from "@mosaix/migrations";

import { migration as createTrustTables } from "./migrations/20261210090000_create_trust_tables.js";

/**
 * Trust migration manifest (ADR-0053, lot 3 phase 2).
 *
 * The engine never scans the filesystem: the migrations of the package are
 * declared here, in an explicit manifest, each one carrying its canonical
 * identity (`owner.module.version.sequence_name`), its resources and its
 * TypeScript native body — same patron as the BAC manifests
 * (`apps/solara/src/infrastructure/migrations.ts`).
 *
 * - `trust.statements.v1.001_create_trust_tables` — creates the `trust`
 *   schema and its three tables (statements, challenges, journal).
 */
export class TrustPostgresMigrationProvider implements MigrationProvider {
  ownerId(): string {
    return "trust";
  }

  migrations(): readonly Migration[] {
    return [createTrustTables];
  }
}

/** The Trust migrations of the manifest, without the provider wrapper. */
export function createTrustMigrations(): readonly Migration[] {
  return [createTrustTables];
}
