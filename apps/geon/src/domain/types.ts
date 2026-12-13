/**
 * @ijideals/geon — Domain Types
 * Core type definitions for the geospatial domain.
 */

/**
 * Identifiant unique universel (UUID v4).
 */
export type UUID = string;

/**
 * Classification extensible d'un lieu.
 * Alignée sur les catégories OpenStreetMap / Schema.org lorsque pertinent.
 */
export const PLACE_TYPES = [
  // Commerce & Services
  "shop",
  "restaurant",
  "cafe",
  "hotel",
  "bank",
  "pharmacy",
  "supermarket",
  "mall",
  "marketplace",
  "gas_station",
  "car_repair",
  "car_wash",
  "laundry",
  "hairdresser",
  "beauty_salon",
  "spa",

  // Équipements publics
  "school",
  "university",
  "library",
  "hospital",
  "clinic",
  "post_office",
  "police",
  "fire_station",
  "townhall",
  "courthouse",
  "embassy",
  "place_of_worship",
  "cemetery",

  // Transport
  "bus_station",
  "train_station",
  "subway_station",
  "airport",
  "ferry_terminal",
  "parking",
  "taxi_stand",
  "bike_sharing",

  // Loisirs & Culture
  "park",
  "garden",
  "playground",
  "sports_centre",
  "stadium",
  "swimming_pool",
  "golf_course",
  "cinema",
  "theatre",
  "museum",
  "gallery",
  "zoo",
  "aquarium",
  "theme_park",
  "beach",
  "marina",

  // Hébergement & Tourisme
  "hostel",
  "camping",
  "guest_house",
  "apartment_hotel",
  "resort",

  // Industrie & Logistique
  "warehouse",
  "factory",
  "industrial_park",
  "distribution_centre",
  "depot",
  "wholesale",

  // Bureaux & Services aux entreprises
  "office",
  "coworking",
  "business_centre",
  "headquarters",
  "branch",

  // Résidentiel
  "residential",
  "apartment",
  "house",
  "building",
  "estate",

  // Agriculture
  "farm",
  "vineyard",
  "orchard",
  "greenhouse",

  // Autre / Générique
  "poi",
  "landmark",
  "natural_feature",
  "administrative",
  "custom",
] as const;

export type PlaceType = (typeof PLACE_TYPES)[number];

/**
 * Statut de visibilité d'un lieu.
 */
export type PlaceVisibility = "public" | "private" | "space" | "unlisted";

/**
 * Statut de cycle de vie d'un lieu.
 */
export type PlaceStatus = "active" | "archived" | "pending_verification" | "rejected";

/**
 * Niveau de confiance d'une donnée géographique (0-1).
 */
export type ConfidenceLevel = number;

/**
 * Provenance d'une donnée géographique.
 */
export type GeoProvenance =
  | "manual"
  | "user_input"
  | "import"
  | "geocoding"
  | "reverse_geocoding"
  | "survey"
  | "official"
  | "osm"
  | "provider:nominatim"
  | "provider:google"
  | "provider:mapbox"
  | "provider:here"
  | "provider:tomtom"
  | "provider:custom";

/**
 * Système de référence de coordonnées.
 * WGS 84 (EPSG:4326) est la convention d'échange par défaut.
 */
export type CRS = "EPSG:4326" | "EPSG:3857" | "EPSG:4978" | `EPSG:${number}` | `CRS:${string}`;

export const DEFAULT_CRS: CRS = "EPSG:4326";

/**
 * Coordonnées géographiques [longitude, latitude] (ordre GeoJSON).
 */
export interface Coordinates {
  readonly longitude: number;
  readonly latitude: number;
  readonly altitude?: number;
}

export function createCoordinates(longitude: number, latitude: number, altitude?: number): Coordinates {
  if (longitude < -180 || longitude > 180) {
    throw new Error(`Longitude invalide: ${longitude} (doit être entre -180 et 180)`);
  }
  if (latitude < -90 || latitude > 90) {
    throw new Error(`Latitude invalide: ${latitude} (doit être entre -90 et 90)`);
  }
  return { longitude, latitude, ...(altitude !== undefined ? { altitude } : {}) };
}

/**
 * Rayon en mètres.
 */
export type RadiusMeters = number;

/**
 * Distance en mètres.
 */
export type DistanceMeters = number;

/**
 * Durée en secondes.
 */
export type DurationSeconds = number;

/**
 * Unité de distance pour les API externes.
 */
export type DistanceUnit = "meters" | "kilometers" | "miles" | "nautical_miles";

/**
 * Mode de déplacement pour le routage.
 */
export type TravelMode = "driving" | "walking" | "cycling" | "transit" | "driving-traffic";

/**
 * Types de géométries supportés (sous-ensemble GeoJSON).
 */
export type GeometryType =
  | "Point"
  | "LineString"
  | "Polygon"
  | "MultiPoint"
  | "MultiLineString"
  | "MultiPolygon"
  | "GeometryCollection";

/**
 * Position GeoJSON [longitude, latitude] ou [longitude, latitude, altitude].
 */
export type GeoPosition = [number, number] | [number, number, number];

/**
 * Interface GeoJSON minimale pour nos géométries.
 */
export interface GeoJSONGeometry {
  readonly type: GeometryType;
  readonly coordinates: unknown;
  readonly crs?: { readonly type: "name"; readonly properties: { readonly name: CRS } };
}

/**
 * Point GeoJSON.
 */
export interface GeoJSONPoint extends GeoJSONGeometry {
  readonly type: "Point";
  readonly coordinates: GeoPosition;
}

/**
 * Polygone GeoJSON (anneau extérieur + trous optionnels).
 */
export interface GeoJSONPolygon extends GeoJSONGeometry {
  readonly type: "Polygon";
  /** Anneaux (extérieur + trous), chaque anneau étant une suite de positions. */
  readonly coordinates: GeoPosition[][];
}

/**
 * MultiPolygone GeoJSON.
 */
export interface GeoJSONMultiPolygon extends GeoJSONGeometry {
  readonly type: "MultiPolygon";
  /** Polygones, chacun étant un ensemble d'anneaux de positions. */
  readonly coordinates: GeoPosition[][][];
}

/**
 * Cercle défini par centre + rayon (non standard GeoJSON, extension interne).
 */
export interface GeoCircle {
  readonly type: "Circle";
  readonly center: Coordinates;
  readonly radius: RadiusMeters;
}

/**
 * Zone géographique : union des types supportés.
 */
export type GeoAreaGeometry = GeoJSONPoint | GeoJSONPolygon | GeoJSONMultiPolygon | GeoCircle;

/**
 * Types d'adresses selon la nomenclature internationale.
 */
export type AddressType = "postal" | "physical" | "billing" | "shipping" | "registered" | "other";

/**
 * Niveau de confidentialité d'une position.
 */
export type PrivacyLevel = "public" | "space" | "private" | "ephemeral";

/**
 * Composants d'adresse structurée (inspiré xAL / UPU S42).
 * Conception internationale : tous les champs optionnels, pas de présupposé sur les subdivisions.
 */
export interface StructuredAddress {
  readonly recipient?: string;
  readonly department?: string;
  readonly thoroughfare?: string;
  readonly premiseNumber?: string;
  readonly subPremise?: string;
  readonly thoroughfareName?: string;
  readonly thoroughfareType?: string;
  readonly dependentLocality?: string;
  readonly locality?: string;
  /** Rattachement territorial canonique (entité territoriale Geon), si résolu. */
  readonly territorialEntityId?: UUID;
  readonly dependentAdministrativeArea?: string;
  readonly administrativeArea?: string;
  readonly postalCode?: string;
  readonly country?: string;
  readonly countryCode?: string;
  readonly language?: string;
  readonly script?: string;
  readonly formatted?: string;
}

/**
 * Adresse postale complète avec métadonnées.
 */
export interface Address extends StructuredAddress {
  readonly id: UUID;
  readonly placeId?: UUID;
  readonly type: AddressType;
  readonly isPrimary: boolean;
  readonly coordinates?: Coordinates;
  readonly confidence?: ConfidenceLevel;
  readonly provenance?: GeoProvenance;
  readonly providerId?: string;
  readonly providerPlaceId?: string;
  readonly verifiedAt?: string;
  readonly verifiedBy?: UUID;
  readonly status: "draft" | "verified" | "disputed" | "obsolete";
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly metadata?: Record<string, unknown>;
}

/**
 * Entrée pour création d'adresse.
 */
export type CreateAddressInput = Omit<Address, "id" | "createdAt" | "updatedAt" | "verifiedAt">;

/**
 * Entrée pour mise à jour d'adresse.
 */
export type UpdateAddressInput = Partial<Omit<Address, "id" | "createdAt" | "updatedAt" | "verifiedAt">>;

/**
 * Résultat de normalisation d'adresse.
 */
export interface NormalizedAddressResult {
  readonly address: StructuredAddress;
  readonly confidence: ConfidenceLevel;
  readonly changes: string[];
  readonly warnings?: string[];
}

/**
 * Lieu identifiable et relativement durable.
 */
export interface Place {
  readonly id: UUID;
  readonly name: string;
  readonly slug: string;
  readonly description?: string;
  readonly type: PlaceType;
  readonly customType?: string;
  readonly status: PlaceStatus;
  readonly visibility: PlaceVisibility;
  readonly primaryAddressId?: UUID;
  readonly addresses: UUID[];
  readonly locations: UUID[];
  readonly primaryLocationId?: UUID;
  /** Entité territoriale dans laquelle le lieu est situé (la plus spécifique résolue). */
  readonly territorialEntityId?: UUID;
  readonly areas: UUID[];
  readonly externalReferences: ExternalReference[];
  readonly metadata?: Record<string, unknown>;
  readonly tags?: string[];
  readonly spaceId?: UUID;
  readonly ownerId?: UUID;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archivedAt?: string;
}

/**
 * Entrée pour création de lieu.
 */
export interface CreatePlaceInput {
  readonly name: string;
  readonly description?: string;
  readonly type: PlaceType;
  readonly customType?: string;
  readonly visibility?: PlaceVisibility;
  readonly primaryAddress?: CreateAddressInput;
  readonly additionalAddresses?: CreateAddressInput[];
  readonly primaryLocation?: CreateLocationInput;
  readonly additionalLocations?: CreateLocationInput[];
  readonly externalReferences?: CreateExternalReferenceInput[];
  readonly metadata?: Record<string, unknown>;
  readonly tags?: string[];
  readonly spaceId?: UUID;
  readonly ownerId?: UUID;
  readonly territorialEntityId?: UUID;
}

/**
 * Entrée pour mise à jour de lieu.
 */
export type UpdatePlaceInput = Partial<Omit<Place, "id" | "createdAt" | "updatedAt" | "archivedAt" | "slug">>;

/**
 * Position géographique ponctuelle.
 */
export interface GeoLocation {
  readonly id: UUID;
  readonly placeId?: UUID;
  readonly coordinates: Coordinates;
  readonly accuracy?: number;
  readonly label?: string;
  readonly purpose?: "primary" | "entrance" | "access" | "delivery" | "parking" | "centroid" | "custom";
  readonly customPurpose?: string;
  readonly observedAt: string;
  readonly validUntil?: string;
  readonly source: GeoProvenance;
  readonly providerId?: string;
  readonly providerLocationId?: string;
  readonly confidence?: ConfidenceLevel;
  readonly privacyLevel: PrivacyLevel;
  readonly consentId?: UUID;
  readonly metadata?: Record<string, unknown>;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Entrée pour création de position.
 */
export type CreateLocationInput = Omit<GeoLocation, "id" | "createdAt" | "updatedAt">;

/**
 * Zone géographique (surface, périmètre).
 */
export type AreaType =
  | "circle"
  | "polygon"
  | "multipolygon"
  | "administrative"
  | "coverage"
  | "service"
  | "delivery"
  | "intervention"
  | "commercial"
  | "event"
  | "custom";

export interface GeoArea {
  readonly id: UUID;
  readonly name: string;
  readonly description?: string;
  readonly type: AreaType;
  readonly customType?: string;
  readonly geometry: GeoAreaGeometry;
  readonly externalReferences: ExternalReference[];
  readonly spaceId?: UUID;
  readonly ownerId?: UUID;
  readonly metadata?: Record<string, unknown>;
  readonly tags?: string[];
  readonly validFrom?: string;
  readonly validUntil?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Entrée pour création de zone.
 */
export type CreateAreaInput = Omit<GeoArea, "id" | "createdAt" | "updatedAt">;

/**
 * Entrée pour mise à jour de zone.
 */
export type UpdateAreaInput = Partial<Omit<GeoArea, "id" | "createdAt" | "updatedAt">>;

// ============================================================
// Entités territoriales (référentiel géographique — v1.003)
// Distinctes des Place : une entité territoriale est une unité
// administrative ou de peuplement (pays, wilaya, commune, ville,
// quartier…) avec hiérarchie parentId, codes officiels et noms
// multilingues. Voir conception cible §2/§12.
// ============================================================

export const TERRITORIAL_KIND_CATEGORIES = ["administrative", "settlement", "geographic", "custom"] as const;

export type TerritorialKindCategory = (typeof TERRITORIAL_KIND_CATEGORIES)[number];

/** Type territorial du catalogue en base (`geon_territorial_kinds`). */
export interface TerritorialKind {
  readonly code: string;
  readonly label: string;
  readonly category: TerritorialKindCategory;
  readonly isSystem: boolean;
  readonly isActive: boolean;
  readonly metadata?: Record<string, unknown>;
  readonly createdAt: string;
}

export type TerritorialEntityStatus = "active" | "historical" | "merged";

export const TERRITORIAL_NAME_TYPES = ["official", "alternate", "historic", "short", "colloquial"] as const;

export type TerritorialNameType = (typeof TERRITORIAL_NAME_TYPES)[number];

export interface TerritorialName {
  readonly id: UUID;
  readonly territorialEntityId: UUID;
  readonly language: string;
  readonly script?: string;
  readonly name: string;
  readonly nameAscii: string;
  readonly type: TerritorialNameType;
  readonly isPreferred: boolean;
  readonly createdAt: string;
}

export interface TerritorialEntity {
  readonly id: UUID;
  readonly parentId?: UUID;
  readonly mergedIntoId?: UUID;
  /** ISO 3166-1 alpha-2 dénormalisé ; null pour les racines transfrontalières. */
  readonly countryCode?: string;
  readonly kind: string;
  readonly code?: string;
  readonly codeAuthority?: string;
  readonly name: string;
  readonly nameAscii: string;
  readonly slug: string;
  readonly status: TerritorialEntityStatus;
  readonly population?: number;
  readonly populationYear?: number;
  readonly timezone?: string;
  readonly centroid?: Coordinates;
  readonly bbox?: { readonly minLon: number; readonly minLat: number; readonly maxLon: number; readonly maxLat: number };
  readonly iso3166Alpha3?: string;
  readonly iso3166Numeric?: string;
  readonly capitalName?: string;
  readonly phoneCode?: string;
  readonly currencyCode?: string;
  readonly tld?: string;
  readonly flagEmoji?: string;
  readonly continentCode?: string;
  readonly languages?: readonly string[];
  readonly provenance?: GeoProvenance;
  readonly providerId?: string;
  readonly providerEntityId?: string;
  readonly confidence?: ConfidenceLevel;
  readonly verifiedAt?: string;
  readonly verifiedBy?: UUID;
  readonly validFrom?: string;
  readonly validUntil?: string;
  readonly metadata?: Record<string, unknown>;
  readonly names?: readonly TerritorialName[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateTerritorialNameInput {
  readonly language: string;
  readonly script?: string;
  readonly name: string;
  readonly type?: TerritorialNameType;
  readonly isPreferred?: boolean;
}

export interface CreateTerritorialEntityInput {
  readonly parentId?: UUID;
  /** Requis pour kind=country ; hérité du parent sinon (jamais libre pour un enfant). */
  readonly countryCode?: string;
  readonly kind: string;
  readonly code?: string;
  readonly codeAuthority?: string;
  readonly name: string;
  readonly names?: readonly CreateTerritorialNameInput[];
  readonly population?: number;
  readonly populationYear?: number;
  readonly timezone?: string;
  readonly centroid?: Coordinates;
  readonly bbox?: TerritorialEntity["bbox"];
  readonly iso3166Alpha3?: string;
  readonly iso3166Numeric?: string;
  readonly capitalName?: string;
  readonly phoneCode?: string;
  readonly currencyCode?: string;
  readonly tld?: string;
  readonly flagEmoji?: string;
  readonly continentCode?: string;
  readonly languages?: readonly string[];
  readonly provenance?: GeoProvenance;
  readonly providerId?: string;
  readonly providerEntityId?: string;
  readonly confidence?: ConfidenceLevel;
  readonly validFrom?: string;
  readonly validUntil?: string;
  readonly metadata?: Record<string, unknown>;
}

export interface PostalCode {
  readonly id: UUID;
  readonly countryCode: string;
  readonly code: string;
  readonly territorialEntityId?: UUID;
  readonly label?: string;
  readonly coordinates?: Coordinates;
  readonly accuracy?: number;
  readonly provenance?: GeoProvenance;
  readonly providerId?: string;
  readonly metadata?: Record<string, unknown>;
  readonly createdAt: string;
}

export interface CreatePostalCodeInput {
  readonly countryCode: string;
  readonly code: string;
  readonly territorialEntityId?: UUID;
  readonly label?: string;
  readonly coordinates?: Coordinates;
  readonly accuracy?: number;
  readonly provenance?: GeoProvenance;
  readonly providerId?: string;
  readonly metadata?: Record<string, unknown>;
}

/**
 * Référence géographique stable échangée avec les autres BACs :
 * discriminée par l'objet visé ; un champ complémentaire est un
 * contexte documenté, jamais une seconde cible.
 */
export type GeographicReference =
  | { readonly kind: "territorial"; readonly territorialEntityId: UUID }
  | { readonly kind: "place"; readonly placeId: UUID; readonly territorialEntityId?: UUID }
  | { readonly kind: "location"; readonly locationId: UUID; readonly placeId?: UUID }
  | { readonly kind: "area"; readonly areaId: UUID; readonly territorialEntityId?: UUID };

/**
 * Référence vers une entité métier externe ou source externe.
 */
export interface ExternalReference {
  readonly id: UUID;
  readonly placeId?: UUID;
  readonly areaId?: UUID;
  readonly territorialEntityId?: UUID;
  readonly entityType: string;
  readonly entityId: UUID;
  readonly relationship: "owns" | "operates" | "serves" | "hosts" | "references" | "custom";
  readonly customRelationship?: string;
  readonly metadata?: Record<string, unknown>;
  readonly createdAt: string;
}

/**
 * Entrée pour création de référence externe.
 */
export type CreateExternalReferenceInput = Omit<ExternalReference, "id" | "createdAt">;

/**
 * Résultat issu d'un fournisseur géographique, avec provenance et confiance.
 */
export interface GeoProviderResult<T = unknown> {
  readonly providerId: string;
  readonly providerName: string;
  readonly requestedAt: string;
  readonly respondedAt: string;
  readonly data: T;
  readonly confidence: ConfidenceLevel;
  readonly rawResponse?: unknown;
  readonly quotaRemaining?: number;
  readonly quotaResetAt?: string;
  readonly warnings?: string[];
  readonly errors?: string[];
}

/**
 * Résultat de géocodage direct (adresse → coordonnées).
 */
export type ForwardGeocodingResult = GeoProviderResult<GeocodingMatch[]>;

/**
 * Résultat de géocodage inverse (coordonnées → adresse).
 */
export type ReverseGeocodingResult = GeoProviderResult<GeocodingMatch[]>;

/**
 * Correspondance de géocodage.
 */
export interface GeocodingMatch {
  readonly address: StructuredAddress;
  readonly coordinates: Coordinates;
  readonly confidence: ConfidenceLevel;
  readonly placeId?: string;
  readonly placeType?: string;
  readonly boundingBox?: {
    readonly minLon: number;
    readonly minLat: number;
    readonly maxLon: number;
    readonly maxLat: number;
  };
  readonly metadata?: Record<string, unknown>;
}

/**
 * Résultat de géocodage inverse enrichi (T3) : résolution territoriale
 * locale (entités contenantes + pays + code postal le plus proche),
 * complétée si disponible par le fournisseur externe.
 */
export interface ReverseGeocodingEnrichedResult {
  readonly coordinates: Coordinates;
  /** Entités territoriales contenant le point, de la plus spécifique à la plus générale. */
  readonly territorialEntities: readonly TerritorialEntity[];
  /** Entité pays (kind=country) déduite, si résolue. */
  readonly country?: TerritorialEntity;
  /** Code postal le plus proche dans le rayon demandé, si résolu. */
  readonly postalCode?: PostalCode;
  /** Résultat fournisseur externe, si un fournisseur est câblé et répond. */
  readonly providerResult?: ReverseGeocodingResult;
}

/**
 * Suggestion d'adresse (autocomplétion).
 */
export interface AddressSuggestion {
  readonly address: StructuredAddress;
  readonly coordinates?: Coordinates;
  readonly confidence: ConfidenceLevel;
  readonly highlight?: {
    readonly field: keyof StructuredAddress;
    readonly start: number;
    readonly end: number;
  }[];
}

/**
 * Paramètres de recherche spatiale.
 */
export interface SpatialSearchParams {
  readonly center?: Coordinates;
  readonly radius?: RadiusMeters;
  readonly areaId?: UUID;
  readonly geometry?: GeoAreaGeometry;
  readonly placeTypes?: PlaceType[];
  readonly tags?: string[];
  readonly spaceId?: UUID;
  readonly visibility?: PlaceVisibility[];
  readonly limit?: number;
  readonly offset?: number;
  readonly sortBy?: "distance" | "name" | "createdAt" | "relevance";
  readonly sortOrder?: "asc" | "desc";
  /**
   * Filtre de lisibilité poussé au repository (avant pagination) :
   * seuls les lieux lisibles par cet acteur sont comptés et paginés.
   * Absent = aucun filtrage (appelants directs du repository).
   */
  readonly readableBy?: {
    readonly userId: UUID;
    readonly spaceId?: UUID;
    readonly transverse: boolean;
  };
}

/**
 * Résultat de recherche spatiale.
 */
export interface SpatialSearchResult {
  readonly places: PlaceWithDistance[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
  readonly hasMore: boolean;
}

/**
 * Lieu avec distance calculée.
 */
export interface PlaceWithDistance extends Place {
  readonly distance?: DistanceMeters;
  readonly bearing?: number;
}

/**
 * Paramètres de calcul de distance.
 */
export interface DistanceCalculationParams {
  readonly from: Coordinates;
  readonly to: Coordinates;
  readonly mode?: "geodesic" | "road" | "both";
  readonly travelMode?: TravelMode;
  readonly unit?: DistanceUnit;
}

/**
 * Résultat de calcul de distance.
 */
export interface DistanceResult {
  readonly geodesic?: DistanceMeters;
  readonly road?: DistanceMeters;
  readonly duration?: DurationSeconds;
  readonly unit: DistanceUnit;
  readonly mode: "geodesic" | "road" | "both";
  readonly travelMode?: TravelMode;
  readonly providerId?: string;
  readonly confidence?: ConfidenceLevel;
  readonly calculatedAt: string;
}

/**
 * Paramètres de routage.
 */
export interface RoutingParams {
  readonly waypoints: Coordinates[];
  readonly travelMode?: TravelMode;
  readonly optimize?: boolean;
  readonly avoid?: ("tolls" | "highways" | "ferries" | "indoor")[];
  readonly unit?: DistanceUnit;
  readonly language?: string;
  readonly alternatives?: boolean;
  readonly instructions?: boolean;
}

/**
 * Résultat de routage.
 */
export interface RouteResult {
  readonly routes: Route[];
  readonly providerId: string;
  readonly calculatedAt: string;
}

/**
 * Itinéraire unique.
 */
export interface Route {
  readonly distance: DistanceMeters;
  readonly duration: DurationSeconds;
  readonly geometry: GeoJSONLineString;
  readonly legs: RouteLeg[];
  readonly weight?: number;
  readonly weightName?: "duration" | "distance" | "cost";
}

/**
 * Jambe d'itinéraire (entre deux waypoints).
 */
export interface RouteLeg {
  readonly distance: DistanceMeters;
  readonly duration: DurationSeconds;
  readonly steps: RouteStep[];
  readonly summary?: string;
}

/**
 * Étape d'itinéraire (manœuvre).
 */
export interface RouteStep {
  readonly distance: DistanceMeters;
  readonly duration: DurationSeconds;
  readonly geometry: GeoJSONLineString;
  readonly maneuver?: {
    readonly type: string;
    readonly instruction: string;
    readonly bearingBefore?: number;
    readonly bearingAfter?: number;
  };
  readonly name?: string;
  readonly mode?: TravelMode;
}

/**
 * LineString GeoJSON.
 */
export interface GeoJSONLineString {
  readonly type: "LineString";
  readonly coordinates: GeoPosition[];
}

/**
 * Matrice de distances.
 */
export interface DistanceMatrixParams {
  readonly origins: Coordinates[];
  readonly destinations: Coordinates[];
  readonly travelMode?: TravelMode;
  readonly unit?: DistanceUnit;
}

export interface DistanceMatrixResult {
  readonly distances: DistanceMeters[][];
  readonly durations: DurationSeconds[][];
  readonly origins: Coordinates[];
  readonly destinations: Coordinates[];
  readonly providerId: string;
  readonly calculatedAt: string;
}

/**
 * Filtres géographiques combinables avec filtres métier.
 */
export interface GeoFilters {
  readonly withinRadius?: { center: Coordinates; radius: RadiusMeters };
  readonly withinArea?: UUID;
  readonly withinGeometry?: GeoAreaGeometry;
  readonly boundingBox?: {
    readonly minLon: number;
    readonly minLat: number;
    readonly maxLon: number;
    readonly maxLat: number;
  };
  readonly placeTypes?: PlaceType[];
  readonly tags?: string[];
  readonly spaceId?: UUID;
  readonly visibility?: PlaceVisibility[];
  readonly readableBy?: SpatialSearchParams["readableBy"];
}

/**
 * Erreurs du domaine geon.
 */
export class GeonError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "GeonError";
  }
}

export class PlaceNotFoundError extends GeonError {
  constructor(placeId: UUID) {
    super(`Lieu non trouvé: ${placeId}`, "PLACE_NOT_FOUND", { placeId });
    this.name = "PlaceNotFoundError";
  }
}

export class AddressNotFoundError extends GeonError {
  constructor(addressId: UUID) {
    super(`Adresse non trouvée: ${addressId}`, "ADDRESS_NOT_FOUND", { addressId });
    this.name = "AddressNotFoundError";
  }
}

export class LocationNotFoundError extends GeonError {
  constructor(locationId: UUID) {
    super(`Position non trouvée: ${locationId}`, "LOCATION_NOT_FOUND", { locationId });
    this.name = "LocationNotFoundError";
  }
}

export class AreaNotFoundError extends GeonError {
  constructor(areaId: UUID) {
    super(`Zone non trouvée: ${areaId}`, "AREA_NOT_FOUND", { areaId });
    this.name = "AreaNotFoundError";
  }
}

export class GeocodingError extends GeonError {
  constructor(
    message: string,
    public readonly providerId: string,
    public readonly originalError?: Error,
  ) {
    super(message, "GEOCODING_ERROR", { providerId });
    this.name = "GeocodingError";
  }
}

export class RoutingError extends GeonError {
  constructor(
    message: string,
    public readonly providerId: string,
    public readonly originalError?: Error,
  ) {
    super(message, "ROUTING_ERROR", { providerId });
    this.name = "RoutingError";
  }
}

export class ProviderQuotaExceededError extends GeonError {
  constructor(providerId: string, resetAt?: string) {
    super(`Quota dépassé pour le fournisseur ${providerId}`, "PROVIDER_QUOTA_EXCEEDED", { providerId, resetAt });
    this.name = "ProviderQuotaExceededError";
  }
}

export class InvalidGeometryError extends GeonError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "INVALID_GEOMETRY", details);
    this.name = "InvalidGeometryError";
  }
}

export class InvalidCoordinatesError extends GeonError {
  constructor(message: string, coordinates?: Coordinates) {
    super(message, "INVALID_COORDINATES", coordinates ? { coordinates } : undefined);
    this.name = "InvalidCoordinatesError";
  }
}

export class PermissionDeniedError extends GeonError {
  constructor(resource: string, action: string, details?: Record<string, unknown>) {
    super(`Permission refusée: ${action} sur ${resource}`, "PERMISSION_DENIED", { resource, action, ...details });
    this.name = "PermissionDeniedError";
  }
}

export class TerritorialEntityNotFoundError extends GeonError {
  constructor(entityId: UUID) {
    super(`Entité territoriale non trouvée: ${entityId}`, "TERRITORIAL_ENTITY_NOT_FOUND", { entityId });
    this.name = "TerritorialEntityNotFoundError";
  }
}

export class TerritorialKindNotFoundError extends GeonError {
  constructor(kind: string) {
    super(`Type territorial inconnu ou inactif: ${kind}`, "TERRITORIAL_KIND_NOT_FOUND", { kind });
    this.name = "TerritorialKindNotFoundError";
  }
}

export class PostalCodeNotFoundError extends GeonError {
  constructor(countryCode: string, code: string) {
    super(`Code postal non trouvé: ${countryCode}/${code}`, "POSTAL_CODE_NOT_FOUND", { countryCode, code });
    this.name = "PostalCodeNotFoundError";
  }
}

export class TerritorialCycleError extends GeonError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "TERRITORIAL_CYCLE", details);
    this.name = "TerritorialCycleError";
  }
}

export class DuplicateSlugError extends GeonError {
  constructor(slug: string) {
    super(`Le slug « ${slug} » est déjà utilisé`, "DUPLICATE_SLUG", { slug });
    this.name = "DuplicateSlugError";
  }
}