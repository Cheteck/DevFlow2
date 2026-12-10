/**
 * @mosaix/media — adaptateur PostgreSQL sur harnais PG RÉEL (lot 3B).
 *
 * Opt-in only: runs solely when MOSAIX_TEST_DATABASE_URL points at a
 * `postgres` maintenance database (same env-gated patron as
 * `postgres-trust-store.integration.test.ts`). A dedicated disposable
 * database (`media_test_<rand>`) is created before the suite, the Media
 * migration is applied through the real engine (Registry → Planner →
 * Runner), and the database is dropped in `afterAll` (0 résiduel
 * vérifié). It NEVER touches `mosaix_dev`. Without the env var the
 * suite is skipped wholesale — no connection is ever attempted.
 *
 * Ce fichier est la preuve RÉELLE (serveur PostgreSQL) de : verrou
 * advisory par propriétaire sous deux connexions concurrentes (quota
 * count=2 tenu à exactement 2 assets persistés malgré 4 puts et,
 * séparément, 4 uploads répartis sur DEUX instances de service),
 * survie des métadonnées après recréation d'instance, et tombstone
 * persistant. La logique sans serveur est couverte par
 * `postgres-media-metadata-store.test.ts` (faux port, limites
 * documentées là-bas).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { DatabasePort } from "@mosaix/ports-database";
import {
  MigrationPlanner,
  MigrationRegistry,
  MigrationRunner,
  SqlMigrationStore,
} from "@mosaix/migrations";
import type { ActorReference } from "@mosaix/contracts";

import { MediaPostgresMigrationProvider } from "./migrations.js";
import { MEDIA_TABLES_MIGRATION_ID } from "./migrations/20261210100000_create_media_tables.js";
import { createPostgresMediaMetadataStore } from "./postgres-media-metadata-store.js";
import { createMediaService } from "../media-service.js";
import type { MediaImageProcessingPort } from "../media-ports.js";
import { createMediaBlobStore } from "../media-store.js";
import type {
  MediaAsset,
  MediaPolicy,
  MediaProcessedImage,
} from "../media-types.js";
import { MediaServiceError } from "../media-types.js";

const ADMIN_URL = process.env.MOSAIX_TEST_DATABASE_URL;
const runRealPg = typeof ADMIN_URL === "string" && ADMIN_URL.length > 0;

interface AdapterModule {
  PostgresDatabaseAdapter: new (client: unknown) => DatabasePort;
  createPgPoolClient: (connectionString?: string) => unknown;
}

async function loadAdapter(): Promise<AdapterModule> {
  const specifier = new URL(
    "../../../adapters/database-postgres/src/index.ts",
    import.meta.url,
  ).href;
  return (await import(/* @vite-ignore */ specifier)) as AdapterModule;
}

function assertAdminUrl(url: string): void {
  const parsed = new URL(url);
  const dbName = parsed.pathname.replace(/^\//, "");
  if (dbName !== "postgres") {
    throw new Error(
      `MOSAIX_TEST_DATABASE_URL must target the 'postgres' maintenance database (got '${dbName}'); refusing to run against a non-dedicated database.`,
    );
  }
}

const AT_ISO = "2026-12-10T12:00:00.000Z";
const DELETED_AT_ISO = "2026-12-10T13:00:00.000Z";

function owner(id: string): ActorReference {
  return { namespace: "solara", type: "user", id };
}

function makeAsset(id: string, ownerSubject: ActorReference): MediaAsset {
  return {
    id,
    ownerSubject,
    tenantId: "tenant-1",
    mime: "image/png",
    sizeBytes: 10,
    variants: [
      { role: "original", url: "/media/assets/original.png", format: "png" },
      {
        role: "gallery",
        url: "/media/assets/gallery.webp",
        width: 1200,
        height: 800,
        format: "webp",
      },
    ],
    provenance: {
      source: "solara-upload",
      uploadedBy: ownerSubject.id,
      at: AT_ISO,
    },
    visibility: "public",
  };
}

function processed(format: string): MediaProcessedImage {
  return {
    buffer: Buffer.from("img"),
    mimeType: `image/${format}`,
    width: 200,
    height: 200,
    format,
  };
}

/** Faux port image avec délai : élargit la fenêtre de course entre pré-check service et put autoritaire. */
function makeSlowFakeImagePort(): MediaImageProcessingPort {
  const delay = () => new Promise((resolve) => setTimeout(resolve, 30));
  return {
    async resize() {
      await delay();
      return processed("webp");
    },
    async convert() {
      await delay();
      return processed("webp");
    },
    async generateThumbnail() {
      await delay();
      return processed("webp");
    },
    async processForGallery() {
      await delay();
      const thumb = processed("webp");
      return { original: thumb, thumbnail: thumb, variants: {} };
    },
    async processForAvatar() {
      await delay();
      return processed("webp");
    },
    async processForCover() {
      await delay();
      return processed("webp");
    },
  };
}

describe.skipIf(!runRealPg)(
  "real PostgreSQL — PostgresMediaMetadataStore (lot 3B)",
  () => {
    let adapterModule: AdapterModule;
    let testDbName: string;
    let testUrl: string;
    let port: DatabasePort;

    const openPorts: DatabasePort[] = [];
    const makePort = (url: string): DatabasePort => {
      const client = adapterModule.createPgPoolClient(url);
      const p = new adapterModule.PostgresDatabaseAdapter(client);
      openPorts.push(p);
      return p;
    };

    beforeAll(async () => {
      assertAdminUrl(ADMIN_URL as string);
      adapterModule = await loadAdapter();
      const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      testDbName = `media_test_${suffix}`;
      if (!/^media_test_[a-z0-9]+$/.test(testDbName)) {
        throw new Error(`Refusing unsafe test database name: ${testDbName}`);
      }
      const admin = new URL(ADMIN_URL as string);
      testUrl = new URL(admin.href);
      testUrl.pathname = `/${testDbName}`;
      const adminPort = makePort(admin.href);
      await adminPort.execute(`CREATE DATABASE "${testDbName}"`);

      port = makePort(testUrl.href);

      // Apply the Media migration through the real engine on the disposable DB.
      const registry = new MigrationRegistry();
      registry.register(new MediaPostgresMigrationProvider(), 1);
      const migrationStore = new SqlMigrationStore(port);
      const plan = await new MigrationPlanner(registry, migrationStore, {
        dialect: "postgres",
        capabilities: port.capabilities,
      }).plan();
      const result = await new MigrationRunner(port, migrationStore).run(plan);
      expect(result.applied).toEqual([MEDIA_TABLES_MIGRATION_ID]);
      expect((await migrationStore.list()).map((row) => row.id)).toEqual([
        MEDIA_TABLES_MIGRATION_ID,
      ]);
    }, 60_000);

    afterAll(async () => {
      for (const p of openPorts) {
        try {
          await (p as { close?: () => Promise<void> }).close?.();
        } catch {
          // Best-effort pool shutdown before database drop.
        }
      }
      const cleanup = makePort(ADMIN_URL as string);
      try {
        await cleanup.execute(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${testDbName}' AND pid <> pg_backend_pid()`,
        );
        await cleanup.execute(`DROP DATABASE IF EXISTS "${testDbName}"`);
        const residual = await cleanup.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_database WHERE datname = '${testDbName}'`,
        );
        expect(residual[0]!.n).toBe(0);
      } finally {
        await (cleanup as { close?: () => Promise<void> }).close?.();
      }
    }, 60_000);

    it("migration appliquée : schéma media, table assets et index owner/tenant existent", async () => {
      const tables = await port.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables
          WHERE table_schema = 'media' AND table_name = 'assets'`,
      );
      expect(tables.map((r) => r.table_name)).toEqual(["assets"]);

      const indexes = await port.query<{ indexname: string }>(
        `SELECT indexname FROM pg_indexes WHERE schemaname = 'media' AND tablename = 'assets'`,
      );
      expect(indexes.map((r) => r.indexname)).toContain(
        "idx_media_assets_owner_tenant",
      );
    });

    it("concurrence RÉELLE store : deux instances, 4 puts même owner quota=2 -> exactement 2 persistés", async () => {
      const quota = { maxAssetsPerOwner: 2 };
      const storeA = createPostgresMediaMetadataStore(
        makePort(testUrl.href),
        quota,
      );
      const storeB = createPostgresMediaMetadataStore(
        makePort(testUrl.href),
        quota,
      );
      const soloOwner = owner("conc-store-user");

      const results = await Promise.allSettled([
        storeA.put(makeAsset("conc-store-1", soloOwner)),
        storeB.put(makeAsset("conc-store-2", soloOwner)),
        storeA.put(makeAsset("conc-store-3", soloOwner)),
        storeB.put(makeAsset("conc-store-4", soloOwner)),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(2);
      expect(rejected).toHaveLength(2);
      for (const r of rejected) {
        expect(String(r.status === "rejected" ? r.reason : "")).toMatch(
          /maxAssetsPerOwner/,
        );
        expect(r.status === "rejected" ? r.reason : undefined).toBeInstanceOf(
          MediaServiceError,
        );
      }

      const persisted = await storeA.listByOwner(soloOwner, "tenant-1");
      expect(persisted).toHaveLength(2);
      expect(persisted.map((a) => a.id).sort()).toEqual(
        results
          .map((r, i) =>
            r.status === "fulfilled" ? `conc-store-${i + 1}` : null,
          )
          .filter((id): id is string => id !== null)
          .sort(),
      );

      // Autre propriétaire non affecté par le quota plein du premier.
      await storeB.put(
        makeAsset("conc-store-other", owner("conc-store-other")),
      );
      expect(
        await storeB.listByOwner(owner("conc-store-other"), "tenant-1"),
      ).toHaveLength(1);
    }, 30_000);

    it("concurrence RÉELLE service : deux instances de service, 4 uploads quota=2 -> exactement 2 assets", async () => {
      const policy: MediaPolicy = {
        allowedMimes: ["image/png"],
        maxAssetsPerOwner: 2,
        maxBytesPerAsset: 1024,
        maxTotalBytesPerOwner: 10000,
      };
      const blobStore = createMediaBlobStore();
      const imageProcessing = makeSlowFakeImagePort();
      const svcOwner = owner("conc-svc-user");
      const actor = {
        id: svcOwner.id,
        tenantId: "tenant-1",
        subject: svcOwner,
        now: new Date(AT_ISO),
      };
      const serviceA = createMediaService({
        metadataStore: createPostgresMediaMetadataStore(
          makePort(testUrl.href),
          policy,
        ),
        blobStore,
        imageProcessing,
      });
      const serviceB = createMediaService({
        metadataStore: createPostgresMediaMetadataStore(
          makePort(testUrl.href),
          policy,
        ),
        blobStore,
        imageProcessing,
      });
      const input = {
        ownerSubject: svcOwner,
        tenantId: "tenant-1",
        mime: "image/png",
        buffer: Buffer.from("0123456789"),
        variantRoles: ["avatar"] as const,
      };

      const results = await Promise.allSettled([
        serviceA.upload(input, actor, policy),
        serviceB.upload(input, actor, policy),
        serviceA.upload(input, actor, policy),
        serviceB.upload(input, actor, policy),
      ]);

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
      expect(results.filter((r) => r.status === "rejected")).toHaveLength(2);
      expect(await serviceA.listByOwner(svcOwner, "tenant-1")).toHaveLength(2);
    }, 30_000);

    it("survie après recréation d'instance : get/list identiques à l'asset d'origine", async () => {
      const soloOwner = owner("survival-user");
      const asset = makeAsset("survival-1", soloOwner);
      const store1 = createPostgresMediaMetadataStore(makePort(testUrl.href));
      await store1.put(asset);

      const restarted = createPostgresMediaMetadataStore(
        makePort(testUrl.href),
      );
      expect(await restarted.get("survival-1")).toEqual(asset);
      expect(await restarted.listByOwner(soloOwner, "tenant-1")).toEqual([
        asset,
      ]);
    }, 30_000);

    it("tombstone persistant après recréation : get inclut, list défaut exclut, explicite inclut", async () => {
      const soloOwner = owner("tombstone-user");
      const asset = makeAsset("tombstone-1", soloOwner);
      const store1 = createPostgresMediaMetadataStore(makePort(testUrl.href));
      await store1.put(asset);
      const tombstoned = await store1.tombstone("tombstone-1", DELETED_AT_ISO);
      expect(tombstoned).toEqual({ ...asset, deletedAt: DELETED_AT_ISO });

      const restarted = createPostgresMediaMetadataStore(
        makePort(testUrl.href),
      );
      expect(await restarted.get("tombstone-1")).toEqual({
        ...asset,
        deletedAt: DELETED_AT_ISO,
      });
      expect(await restarted.listByOwner(soloOwner, "tenant-1")).toEqual([]);
      expect(
        await restarted.listByOwner(soloOwner, "tenant-1", {
          includeDeleted: true,
        }),
      ).toEqual([{ ...asset, deletedAt: DELETED_AT_ISO }]);
    }, 30_000);
  },
);
