/**
 * @ijideals/geon — Modèles de persistance ORM + conversion vers le domaine.
 *
 * Déplacés depuis `domain/models.ts` (remédiation Phase 3) : le Domain ne
 * dépend plus du framework ORM ni ne connaît les noms de tables. Les
 * factories `create*Model` mortes ont été supprimées au passage.
 */
import { Model } from "@mosaix/orm";
import {
  createCoordinates,
  type Address,
  type AddressType,
  type AreaType,
  type Coordinates,
  type CRS,
  type ExternalReference,
  type GeoArea,
  type GeoAreaGeometry,
  type GeoLocation,
  type GeoPosition,
  type GeoProvenance,
  type Place,
  type PlaceStatus,
  type PlaceType,
  type PlaceVisibility,
  type PrivacyLevel,
  type RadiusMeters,
  type TerritorialEntity,
  type TerritorialKind,
  type TerritorialName,
  type PostalCode,
  type UUID,
} from "../domain/types.js";

/**
 * Entité Place (modèle persistant).
 */
export class PlaceModel extends Model {
  static override tableName = "geon_places";

  name!: string;
  slug!: string;
  description?: string;
  type!: PlaceType;
  customType?: string;
  status!: PlaceStatus;
  visibility!: PlaceVisibility;
  primaryAddressId?: UUID;
  primaryLocationId?: UUID;
  territorialEntityId?: UUID;
  spaceId?: UUID;
  ownerId?: UUID;
  metadata?: Record<string, unknown>;
  tags?: string[];
  archivedAt?: string;
  declare createdAt: Date;
  declare updatedAt: Date;
}

/**
 * Entité Address (modèle persistant).
 */
export class AddressModel extends Model {
  static override tableName = "geon_addresses";

  placeId?: UUID;
  type!: AddressType;
  isPrimary!: boolean;
  recipient?: string;
  department?: string;
  thoroughfare?: string;
  premiseNumber?: string;
  subPremise?: string;
  thoroughfareName?: string;
  thoroughfareType?: string;
  dependentLocality?: string;
  locality?: string;
  territorialEntityId?: UUID;
  dependentAdministrativeArea?: string;
  administrativeArea?: string;
  postalCode?: string;
  country?: string;
  countryCode?: string;
  language?: string;
  script?: string;
  formatted?: string;
  longitude?: number;
  latitude?: number;
  altitude?: number;
  confidence?: number;
  provenance?: GeoProvenance;
  providerId?: string;
  providerPlaceId?: string;
  verifiedAt?: string;
  verifiedBy?: UUID;
  status!: "draft" | "verified" | "disputed" | "obsolete";
  metadata?: Record<string, unknown>;
  declare createdAt: Date;
  declare updatedAt: Date;
}

/**
 * Entité GeoLocation (modèle persistant).
 */
export class LocationModel extends Model {
  static override tableName = "geon_locations";

  placeId?: UUID;
  longitude!: number;
  latitude!: number;
  altitude?: number;
  accuracy?: number;
  label?: string;
  purpose?: string;
  customPurpose?: string;
  observedAt!: string;
  validUntil?: string;
  source!: GeoProvenance;
  providerId?: string;
  providerLocationId?: string;
  confidence?: number;
  privacyLevel!: PrivacyLevel;
  consentId?: UUID;
  metadata?: Record<string, unknown>;
  declare createdAt: Date;
  declare updatedAt: Date;
}

/**
 * Entité GeoArea (modèle persistant).
 */
export class AreaModel extends Model {
  static override tableName = "geon_areas";

  name!: string;
  description?: string;
  type!: AreaType;
  customType?: string;
  geometryType!: string;
  geometryCoordinates!: unknown;
  geometryCrs?: string;
  spaceId?: UUID;
  ownerId?: UUID;
  metadata?: Record<string, unknown>;
  tags?: string[];
  validFrom?: string;
  validUntil?: string;
  declare createdAt: Date;
  declare updatedAt: Date;
}

/**
 * Entité ExternalReference (modèle persistant).
 */
export class ExternalReferenceModel extends Model {
  static override tableName = "geon_external_references";

  placeId?: UUID;
  areaId?: UUID;
  territorialEntityId?: UUID;
  entityType!: string;
  entityId!: UUID;
  relationship!: string;
  customRelationship?: string;
  metadata?: Record<string, unknown>;
  declare createdAt: Date;
}

/**
 * Entité TerritorialKind (catalogue des types territoriaux).
 */
export class TerritorialKindModel extends Model {
  static override tableName = "geon_territorial_kinds";
  static override primaryKey = "code";

  code!: string;
  label!: string;
  category!: string;
  isSystem!: boolean;
  isActive!: boolean;
  metadata?: Record<string, unknown>;
  declare createdAt: Date;
}

/**
 * Entité TerritorialEntity (référentiel territorial v1.003).
 */
export class TerritorialEntityModel extends Model {
  static override tableName = "geon_territorial_entities";

  parentId?: UUID;
  mergedIntoId?: UUID;
  countryCode?: string;
  kind!: string;
  code?: string;
  codeAuthority?: string;
  name!: string;
  nameAscii!: string;
  slug!: string;
  status!: string;
  population?: number | string;
  populationYear?: number;
  timezone?: string;
  centroidLongitude?: number;
  centroidLatitude?: number;
  bbox?: TerritorialEntity["bbox"];
  iso3166Alpha3?: string;
  iso3166Numeric?: string;
  capitalName?: string;
  phoneCode?: string;
  currencyCode?: string;
  tld?: string;
  flagEmoji?: string;
  continentCode?: string;
  languages?: string[];
  provenance?: string;
  providerId?: string;
  providerEntityId?: string;
  confidence?: number;
  verifiedAt?: string;
  verifiedBy?: UUID;
  validFrom?: string;
  validUntil?: string;
  metadata?: Record<string, unknown>;
  declare createdAt: Date;
  declare updatedAt: Date;
}

/**
 * Entité TerritorialName (noms alternatifs/localisés/historiques).
 */
export class TerritorialNameModel extends Model {
  static override tableName = "geon_territorial_names";

  territorialEntityId!: UUID;
  language!: string;
  script?: string;
  name!: string;
  nameAscii!: string;
  nameType!: string;
  isPreferred!: boolean;
  declare createdAt: Date;
}

/**
 * Entité PostalCode.
 */
export class PostalCodeModel extends Model {
  static override tableName = "geon_postal_codes";

  countryCode!: string;
  code!: string;
  territorialEntityId?: UUID;
  label?: string;
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  provenance?: string;
  providerId?: string;
  metadata?: Record<string, unknown>;
  declare createdAt: Date;
}

/**
 * Convertit un PlaceModel en Place (domaine).
 */
export function placeModelToDomain(
  model: PlaceModel,
  addresses: Address[],
  locations: GeoLocation[],
  areas: GeoArea[],
  externalReferences: ExternalReference[],
): Place {
  return {
    id: String(model.id),
    name: model.name,
    slug: model.slug,
    description: model.description,
    type: model.type,
    customType: model.customType,
    status: model.status,
    visibility: model.visibility,
    primaryAddressId: model.primaryAddressId,
    addresses: addresses.map((a) => a.id),
    locations: locations.map((l) => l.id),
    primaryLocationId: model.primaryLocationId,
    territorialEntityId: model.territorialEntityId,
    areas: areas.map((a) => a.id),
    externalReferences,
    metadata: model.metadata,
    tags: model.tags,
    spaceId: model.spaceId,
    ownerId: model.ownerId,
    createdAt: model.createdAt.toISOString(),
    updatedAt: model.updatedAt.toISOString(),
    archivedAt: model.archivedAt,
  };
}

/**
 * Convertit un AddressModel en Address (domaine).
 */
export function addressModelToDomain(model: AddressModel): Address {
  return {
    id: String(model.id),
    placeId: model.placeId,
    type: model.type,
    isPrimary: model.isPrimary,
    recipient: model.recipient,
    department: model.department,
    thoroughfare: model.thoroughfare,
    premiseNumber: model.premiseNumber,
    subPremise: model.subPremise,
    thoroughfareName: model.thoroughfareName,
    thoroughfareType: model.thoroughfareType,
    dependentLocality: model.dependentLocality,
    locality: model.locality,
    territorialEntityId: model.territorialEntityId,
    dependentAdministrativeArea: model.dependentAdministrativeArea,
    administrativeArea: model.administrativeArea,
    postalCode: model.postalCode,
    country: model.country,
    countryCode: model.countryCode,
    language: model.language,
    script: model.script,
    formatted: model.formatted,
    coordinates:
      model.longitude !== undefined && model.latitude !== undefined
        ? createCoordinates(model.longitude, model.latitude, model.altitude)
        : undefined,
    confidence: model.confidence,
    provenance: model.provenance,
    providerId: model.providerId,
    providerPlaceId: model.providerPlaceId,
    verifiedAt: model.verifiedAt,
    verifiedBy: model.verifiedBy,
    status: model.status,
    metadata: model.metadata,
    createdAt: model.createdAt.toISOString(),
    updatedAt: model.updatedAt.toISOString(),
  };
}

/**
 * Convertit un LocationModel en GeoLocation (domaine).
 */
export function locationModelToDomain(model: LocationModel): GeoLocation {
  return {
    id: String(model.id),
    placeId: model.placeId,
    coordinates: createCoordinates(model.longitude, model.latitude, model.altitude),
    accuracy: model.accuracy,
    label: model.label,
    purpose: model.purpose as GeoLocation["purpose"],
    customPurpose: model.customPurpose,
    observedAt: model.observedAt,
    validUntil: model.validUntil,
    source: model.source,
    providerId: model.providerId,
    providerLocationId: model.providerLocationId,
    confidence: model.confidence,
    privacyLevel: model.privacyLevel,
    consentId: model.consentId,
    metadata: model.metadata,
    createdAt: model.createdAt.toISOString(),
    updatedAt: model.updatedAt.toISOString(),
  };
}

/**
 * Convertit un AreaModel en GeoArea (domaine).
 */
export function areaModelToDomain(model: AreaModel): GeoArea {
  let geometry: GeoAreaGeometry;
  const crs = model.geometryCrs
    ? { type: "name" as const, properties: { name: model.geometryCrs as CRS } }
    : undefined;

  switch (model.geometryType) {
    case "Point":
      geometry = {
        type: "Point",
        coordinates: model.geometryCoordinates as GeoPosition,
        crs,
      };
      break;
    case "Polygon":
      geometry = {
        type: "Polygon",
        coordinates: model.geometryCoordinates as GeoPosition[][],
        crs,
      };
      break;
    case "MultiPolygon":
      geometry = {
        type: "MultiPolygon",
        coordinates: model.geometryCoordinates as GeoPosition[][][],
        crs,
      };
      break;
    case "Circle": {
      const circle = model.geometryCoordinates as { center: Coordinates; radius: RadiusMeters };
      geometry = {
        type: "Circle",
        center: circle.center,
        radius: circle.radius,
      };
      break;
    }
    default:
      throw new Error(`Type de géométrie non supporté: ${model.geometryType}`);
  }

  return {
    id: String(model.id),
    name: model.name,
    description: model.description,
    type: model.type,
    customType: model.customType,
    geometry,
    externalReferences: [],
    spaceId: model.spaceId,
    ownerId: model.ownerId,
    metadata: model.metadata,
    tags: model.tags,
    validFrom: model.validFrom,
    validUntil: model.validUntil,
    createdAt: model.createdAt.toISOString(),
    updatedAt: model.updatedAt.toISOString(),
  };
}

/**
 * Convertit un ExternalReferenceModel en ExternalReference (domaine).
 */
export function externalReferenceModelToDomain(model: ExternalReferenceModel): ExternalReference {
  return {
    id: String(model.id),
    placeId: model.placeId,
    areaId: model.areaId,
    territorialEntityId: model.territorialEntityId,
    entityType: model.entityType,
    entityId: model.entityId,
    relationship: model.relationship as ExternalReference["relationship"],
    customRelationship: model.customRelationship,
    metadata: model.metadata,
    createdAt: model.createdAt.toISOString(),
  };
}

/**
 * Convertit un TerritorialKindModel en TerritorialKind (domaine).
 */
export function territorialKindModelToDomain(model: TerritorialKindModel): TerritorialKind {
  return {
    code: model.code,
    label: model.label,
    category: model.category as TerritorialKind["category"],
    isSystem: model.isSystem,
    isActive: model.isActive,
    metadata: model.metadata,
    createdAt: model.createdAt.toISOString(),
  };
}

/**
 * Convertit un TerritorialNameModel en TerritorialName (domaine).
 */
export function territorialNameModelToDomain(model: TerritorialNameModel): TerritorialName {
  return {
    id: String(model.id),
    territorialEntityId: model.territorialEntityId,
    language: model.language,
    script: model.script,
    name: model.name,
    nameAscii: model.nameAscii,
    type: model.nameType as TerritorialName["type"],
    isPreferred: model.isPreferred,
    createdAt: model.createdAt.toISOString(),
  };
}

/**
 * Convertit un TerritorialEntityModel en TerritorialEntity (domaine),
 * noms hydratés par l'appelant.
 */
export function territorialEntityModelToDomain(
  model: TerritorialEntityModel,
  names: readonly TerritorialName[] = [],
): TerritorialEntity {
  return {
    id: String(model.id),
    parentId: model.parentId,
    mergedIntoId: model.mergedIntoId,
    countryCode: model.countryCode,
    kind: model.kind,
    code: model.code,
    codeAuthority: model.codeAuthority,
    name: model.name,
    nameAscii: model.nameAscii,
    slug: model.slug,
    status: model.status as TerritorialEntity["status"],
    population: model.population !== undefined && model.population !== null ? Number(model.population) : undefined,
    populationYear: model.populationYear,
    timezone: model.timezone,
    centroid:
      model.centroidLongitude !== undefined &&
      model.centroidLongitude !== null &&
      model.centroidLatitude !== undefined &&
      model.centroidLatitude !== null
        ? createCoordinates(Number(model.centroidLongitude), Number(model.centroidLatitude))
        : undefined,
    bbox: model.bbox,
    iso3166Alpha3: model.iso3166Alpha3,
    iso3166Numeric: model.iso3166Numeric,
    capitalName: model.capitalName,
    phoneCode: model.phoneCode,
    currencyCode: model.currencyCode,
    tld: model.tld,
    flagEmoji: model.flagEmoji,
    continentCode: model.continentCode,
    languages: model.languages,
    provenance: model.provenance as TerritorialEntity["provenance"],
    providerId: model.providerId,
    providerEntityId: model.providerEntityId,
    confidence: model.confidence,
    verifiedAt: model.verifiedAt,
    verifiedBy: model.verifiedBy,
    validFrom: model.validFrom,
    validUntil: model.validUntil,
    metadata: model.metadata,
    names,
    createdAt: model.createdAt.toISOString(),
    updatedAt: model.updatedAt.toISOString(),
  };
}

/**
 * Convertit un PostalCodeModel en PostalCode (domaine).
 */
export function postalCodeModelToDomain(model: PostalCodeModel): PostalCode {
  return {
    id: String(model.id),
    countryCode: model.countryCode,
    code: model.code,
    territorialEntityId: model.territorialEntityId,
    label: model.label,
    coordinates:
      model.longitude !== undefined &&
      model.longitude !== null &&
      model.latitude !== undefined &&
      model.latitude !== null
        ? createCoordinates(Number(model.longitude), Number(model.latitude))
        : undefined,
    accuracy: model.accuracy,
    provenance: model.provenance as PostalCode["provenance"],
    providerId: model.providerId,
    metadata: model.metadata,
    createdAt: model.createdAt.toISOString(),
  };
}
