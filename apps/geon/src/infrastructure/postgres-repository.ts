/**
 * @ijideals/geon — PostgreSQL Repository Adapter
 * Implémentation des ports de persistance pour Geon via DatabasePort + Repository (@mosaix/orm).
 * Aucun SQL littéral : CRUD/ANY/EXISTS/agrégats passent par Repository/QueryBuilder ;
 * seuls la distance haversine et le recouvrement de tags JSONB restent des
 * fragments `whereExpression`/`selectExpression`/`orderByExpression` paramétrés.
 *
 * Convention de nommage : les colonnes physiques sont en camelCase, identiques
 * aux propriétés des modèles `@mosaix/orm` (aucune conversion à la lecture).
 * Tous les identifiants camelCase sont donc systématiquement quotés en SQL,
 * sans quoi PostgreSQL les replierait en minuscules.
 */

import { Model, Repository, type QueryBuilder } from "@mosaix/orm";
import type { DatabasePort } from "@mosaix/ports-database";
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
  TerritorialEntity,
  TerritorialKind,
  TerritorialName,
  PostalCode,
} from "../domain/types.js";
import {
  createCoordinates,
  TerritorialCycleError,
  TerritorialEntityNotFoundError,
} from "../domain/types.js";
import type {
  PlaceRepositoryPort,
  AddressRepositoryPort,
  LocationRepositoryPort,
  AreaRepositoryPort,
  ExternalReferenceRepositoryPort,
  TerritorialEntityRepositoryPort,
  PostalCodeRepositoryPort,
} from "../application/ports/geon-ports.js";
import type { GeonAdapters } from "./geon-adapters.js";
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
  TerritorialKindModel,
  TerritorialEntityModel,
  TerritorialNameModel,
  PostalCodeModel,
  territorialKindModelToDomain,
  territorialEntityModelToDomain,
  territorialNameModelToDomain,
  postalCodeModelToDomain,
} from "./geon-orm-models.js";
import {
  isPointInAreaGeometry,
  calculateBoundingBox,
  boundingBoxesOverlap,
  calculateBearing,
  calculateGeodesicDistance,
  toDistanceMeters,
  toAsciiName,
} from "../domain/models.js";
import type { AreaType } from "../domain/types.js";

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
  "territorialEntityId",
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
  "territorialEntityId",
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
 * Modèles internes des tables de jointure lieu ↔ entités liées.
 * Non exportés : ils ne font pas partie de la surface publique du fichier.
 * Clé composite (placeId + colonne liée) — aucun `id` synthétique, aucune
 * colonne `createdAt` portée par les insertions (comportement historique).
 */
class PlaceAddressModel extends Model {
  static override tableName = "geon_place_addresses";
  placeId!: UUID;
  addressId!: UUID;
  isPrimary?: boolean;
}

class PlaceLocationModel extends Model {
  static override tableName = "geon_place_locations";
  placeId!: UUID;
  locationId!: UUID;
}

class PlaceAreaModel extends Model {
  static override tableName = "geon_place_areas";
  placeId!: UUID;
  areaId!: UUID;
}

class TerritorialAreaModel extends Model {
  static override tableName = "geon_territorial_areas";
  territorialEntityId!: UUID;
  areaId!: UUID;
  isPrimary?: boolean;
}

/**
 * Implémentation des ports de persistance pour Geon via DatabasePort.
 * Le schéma physique (tables, index, colonnes) est défini par les migrations.
 */
export class PostgresGeonRepository
  implements
    PlaceRepositoryPort,
    AddressRepositoryPort,
    LocationRepositoryPort,
    AreaRepositoryPort,
    ExternalReferenceRepositoryPort,
    TerritorialEntityRepositoryPort,
    PostalCodeRepositoryPort
{
  private readonly db: DatabasePort;
  private readonly schema: string;

  private readonly places: Repository<PlaceModel>;
  private readonly addresses: Repository<AddressModel>;
  private readonly locations: Repository<LocationModel>;
  private readonly areas: Repository<AreaModel>;
  private readonly extRefs: Repository<ExternalReferenceModel>;
  private readonly placeLocations: Repository<PlaceLocationModel>;
  private readonly placeAreas: Repository<PlaceAreaModel>;
  private readonly territorialKinds: Repository<TerritorialKindModel>;
  private readonly territorialEntities: Repository<TerritorialEntityModel>;
  private readonly territorialNames: Repository<TerritorialNameModel>;
  private readonly territorialAreas: Repository<TerritorialAreaModel>;
  private readonly postalCodes: Repository<PostalCodeModel>;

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
    this.placeLocations = new Repository<PlaceLocationModel>(this.db, PlaceLocationModel, "geon_place_locations");
    this.placeAreas = new Repository<PlaceAreaModel>(this.db, PlaceAreaModel, "geon_place_areas");
    this.territorialKinds = new Repository<TerritorialKindModel>(
      this.db,
      TerritorialKindModel,
      "geon_territorial_kinds",
      "code",
    );
    this.territorialEntities = new Repository<TerritorialEntityModel>(
      this.db,
      TerritorialEntityModel,
      "geon_territorial_entities",
      "id",
    );
    this.territorialNames = new Repository<TerritorialNameModel>(
      this.db,
      TerritorialNameModel,
      "geon_territorial_names",
      "id",
    );
    this.territorialAreas = new Repository<TerritorialAreaModel>(
      this.db,
      TerritorialAreaModel,
      "geon_territorial_areas",
    );
    this.postalCodes = new Repository<PostalCodeModel>(this.db, PostalCodeModel, "geon_postal_codes", "id");
  }

  /**
   * INSERT générique à partir d'un objet colonne → valeur, routé vers le
   * Repository de la table (dialecte dérivé du port par l'ORM).
   */
  private async insertRow(table: string, row: Record<string, unknown>): Promise<void> {
    switch (table) {
      case "geon_places":
        await this.places.create(row);
        return;
      case "geon_addresses":
        await this.addresses.create(row);
        return;
      case "geon_locations":
        await this.locations.create(row);
        return;
      case "geon_areas":
        await this.areas.create(row);
        return;
      case "geon_external_references":
        await this.extRefs.create(row);
        return;
      default:
        throw new Error(`insertRow: table inconnue "${table}"`);
    }
  }

  /** Exécute un QueryBuilder généré par l'ORM et retourne les lignes brutes. */
  private async queryRows<T = Record<string, unknown>>(qb: QueryBuilder<Record<string, unknown>>): Promise<T[]> {
    const { sql, params } = qb.toSQL();
    return this.db.query<T>(sql, params);
  }

  // ============================================================
  // HELPERS SPATIAUX — portables (longitude/latitude + géométries JSON)
  // ============================================================

  /**
   * Template de distance géodésique (mètres, haversine) pour les fragments
   * `whereExpression`/`selectExpression`/`orderByExpression` de l'ORM.
   * Les `?` sont liés dans l'ordre textuel d'apparition : latitude (différence),
   * latitude (cosinus), longitude — voir `haversineParams`. Même formule que
   * l'ancien helper manuel ($n), seuls les placeholders changent de forme.
   */
  private haversineTemplate(alias: string): string {
    return `(6371000 * 2 * asin(sqrt(power(sin(radians((? - ${alias}."latitude") / 2)), 2) + cos(radians(?)) * cos(radians(${alias}."latitude")) * power(sin(radians((? - ${alias}."longitude") / 2)), 2))))`;
  }

  /** Paramètres liés de `haversineTemplate`, dans l'ordre textuel des `?`. */
  private haversineParams(center: Coordinates): unknown[] {
    return [center.latitude, center.latitude, center.longitude];
  }

  /**
   * Sous-requête EXISTS : le lieu possède au moins une position dans le rayon
   * demandé. Remplace `ST_DWithin` sans dépendre de PostGIS.
   * Corrélation lieu ↔ jointure via `whereColumn` (`geon_places.id`).
   */
  private placeWithinRadiusSubquery(
    center: Coordinates,
    radius: RadiusMeters,
  ): QueryBuilder<Record<string, unknown>> {
    return this.locations
      .query()
      .from("geon_place_locations AS pl")
      .select("pl.locationId")
      .join("geon_locations AS l", "l.id", "=", "pl.locationId")
      .whereColumn("pl.placeId", "=", "geon_places.id")
      .whereExpression(`${this.haversineTemplate("l")} <= ?`, [...this.haversineParams(center), radius]);
  }

  /**
   * Prédicat d'appartenance aux tags JSONB : au moins un tag demandé est
   * présent dans le tableau `tags` (intersection non vide). PostgreSQL-only,
   * comme l'ancien `jsonb_array_elements_text(...) = ANY(...)` manuel ;
   * le tableau reste lié comme UN paramètre.
   */
  private applyTagsOverlap(qb: QueryBuilder<Record<string, unknown>>, tags: readonly string[]): void {
    qb.whereExpression(
      `EXISTS (SELECT 1 FROM jsonb_array_elements_text("tags") AS tag WHERE tag = ANY(?::text[]))`,
      [[...tags]],
    );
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

    // ANY(uuid[]) historiques → whereAny (PostgreSQL, tableau lié en un paramètre).
    const [addressModels, locationModels, areaModels, referenceModels] = await Promise.all([
      this.addresses.executeQuery(
        this.addresses.query().whereAny("placeId", ids).orderBy("isPrimary", "DESC"),
      ),
      this.locations.executeQuery(this.locations.query().whereAny("placeId", ids)),
      this.areas.executeQuery(
        this.areas
          .query()
          .from("geon_place_areas AS pa")
          .select("a.*", "pa.placeId AS linkPlaceId")
          .join("geon_areas AS a", "a.id", "=", "pa.areaId")
          .whereAny("pa.placeId", ids),
      ),
      this.extRefs.executeQuery(this.extRefs.query().whereAny("placeId", ids)),
    ]);

    const push = <T>(map: Map<UUID, T[]>, key: UUID, value: T): void => {
      const current = map.get(key);
      if (current) current.push(value);
      else map.set(key, [value]);
    };

    for (const model of addressModels) {
      const address = addressModelToDomain(model);
      if (address.placeId) push(addresses, String(address.placeId), address);
    }
    for (const model of locationModels) {
      const location = locationModelToDomain(model);
      if (location.placeId) push(locations, String(location.placeId), location);
    }
    for (const model of areaModels) {
      const placeId = String(model.toObject().linkPlaceId);
      push(areas, placeId, areaModelToDomain(model));
    }
    for (const model of referenceModels) {
      const reference = externalReferenceModelToDomain(model);
      push(references, String(model.placeId), reference);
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
      territorialEntityId: place.territorialEntityId ?? null,
      spaceId: place.spaceId ?? null,
      ownerId: place.ownerId ?? null,
      metadata: JSON.stringify(place.metadata ?? {}),
      tags: JSON.stringify(place.tags ?? []),
      createdAt: place.createdAt,
      updatedAt: place.updatedAt,
      archivedAt: place.archivedAt ?? null,
    });
  }

  async getPlace(id: UUID): Promise<Place | undefined> {
    const row = await this.places.findById(id);
    if (!row) return undefined;
    const [place] = await this.hydratePlaces([row as unknown as Record<string, unknown>]);
    return place;
  }

  async getPlaceBySlug(slug: string, spaceId?: UUID): Promise<Place | undefined> {
    const row = await this.places.firstWhere(spaceId ? { slug, spaceId } : { slug });
    if (!row) return undefined;
    const [place] = await this.hydratePlaces([row as unknown as Record<string, unknown>]);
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

  /**
   * Filtres communs `listPlaces`/`countPlaces` sur un QueryBuilder lieux
   * frais : égalités, ANY(text[]) et EXISTS (tags JSONB, rayon haversine).
   */
  /**
   * Filtre de lisibilité SQL (avant pagination) — traduction de
   * `canReadPlace` : public, ou propriétaire, ou (space ET même Space).
   * Le porteur d'un droit transverse n'est pas filtré.
   */
  private applyReadableFilter(
    qb: QueryBuilder<Record<string, unknown>>,
    readableBy?: SpatialSearchParams["readableBy"],
  ): void {
    if (!readableBy || readableBy.transverse) return;
    if (readableBy.spaceId) {
      qb.whereExpression(
        `("visibility" = ? OR "ownerId" = ? OR ("visibility" = ? AND "spaceId" = ?))`,
        ["public", readableBy.userId, "space", readableBy.spaceId],
      );
    } else {
      qb.whereExpression(`("visibility" = ? OR "ownerId" = ?)`, ["public", readableBy.userId]);
    }
  }

  private applyPlaceFilters(
    qb: QueryBuilder<Record<string, unknown>>,
    filters: {
      spaceId?: UUID;
      placeTypes?: readonly string[];
      visibility?: readonly string[];
      tags?: readonly string[];
      center?: Coordinates;
      radius?: RadiusMeters;
      readableBy?: SpatialSearchParams["readableBy"];
    },
  ): void {
    this.applyReadableFilter(qb, filters.readableBy);
    if (filters.spaceId) qb.where("spaceId", "=", filters.spaceId);
    if (filters.placeTypes?.length) qb.whereAny("type", [...filters.placeTypes]);
    if (filters.visibility?.length) qb.whereAny("visibility", [...filters.visibility]);
    if (filters.tags?.length) this.applyTagsOverlap(qb, filters.tags);
    if (filters.center && filters.radius !== undefined) {
      qb.whereExists(this.placeWithinRadiusSubquery(filters.center, filters.radius));
    }
  }

  async listPlaces(params: SpatialSearchParams): Promise<SpatialSearchResult> {
    // Pagination policy (defaults) is resolved by the application layer
    // and passed in; the repository only executes the given window.
    // An undefined limit means "no LIMIT clause" for direct callers.
    const limit = params.limit;
    const offset = params.offset ?? 0;

    const filtered = this.places.query();
    this.applyPlaceFilters(filtered, params);

    // Colonne calculée de distance (uniquement pour une recherche par proximité) :
    // scalaire MIN(haversine) corrélé au lieu, exposée via selectExpression.
    const dataQb = filtered.clone();
    if (params.center) {
      dataQb.selectExpression(
        "distanceM",
        `SELECT MIN(${this.haversineTemplate("l")}) FROM "geon_place_locations" AS pl2 JOIN "geon_locations" AS l ON l."id" = pl2."locationId" WHERE pl2."placeId" = "geon_places"."id"`,
        this.haversineParams(params.center),
      );
    }

    const orderColumn =
      params.sortBy === "name"
        ? "name"
        : params.sortBy === "distance" && params.center
          ? "distanceM"
          : "createdAt";
    const orderDir = params.sortOrder === "desc" ? "DESC" : params.sortOrder === "asc" ? "ASC" : "DESC";
    dataQb.orderBy(orderColumn, orderDir);
    if (limit !== undefined) dataQb.limit(limit);
    if (params.offset !== undefined) dataQb.offset(offset);

    const models = await this.places.executeQuery(dataQb);
    const rows = models.map((model) => model.toObject());

    // total indépendant de la projection/tri/pagination (agrégat ORM sur clone).
    const countRows = await this.queryRows<{ cnt: string }>(filtered.clone().count("*", "cnt"));
    const total = Number(countRows[0]?.cnt ?? 0);

    const places = await this.hydratePlaces(rows, params.center);

    return {
      places,
      total,
      limit: limit ?? rows.length,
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
    const areaLinks = await this.placeAreas.findWhere({ areaId });
    const placeIds = areaLinks.map((link) => link.placeId).filter((id): id is UUID => id != null);
    if (placeIds.length === 0) return [];

    const qb = this.places.query().whereIn("id", placeIds);
    this.applyReadableFilter(qb, params?.readableBy);
    if (params?.spaceId) qb.where("spaceId", "=", params.spaceId);
    if (params?.placeTypes?.length) qb.whereIn("type", [...params.placeTypes]);
    if (params?.visibility?.length) qb.whereIn("visibility", [...params.visibility]);
    if (params?.limit !== undefined) qb.limit(params.limit);
    if (params?.offset !== undefined) qb.offset(params.offset);

    const models = await this.places.executeQuery(qb);
    // The tags post-filter within the page is application policy
    // (GeonDomainService.searchInArea); the repository executes the SQL page.
    return this.hydratePlaces(models.map((model) => model.toObject()), params?.center);
  }

  async searchInGeometry(
    geometry: GeoFilters["withinGeometry"],
    params?: Partial<SpatialSearchParams>,
  ): Promise<PlaceWithDistance[]> {
    if (!geometry) return [];

    // Pré-filtre SQL par boîte englobante, puis test exact en mémoire sur les
    // géométries JSON (pas de colonne PostGIS).
    const box = calculateBoundingBox(geometry);
    const locationModels = await this.locations.executeQuery(
      this.locations
        .query()
        .from("geon_place_locations AS pl")
        .select("pl.placeId", "l.longitude", "l.latitude")
        .join("geon_locations AS l", "l.id", "=", "pl.locationId")
        .whereBetween("l.longitude", [box.minLon, box.maxLon])
        .whereBetween("l.latitude", [box.minLat, box.maxLat]),
    );

    const matching = new Set<UUID>();
    for (const row of locationModels) {
      const point = createCoordinates(Number(row.longitude), Number(row.latitude));
      if (isPointInAreaGeometry(point, geometry)) matching.add(String(row.placeId));
    }
    if (matching.size === 0) return [];

    const qb = this.places.query().whereIn("id", [...matching]);
    this.applyReadableFilter(qb, params?.readableBy);
    if (params?.spaceId) qb.where("spaceId", "=", params.spaceId);
    if (params?.placeTypes?.length) qb.whereIn("type", [...params.placeTypes]);
    if (params?.visibility?.length) qb.whereIn("visibility", [...params.visibility]);
    qb.orderBy("createdAt", "DESC");

    const models = await this.places.executeQuery(qb);
    // Tags post-filter + [offset, offset+limit) window are application
    // policy (GeonDomainService.searchInGeometry); the repository
    // returns every geometry match in createdAt DESC order.
    return this.hydratePlaces(models.map((model) => model.toObject()), params?.center);
  }

  async countPlaces(filters: GeoFilters): Promise<number> {
    const qb = this.places.query();
    this.applyPlaceFilters(qb, {
      spaceId: filters.spaceId,
      placeTypes: filters.placeTypes,
      visibility: filters.visibility,
      tags: filters.tags,
      center: filters.withinRadius?.center,
      radius: filters.withinRadius?.radius,
      readableBy: filters.readableBy,
    });
    if (filters.withinArea) {
      const areaId = filters.withinArea;
      qb.whereExists(
        this.placeAreas
          .query()
          .from("geon_place_areas AS pa")
          .select("pa.placeId")
          .whereColumn("pa.placeId", "=", "geon_places.id")
          .where("pa.areaId", "=", areaId),
      );
    }
    const rows = await this.queryRows<{ cnt: string }>(qb.count("*", "cnt"));
    return Number(rows[0]?.cnt ?? 0);
  }

  async isSlugAvailable(slug: string, spaceId?: UUID, excludeId?: UUID): Promise<boolean> {
    const qb = this.places.query().where("slug", "=", slug).limit(1);
    if (spaceId) qb.where("spaceId", "=", spaceId);
    if (excludeId) qb.where("id", "!=", excludeId);
    const models = await this.places.executeQuery(qb);
    return models.length === 0;
  }

  async addAddressToPlace(placeId: UUID, addressId: UUID, isPrimary?: boolean): Promise<void> {
    // Jointure + lieu primaire dans la même transaction (repoFor transactionnel).
    await this.places.transactionWith(async (repoFor) => {
      await repoFor(PlaceAddressModel).upsert(
        { placeId, addressId, isPrimary: isPrimary ?? false },
        { conflictColumns: ["placeId", "addressId"], updateColumns: ["isPrimary"] },
      );
      if (isPrimary) {
        await repoFor(PlaceModel).update(placeId, {
          primaryAddressId: addressId,
          updatedAt: new Date().toISOString(),
        });
      }
    });
  }

  async removeAddressFromPlace(placeId: UUID, addressId: UUID): Promise<void> {
    await this.places.transactionWith(async (repoFor) => {
      await repoFor(PlaceAddressModel).deleteWhere({ placeId, addressId });
      await repoFor(PlaceModel).updateWhere(
        { id: placeId, primaryAddressId: addressId },
        { primaryAddressId: null, updatedAt: new Date().toISOString() },
      );
    });
  }

  async setPrimaryAddress(placeId: UUID, addressId: UUID): Promise<void> {
    await this.places.update(placeId, {
      primaryAddressId: addressId,
      updatedAt: new Date().toISOString(),
    });
  }

  async addLocationToPlace(placeId: UUID, locationId: UUID): Promise<void> {
    await this.placeLocations.upsert(
      { placeId, locationId },
      { conflictColumns: ["placeId", "locationId"], updateColumns: [] },
    );
  }

  async removeLocationFromPlace(placeId: UUID, locationId: UUID): Promise<void> {
    await this.placeLocations.deleteWhere({ placeId, locationId });
  }

  async setPrimaryLocation(placeId: UUID, locationId: UUID): Promise<void> {
    await this.places.update(placeId, {
      primaryLocationId: locationId,
      updatedAt: new Date().toISOString(),
    });
  }

  async addAreaToPlace(placeId: UUID, areaId: UUID): Promise<void> {
    await this.placeAreas.upsert(
      { placeId, areaId },
      { conflictColumns: ["placeId", "areaId"], updateColumns: [] },
    );
  }

  async removeAreaFromPlace(placeId: UUID, areaId: UUID): Promise<void> {
    await this.placeAreas.deleteWhere({ placeId, areaId });
  }

  async addExternalReference(placeId: UUID, reference: ExternalReference): Promise<void> {
    await this.insertRow("geon_external_references", {
      id: reference.id,
      placeId,
      areaId: reference.areaId ?? null,
      territorialEntityId: reference.territorialEntityId ?? null,
      entityType: reference.entityType,
      entityId: reference.entityId,
      relationship: reference.relationship,
      customRelationship: reference.customRelationship ?? null,
      metadata: JSON.stringify(reference.metadata ?? {}),
      createdAt: reference.createdAt,
    });
  }

  async removeExternalReference(placeId: UUID, referenceId: UUID): Promise<void> {
    await this.extRefs.deleteWhere({ id: referenceId, placeId });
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
      territorialEntityId: address.territorialEntityId ?? null,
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
    const models = await this.addresses.findWhere(
      { placeId },
      { orderBy: [{ column: "isPrimary", direction: "DESC" }] },
    );
    return models.map((model) => addressModelToDomain(model));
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
    const where: Record<string, unknown> = {};
    if (filters.placeId) where.placeId = filters.placeId;
    if (filters.type) where.type = filters.type;
    if (filters.status) where.status = filters.status;
    if (filters.countryCode) where.countryCode = filters.countryCode;
    if (filters.postalCode) where.postalCode = filters.postalCode;
    const models = await this.addresses.findWhere(where, {
      ...(filters.limit !== undefined ? { limit: filters.limit } : {}),
      ...(filters.offset !== undefined ? { offset: filters.offset } : {}),
    });
    return models.map((model) => addressModelToDomain(model));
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
    const models = await this.locations.findWhere({ placeId });
    return models.map((model) => locationModelToDomain(model));
  }

  async getExpiredTemporaryLocations(): Promise<GeoLocation[]> {
    const now = new Date().toISOString();
    const models = await this.locations.executeQuery(
      this.locations.query().where("privacyLevel", "=", "ephemeral").where("validUntil", "<", now),
    );
    return models.map((model) => locationModelToDomain(model));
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
    const template = this.haversineTemplate("geon_locations");
    const qb = this.locations
      .query()
      .whereExpression(`${template} <= ?`, [...this.haversineParams(center), radius]);
    if (options?.privacyLevel?.length) qb.whereAny("privacyLevel", [...options.privacyLevel]);
    qb.orderByExpression(`${template} ASC`, this.haversineParams(center));
    // Clamp/default policy lives in the application layer
    // (resolveClampedLimit); the repository executes the given limit.
    if (options?.limit !== undefined) qb.limit(options.limit);

    const models = await this.locations.executeQuery(qb);
    return models.map((model) => locationModelToDomain(model));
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
  }

  async getArea(id: UUID): Promise<GeoArea | undefined> {
    const row = await this.areas.findById(id);
    if (!row) return undefined;
    return areaModelToDomain(row);
  }

  async getAreasBySpace(spaceId: UUID): Promise<GeoArea[]> {
    const models = await this.areas.findWhere({ spaceId });
    return models.map((model) => areaModelToDomain(model));
  }

  async getAreasByOwner(ownerId: UUID): Promise<GeoArea[]> {
    const models = await this.areas.findWhere({ ownerId });
    return models.map((model) => areaModelToDomain(model));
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
    if (options?.type?.length) qb.whereIn("type", [...options.type]);

    const models = await this.areas.executeQuery(qb);
    const containing = models
      .map((model) => areaModelToDomain(model))
      .filter((area) => isPointInAreaGeometry(point, area.geometry));
    // Default limit (100) is application policy, passed in by the
    // caller; undefined means "no slice" for direct repository callers.
    return options?.limit === undefined ? containing : containing.slice(0, options.limit);
  }

  async findIntersectingAreas(
    geometry: GeoFilters["withinGeometry"],
    options?: { spaceId?: UUID; type?: AreaType[]; limit?: number },
  ): Promise<GeoArea[]> {
    if (!geometry) return [];
    const qb = this.areas.query();
    if (options?.spaceId) qb.where("spaceId", "=", options.spaceId);
    if (options?.type?.length) qb.whereIn("type", [...options.type]);

    const models = await this.areas.executeQuery(qb);
    const intersecting = models
      .map((model) => areaModelToDomain(model))
      .filter((area) => this.geometriesIntersect(geometry, area.geometry));
    return options?.limit === undefined ? intersecting : intersecting.slice(0, options.limit);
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
    const qb = this.areas.query();
    if (filters.spaceId) qb.where("spaceId", "=", filters.spaceId);
    if (filters.ownerId) qb.where("ownerId", "=", filters.ownerId);
    if (filters.type?.length) qb.whereAny("type", [...filters.type]);
    if (filters.tags?.length) this.applyTagsOverlap(qb, filters.tags);
    if (filters.validAt) {
      const validAt = filters.validAt;
      qb.whereGroup((g) => g.whereNull("validFrom").orWhere("validFrom", "<=", validAt));
      qb.whereGroup((g) => g.whereNull("validUntil").orWhere("validUntil", ">=", validAt));
    }
    // Clamp/default policy is application-side (application/pagination.ts);
    // no application use case calls listAreas yet, so direct callers pass
    // their window explicitly (undefined = no LIMIT/OFFSET clause).
    qb.orderBy("createdAt", "DESC");
    if (filters.limit !== undefined) qb.limit(filters.limit);
    if (filters.offset !== undefined) qb.offset(filters.offset);

    const models = await this.areas.executeQuery(qb);
    return models.map((model) => areaModelToDomain(model));
  }

  // ============================================================
  // EXTERNAL REFERENCES
  // ============================================================

  async createReference(reference: ExternalReference): Promise<void> {
    await this.insertRow("geon_external_references", {
      id: reference.id,
      placeId: reference.placeId ?? null,
      areaId: reference.areaId ?? null,
      territorialEntityId: reference.territorialEntityId ?? null,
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
    const models = await this.extRefs.findWhere({ placeId });
    return models.map((model) => externalReferenceModelToDomain(model));
  }

  async getReferencesByArea(areaId: UUID): Promise<ExternalReference[]> {
    const models = await this.extRefs.findWhere({ areaId });
    return models.map((model) => externalReferenceModelToDomain(model));
  }

  async findPlacesByEntity(entityType: string, entityId: UUID): Promise<UUID[]> {
    const models = await this.extRefs.executeQuery(
      this.extRefs
        .query()
        .select("placeId")
        .where("entityType", "=", entityType)
        .where("entityId", "=", entityId)
        .whereNotNull("placeId"),
    );
    return models.map((model) => model.placeId as UUID);
  }

  async findAreasByEntity(entityType: string, entityId: UUID): Promise<UUID[]> {
    const models = await this.extRefs.executeQuery(
      this.extRefs
        .query()
        .select("areaId")
        .where("entityType", "=", entityType)
        .where("entityId", "=", entityId)
        .whereNotNull("areaId"),
    );
    return models.map((model) => model.areaId as UUID);
  }

  async deleteReference(id: UUID): Promise<boolean> {
    return this.extRefs.delete(id);
  }

  // ============================================================
  // TERRITORIAL ENTITIES (référentiel v1.003)
  // ============================================================

  /** Charge les noms d'un lot d'entités, groupés par territorialEntityId. */
  private async loadTerritorialNames(
    entityIds: readonly UUID[],
  ): Promise<Map<UUID, TerritorialName[]>> {
    const byEntity = new Map<UUID, TerritorialName[]>();
    if (entityIds.length === 0) return byEntity;
    const models = await this.territorialNames.executeQuery(
      this.territorialNames.query().whereAny("territorialEntityId", [...entityIds]),
    );
    for (const model of models) {
      const name = territorialNameModelToDomain(model);
      const list = byEntity.get(name.territorialEntityId) ?? [];
      list.push(name);
      byEntity.set(name.territorialEntityId, list);
    }
    return byEntity;
  }

  /** Hydrate des lignes d'entités avec leurs noms. */
  private async hydrateTerritorialEntities(
    models: readonly TerritorialEntityModel[],
  ): Promise<TerritorialEntity[]> {
    const names = await this.loadTerritorialNames(models.map((m) => String(m.id)));
    return models.map((model) =>
      territorialEntityModelToDomain(model, names.get(String(model.id)) ?? []),
    );
  }

  /** Remonte la chaîne de parents (visited-set) ; lève sur cycle ou chaîne corrompue. */
  private async walkTerritorialChain(
    repo: Repository<TerritorialEntityModel>,
    startId: UUID,
    selfId: UUID,
  ): Promise<TerritorialEntityModel[]> {
    const chain: TerritorialEntityModel[] = [];
    const seen = new Set<string>([selfId]);
    let cursor: string | undefined = startId;
    while (cursor) {
      if (seen.has(cursor)) {
        throw new TerritorialCycleError(
          `Cycle détecté dans la hiérarchie territoriale (nœud répété: ${cursor})`,
          { entityId: selfId, repeatedId: cursor },
        );
      }
      seen.add(cursor);
      if (chain.length > 32) {
        throw new TerritorialCycleError(
          "Chaîne territoriale anormalement profonde (corruption probable)",
          { entityId: selfId, depth: chain.length },
        );
      }
      const row = await repo.findById(cursor);
      if (!row) throw new TerritorialEntityNotFoundError(cursor);
      chain.push(row);
      cursor = row.parentId;
    }
    return chain;
  }

  async createTerritorialEntity(
    entity: TerritorialEntity,
    names: readonly TerritorialName[],
  ): Promise<void> {
    await this.territorialEntities.transactionWith(async (repoFor, tx) => {
      const txEntities = repoFor(TerritorialEntityModel, "geon_territorial_entities", "id");
      const txNames = repoFor(TerritorialNameModel, "geon_territorial_names", "id");

      let countryCode = entity.countryCode;
      if (entity.parentId) {
        // Phase 1 : remonter jusqu'à la racine pour la verrouiller.
        const firstWalk = await this.walkTerritorialChain(txEntities, entity.parentId, entity.id);
        const root = firstWalk[firstWalk.length - 1];
        if (root && this.db.capabilities.dialect === "postgres") {
          const lockQb = txEntities.query().where("id", "=", String(root.id)).lockForUpdate();
          const { sql, params } = lockQb.toSQL();
          await tx.execute(sql, params);
        }
        // Phase 2 : re-valider la chaîne sous verrou, hériter le countryCode de la racine.
        const chain = await this.walkTerritorialChain(txEntities, entity.parentId, entity.id);
        const validatedRoot = chain[chain.length - 1];
        countryCode = validatedRoot?.countryCode;
      }

      await txEntities.create({
        id: entity.id,
        parentId: entity.parentId ?? null,
        mergedIntoId: entity.mergedIntoId ?? null,
        countryCode: countryCode ?? null,
        kind: entity.kind,
        code: entity.code ?? null,
        codeAuthority: entity.codeAuthority ?? null,
        name: entity.name,
        nameAscii: entity.nameAscii,
        slug: entity.slug,
        status: entity.status,
        population: entity.population ?? null,
        populationYear: entity.populationYear ?? null,
        timezone: entity.timezone ?? null,
        centroidLongitude: entity.centroid?.longitude ?? null,
        centroidLatitude: entity.centroid?.latitude ?? null,
        bbox: entity.bbox ? JSON.stringify(entity.bbox) : null,
        iso3166Alpha3: entity.iso3166Alpha3 ?? null,
        iso3166Numeric: entity.iso3166Numeric ?? null,
        capitalName: entity.capitalName ?? null,
        phoneCode: entity.phoneCode ?? null,
        currencyCode: entity.currencyCode ?? null,
        tld: entity.tld ?? null,
        flagEmoji: entity.flagEmoji ?? null,
        continentCode: entity.continentCode ?? null,
        languages: entity.languages ? JSON.stringify(entity.languages) : null,
        provenance: entity.provenance ?? null,
        providerId: entity.providerId ?? null,
        providerEntityId: entity.providerEntityId ?? null,
        confidence: entity.confidence ?? null,
        verifiedAt: entity.verifiedAt ?? null,
        verifiedBy: entity.verifiedBy ?? null,
        validFrom: entity.validFrom ?? null,
        validUntil: entity.validUntil ?? null,
        metadata: JSON.stringify(entity.metadata ?? {}),
        createdAt: entity.createdAt,
        updatedAt: entity.updatedAt,
      });
      for (const name of names) {
        await txNames.create({
          id: name.id,
          territorialEntityId: name.territorialEntityId,
          language: name.language,
          script: name.script ?? null,
          name: name.name,
          nameAscii: name.nameAscii,
          nameType: name.type,
          isPreferred: name.isPreferred,
          createdAt: name.createdAt,
        });
      }
    });
  }

  async getTerritorialEntity(id: UUID): Promise<TerritorialEntity | undefined> {
    const row = await this.territorialEntities.findById(id);
    if (!row) return undefined;
    const [entity] = await this.hydrateTerritorialEntities([row]);
    return entity;
  }

  async listTerritorialEntities(filters: {
    countryCode?: string;
    parentId?: UUID;
    kind?: string;
    status?: TerritorialEntity["status"];
    query?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ entities: TerritorialEntity[]; total: number }> {
    const applyFilters = (qb: QueryBuilder<Record<string, unknown>>) => {
      if (filters.countryCode) qb.where("countryCode", "=", filters.countryCode);
      if (filters.parentId) qb.where("parentId", "=", filters.parentId);
      if (filters.kind) qb.where("kind", "=", filters.kind);
      if (filters.status) qb.where("status", "=", filters.status);
    };

    let qb = this.territorialEntities.query();
    applyFilters(qb);

    if (filters.query) {
      const prefix = `${toAsciiName(filters.query)}%`;
      const nameModels = await this.territorialNames.executeQuery(
        this.territorialNames.query().where("nameAscii", "LIKE", prefix).limit(500),
      );
      const nameEntityIds = [...new Set(nameModels.map((m) => String(m.territorialEntityId)))];
      const byNameQb = this.territorialEntities.query().where("nameAscii", "LIKE", prefix);
      applyFilters(byNameQb);
      const byNameModels = await this.territorialEntities.executeQuery(byNameQb.limit(500));
      const ids = new Set<string>([
        ...byNameModels.map((m) => String(m.id)),
        ...nameEntityIds,
      ]);
      if (ids.size === 0) return { entities: [], total: 0 };
      qb = this.territorialEntities.query().whereIn("id", [...ids]);
      applyFilters(qb);
    }

    // Comptage AVANT tout ORDER BY : un clone ordonné ferait échouer
    // l'agrégat PostgreSQL (colonne hors GROUP BY) — même patron que listPlaces.
    const countModels = await this.queryRows<{ cnt: string }>(qb.clone().count("*", "cnt"));
    const total = Number(countModels[0]?.cnt ?? 0);
    qb.orderBy("nameAscii", "ASC");
    if (filters.limit !== undefined) qb.limit(filters.limit);
    if (filters.offset !== undefined) qb.offset(filters.offset);
    const models = await this.territorialEntities.executeQuery(qb);
    return { entities: await this.hydrateTerritorialEntities(models), total };
  }

  async getTerritorialAncestors(id: UUID): Promise<TerritorialEntity[]> {
    const entity = await this.territorialEntities.findById(id);
    if (!entity?.parentId) return [];
    const chain = await this.walkTerritorialChain(this.territorialEntities, entity.parentId, id);
    const ancestors = [...chain].reverse();
    const names = await this.loadTerritorialNames(ancestors.map((m) => String(m.id)));
    return ancestors.map((model) =>
      territorialEntityModelToDomain(model, names.get(String(model.id)) ?? []),
    );
  }

  async findTerritorialEntitiesByPoint(point: Coordinates): Promise<TerritorialEntity[]> {
    const links = await this.territorialAreas.findAll();
    if (links.length === 0) return [];
    const containingIds = new Set<string>();
    for (const link of links) {
      const areaModel = await this.areas.findById(link.areaId);
      if (!areaModel) continue;
      const area = areaModelToDomain(areaModel);
      if (isPointInAreaGeometry(point, area.geometry)) {
        containingIds.add(String(link.territorialEntityId));
      }
    }
    if (containingIds.size === 0) return [];
    const models = await this.territorialEntities.executeQuery(
      this.territorialEntities.query().whereIn("id", [...containingIds]),
    );
    return this.hydrateTerritorialEntities(models);
  }

  async getTerritorialKind(code: string): Promise<TerritorialKind | undefined> {
    const row = await this.territorialKinds.findById(code);
    return row ? territorialKindModelToDomain(row) : undefined;
  }

  async listTerritorialKinds(): Promise<TerritorialKind[]> {
    const models = await this.territorialKinds.findAll();
    return models.map((model) => territorialKindModelToDomain(model));
  }

  async addAreaToTerritorialEntity(
    territorialEntityId: UUID,
    areaId: UUID,
    isPrimary = true,
  ): Promise<void> {
    await this.territorialAreas.upsert(
      { territorialEntityId, areaId, isPrimary, createdAt: new Date().toISOString() } as never,
      { conflictColumns: ["territorialEntityId", "areaId"], updateColumns: ["isPrimary"] },
    );
  }

  // ============================================================
  // POSTAL CODES
  // ============================================================

  async createPostalCode(postalCode: PostalCode): Promise<void> {
    await this.postalCodes.create({
      id: postalCode.id,
      countryCode: postalCode.countryCode,
      code: postalCode.code,
      territorialEntityId: postalCode.territorialEntityId ?? null,
      label: postalCode.label ?? null,
      latitude: postalCode.coordinates?.latitude ?? null,
      longitude: postalCode.coordinates?.longitude ?? null,
      accuracy: postalCode.accuracy ?? null,
      provenance: postalCode.provenance ?? null,
      providerId: postalCode.providerId ?? null,
      metadata: JSON.stringify(postalCode.metadata ?? {}),
      createdAt: postalCode.createdAt,
    });
  }

  async getPostalCodesByCountryAndCode(countryCode: string, code: string): Promise<PostalCode[]> {
    const models = await this.postalCodes.findWhere({ countryCode, code });
    return models.map((model) => postalCodeModelToDomain(model));
  }

  async listPostalCodesByTerritorialEntity(territorialEntityId: UUID): Promise<PostalCode[]> {
    const models = await this.postalCodes.findWhere({ territorialEntityId });
    return models.map((model) => postalCodeModelToDomain(model));
  }

  async findNearestPostalCode(
    point: Coordinates,
    radiusMeters: number,
    countryCode?: string,
  ): Promise<PostalCode | undefined> {
    // Référentiel postal : les lignes géolocalisées sont peu nombreuses
    // (seed différé) — haversine en mémoire après filtre pays SQL.
    const qb = this.postalCodes.query().whereNotNull("latitude").whereNotNull("longitude");
    if (countryCode) qb.where("countryCode", "=", countryCode);
    const models = await this.postalCodes.executeQuery(qb);
    let nearest: PostalCode | undefined;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const model of models) {
      const postal = postalCodeModelToDomain(model);
      if (!postal.coordinates) continue;
      const distance = calculateGeodesicDistance(point, postal.coordinates);
      if (distance <= radiusMeters && distance < nearestDistance) {
        nearest = postal;
        nearestDistance = distance;
      }
    }
    return nearest;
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
