/**
 * @ijideals/geon — Domain Models
 * Pure domain entities with business logic, no infrastructure dependencies.
 */

import { Model } from "@mosaix/sdk";
import type {
  UUID,
  Place,
  Address,
  GeoLocation,
  GeoArea,
  ExternalReference,
  PlaceType,
  PlaceVisibility,
  PlaceStatus,
  AddressType,
  AreaType,
  Coordinates,
  StructuredAddress,
  CreatePlaceInput,
  CreateAddressInput,
  CreateLocationInput,
  CreateAreaInput,
  CreateExternalReferenceInput,
  UpdatePlaceInput,
  UpdateAddressInput,
  UpdateAreaInput,
  GeoProvenance,
  ConfidenceLevel,
  PrivacyLevel,
  GeoAreaGeometry,
  GeoCircle,
  GeoJSONPolygon,
  GeoJSONMultiPolygon,
  DistanceMeters,
  RadiusMeters,
  GeoJSONLineString,
  GeoPosition,
  CRS,
} from "./types.js";
import {
  createCoordinates,
  DEFAULT_CRS,
  PLACE_TYPES,
} from "./types.js";

export { DEFAULT_CRS };

/**
 * Normalise un niveau de confiance dans l'intervalle [0, 1].
 */
export function toConfidenceLevel(value: number): ConfidenceLevel {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Normalise un rayon (mètres) en valeur positive.
 */
export function toRadiusMeters(value: number): RadiusMeters {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

/**
 * Normalise une distance (mètres) en valeur positive.
 */
export function toDistanceMeters(value: number): DistanceMeters {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

/**
 * Génère un slug URL-safe à partir d'un nom.
 */
export function toPlaceSlug(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .substring(0, 80);
}

/**
 * Valide un type de lieu.
 */
export function isValidPlaceType(type: string): type is PlaceType {
  return PLACE_TYPES.includes(type as PlaceType);
}

/**
 * Valide une visibilité de lieu.
 */
export function isValidPlaceVisibility(visibility: string): visibility is PlaceVisibility {
  return ["public", "private", "space", "unlisted"].includes(visibility);
}

/**
 * Valide un statut de lieu.
 */
export function isValidPlaceStatus(status: string): status is PlaceStatus {
  return ["active", "archived", "pending_verification", "rejected"].includes(status);
}

/**
 * Valide un type d'adresse.
 */
export function isValidAddressType(type: string): type is AddressType {
  return ["postal", "physical", "billing", "shipping", "registered", "other"].includes(type);
}

/**
 * Valide un type de zone.
 */
export function isValidAreaType(type: string): type is AreaType {
  return [
    "circle",
    "polygon",
    "multipolygon",
    "administrative",
    "coverage",
    "service",
    "delivery",
    "intervention",
    "commercial",
    "event",
    "custom",
  ].includes(type);
}

/**
 * Valide un niveau de confidentialité.
 */
export function isValidPrivacyLevel(level: string): level is PrivacyLevel {
  return ["public", "space", "private", "ephemeral"].includes(level);
}

/**
 * Calcule la distance géodésique (Haversine) entre deux coordonnées en mètres.
 */
export function calculateGeodesicDistance(from: Coordinates, to: Coordinates): DistanceMeters {
  const R = 6371000;
  const lat1 = (from.latitude * Math.PI) / 180;
  const lat2 = (to.latitude * Math.PI) / 180;
  const dLat = ((to.latitude - from.latitude) * Math.PI) / 180;
  const dLon = ((to.longitude - from.longitude) * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return (R * c) as DistanceMeters;
}

/**
 * Calcule le cap (bearing) initial entre deux coordonnées en degrés (0-360).
 */
export function calculateBearing(from: Coordinates, to: Coordinates): number {
  const lat1 = (from.latitude * Math.PI) / 180;
  const lat2 = (to.latitude * Math.PI) / 180;
  const dLon = ((to.longitude - from.longitude) * Math.PI) / 180;

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const bearing = (Math.atan2(y, x) * 180) / Math.PI;

  return (bearing + 360) % 360;
}

/**
 * Vérifie si un point est dans un cercle.
 */
export function isPointInCircle(point: Coordinates, circle: GeoCircle): boolean {
  const distance = calculateGeodesicDistance(point, circle.center);
  return distance <= circle.radius;
}

/**
 * Vérifie si un point est dans un polygone (algorithme ray casting).
 */
export function isPointInPolygon(point: Coordinates, polygon: GeoJSONPolygon): boolean {
  const coords = polygon.coordinates[0]; // Anneau extérieur
  let inside = false;

  for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
    const xi = coords[i][0];
    const yi = coords[i][1];
    const xj = coords[j][0];
    const yj = coords[j][1];

    const intersect = yi > point.latitude !== yj > point.latitude &&
      point.longitude < ((xj - xi) * (point.latitude - yi)) / (yj - yi) + xi;

    if (intersect) inside = !inside;
  }

  return inside;
}

/**
 * Vérifie si un point est dans un MultiPolygone.
 */
export function isPointInMultiPolygon(point: Coordinates, multiPolygon: GeoJSONMultiPolygon): boolean {
  return multiPolygon.coordinates.some((polygonCoords) =>
    isPointInPolygon(point, { type: "Polygon", coordinates: polygonCoords }),
  );
}

/**
 * Vérifie si un point est dans une géométrie de zone.
 */
export function isPointInAreaGeometry(point: Coordinates, geometry: GeoAreaGeometry): boolean {
  switch (geometry.type) {
    case "Point":
      return (
        geometry.coordinates[0] === point.longitude && geometry.coordinates[1] === point.latitude
      );
    case "Polygon":
      return isPointInPolygon(point, geometry);
    case "MultiPolygon":
      return isPointInMultiPolygon(point, geometry);
    case "Circle":
      return isPointInCircle(point, geometry);
    default:
      return false;
  }
}

/**
 * Calcule le centre (centroïde) d'un polygone.
 */
export function calculatePolygonCentroid(polygon: GeoJSONPolygon): Coordinates {
  const coords = polygon.coordinates[0];
  let area = 0;
  let cx = 0;
  let cy = 0;

  for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
    const xi = coords[i][0];
    const yi = coords[i][1];
    const xj = coords[j][0];
    const yj = coords[j][1];
    const cross = xi * yj - xj * yi;
    area += cross;
    cx += (xi + xj) * cross;
    cy += (yi + yj) * cross;
  }

  area *= 0.5;
  if (area === 0) {
    return createCoordinates(coords[0][0], coords[0][1]);
  }

  cx /= 6 * area;
  cy /= 6 * area;

  return createCoordinates(cx, cy);
}

/**
 * Calcule la bounding box d'une géométrie.
 */
export function calculateBoundingBox(geometry: GeoAreaGeometry): {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
} {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  const processCoord = (coord: GeoPosition) => {
    minLon = Math.min(minLon, coord[0]);
    minLat = Math.min(minLat, coord[1]);
    maxLon = Math.max(maxLon, coord[0]);
    maxLat = Math.max(maxLat, coord[1]);
  };

  switch (geometry.type) {
    case "Point":
      processCoord(geometry.coordinates);
      break;
    case "Polygon":
      for (const ring of geometry.coordinates) {
        for (const coord of ring) {
          processCoord(coord);
        }
      }
      break;
    case "MultiPolygon":
      for (const polygon of geometry.coordinates) {
        for (const ring of polygon) {
          for (const coord of ring) {
            processCoord(coord);
          }
        }
      }
      break;
    case "Circle":
      const { center, radius } = geometry;
      const latDeg = radius / 111320;
      const lonDeg = radius / (111320 * Math.cos((center.latitude * Math.PI) / 180));
      minLon = center.longitude - lonDeg;
      maxLon = center.longitude + lonDeg;
      minLat = center.latitude - latDeg;
      maxLat = center.latitude + latDeg;
      break;
  }

  return { minLon, minLat, maxLon, maxLat };
}

/**
 * Vérifie si deux bounding boxes se chevauchent.
 */
export function boundingBoxesOverlap(
  box1: { minLon: number; minLat: number; maxLon: number; maxLat: number },
  box2: { minLon: number; minLat: number; maxLon: number; maxLat: number },
): boolean {
  return !(
    box1.maxLon < box2.minLon ||
    box1.minLon > box2.maxLon ||
    box1.maxLat < box2.minLat ||
    box1.minLat > box2.maxLat
  );
}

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
  entityType!: string;
  entityId!: UUID;
  relationship!: string;
  customRelationship?: string;
  metadata?: Record<string, unknown>;
  declare createdAt: Date;
}

/**
 * Factory pour créer un PlaceModel à partir d'un input.
 */
export function createPlaceModel(input: CreatePlaceInput, id: UUID, slug: string): PlaceModel {
  const now = new Date().toISOString();
  const model = new PlaceModel();
  model.id = id;
  model.name = input.name;
  model.slug = slug;
  model.description = input.description;
  model.type = input.type;
  model.customType = input.customType;
  model.status = "active";
  model.visibility = input.visibility ?? "space";
  model.spaceId = input.spaceId;
  model.ownerId = input.ownerId;
  model.metadata = input.metadata;
  model.tags = input.tags;
  model.createdAt = new Date(now);
  model.updatedAt = new Date(now);
  return model;
}

/**
 * Factory pour créer un AddressModel à partir d'un input.
 */
export function createAddressModel(input: CreateAddressInput, id: UUID, placeId?: UUID): AddressModel {
  const now = new Date().toISOString();
  const model = new AddressModel();
  model.id = id;
  model.placeId = placeId;
  model.type = input.type;
  model.isPrimary = input.isPrimary;
  model.recipient = input.recipient;
  model.department = input.department;
  model.thoroughfare = input.thoroughfare;
  model.premiseNumber = input.premiseNumber;
  model.subPremise = input.subPremise;
  model.thoroughfareName = input.thoroughfareName;
  model.thoroughfareType = input.thoroughfareType;
  model.dependentLocality = input.dependentLocality;
  model.locality = input.locality;
  model.dependentAdministrativeArea = input.dependentAdministrativeArea;
  model.administrativeArea = input.administrativeArea;
  model.postalCode = input.postalCode;
  model.country = input.country;
  model.countryCode = input.countryCode;
  model.language = input.language;
  model.script = input.script;
  model.formatted = input.formatted;
  model.longitude = input.coordinates?.longitude;
  model.latitude = input.coordinates?.latitude;
  model.altitude = input.coordinates?.altitude;
  model.confidence = input.confidence;
  model.provenance = input.provenance;
  model.providerId = input.providerId;
  model.providerPlaceId = input.providerPlaceId;
  model.status = input.status ?? "draft";
  model.metadata = input.metadata;
  model.createdAt = new Date(now);
  model.updatedAt = new Date(now);
  return model;
}

/**
 * Factory pour créer un LocationModel à partir d'un input.
 */
export function createLocationModel(input: CreateLocationInput, id: UUID): LocationModel {
  const now = new Date().toISOString();
  const model = new LocationModel();
  model.id = id;
  model.placeId = input.placeId;
  model.longitude = input.coordinates.longitude;
  model.latitude = input.coordinates.latitude;
  model.altitude = input.coordinates.altitude;
  model.accuracy = input.accuracy;
  model.label = input.label;
  model.purpose = input.purpose;
  model.customPurpose = input.customPurpose;
  model.observedAt = input.observedAt;
  model.validUntil = input.validUntil;
  model.source = input.source;
  model.providerId = input.providerId;
  model.providerLocationId = input.providerLocationId;
  model.confidence = input.confidence;
  model.privacyLevel = input.privacyLevel;
  model.consentId = input.consentId;
  model.metadata = input.metadata;
  model.createdAt = new Date(now);
  model.updatedAt = new Date(now);
  return model;
}

/**
 * Factory pour créer un AreaModel à partir d'un input.
 */
export function createAreaModel(input: CreateAreaInput, id: UUID): AreaModel {
  const now = new Date().toISOString();
  const model = new AreaModel();
  model.id = id;
  model.name = input.name;
  model.description = input.description;
  model.type = input.type;
  model.customType = input.customType;
  model.geometryType = input.geometry.type;
  if (input.geometry.type === "Circle") {
    model.geometryCoordinates = {
      center: input.geometry.center,
      radius: input.geometry.radius,
    };
    model.geometryCrs = DEFAULT_CRS;
  } else {
    model.geometryCoordinates = input.geometry.coordinates;
    model.geometryCrs = input.geometry.crs?.properties?.name ?? DEFAULT_CRS;
  }
  model.spaceId = input.spaceId;
  model.ownerId = input.ownerId;
  model.metadata = input.metadata;
  model.tags = input.tags;
  model.validFrom = input.validFrom;
  model.validUntil = input.validUntil;
  model.createdAt = new Date(now);
  model.updatedAt = new Date(now);
  return model;
}

/**
 * Factory pour créer un ExternalReferenceModel à partir d'un input.
 */
export function createExternalReferenceModel(input: CreateExternalReferenceInput, id: UUID): ExternalReferenceModel {
  const now = new Date().toISOString();
  const model = new ExternalReferenceModel();
  model.id = id;
  model.placeId = input.placeId;
  model.areaId = input.areaId;
  model.entityType = input.entityType;
  model.entityId = input.entityId;
  model.relationship = input.relationship;
  model.customRelationship = input.customRelationship;
  model.metadata = input.metadata;
  model.createdAt = new Date(now);
  return model;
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
    case "Circle":
      const circle = model.geometryCoordinates as { center: Coordinates; radius: RadiusMeters };
      geometry = {
        type: "Circle",
        center: circle.center,
        radius: circle.radius,
      };
      break;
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
    entityType: model.entityType,
    entityId: model.entityId,
    relationship: model.relationship as ExternalReference["relationship"],
    customRelationship: model.customRelationship,
    metadata: model.metadata,
    createdAt: model.createdAt.toISOString(),
  };
}