/**
 * @mosaix/media — adaptateur PostgreSQL du port `MediaMetadataStore`
 * (Media-2 lot 3B, ADR-0055).
 *
 * Patron `@mosaix/orm` (cf. `postgres-trust-store` et `postgres-social-repository`
 * de Solara) : le seul point touchant le `DatabasePort` est la fabrique
 * et la transaction ; toutes les lectures/écritures passent par
 * `Repository.transactionWith` sur le repository de `media.assets` —
 * aucune détection structurelle, un seul SQL littéral (le verrou
 * advisory, couvert par la baseline ratchet `RAW_SQL_BASELINE`).
 *
 * Autorité quota (le pré-check du service reste au-dessus, ce store
 * fait foi) : `put` ouvre UNE transaction ; premier acte, AVANT tout
 * comptage, le verrou consultatif transactionnel
 * `pg_advisory_xact_lock(hashtext(<clé propriétaire>))` sur la
 * connexion transactionnelle (clé
 * `media:<tenantId>:<ownerNamespace>:<ownerType>:<ownerId>`). Sous ce
 * verrou, le doublon d'`id` est revérifié, puis `count` + total bytes
 * des assets NON tombstonés du propriétaire dans le tenant sont
 * recomptés depuis les lignes persistées ; tout dépassement de la
 * politique injectée au constructeur (`MediaQuotaPolicy`, mêmes
 * bornes que le service) refuse l'écriture SANS rien écrire (throw
 * dans la transaction = rollback). Deux instances concordantes
 * (même processus ou non) se sérialisent donc côté serveur : le
 * quota ne peut pas être dépassé en agrégé.
 *
 * `tombstone` sémantique mémoire conservée exactement : première date
 * conservée si déjà tombstoné, `null` si inconnu, aucun blob touché
 * (le service orchestre le nettoyage). Elle tourne aussi en
 * transaction, sous un verrou advisory par asset
 * (`media-tombstone:<id>`), pour que le premier tombstone gagne entre
 * instances concurrentes.
 *
 * Dates/JSON : conversion bornée documentée ({@link toIsoString},
 * {@link asJsonValue} — même discipline que Trust : une valeur
 * illisible est conservée verbatim plutôt que réécrite). `variants`
 * et `provenance` sont persistés en JSONB complets et reconstruits
 * champ à champ ; une clé supplémentaire éventuelle dans le JSONB
 * est conservée telle quelle, jamais perdue en route.
 */

import { Model, Repository } from "@mosaix/orm";
import type { DatabaseConnection, DatabasePort } from "@mosaix/ports-database";

import type { ActorReference } from "@mosaix/contracts";

import type { MediaMetadataStore } from "../media-ports.js";
import type {
  MediaAsset,
  MediaListOptions,
  MediaProvenance,
  MediaQuotaPolicy,
  MediaVariant,
  MediaVisibility,
} from "../media-types.js";
import { MediaServiceError } from "../media-types.js";

class MediaAssetRow extends Model {
  static tableName = "media.assets";
  static override casts = {
    size_bytes: "number",
    variants: "json",
    provenance: "json",
    deleted_at: "date",
    created_at: "date",
  } as const;
}

interface MediaTxRepos {
  readonly tx: DatabaseConnection;
  readonly assets: Repository<MediaAssetRow>;
}

function toRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function toSizeBytes(value: unknown): number {
  const size = typeof value === "bigint" ? Number(value) : Number(value);
  return Number.isFinite(size) && size >= 0 ? size : 0;
}

/**
 * Conversion bornée `timestamptz`/driver → ISO 8601 du contrat.
 * `Date` valide → `toISOString()` ; chaîne parsable → forme ISO
 * canonique ; toute autre valeur illisible est retournée verbatim
 * (jamais réécrite silencieusement), même discipline que Trust.
 */
function toIsoString(value: unknown): string {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  }
  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return value === null || value === undefined ? "" : String(value);
}

/** JSONB peut revenir objet (driver pg) ou chaîne (autres drivers) : les deux formes sont acceptées, jamais inventées. */
function asJsonValue<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

/**
 * `created_at` dérivé de `provenance.at` (la colonne n'est pas
 * authoritative : le JSONB `provenance` reste la source verbatim).
 * Date illisible → `null`, jamais une date inventée.
 */
function createdAtOf(asset: MediaAsset): string | null {
  const at = asset.provenance?.at;
  if (typeof at !== "string") return null;
  const parsed = new Date(at);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function assetRecord(asset: MediaAsset): Record<string, unknown> {
  return {
    id: asset.id,
    owner_namespace: asset.ownerSubject.namespace,
    owner_type: asset.ownerSubject.type,
    owner_id: asset.ownerSubject.id,
    tenant_id: asset.tenantId,
    mime: asset.mime,
    size_bytes: asset.sizeBytes,
    variants: asset.variants,
    provenance: asset.provenance,
    visibility: asset.visibility,
    deleted_at: asset.deletedAt ?? null,
    created_at: createdAtOf(asset),
  };
}

function rowToAsset(raw: Record<string, unknown>): MediaAsset {
  const deletedAt = raw["deleted_at"];
  return {
    id: asString(raw["id"]),
    ownerSubject: {
      namespace: asString(raw["owner_namespace"]),
      type: asString(raw["owner_type"]),
      id: asString(raw["owner_id"]),
    },
    tenantId: asString(raw["tenant_id"]),
    mime: asString(raw["mime"]),
    sizeBytes: toSizeBytes(raw["size_bytes"]),
    // Toutes les clés persistées des variantes/provenance sont
    // conservées : en perdre une masquerait une altération du JSONB.
    variants: asJsonValue<readonly MediaVariant[]>(raw["variants"], []),
    provenance: asJsonValue<MediaProvenance>(raw["provenance"], {
      source: "",
      uploadedBy: "",
      at: "",
    }),
    visibility: asString(raw["visibility"]) as MediaVisibility,
    ...(deletedAt !== null && deletedAt !== undefined
      ? { deletedAt: toIsoString(deletedAt) }
      : {}),
  };
}

export class PostgresMediaMetadataStore implements MediaMetadataStore {
  private readonly db: DatabasePort;
  private readonly quotaPolicy: MediaQuotaPolicy;
  private readonly assetsRepo: Repository<MediaAssetRow>;

  constructor(db: DatabasePort, quotaPolicy: MediaQuotaPolicy = {}) {
    this.db = PostgresMediaMetadataStore.withCapabilities(db);
    this.quotaPolicy = quotaPolicy;
    this.assetsRepo = new Repository<MediaAssetRow>(
      this.db,
      MediaAssetRow,
      "media.assets",
      "id",
    );
  }

  /**
   * The DatabasePort contract always carries `capabilities` (the Repository
   * derives its dialect from it); this fallback only keeps minimal test
   * doubles exposing query/execute/transaction working, as they did with
   * hand-written SQL (patron `postgres-trust-store`). A port that DECLARES
   * another dialect is refused loudly: `pg_advisory_xact_lock` is
   * PostgreSQL-only and must never be silently skipped.
   */
  private static withCapabilities(db: DatabasePort): DatabasePort {
    if (db.capabilities?.dialect) {
      if (db.capabilities.dialect !== "postgres") {
        throw new MediaServiceError(
          `PostgresMediaMetadataStore refused: dialect "${db.capabilities.dialect}" is not postgres (pg_advisory_xact_lock unavailable)`,
        );
      }
      return db;
    }
    return {
      capabilities: {
        dialect: "postgres",
        transactions: true,
        lock: { distributed: false, processSafe: true, runtimeSafe: true },
      },
      query: (sql, params) => db.query(sql, params),
      execute: (sql, params) => db.execute(sql, params),
      transaction: (fn) => db.transaction(fn),
      acquireMigrationLock: () => db.acquireMigrationLock(),
    };
  }

  /** Une transaction par mutation ; premier acte : le verrou advisory de la clé donnée, AVANT toute lecture. */
  private async withLockedTransaction<R>(
    lockKey: string,
    fn: (repos: MediaTxRepos) => Promise<R>,
  ): Promise<R> {
    return this.assetsRepo.transactionWith(async (repoFor, tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [lockKey]);
      return fn({
        tx,
        assets: repoFor(MediaAssetRow, "media.assets", "id"),
      });
    });
  }

  private async findAssetRow(
    repo: Repository<MediaAssetRow>,
    id: string,
  ): Promise<Record<string, unknown> | null> {
    const rows = await repo.executeQuery(
      repo.query().where("id", "=", id).limit(1),
    );
    const first = rows[0] as unknown;
    return first === undefined ? null : toRecord(first);
  }

  /** Lignes du propriétaire dans le tenant (tombstones inclus ; filtrage en mémoire après reconstruction, déterministe). */
  private async ownerRows(
    repo: Repository<MediaAssetRow>,
    ownerSubject: ActorReference,
    tenantId: string,
  ): Promise<readonly MediaAsset[]> {
    const rows = await repo.executeQuery(
      repo
        .query()
        .where("tenant_id", "=", tenantId)
        .where("owner_namespace", "=", ownerSubject.namespace)
        .where("owner_type", "=", ownerSubject.type)
        .where("owner_id", "=", ownerSubject.id)
        .orderBy("created_at", "ASC")
        .orderBy("id", "ASC"),
    );
    return rows.map((row) => rowToAsset(toRecord(row as unknown)));
  }

  /**
   * Contrôle quota AUTORITAIRE sous verrou (dans la transaction du
   * `put`) : recompté depuis les lignes persistées non tombstonées.
   * Un asset déjà tombstoné à l'insert ne consomme aucun quota.
   */
  private assertQuotaWithinPolicy(
    asset: MediaAsset,
    existingLive: readonly MediaAsset[],
  ): void {
    const policy = this.quotaPolicy;
    if (asset.deletedAt !== undefined) return;
    if (
      policy.maxBytesPerAsset !== undefined &&
      asset.sizeBytes > policy.maxBytesPerAsset
    ) {
      throw new MediaServiceError(
        `Media metadata refused: size ${asset.sizeBytes} bytes exceeds maxBytesPerAsset ${policy.maxBytesPerAsset}`,
      );
    }
    if (
      policy.maxAssetsPerOwner !== undefined &&
      existingLive.length >= policy.maxAssetsPerOwner
    ) {
      throw new MediaServiceError(
        `Media metadata refused: quota maxAssetsPerOwner ${policy.maxAssetsPerOwner} reached for owner in tenant ${asset.tenantId}`,
      );
    }
    if (policy.maxTotalBytesPerOwner !== undefined) {
      const total = existingLive.reduce(
        (sum, existing) => sum + existing.sizeBytes,
        asset.sizeBytes,
      );
      if (total > policy.maxTotalBytesPerOwner) {
        throw new MediaServiceError(
          `Media metadata refused: quota maxTotalBytesPerOwner ${policy.maxTotalBytesPerOwner} would be exceeded in tenant ${asset.tenantId}`,
        );
      }
    }
  }

  async put(asset: MediaAsset): Promise<void> {
    const owner = asset.ownerSubject;
    const lockKey = `media:${asset.tenantId}:${owner.namespace}:${owner.type}:${owner.id}`;
    await this.withLockedTransaction(lockKey, async ({ assets }) => {
      if ((await this.findAssetRow(assets, asset.id)) !== null) {
        throw new MediaServiceError(
          `Media metadata refused: asset already exists: ${asset.id}`,
        );
      }
      const policy = this.quotaPolicy;
      if (
        asset.deletedAt === undefined &&
        (policy.maxAssetsPerOwner !== undefined ||
          policy.maxTotalBytesPerOwner !== undefined)
      ) {
        const existingLive = (
          await this.ownerRows(assets, owner, asset.tenantId)
        ).filter((existing) => existing.deletedAt === undefined);
        this.assertQuotaWithinPolicy(asset, existingLive);
      } else {
        this.assertQuotaWithinPolicy(asset, []);
      }
      // La PK `media.assets.id` reste le garde-fou final : un doublon
      // concurrent hors verrou coopératif fait échouer l'INSERT et la
      // transaction rollback en entier (zéro écriture partielle).
      await assets.create(assetRecord(asset));
    });
  }

  async get(id: string): Promise<MediaAsset | null> {
    const row = await this.findAssetRow(this.assetsRepo, id);
    return row === null ? null : rowToAsset(row);
  }

  async listByOwner(
    ownerSubject: ActorReference,
    tenantId: string,
    options: MediaListOptions = {},
  ): Promise<readonly MediaAsset[]> {
    const assets = await this.ownerRows(
      this.assetsRepo,
      ownerSubject,
      tenantId,
    );
    return options.includeDeleted === true
      ? assets
      : assets.filter((asset) => asset.deletedAt === undefined);
  }

  async tombstone(id: string, deletedAt: string): Promise<MediaAsset | null> {
    return this.withLockedTransaction(
      `media-tombstone:${id}`,
      async ({ assets }) => {
        const row = await this.findAssetRow(assets, id);
        if (row === null) return null;
        const existing = rowToAsset(row);
        // Sémantique mémoire : la première date de tombstone gagne.
        if (existing.deletedAt !== undefined) return existing;
        const updated = await assets.updateWhere(
          { id },
          { deleted_at: deletedAt },
        );
        if (updated === 0) return null;
        return { ...existing, deletedAt: toIsoString(deletedAt) };
      },
    );
  }
}

/**
 * Fabrique de composition : seul point recevant le `DatabasePort` (et la
 * politique quota du store) pour construire l'adaptateur PostgreSQL du
 * `MediaMetadataStore`. Le composition root choisit explicitement cet
 * adapter ; aucun fallback mémoire silencieux n'existe côté wiring.
 */
export function createPostgresMediaMetadataStore(
  db: DatabasePort,
  quotaPolicy: MediaQuotaPolicy = {},
): MediaMetadataStore {
  return new PostgresMediaMetadataStore(db, quotaPolicy);
}
