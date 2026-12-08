/**
 * @ijideals/geon — PostgreSQL Repository Adapter
 * Implémentation des ports de persistance pour Geon via DatabasePort + Repository (@mosaix/orm).
 * Suit le même patron que PostgresSpaceRepository (raw SQL via db.query/db.execute).
 *
 * Convention de nommage : les colonnes physiques sont en camelCase, identiques
 * aux propriétés des modèles `@mosaix/orm` (aucune conversion à la lecture).
 * Tous les identifiants camelCase sont donc systématiquement quotés en SQL,
 * sans quoi PostgreSQL les replierait en minuscules.
 */

import { Repository, type QueryBuilder } from "@mosaix/orm";
import type { DatabasePort, DatabaseConnection } from "@mosaix/ports-database";
import type {
  UUID,
  Place,
  Address,
  GeoLocation,
  GeoArea,
  ExternalReference,
  SpatialSearchParams,
  SpatialSearchResult,
  PlaceWithDistance,
  GeoFilters,
  GeoAreaGeometry,
  Coordinates,
  RadiusMeters,
  AddressType,
  PrivacyLevel,
} from "../domain/types.js";
import { createCoordinates } from "../domain/types.js";
import {
  PlaceRepositoryPort,
  AddressRepositoryPort,
  LocationRepositoryPort,
  AreaRepositoryPort,
  ExternalReferenceRepositoryPort,
  GeonAdapters,
} from "../domain/ports.js";
import {
  PlaceModel,
  AddressModel,
  LocationModel,
  AreaModel,
  ExternalReferenceModel,
  placeModelToDomain,
  addressModelToDomain,
  locationModelToDomain,
  areaModelToDomain,
  externalReferenceModelToDomain,
} from "./geon-orm-models.js";
import {
  isPointInAreaGeometry,
  calculateBoundingBox,
  boundingBoxesOverlap,
  calculateBearing,
  calculateGeodesicDistance,
  toDistanceMeters,
} from "../domain/models.js";
import type { PlaceType, AreaType } from "../domain/types.js";

/**
 * Configuration du repository PostgreSQL.
 */
export interface PostgresRepositoryConfig {
  databasePort: DatabasePort;
  schema?: string;
}

/** Colonnes de `geon_places` acceptées en écriture partielle. */
const PLACE_PATCH_COLUMNS = [
  "name",
  "slug",
  "description",
  "type",
  "customType",
  "status",
  "visibility",
  "primaryAddressId",
  "primaryLocationId",
  "spaceId",
  "ownerId",
  "metadata",
  "tags",
  "archivedAt",
] as const;

/** Colonnes de `geon_addresses` acceptées en écriture partielle. */
const ADDRESS_PATCH_COLUMNS = [
  "placeId",
  "type",
  "isPrimary",
  "recipient",
  "department",
  "thoroughfare",
  "premiseNumber",
  "subPremise",
  "thoroughfareName",
  "thoroughfareType",
  "dependentLocality",
  "locality",
  "dependentAdministrativeArea",
  "administrativeArea",
  "postalCode",
  "country",
  "countryCode",
  "language",
  "script",
  "formatted",
  "confidence",
  "provenance",
  "providerId",
  "providerPlaceId",
  "verifiedAt",
  "verifiedBy",
  "status",
  "metadata",
] as const;

/** Colonnes de `geon_locations` acceptées en écriture partielle. */
const LOCATION_PATCH_COLUMNS = [
  "placeId",
  "accuracy",
  "label",
  "purpose",
  "customPurpose",
  "observedAt",
  "validUntil",
  "source",
  "providerId",
  "providerLocationId",
  "confidence",
  "privacyLevel",
  "consentId",
  "metadata",
] as const;

/** Colonnes de `geon_areas` acceptées en écriture partielle (hors géométrie). */
const AREA_PATCH_COLUMNS = [
  "name",
  "description",
  "type",
  "customType",
  "spaceId",
  "ownerId",
  "metadata",
  "tags",
  "validFrom",
  "validUntil",
] as const;

/**
 * Projette un patch applicatif sur les colonnes physiques d'une table.
 * Les clés inconnues (`addresses`, `locations`, `externalReferences`,
 * `geometry`, `coordinates`…) sont ignorées : elles ne sont pas persistables
 * telles quelles et sont traitées explicitement par l'appelant.
 */
function buildColumnPatch(
  patch: Record<string, unknown>,
  allowed: readonly string[],
  jsonColumns: readonly string[] = [],
): Record<string, unknown> {
  const json = new Set(jsonColumns);
  const row: Record<string, unknown> = {};
  for (const column of allowed) {
    const value = patch[column];
    if (value === undefined) continue;
    row[column] = json.has(column) && value !== null ? JSON.stringify(value) : value;
  }
  return row;
}

/** Ajoute les colonnes `longitude`/`latitude`/`altitude` issues d'un point. */
function applyCoordinates(row: Record<string, unknown>, coordinates?: Coordinates): void {
  if (!coordinates) return;
  row.longitude = coordinates.longitude;
  row.latitude = coordinates.latitude;
  row.altitude = coordinates.altitude ?? null;
}

/**
 * Implémentation des ports de persistance pour Geon via DatabasePort.
 * Le schéma physique (tables, index, colonnes) est défini par les migrations.
 */
export class PostgresGeonRepository
  implements PlaceRepositoryPort, AddressRepositoryPort, LocationRepositoryPort, AreaRepositoryPort, ExternalReferenceRepositoryPort
{
  private readonly db: DatabasePort;
  private readonly schema: string;

  private readonly places: Repository<PlaceModel>;
  private readonly addresses: Repository<AddressModel>;
  private readonly locations: Repository<LocationModel>;
  private readonly areas: Repository<AreaModel>;
  private readonly extRefs: Repository<ExternalReferenceModel>;

  constructor(config: PostgresRepositoryConfig) {
    if (!config.databasePort) {
      throw new Error("PostgresGeonRepository requires a DatabasePort");
    }
    this.db = config.databasePort;
    this.schema = config.schema ?? "geon";

    this.places = new Repository<PlaceModel>(this.db, PlaceModel, "geon_places", "id");
    this.addresses = new Repository<AddressModel>(this.db, AddressModel, "geon_addresses", "id");
    this.locations = new Repository<LocationModel>(this.db, LocationModel, "geon_locations", "id");
    this.areas = new Repository<AreaModel>(this.db, AreaModel, "geon_areas", "id");
    this.extRefs = new Repository<ExternalReferenceModel>(this.db, ExternalReferenceModel, "geon_external_references", "id");
  }

  private async tx<R>(fn: (tx: DatabaseConnection) => Promise<R>): Promise<R> {
    return this.db.transaction(fn);
  }

  /**
   * INSERT générique à partir d'un objet colonne → valeur, routé vers le
   * Repository composé de la table (génération SQL par le QueryBuilder ORM,
   * dialecte dérivé du port — remplace l'ancien INSERT manuel en $n).
   */
  private repoForInsert(table: string): { query(): QueryBuilder<Record<string, unknown>> } {
    switch (table) {
      case "geon_places":
        return this.places;
      case "geon_addresses":
        return this.addresses;
      case "geon_locations":
        return this.locations;
      case "geon_areas":
        return this.areas;
      case "geon_external_references":
        return this.extRefs;
      default:
        throw new Error(`insertRow: table inconnue "${table}"`);
    }
  }

  private async insertRow(table: string, row: Record<string, unknown>): Promise<void> {
    const { sql, params } = this.repoForInsert(table).query().insert(row).toSQL();
    await this.db.query(sql, params);
  }

  // ============================================================
  // HELPERS SPATIAUX — portables (longitude/latitude + géométries JSON)
  // ============================================================

  /**
   * Expression SQL de distance géodésique (mètres, formule de haversine)
   * entre le point ($lonIdx, $latIdx) et les colonnes `longitude`/`latitude`
   * de la table aliasée `alias`.
   */
  private haversineMetersSql(lonIdx: number, latIdx: number, alias = "l"): string {
    return `(6371000 * 2 * asin(sqrt(
      power(sin(radians(($${latIdx} - ${alias}."latitude") / 2)), 2) +
      cos(radians($${latIdx})) * cos(radians(${alias}."latitude")) *
      power(sin(radians(($${lonIdx} - ${alias}."longitude") / 2)), 2)
    )))`;
  }

  /**
   * Prédicat : le lieu possède au moins une position dans le rayon demandé.
   * Remplace `ST_DWithin` sans dépendre de PostGIS.
   */
  private placeWithinRadiusSql(lonIdx: number, latIdx: number, radiusIdx: number): string {
    return `EXISTS (
      SELECT 1 FROM "geon_place_locations" pl
      JOIN "geon_locations" l ON l."id" = pl."locationId"
      WHERE pl."placeId" = "geon_places"."id"
        AND ${this.haversineMetersSql(lonIdx, latIdx)} <= $${radiusIdx}
    )`;
  }

  /** Charge en un lot les entités liées aux lieux (évite le N+1). */
  private async loadPlaceRelations(placeIds: readonly UUID[]): Promise<{
    addresses: Map<UUID, Address[]>;
    locations: Map<UUID, GeoLocation[]>;
    areas: Map<UUID, GeoArea[]>;
    references: Map<UUID, ExternalReference[]>;
  }> {
    const addresses = new Map<UUID, Address[]>();
    const locations = new Map<UUID, GeoLocation[]>();
    const areas = new Map<UUID, GeoArea[]>();
    const references = new Map<UUID, ExternalReference[]>();

    if (placeIds.length === 0) return { addresses, locations, areas, references };
    const ids = [...placeIds];

    const [addressRows, locationRows, areaRows, referenceRows] = await Promise.all([
      this.db.query<Record<string, unknown>>(
        `SELECT * FROM "geon_addresses" WHERE "placeId" = ANY($1::uuid[]) ORDER BY "isPrimary" DESC`,
        [ids],
      ),
      this.db.query<Record<string, unknown>>(
        `SELECT * FROM "geon_locations" WHERE "placeId" = ANY($1::uuid[])`,
        [ids],
      ),
      this.db.query<Record<string, unknown>>(
        `SELECT a.*, pa."placeId" AS "linkPlaceId"
           FROM "geon_place_areas" pa
           JOIN "geon_areas" a ON a."id" = pa."areaId"
          WHERE pa."placeId" = ANY($1::uuid[])`,
        [ids],
      ),
      this.db.query<Record<string, unknown>>(
        `SELECT * FROM "geon_external_references" WHERE "placeId" = ANY($1::uuid[])`,
        [ids],
      ),
    ]);

    const push = <T>(map: Map<UUID, T[]>, key: UUID, value: T): void => {
      const current = map.get(key);
      if (current) current.push(value);
      else map.set(key, [value]);
    };

    for (const row of addressRows) {
      const address = addressModelToDomain(AddressModel.hydrate<AddressModel>(row));
      if (address.placeId) push(addresses, String(address.placeId), address);
    }
    for (const row of locationRows) {
      const location = locationModelToDomain(LocationModel.hydrate<LocationModel>(row));
      if (location.placeId) push(locations, String(location.placeId), location);
    }
    for (const row of areaRows) {
      const placeId = String(row.linkPlaceId);
      push(areas, placeId, areaModelToDomain(AreaModel.hydrate<AreaModel>(row)));
    }
    for (const row of referenceRows) {
      const reference = externalReferenceModelToDomain(
        ExternalReferenceModel.hydrate<ExternalReferenceModel>(row),
      );
      push(references, String(row.placeId), reference);
    }

    return { addresses, locations, areas, references };
  }

  /** Hydrate des lignes `geon_places` avec leurs relations et, si demandé, la distance. */
  private async hydratePlaces(
    rows: readonly Record<string, unknown>[],
    center?: Coordinates,
  ): Promise<PlaceWithDistance[]> {
    if (rows.length === 0) return [];
    const relations = await this.loadPlaceRelations(rows.map((row) => String(row.id)));

    return rows.map((row) => {
      const model = PlaceModel.hydrate<PlaceModel>(row);
      const id = String(model.id);
      const placeLocations = relations.locations.get(id) ?? [];
      const place = placeModelToDomain(
        model,
        relations.addresses.get(id) ?? [],
        placeLocations,
        relations.areas.get(id) ?? [],
        relations.references.get(id) ?? [],
      );

      if (!center || placeLocations.length === 0) return place as PlaceWithDistance;

      let nearest = placeLocations[0];
      let nearestDistance = calculateGeodesicDistance(center, nearest.coordinates);
      for (const location of placeLocations.slice(1)) {
        const distance = calculateGeodesicDistance(center, location.coordinates);
        if (distance < nearestDistance) {
          nearest = location;
          nearestDistance = distance;
        }
      }

      return {
        ...place,
        distance: toDistanceMeters(nearestDistance),
        bearing: calculateBearing(center, nearest.coordinates),
      } as PlaceWithDistance;
    });
  }

  /** Vrai si deux géométries (JSON) se chevauchent ou s'englobent. */
  private geometriesIntersect(a: GeoAreaGeometry, b: GeoAreaGeometry): boolean {
    if (!boundingBoxesOverlap(calculateBoundingBox(a), calculateBoundingBox(b))) {
      return false;
    }
    if (a.type === "Circle" && b.type === "Circle") {
      return calculateGeodesicDistance(a.center, b.center) <= a.radius + b.radius;
    }
    return true;
  }

  // ============================================================
  // PLACES
  // ============================================================

  async createPlace(place: Place): Promise<void> {
    await this.tx(async () => {
      await this.insertRow("geon_places", {
        id: place.id,
        name: place.name,
        slug: place.slug,
        description: place.description ?? null,
        type: place.type,
        customType: place.customType ?? null,
        status: place.status,
        visibility: place.visibility,
        primaryAddressId: place.primaryAddressId ?? null,
        primaryLocationId: place.primaryLocationId ?? null,
        spaceId: place.spaceId ?? null,
        ownerId: place.ownerId ?? null,
        metadata: JSON.stringify(place.metadata ?? {}),
        tags: JSON.stringify(place.tags ?? []),
        createdAt: place.createdAt,
        updatedAt: place.updatedAt,
        archivedAt: place.archivedAt ?? null,
      });
    });
  }

  async getPlace(id: UUID): Promise<Place | undefined> {
    const row = await this.places.findById(id);
    if (!row) return undefined;
    const [place] = await this.hydratePlaces([row as unknown as Record<string, unknown>]);
    return place;
  }

  async getPlaceBySlug(slug: string, spaceId?: UUID): Promise<Place | undefined> {
    const qb = this.places.query().where("slug", "=", slug).limit(1);
    if (spaceId) qb.where("spaceId", "=", spaceId);
    const { sql, params } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    if (rows.length === 0) return undefined;
    const [place] = await this.hydratePlaces(rows);
    return place;
  }

  async updatePlace(id: UUID, patch: Record<string, unknown>): Promise<Place | null> {
    const row = buildColumnPatch(patch, PLACE_PATCH_COLUMNS, ["metadata", "tags"]);
    if (Object.keys(row).length === 0) {
      return (await this.getPlace(id)) ?? null;
    }
    const updated = await this.places.update(id, { ...row, updatedAt: new Date().toISOString() });
    if (!updated) return null;
    const fresh = await this.places.findById(id);
    if (!fresh) return null;
    const [place] = await this.hydratePlaces([fresh as unknown as Record<string, unknown>]);
    return place ?? null;
  }

  async archivePlace(id: UUID): Promise<Place | null> {
    const updated = await this.places.update(id, {
      status: "archived",
      archivedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    if (!updated) return null;
    const row = await this.places.findById(id);
    if (!row) return null;
    const [place] = await this.hydratePlaces([row as unknown as Record<string, unknown>]);
    return place ?? null;
  }

  async listPlaces(params: SpatialSearchParams): Promise<SpatialSearchResult> {
    const limit = params.limit ?? 50;
    const offset = params.offset ?? 0;

    const where: string[] = [];
    const qParams: unknown[] = [];
    let pIdx = 0;

    if (params.spaceId) {
      pIdx++; where.push(`"spaceId" = $${pIdx}::uuid`); qParams.push(params.spaceId);
    }
    if (params.placeTypes?.length) {
      pIdx++; where.push(`"type" = ANY($${pIdx}::text[])`); qParams.push([...params.placeTypes]);
    }
    if (params.visibility?.length) {
      pIdx++; where.push(`"visibility" = ANY($${pIdx}::text[])`); qParams.push([...params.visibility]);
    }
    if (params.tags?.length) {
      pIdx++;
      where.push(
        `EXISTS (SELECT 1 FROM jsonb_array_elements_text("tags") AS tag WHERE tag = ANY($${pIdx}::text[]))`,
      );
      qParams.push([...params.tags]);
    }
    if (params.center && params.radius !== undefined) {
      const lonIdx = ++pIdx;
      qParams.push(params.center.longitude);
      const latIdx = ++pIdx;
      qParams.push(params.center.latitude);
      const radiusIdx = ++pIdx;
      qParams.push(params.radius);
      where.push(this.placeWithinRadiusSql(lonIdx, latIdx, radiusIdx));
    }

    const whereSql = where.length > 0 ? ` WHERE ${where.join(" AND ")}` : "";

    // Colonne calculée de distance (uniquement pour une recherche par proximité).
    const selectParams: unknown[] = [];
    let distanceColumn = "";
    if (params.center) {
      const lonIdx = qParams.length + selectParams.length + 1;
      selectParams.push(params.center.longitude);
      const latIdx = qParams.length + selectParams.length + 1;
      selectParams.push(params.center.latitude);
      distanceColumn =
        `, (SELECT MIN(${this.haversineMetersSql(lonIdx, latIdx)})` +
        ` FROM "geon_place_locations" pl2 JOIN "geon_locations" l ON l."id" = pl2."locationId"` +
        ` WHERE pl2."placeId" = "geon_places"."id") AS "distanceM"`;
    }

    const orderBy =
      params.sortBy === "name"
        ? `"name"`
        : params.sortBy === "distance" && params.center
          ? `"distanceM"`
          : `"createdAt"`;
    const orderDir = params.sortOrder === "desc" ? "DESC" : params.sortOrder === "asc" ? "ASC" : "DESC";

    const nextIdx = qParams.length + selectParams.length;
    const sql = `SELECT "geon_places".*${distanceColumn} FROM "geon_places"${whereSql} ORDER BY ${orderBy} ${orderDir} LIMIT $${nextIdx + 1} OFFSET $${nextIdx + 2}`;

    const rows = await this.db.query<Record<string, unknown>>(sql, [
      ...qParams,
      ...selectParams,
      limit,
      offset,
    ]);

    const countSql = `SELECT COUNT(*) AS cnt FROM "geon_places"${whereSql}`;
    const countRows = await this.db.query<{ cnt: string }>(countSql, qParams);
    const total = Number(countRows[0]?.cnt ?? 0);

    const places = await this.hydratePlaces(rows, params.center);

    return {
      places,
      total,
      limit,
      offset,
      hasMore: offset + rows.length < total,
    };
  }

  async searchNearby(
    center: Coordinates,
    radius: RadiusMeters,
    params?: Partial<SpatialSearchParams>,
  ): Promise<PlaceWithDistance[]> {
    return this.listPlaces({
      ...params,
      center,
      radius,
      sortBy: "distance",
      sortOrder: "asc",
    }).then((r) => r.places);
  }

  async searchInArea(
    areaId: UUID,
    params?: Partial<SpatialSearchParams>,
  ): Promise<PlaceWithDistance[]> {
    // Récupérer les placeId associés à l'area via la table de jointure
    const areaRows = await this.db.query<{ placeId: UUID }>(
      `SELECT "placeId" FROM "geon_place_areas" WHERE "areaId" = $1`,
      [areaId],
    );
    const placeIds = areaRows.map((r) => r.placeId);
    if (placeIds.length === 0) return [];

    const qb = this.places.query().whereIn("id", placeIds);
    if (params?.spaceId) qb.where("spaceId", "=", params.spaceId);
    if (params?.placeTypes?.length) qb.where("type", "IN", params.placeTypes);
    if (params?.visibility?.length) qb.where("visibility", "IN", params.visibility);
    qb.limit(params?.limit ?? 50);
    qb.offset(params?.offset ?? 0);

    const { sql, params: qParams } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, qParams);
    const places = await this.hydratePlaces(rows, params?.center);

    if (!params?.tags?.length) return places;
    const tags = params.tags;
    return places.filter((place) => (place.tags ?? []).some((tag) => tags.includes(tag)));
  }

  async searchInGeometry(
    geometry: GeoFilters["withinGeometry"],
    params?: Partial<SpatialSearchParams>,
  ): Promise<PlaceWithDistance[]> {
    if (!geometry) return [];

    // Pré-filtre SQL par boîte englobante, puis test exact en mémoire sur les
    // géométries JSON (pas de colonne PostGIS).
    const box = calculateBoundingBox(geometry);
    const locationRows = await this.db.query<{ placeId: UUID; longitude: number; latitude: number }>(
      `SELECT pl."placeId", l."longitude", l."latitude"
         FROM "geon_place_locations" pl
         JOIN "geon_locations" l ON l."id" = pl."locationId"
        WHERE l."longitude" BETWEEN $1 AND $2
          AND l."latitude" BETWEEN $3 AND $4`,
      [box.minLon, box.maxLon, box.minLat, box.maxLat],
    );

    const matching = new Set<UUID>();
    for (const row of locationRows) {
      const point = createCoordinates(Number(row.longitude), Number(row.latitude));
      if (isPointInAreaGeometry(point, geometry)) matching.add(String(row.placeId));
    }
    if (matching.size === 0) return [];

    const qb = this.places.query().whereIn("id", [...matching]);
    if (params?.spaceId) qb.where("spaceId", "=", params.spaceId);
    if (params?.placeTypes?.length) qb.where("type", "IN", params.placeTypes);
    if (params?.visibility?.length) qb.where("visibility", "IN", params.visibility);
    qb.orderBy("createdAt", "DESC");

    const { sql, params: qParams } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, qParams);
    let places = await this.hydratePlaces(rows, params?.center);

    if (params?.tags?.length) {
      const tags = params.tags;
      places = places.filter((place) => (place.tags ?? []).some((tag) => tags.includes(tag)));
    }

    const offset = params?.offset ?? 0;
    return places.slice(offset, offset + (params?.limit ?? 50));
  }

  async countPlaces(filters: GeoFilters): Promise<number> {
    const where: string[] = [];
    const qParams: unknown[] = [];
    let pIdx = 0;

    if (filters.spaceId) {
      pIdx++; where.push(`"spaceId" = $${pIdx}::uuid`); qParams.push(filters.spaceId);
    }
    if (filters.placeTypes?.length) {
      pIdx++; where.push(`"type" = ANY($${pIdx}::text[])`); qParams.push([...filters.placeTypes]);
    }
    if (filters.tags?.length) {
      pIdx++;
      where.push(
        `EXISTS (SELECT 1 FROM jsonb_array_elements_text("tags") AS tag WHERE tag = ANY($${pIdx}::text[]))`,
      );
      qParams.push([...filters.tags]);
    }
    if (filters.visibility?.length) {
      pIdx++; where.push(`"visibility" = ANY($${pIdx}::text[])`); qParams.push([...filters.visibility]);
    }
    if (filters.withinRadius) {
      const lonIdx = ++pIdx;
      qParams.push(filters.withinRadius.center.longitude);
      const latIdx = ++pIdx;
      qParams.push(filters.withinRadius.center.latitude);
      const radiusIdx = ++pIdx;
      qParams.push(filters.withinRadius.radius);
      where.push(this.placeWithinRadiusSql(lonIdx, latIdx, radiusIdx));
    }
    if (filters.withinArea) {
      pIdx++;
      where.push(
        `EXISTS (SELECT 1 FROM "geon_place_areas" pa WHERE pa."placeId" = "geon_places"."id" AND pa."areaId" = $${pIdx}::uuid)`,
      );
      qParams.push(filters.withinArea);
    }

    const whereSql = where.length > 0 ? ` WHERE ${where.join(" AND ")}` : "";
    const sql = `SELECT COUNT(*) AS cnt FROM "geon_places"${whereSql}`;
    const rows = await this.db.query<{ cnt: string }>(sql, qParams);
    return Number(rows[0]?.cnt ?? 0);
  }

  async isSlugAvailable(slug: string, spaceId?: UUID, excludeId?: UUID): Promise<boolean> {
    const qb = this.places.query().where("slug", "=", slug).limit(1);
    if (spaceId) qb.where("spaceId", "=", spaceId);
    if (excludeId) qb.where("id", "!=", excludeId);
    const { sql, params } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    return rows.length === 0;
  }

  async addAddressToPlace(placeId: UUID, addressId: UUID, isPrimary?: boolean): Promise<void> {
    await this.tx(async (tx) => {
      await tx.query(
        `INSERT INTO "geon_place_addresses" ("placeId", "addressId", "isPrimary")
         VALUES ($1, $2, $3)
         ON CONFLICT ("placeId", "addressId") DO UPDATE SET "isPrimary" = EXCLUDED."isPrimary"`,
        [placeId, addressId, isPrimary ?? false],
      );
      if (isPrimary) {
        await tx.query(
          `UPDATE "geon_places" SET "primaryAddressId" = $1, "updatedAt" = $2 WHERE "id" = $3`,
          [addressId, new Date().toISOString(), placeId],
        );
      }
    });
  }

  async removeAddressFromPlace(placeId: UUID, addressId: UUID): Promise<void> {
    await this.tx(async (tx) => {
      await tx.query(
        `DELETE FROM "geon_place_addresses" WHERE "placeId" = $1 AND "addressId" = $2`,
        [placeId, addressId],
      );
      await tx.query(
        `UPDATE "geon_places" SET "primaryAddressId" = NULL, "updatedAt" = $2 WHERE "id" = $1 AND "primaryAddressId" = $3`,
        [placeId, new Date().toISOString(), addressId],
      );
    });
  }

  async setPrimaryAddress(placeId: UUID, addressId: UUID): Promise<void> {
    await this.db.query(
      `UPDATE "geon_places" SET "primaryAddressId" = $1, "updatedAt" = $2 WHERE "id" = $3`,
      [addressId, new Date().toISOString(), placeId],
    );
  }

  async addLocationToPlace(placeId: UUID, locationId: UUID): Promise<void> {
    await this.db.query(
      `INSERT INTO "geon_place_locations" ("placeId", "locationId")
       VALUES ($1, $2)
       ON CONFLICT ("placeId", "locationId") DO NOTHING`,
      [placeId, locationId],
    );
  }

  async removeLocationFromPlace(placeId: UUID, locationId: UUID): Promise<void> {
    await this.db.query(
      `DELETE FROM "geon_place_locations" WHERE "placeId" = $1 AND "locationId" = $2`,
      [placeId, locationId],
    );
  }

  async setPrimaryLocation(placeId: UUID, locationId: UUID): Promise<void> {
    await this.db.query(
      `UPDATE "geon_places" SET "primaryLocationId" = $1, "updatedAt" = $2 WHERE "id" = $3`,
      [locationId, new Date().toISOString(), placeId],
    );
  }

  async addAreaToPlace(placeId: UUID, areaId: UUID): Promise<void> {
    await this.db.query(
      `INSERT INTO "geon_place_areas" ("placeId", "areaId")
       VALUES ($1, $2)
       ON CONFLICT ("placeId", "areaId") DO NOTHING`,
      [placeId, areaId],
    );
  }

  async removeAreaFromPlace(placeId: UUID, areaId: UUID): Promise<void> {
    await this.db.query(
      `DELETE FROM "geon_place_areas" WHERE "placeId" = $1 AND "areaId" = $2`,
      [placeId, areaId],
    );
  }

  async addExternalReference(placeId: UUID, reference: ExternalReference): Promise<void> {
    await this.insertRow("geon_external_references", {
      id: reference.id,
      placeId,
      areaId: reference.areaId ?? null,
      entityType: reference.entityType,
      entityId: reference.entityId,
      relationship: reference.relationship,
      customRelationship: reference.customRelationship ?? null,
      metadata: JSON.stringify(reference.metadata ?? {}),
      createdAt: reference.createdAt,
    });
  }

  async removeExternalReference(placeId: UUID, referenceId: UUID): Promise<void> {
    await this.db.query(
      `DELETE FROM "geon_external_references" WHERE "id" = $1 AND "placeId" = $2`,
      [referenceId, placeId],
    );
  }

  // ============================================================
  // ADDRESSES
  // ============================================================

  async createAddress(address: Address): Promise<void> {
    const row: Record<string, unknown> = {
      id: address.id,
      placeId: address.placeId ?? null,
      type: address.type,
      isPrimary: address.isPrimary,
      recipient: address.recipient ?? null,
      department: address.department ?? null,
      thoroughfare: address.thoroughfare ?? null,
      premiseNumber: address.premiseNumber ?? null,
      subPremise: address.subPremise ?? null,
      thoroughfareName: address.thoroughfareName ?? null,
      thoroughfareType: address.thoroughfareType ?? null,
      dependentLocality: address.dependentLocality ?? null,
      locality: address.locality ?? null,
      dependentAdministrativeArea: address.dependentAdministrativeArea ?? null,
      administrativeArea: address.administrativeArea ?? null,
      postalCode: address.postalCode ?? null,
      country: address.country ?? null,
      countryCode: address.countryCode ?? null,
      language: address.language ?? null,
      script: address.script ?? null,
      formatted: address.formatted ?? null,
      longitude: null,
      latitude: null,
      altitude: null,
      confidence: address.confidence ?? null,
      provenance: address.provenance ?? null,
      providerId: address.providerId ?? null,
      providerPlaceId: address.providerPlaceId ?? null,
      verifiedAt: address.verifiedAt ?? null,
      verifiedBy: address.verifiedBy ?? null,
      status: address.status,
      metadata: JSON.stringify(address.metadata ?? {}),
      createdAt: address.createdAt,
      updatedAt: address.updatedAt,
    };
    applyCoordinates(row, address.coordinates);
    await this.insertRow("geon_addresses", row);
  }

  async getAddress(id: UUID): Promise<Address | undefined> {
    const row = await this.addresses.findById(id);
    if (!row) return undefined;
    return addressModelToDomain(row);
  }

  async getAddressesByPlace(placeId: UUID): Promise<Address[]> {
    const qb = this.addresses.query().where("placeId", "=", placeId).orderBy("isPrimary", "DESC");
    const { sql, params } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    return rows.map((r) => addressModelToDomain(AddressModel.hydrate<AddressModel>(r)));
  }

  async updateAddress(id: UUID, patch: Record<string, unknown>): Promise<Address | null> {
    const row = buildColumnPatch(patch, ADDRESS_PATCH_COLUMNS, ["metadata"]);
    applyCoordinates(row, patch.coordinates as Coordinates | undefined);
    if (Object.keys(row).length === 0) {
      return (await this.getAddress(id)) ?? null;
    }
    const updated = await this.addresses.update(id, { ...row, updatedAt: new Date().toISOString() });
    if (!updated) return null;
    const fresh = await this.addresses.findById(id);
    return fresh ? addressModelToDomain(fresh) : null;
  }

  async deleteAddress(id: UUID): Promise<boolean> {
    return this.addresses.delete(id);
  }

  async verifyAddress(
    id: UUID,
    verifiedBy: UUID,
    confidence: number,
    providerId?: string,
  ): Promise<Address | null> {
    const updated = await this.addresses.update(id, {
      status: "verified",
      verifiedAt: new Date().toISOString(),
      verifiedBy,
      confidence,
      providerId: providerId ?? null,
      updatedAt: new Date().toISOString(),
    });
    if (!updated) return null;
    const row = await this.addresses.findById(id);
    return row ? addressModelToDomain(row) : null;
  }

  async listAddresses(filters: {
    placeId?: UUID;
    type?: AddressType;
    status?: Address["status"];
    countryCode?: string;
    postalCode?: string;
    limit?: number;
    offset?: number;
  }): Promise<Address[]> {
    const qb = this.addresses.query();
    if (filters.placeId) qb.where("placeId", "=", filters.placeId);
    if (filters.type) qb.where("type", "=", filters.type);
    if (filters.status) qb.where("status", "=", filters.status);
    if (filters.countryCode) qb.where("countryCode", "=", filters.countryCode);
    if (filters.postalCode) qb.where("postalCode", "=", filters.postalCode);
    qb.limit(filters.limit ?? 50);
    qb.offset(filters.offset ?? 0);

    const { sql, params } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    return rows.map((r) => addressModelToDomain(AddressModel.hydrate<AddressModel>(r)));
  }

  // ============================================================
  // LOCATIONS
  // ============================================================

  async createLocation(location: GeoLocation): Promise<void> {
    const row: Record<string, unknown> = {
      id: location.id,
      placeId: location.placeId ?? null,
      accuracy: location.accuracy ?? null,
      label: location.label ?? null,
      purpose: location.purpose ?? null,
      customPurpose: location.customPurpose ?? null,
      observedAt: location.observedAt,
      validUntil: location.validUntil ?? null,
      source: location.source,
      providerId: location.providerId ?? null,
      providerLocationId: location.providerLocationId ?? null,
      confidence: location.confidence ?? null,
      privacyLevel: location.privacyLevel,
      consentId: location.consentId ?? null,
      metadata: JSON.stringify(location.metadata ?? {}),
      createdAt: location.createdAt,
      updatedAt: location.updatedAt,
    };
    applyCoordinates(row, location.coordinates);
    await this.insertRow("geon_locations", row);
  }

  async getLocation(id: UUID): Promise<GeoLocation | undefined> {
    const row = await this.locations.findById(id);
    if (!row) return undefined;
    return locationModelToDomain(row);
  }

  async getLocationsByPlace(placeId: UUID): Promise<GeoLocation[]> {
    const qb = this.locations.query().where("placeId", "=", placeId);
    const { sql, params } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    return rows.map((r) => locationModelToDomain(LocationModel.hydrate<LocationModel>(r)));
  }

  async getExpiredTemporaryLocations(): Promise<GeoLocation[]> {
    const now = new Date().toISOString();
    const qb = this.locations.query()
      .where("privacyLevel", "=", "ephemeral")
      .where("validUntil", "<", now);
    const { sql, params } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    return rows.map((r) => locationModelToDomain(LocationModel.hydrate<LocationModel>(r)));
  }

  async updateLocation(id: UUID, patch: Partial<GeoLocation>): Promise<GeoLocation | null> {
    const row = buildColumnPatch(patch as Record<string, unknown>, LOCATION_PATCH_COLUMNS, ["metadata"]);
    applyCoordinates(row, patch.coordinates);
    if (Object.keys(row).length === 0) {
      return (await this.getLocation(id)) ?? null;
    }
    const updated = await this.locations.update(id, { ...row, updatedAt: new Date().toISOString() });
    if (!updated) return null;
    const fresh = await this.locations.findById(id);
    return fresh ? locationModelToDomain(fresh) : null;
  }

  async deleteLocation(id: UUID): Promise<boolean> {
    return this.locations.delete(id);
  }

  async searchLocationsNearby(
    center: Coordinates,
    radius: RadiusMeters,
    options?: { privacyLevel?: PrivacyLevel[]; limit?: number },
  ): Promise<GeoLocation[]> {
    const distanceExpr = this.haversineMetersSql(1, 2, "geon_locations");
    const qParams: unknown[] = [center.longitude, center.latitude, radius];
    const where: string[] = [`${distanceExpr} <= $3`];

    if (options?.privacyLevel?.length) {
      qParams.push([...options.privacyLevel]);
      where.push(`"privacyLevel" = ANY($4::text[])`);
    }

    const limit = Math.min(Math.max(options?.limit ?? 50, 1), 500);
    const sql = `SELECT * FROM "geon_locations" WHERE ${where.join(" AND ")} ORDER BY ${distanceExpr} ASC LIMIT ${limit}`;
    const rows = await this.db.query<Record<string, unknown>>(sql, qParams);
    return rows.map((r) => locationModelToDomain(LocationModel.hydrate<LocationModel>(r)));
  }

  async cleanupExpiredTemporaryLocations(): Promise<number> {
    const rows = await this.getExpiredTemporaryLocations();
    for (const row of rows) {
      await this.deleteLocation(row.id);
    }
    return rows.length;
  }

  // ============================================================
  // AREAS
  // ============================================================

  async createArea(area: GeoArea): Promise<void> {
    await this.tx(async () => {
      await this.insertRow("geon_areas", {
        id: area.id,
        name: area.name,
        description: area.description ?? null,
        type: area.type,
        customType: area.customType ?? null,
        geometryType: area.geometry.type,
        geometryCoordinates: JSON.stringify(
          area.geometry.type === "Circle"
            ? { center: area.geometry.center, radius: area.geometry.radius }
            : area.geometry.coordinates,
        ),
        geometryCrs:
          area.geometry.type === "Circle"
            ? "EPSG:4326"
            : (area.geometry.crs?.properties?.name ?? "EPSG:4326"),
        spaceId: area.spaceId ?? null,
        ownerId: area.ownerId ?? null,
        metadata: JSON.stringify(area.metadata ?? {}),
        tags: JSON.stringify(area.tags ?? []),
        validFrom: area.validFrom ?? null,
        validUntil: area.validUntil ?? null,
        createdAt: area.createdAt,
        updatedAt: area.updatedAt,
      });
    });
  }

  async getArea(id: UUID): Promise<GeoArea | undefined> {
    const row = await this.areas.findById(id);
    if (!row) return undefined;
    return areaModelToDomain(row);
  }

  async getAreasBySpace(spaceId: UUID): Promise<GeoArea[]> {
    const qb = this.areas.query().where("spaceId", "=", spaceId);
    const { sql, params } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    return rows.map((r) => areaModelToDomain(AreaModel.hydrate<AreaModel>(r)));
  }

  async getAreasByOwner(ownerId: UUID): Promise<GeoArea[]> {
    const qb = this.areas.query().where("ownerId", "=", ownerId);
    const { sql, params } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    return rows.map((r) => areaModelToDomain(AreaModel.hydrate<AreaModel>(r)));
  }

  async updateArea(id: UUID, patch: Record<string, unknown>): Promise<GeoArea | null> {
    const row = buildColumnPatch(patch, AREA_PATCH_COLUMNS, ["metadata", "tags"]);

    const geometry = patch.geometry as GeoAreaGeometry | undefined;
    if (geometry) {
      row.geometryType = geometry.type;
      row.geometryCoordinates = JSON.stringify(
        geometry.type === "Circle"
          ? { center: geometry.center, radius: geometry.radius }
          : geometry.coordinates,
      );
      row.geometryCrs =
        geometry.type === "Circle" ? "EPSG:4326" : (geometry.crs?.properties?.name ?? "EPSG:4326");
    }

    if (Object.keys(row).length === 0) {
      return (await this.getArea(id)) ?? null;
    }
    const updated = await this.areas.update(id, { ...row, updatedAt: new Date().toISOString() });
    if (!updated) return null;
    const fresh = await this.areas.findById(id);
    return fresh ? areaModelToDomain(fresh) : null;
  }

  async deleteArea(id: UUID): Promise<boolean> {
    return this.areas.delete(id);
  }

  async containsPoint(areaId: UUID, point: Coordinates): Promise<boolean> {
    const area = await this.getArea(areaId);
    if (!area) return false;
    return isPointInAreaGeometry(point, area.geometry);
  }

  async findContainingAreas(point: Coordinates, options?: {
    spaceId?: UUID;
    type?: AreaType[];
    limit?: number;
  }): Promise<GeoArea[]> {
    // Les géométries vivent en JSON : le test d'appartenance est fait en
    // mémoire après un pré-filtre SQL (espace, type).
    const qb = this.areas.query();
    if (options?.spaceId) qb.where("spaceId", "=", options.spaceId);
    if (options?.type?.length) qb.where("type", "IN", options.type);

    const { sql, params } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    const limit = options?.limit ?? 100;
    return rows
      .map((r) => areaModelToDomain(AreaModel.hydrate<AreaModel>(r)))
      .filter((area) => isPointInAreaGeometry(point, area.geometry))
      .slice(0, limit);
  }

  async findIntersectingAreas(
    geometry: GeoFilters["withinGeometry"],
    options?: { spaceId?: UUID; type?: AreaType[]; limit?: number },
  ): Promise<GeoArea[]> {
    if (!geometry) return [];
    const qb = this.areas.query();
    if (options?.spaceId) qb.where("spaceId", "=", options.spaceId);
    if (options?.type?.length) qb.where("type", "IN", options.type);

    const { sql, params } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    const limit = options?.limit ?? 100;
    return rows
      .map((r) => areaModelToDomain(AreaModel.hydrate<AreaModel>(r)))
      .filter((area) => this.geometriesIntersect(geometry, area.geometry))
      .slice(0, limit);
  }

  async listAreas(filters: {
    spaceId?: UUID;
    ownerId?: UUID;
    type?: AreaType[];
    tags?: string[];
    validAt?: string;
    limit?: number;
    offset?: number;
  }): Promise<GeoArea[]> {
    const where: string[] = [];
    const qParams: unknown[] = [];
    let pIdx = 0;

    if (filters.spaceId) {
      pIdx++; where.push(`"spaceId" = $${pIdx}::uuid`); qParams.push(filters.spaceId);
    }
    if (filters.ownerId) {
      pIdx++; where.push(`"ownerId" = $${pIdx}::uuid`); qParams.push(filters.ownerId);
    }
    if (filters.type?.length) {
      pIdx++; where.push(`"type" = ANY($${pIdx}::text[])`); qParams.push([...filters.type]);
    }
    if (filters.tags?.length) {
      pIdx++;
      where.push(
        `EXISTS (SELECT 1 FROM jsonb_array_elements_text("tags") AS tag WHERE tag = ANY($${pIdx}::text[]))`,
      );
      qParams.push([...filters.tags]);
    }
    if (filters.validAt) {
      pIdx++;
      where.push(`("validFrom" IS NULL OR "validFrom" <= $${pIdx})`);
      qParams.push(filters.validAt);
      pIdx++;
      where.push(`("validUntil" IS NULL OR "validUntil" >= $${pIdx})`);
      qParams.push(filters.validAt);
    }

    const whereSql = where.length > 0 ? ` WHERE ${where.join(" AND ")}` : "";
    const limit = Math.min(Math.max(filters.limit ?? 50, 1), 500);
    const offset = Math.max(filters.offset ?? 0, 0);
    const sql = `SELECT * FROM "geon_areas"${whereSql} ORDER BY "createdAt" DESC LIMIT ${limit} OFFSET ${offset}`;

    const rows = await this.db.query<Record<string, unknown>>(sql, qParams);
    return rows.map((r) => areaModelToDomain(AreaModel.hydrate<AreaModel>(r)));
  }

  // ============================================================
  // EXTERNAL REFERENCES
  // ============================================================

  async createReference(reference: ExternalReference): Promise<void> {
    await this.insertRow("geon_external_references", {
      id: reference.id,
      placeId: reference.placeId ?? null,
      areaId: reference.areaId ?? null,
      entityType: reference.entityType,
      entityId: reference.entityId,
      relationship: reference.relationship,
      customRelationship: reference.customRelationship ?? null,
      metadata: JSON.stringify(reference.metadata ?? {}),
      createdAt: reference.createdAt,
    });
  }

  async getReference(id: UUID): Promise<ExternalReference | undefined> {
    const row = await this.extRefs.findById(id);
    if (!row) return undefined;
    return externalReferenceModelToDomain(row);
  }

  async getReferencesByPlace(placeId: UUID): Promise<ExternalReference[]> {
    const qb = this.extRefs.query().where("placeId", "=", placeId);
    const { sql, params } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    return rows.map((r) => externalReferenceModelToDomain(ExternalReferenceModel.hydrate<ExternalReferenceModel>(r)));
  }

  async getReferencesByArea(areaId: UUID): Promise<ExternalReference[]> {
    const qb = this.extRefs.query().where("areaId", "=", areaId);
    const { sql, params } = qb.toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    return rows.map((r) => externalReferenceModelToDomain(ExternalReferenceModel.hydrate<ExternalReferenceModel>(r)));
  }

  async findPlacesByEntity(entityType: string, entityId: UUID): Promise<UUID[]> {
    const rows = await this.db.query<{ placeId: UUID }>(
      `SELECT "placeId" FROM "geon_external_references" WHERE "entityType" = $1 AND "entityId" = $2 AND "placeId" IS NOT NULL`,
      [entityType, entityId],
    );
    return rows.map((r) => r.placeId);
  }

  async findAreasByEntity(entityType: string, entityId: UUID): Promise<UUID[]> {
    const rows = await this.db.query<{ areaId: UUID }>(
      `SELECT "areaId" FROM "geon_external_references" WHERE "entityType" = $1 AND "entityId" = $2 AND "areaId" IS NOT NULL`,
      [entityType, entityId],
    );
    return rows.map((r) => r.areaId);
  }

  async deleteReference(id: UUID): Promise<boolean> {
    return this.extRefs.delete(id);
  }

  // ============================================================
  // ADAPTERS FACTORY
  // ============================================================

  /**
   * Crée un repository à partir des adaptateurs Geon.
   */
  static fromAdapters(adapters: GeonAdapters): PostgresGeonRepository | null {
    if (!adapters.databasePort) return null;
    return new PostgresGeonRepository({
      databasePort: adapters.databasePort,
      schema: "geon",
    });
  }
}
