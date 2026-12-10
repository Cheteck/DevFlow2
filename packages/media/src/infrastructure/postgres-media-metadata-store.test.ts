/**
 * @mosaix/media — adaptateur PostgreSQL sur FAUX `DatabasePort` transactionnel.
 *
 * Couverture TOUJOURS exécutée (sans PostgreSQL) de la logique du store :
 * reconstruction champ à champ, refus doublon/quota sans écriture,
 * tombstone (sémantique mémoire), verrou advisory en première
 * instruction de chaque transaction.
 *
 * LIMITES EXPLICITES du faux (ne pas les confondre avec des preuves réelles) :
 * - le verrou advisory PostgreSQL y est un no-op enregistré, pas un verrou
 *   serveur ; la sérialisation des transactions concurrentes est simulée
 *   par une file mutex du faux — la preuve réelle (deux instances store,
 *   uploads concurrents, quota agrégé tenu) est dans
 *   `postgres-media-metadata-store.integration.test.ts` (harnais réel
 *   env-gaté `MOSAIX_TEST_DATABASE_URL`) ;
 * - le rollback y est un staging en mémoire jeté en cas d'erreur, pas un
 *   ROLLBACK PostgreSQL ;
 * - le SQL interprété est le sous-ensemble émis par `@mosaix/orm` pour
 *   les opérations du store (INSERT/SELECT/UPDATE sur `media.assets`).
 */
import { describe, expect, it } from "vitest";

import type {
  DatabaseCapabilities,
  DatabaseConnection,
  DatabasePort,
  MigrationLock,
} from "@mosaix/ports-database";
import type { ActorReference } from "@mosaix/contracts";

import type { MediaAsset } from "../media-types.js";
import { MediaServiceError } from "../media-types.js";
import { createPostgresMediaMetadataStore } from "./postgres-media-metadata-store.js";

type Row = Record<string, unknown>;
type Tables = Record<"assets", Row[]>;

function parseAssignments(
  segment: string,
  params: readonly unknown[],
): Array<[string, unknown]> {
  const out: Array<[string, unknown]> = [];
  for (const match of segment.matchAll(/"(\w+)" = \$(\d+)/g)) {
    out.push([match[1]!, params[Number(match[2]) - 1]]);
  }
  return out;
}

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a ?? "").localeCompare(String(b ?? ""));
}

class FakeMediaDatabasePort implements DatabasePort {
  readonly capabilities: DatabaseCapabilities = {
    dialect: "postgres",
    transactions: true,
    lock: { distributed: false, processSafe: true, runtimeSafe: true },
  };

  tables: Tables = { assets: [] };
  /** Pour chaque transaction ouverte : sa 1re instruction était-elle le verrou advisory ? */
  readonly txFirstStatementWasLock: boolean[] = [];

  private txChain: Promise<unknown> = Promise.resolve();

  private runSql(
    tables: Tables,
    sql: string,
    params: readonly unknown[] = [],
  ): Row[] | number {
    if (sql.includes("pg_advisory_xact_lock")) return [];

    const insert =
      /^INSERT INTO "media"\."(\w+)" \(([^)]+)\) VALUES \(([^)]+)\)(?: RETURNING \*)?$/.exec(
        sql,
      );
    if (insert) {
      const table = insert[1] as keyof Tables;
      const cols = insert[2]!
        .split(",")
        .map((c) => c.trim().replace(/^"|"$/g, ""));
      const placeholders = insert[3]!.split(",").map((p) => p.trim());
      const row: Row = {};
      cols.forEach((col, i) => {
        const m = /^\$(\d+)$/.exec(placeholders[i]!);
        row[col] = m ? params[Number(m[1]) - 1] : undefined;
      });
      const rows = tables[table];
      if (rows.some((r) => r["id"] === row["id"])) {
        throw new Error(
          `duplicate key value violates unique constraint (fake PK ${table}.id)`,
        );
      }
      rows.push(structuredClone(row));
      return [structuredClone(row)];
    }

    const select =
      /^SELECT .* FROM "media"\."(\w+)"(?: WHERE (.+?))?(?: ORDER BY (.+?))?(?: LIMIT (\d+))?(?: OFFSET (\d+))?$/.exec(
        sql,
      );
    if (select) {
      const table = select[1] as keyof Tables;
      let rows = tables[table].map((r) => structuredClone(r));
      if (select[2]) {
        for (const [col, value] of parseAssignments(select[2], params)) {
          rows = rows.filter((r) => r[col] === value);
        }
      }
      if (select[3]) {
        const terms = [...select[3].matchAll(/"(\w+)" (ASC|DESC)/g)].map(
          (m) => ({ col: m[1]!, desc: m[2] === "DESC" }),
        );
        rows.sort((a, b) => {
          for (const term of terms) {
            const c = compareValues(a[term.col], b[term.col]);
            if (c !== 0) return term.desc ? -c : c;
          }
          return 0;
        });
      }
      const offset = select[5] ? Number(select[5]) : 0;
      if (offset > 0) rows = rows.slice(offset);
      if (select[4]) rows = rows.slice(0, Number(select[4]));
      return rows;
    }

    const update = /^UPDATE "media"\."(\w+)" SET (.+?) WHERE (.+)$/.exec(sql);
    if (update) {
      const table = update[1] as keyof Tables;
      const assignments = parseAssignments(update[2]!, params);
      const wheres = parseAssignments(update[3]!, params);
      let count = 0;
      for (const row of tables[table]) {
        if (wheres.every(([col, value]) => row[col] === value)) {
          for (const [col, value] of assignments) row[col] = value;
          count += 1;
        }
      }
      return count;
    }

    throw new Error(`FakeMediaDatabasePort: unsupported SQL: ${sql}`);
  }

  private connectionOver(
    tables: Tables,
    onFirstStatement?: (sql: string) => void,
  ): DatabaseConnection {
    let first = true;
    const spy = (sql: string): void => {
      if (first) {
        first = false;
        onFirstStatement?.(sql);
      }
    };
    return {
      query: async <T = Row>(
        sql: string,
        params?: readonly unknown[],
      ): Promise<T[]> => {
        spy(sql);
        return this.runSql(tables, sql, params) as T[];
      },
      execute: async (
        sql: string,
        params?: readonly unknown[],
      ): Promise<number> => {
        spy(sql);
        const result = this.runSql(tables, sql, params);
        return Array.isArray(result) ? result.length : result;
      },
    };
  }

  async query<T = Row>(sql: string, params?: readonly unknown[]): Promise<T[]> {
    return this.runSql(this.tables, sql, params) as T[];
  }

  async execute(sql: string, params?: readonly unknown[]): Promise<number> {
    const result = this.runSql(this.tables, sql, params);
    return Array.isArray(result) ? result.length : result;
  }

  async transaction<T>(fn: (tx: DatabaseConnection) => Promise<T>): Promise<T> {
    // Sérialisation SIMULÉE des transactions concurrentes (mutex du faux) :
    // elle mime l'effet du verrou advisory réel, sans le prouver.
    const run = async (): Promise<T> => {
      const staged = structuredClone(this.tables);
      const conn = this.connectionOver(staged, (sql) => {
        this.txFirstStatementWasLock.push(
          sql.includes("pg_advisory_xact_lock"),
        );
      });
      const result = await fn(conn);
      this.tables = staged;
      return result;
    };
    const result = this.txChain.then(run, run);
    this.txChain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async acquireMigrationLock(): Promise<MigrationLock> {
    return { release: async () => undefined };
  }
}

const OWNER: ActorReference = {
  namespace: "solara",
  type: "user",
  id: "user-1",
};
const OTHER_OWNER: ActorReference = {
  namespace: "solara",
  type: "user",
  id: "user-2",
};
const AT_ISO = "2026-12-10T12:00:00.000Z";
const DELETED_AT_ISO = "2026-12-10T13:00:00.000Z";

function makeAsset(
  id: string,
  overrides: Partial<MediaAsset> = {},
): MediaAsset {
  return {
    id,
    ownerSubject: OWNER,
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
      {
        role: "avatar",
        url: "/media/assets/avatar.webp",
        width: 200,
        height: 200,
        format: "webp",
      },
    ],
    provenance: { source: "solara-upload", uploadedBy: "user-1", at: AT_ISO },
    visibility: "public",
    ...overrides,
  };
}

describe("PostgresMediaMetadataStore sur faux DatabasePort (logique — pas le vrai verrou PG)", () => {
  it("reconstruction champ à champ : asset complet -> put -> get/list égaux en profondeur", async () => {
    const fake = new FakeMediaDatabasePort();
    const store = createPostgresMediaMetadataStore(fake);
    const asset = makeAsset("asset-1");

    await store.put(asset);

    expect(await store.get("asset-1")).toEqual(asset);
    expect(await store.get("missing")).toBeNull();
    expect(await store.listByOwner(OWNER, "tenant-1")).toEqual([asset]);
    expect(await store.listByOwner(OTHER_OWNER, "tenant-1")).toEqual([]);
    expect(await store.listByOwner(OWNER, "tenant-2")).toEqual([]);
  });

  it("private + variante sans dimensions : aller-retour exact", async () => {
    const fake = new FakeMediaDatabasePort();
    const store = createPostgresMediaMetadataStore(fake);
    const asset = makeAsset("asset-private", {
      visibility: "private",
      variants: [
        { role: "cover", url: "/media/assets/cover.jpg", format: "jpeg" },
      ],
    });

    await store.put(asset);

    expect(await store.get("asset-private")).toEqual(asset);
  });

  it("doublon d'id : refus typé, zéro écriture ajoutée, ligne d'origine intacte", async () => {
    const fake = new FakeMediaDatabasePort();
    const store = createPostgresMediaMetadataStore(fake);
    const asset = makeAsset("asset-1");
    await store.put(asset);

    await expect(
      store.put(makeAsset("asset-1", { mime: "image/jpeg" })),
    ).rejects.toThrow(MediaServiceError);
    await expect(store.put(asset)).rejects.toThrow(/already exists/);
    expect(await store.listByOwner(OWNER, "tenant-1")).toEqual([asset]);
    expect(fake.tables.assets).toHaveLength(1);
  });

  it("tombstone : première date conservée, listByOwner défaut/explicite, inconnu -> null", async () => {
    const fake = new FakeMediaDatabasePort();
    const store = createPostgresMediaMetadataStore(fake);
    const asset = makeAsset("asset-1");
    await store.put(asset);

    const tombstoned = await store.tombstone("asset-1", DELETED_AT_ISO);
    expect(tombstoned).toEqual({ ...asset, deletedAt: DELETED_AT_ISO });
    expect(await store.get("asset-1")).toEqual({
      ...asset,
      deletedAt: DELETED_AT_ISO,
    });
    expect(await store.listByOwner(OWNER, "tenant-1")).toEqual([]);
    expect(
      await store.listByOwner(OWNER, "tenant-1", { includeDeleted: true }),
    ).toEqual([{ ...asset, deletedAt: DELETED_AT_ISO }]);

    // Deuxième tombstone avec une autre date : la première gagne (sémantique mémoire).
    expect(
      await store.tombstone("asset-1", "2026-12-11T00:00:00.000Z"),
    ).toEqual({ ...asset, deletedAt: DELETED_AT_ISO });
    expect(await store.tombstone("missing", DELETED_AT_ISO)).toBeNull();
  });

  it("quota store — count : put au-delà refusé sans écriture, autre owner non affecté, tombstone libère", async () => {
    const fake = new FakeMediaDatabasePort();
    const store = createPostgresMediaMetadataStore(fake, {
      maxAssetsPerOwner: 1,
    });

    await store.put(makeAsset("asset-1"));
    await expect(store.put(makeAsset("asset-2"))).rejects.toThrow(
      /maxAssetsPerOwner/,
    );
    expect(await store.get("asset-2")).toBeNull();
    expect(await store.listByOwner(OWNER, "tenant-1")).toHaveLength(1);

    await store.put(makeAsset("asset-other", { ownerSubject: OTHER_OWNER }));
    expect(await store.get("asset-other")).not.toBeNull();

    await store.tombstone("asset-1", DELETED_AT_ISO);
    await store.put(makeAsset("asset-2"));
    expect(await store.get("asset-2")).not.toBeNull();
    expect(await store.listByOwner(OWNER, "tenant-1")).toHaveLength(1);
  });

  it("quotas store — bytes par asset et total propriétaire refusés sans écriture", async () => {
    const fakeBytes = new FakeMediaDatabasePort();
    const storeBytes = createPostgresMediaMetadataStore(fakeBytes, {
      maxBytesPerAsset: 5,
    });
    await expect(storeBytes.put(makeAsset("asset-big"))).rejects.toThrow(
      /maxBytesPerAsset/,
    );
    expect(await storeBytes.get("asset-big")).toBeNull();

    const fakeTotal = new FakeMediaDatabasePort();
    const storeTotal = createPostgresMediaMetadataStore(fakeTotal, {
      maxTotalBytesPerOwner: 15,
    });
    await storeTotal.put(makeAsset("asset-1", { sizeBytes: 10 }));
    await expect(
      storeTotal.put(makeAsset("asset-2", { sizeBytes: 10 })),
    ).rejects.toThrow(/maxTotalBytesPerOwner/);
    expect(await storeTotal.get("asset-2")).toBeNull();
    expect(await storeTotal.listByOwner(OWNER, "tenant-1")).toHaveLength(1);
  });

  it("verrou advisory : première instruction de chaque transaction (put et tombstone)", async () => {
    const fake = new FakeMediaDatabasePort();
    const store = createPostgresMediaMetadataStore(fake);
    await store.put(makeAsset("asset-1"));
    await store.tombstone("asset-1", DELETED_AT_ISO);
    expect(fake.txFirstStatementWasLock.length).toBeGreaterThanOrEqual(2);
    expect(fake.txFirstStatementWasLock.every(Boolean)).toBe(true);
  });
});
