import type { Migration, MigrationProvider } from "@mosaix/migrations";

import { migration as createMediaTables } from "./migrations/20261210100000_create_media_tables.js";

/**
 * Media migration manifest (Media-2 lot 3B, ADR-0055).
 *
 * The engine never scans the filesystem: the migrations of the package are
 * declared here, in an explicit manifest, each one carrying its canonical
 * identity (`owner.module.version.sequence_name`), its resources and its
 * TypeScript native body — same patron as `@mosaix/trust`
 * (`src/infrastructure/migrations.ts`).
 *
 * - `media.assets.v1.001_create_media_tables` — creates the `media`
 *   schema and its single table (`media.assets`, métadonnées des assets).
 */
export class MediaPostgresMigrationProvider implements MigrationProvider {
  ownerId(): string {
    return "media";
  }

  migrations(): readonly Migration[] {
    return [createMediaTables];
  }
}

/** The Media migrations of the manifest, without the provider wrapper. */
export function createMediaMigrations(): readonly Migration[] {
  return [createMediaTables];
}
