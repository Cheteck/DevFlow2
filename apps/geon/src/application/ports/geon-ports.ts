/**
 * @ijideals/geon — Application ports
 * Outgoing ports consumed by the application service; infrastructure
 * repositories implement them. (Formerly domain/ports.ts — moved here
 * in the hexagonal Phase 2 tranche; the `GeonAdapters` bag, which
 * carries a DatabasePort, now lives in infrastructure/geon-adapters.ts.)
 */

import type {
  UUID,
  Place,
  Address,
  GeoLocation,
  GeoArea,
  ExternalReference,
  UpdatePlaceInput,
  UpdateAddressInput,
  UpdateAreaInput,
  SpatialSearchParams,
  SpatialSearchResult,
  PlaceWithDistance,
  GeoFilters,
  Coordinates,
  RadiusMeters,
  StructuredAddress,
  TerritorialEntity,
  TerritorialKind,
  TerritorialName,
  PostalCode,
} from "../../domain/types.js";

/**
 * Port pour la persistance des lieux.
 */
export interface PlaceRepositoryPort {
  /** Crée un nouveau lieu. */
  createPlace(place: Place): Promise<void>;

  /** Récupère un lieu par son ID. */
  getPlace(id: UUID): Promise<Place | undefined>;

  /** Récupère un lieu par son slug. */
  getPlaceBySlug(slug: string, spaceId?: UUID): Promise<Place | undefined>;

  /** Met à jour un lieu. */
  updatePlace(id: UUID, patch: UpdatePlaceInput): Promise<Place | null>;

  /** Archive un lieu (soft delete). */
  archivePlace(id: UUID): Promise<Place | null>;

  /** Liste les lieux avec filtres et pagination. */
  listPlaces(params: SpatialSearchParams): Promise<SpatialSearchResult>;

  /** Recherche des lieux à proximité d'un point. */
  searchNearby(center: Coordinates, radius: RadiusMeters, params?: Partial<SpatialSearchParams>): Promise<PlaceWithDistance[]>;

  /** Recherche des lieux dans une zone. */
  searchInArea(areaId: UUID, params?: Partial<SpatialSearchParams>): Promise<PlaceWithDistance[]>;

  /** Recherche des lieux dans une géométrie. */
  searchInGeometry(geometry: GeoFilters["withinGeometry"], params?: Partial<SpatialSearchParams>): Promise<PlaceWithDistance[]>;

  /** Compte les lieux selon des filtres. */
  countPlaces(filters: GeoFilters): Promise<number>;

  /** Vérifie si un slug est disponible. */
  isSlugAvailable(slug: string, spaceId?: UUID, excludeId?: UUID): Promise<boolean>;

  /** Associe une adresse à un lieu. */
  addAddressToPlace(placeId: UUID, addressId: UUID, isPrimary?: boolean): Promise<void>;

  /** Dissocie une adresse d'un lieu. */
  removeAddressFromPlace(placeId: UUID, addressId: UUID): Promise<void>;

  /** Définit l'adresse principale d'un lieu. */
  setPrimaryAddress(placeId: UUID, addressId: UUID): Promise<void>;

  /** Associe une position à un lieu. */
  addLocationToPlace(placeId: UUID, locationId: UUID): Promise<void>;

  /** Dissocie une position d'un lieu. */
  removeLocationFromPlace(placeId: UUID, locationId: UUID): Promise<void>;

  /** Définit la position principale d'un lieu. */
  setPrimaryLocation(placeId: UUID, locationId: UUID): Promise<void>;

  /** Associe une zone à un lieu. */
  addAreaToPlace(placeId: UUID, areaId: UUID): Promise<void>;

  /** Dissocie une zone d'un lieu. */
  removeAreaFromPlace(placeId: UUID, areaId: UUID): Promise<void>;

  /** Ajoute une référence externe à un lieu. */
  addExternalReference(placeId: UUID, reference: ExternalReference): Promise<void>;

  /** Supprime une référence externe d'un lieu. */
  removeExternalReference(placeId: UUID, referenceId: UUID): Promise<void>;
}

/**
 * Port pour la persistance des adresses.
 */
export interface AddressRepositoryPort {
  /** Crée une nouvelle adresse. */
  createAddress(address: Address): Promise<void>;

  /** Récupère une adresse par son ID. */
  getAddress(id: UUID): Promise<Address | undefined>;

  /** Récupère les adresses d'un lieu. */
  getAddressesByPlace(placeId: UUID): Promise<Address[]>;

  /** Met à jour une adresse. */
  updateAddress(id: UUID, patch: UpdateAddressInput): Promise<Address | null>;

  /** Supprime une adresse (hard delete). */
  deleteAddress(id: UUID): Promise<boolean>;

  /** Marque une adresse comme vérifiée. */
  verifyAddress(id: UUID, verifiedBy: UUID, confidence: number, providerId?: string): Promise<Address | null>;

  /** Liste les adresses avec filtres. */
  listAddresses(filters: {
    placeId?: UUID;
    type?: Address["type"];
    status?: Address["status"];
    countryCode?: string;
    postalCode?: string;
    limit?: number;
    offset?: number;
  }): Promise<Address[]>;
}

/**
 * Port pour la persistance des positions.
 */
export interface LocationRepositoryPort {
  /** Crée une nouvelle position. */
  createLocation(location: GeoLocation): Promise<void>;

  /** Récupère une position par son ID. */
  getLocation(id: UUID): Promise<GeoLocation | undefined>;

  /** Récupère les positions d'un lieu. */
  getLocationsByPlace(placeId: UUID): Promise<GeoLocation[]>;

  /** Récupère les positions temporaires (sans lieu) expirées. */
  getExpiredTemporaryLocations(): Promise<GeoLocation[]>;

  /** Met à jour une position. */
  updateLocation(id: UUID, patch: Partial<GeoLocation>): Promise<GeoLocation | null>;

  /** Supprime une position. */
  deleteLocation(id: UUID): Promise<boolean>;

  /** Recherche des positions à proximité. */
  searchLocationsNearby(center: Coordinates, radius: RadiusMeters, options?: {
    privacyLevel?: GeoLocation["privacyLevel"][];
    limit?: number;
  }): Promise<GeoLocation[]>;

  /** Nettoie les positions temporaires expirées. */
  cleanupExpiredTemporaryLocations(): Promise<number>;
}

/**
 * Port pour la persistance des zones.
 */
export interface AreaRepositoryPort {
  /** Crée une nouvelle zone. */
  createArea(area: GeoArea): Promise<void>;

  /** Récupère une zone par son ID. */
  getArea(id: UUID): Promise<GeoArea | undefined>;

  /** Récupère les zones d'un Space. */
  getAreasBySpace(spaceId: UUID): Promise<GeoArea[]>;

  /** Récupère les zones d'un propriétaire. */
  getAreasByOwner(ownerId: UUID): Promise<GeoArea[]>;

  /** Met à jour une zone. */
  updateArea(id: UUID, patch: UpdateAreaInput): Promise<GeoArea | null>;

  /** Supprime une zone. */
  deleteArea(id: UUID): Promise<boolean>;

  /** Teste si un point est contenu dans une zone. */
  containsPoint(areaId: UUID, point: Coordinates): Promise<boolean>;

  /** Trouve les zones contenant un point. */
  findContainingAreas(point: Coordinates, options?: {
    spaceId?: UUID;
    type?: GeoArea["type"][];
    limit?: number;
  }): Promise<GeoArea[]>;

  /** Trouve les zones intersectant une géométrie. */
  findIntersectingAreas(geometry: GeoFilters["withinGeometry"], options?: {
    spaceId?: UUID;
    type?: GeoArea["type"][];
    limit?: number;
  }): Promise<GeoArea[]>;

  /** Liste les zones avec filtres. */
  listAreas(filters: {
    spaceId?: UUID;
    ownerId?: UUID;
    type?: GeoArea["type"][];
    tags?: string[];
    validAt?: string; // ISO 8601
    limit?: number;
    offset?: number;
  }): Promise<GeoArea[]>;
}

/**
 * Port pour la persistance des références externes.
 */
export interface ExternalReferenceRepositoryPort {
  /** Crée une nouvelle référence externe. */
  createReference(reference: ExternalReference): Promise<void>;

  /** Récupère une référence par son ID. */
  getReference(id: UUID): Promise<ExternalReference | undefined>;

  /** Récupère les références d'un lieu. */
  getReferencesByPlace(placeId: UUID): Promise<ExternalReference[]>;

  /** Récupère les références d'une zone. */
  getReferencesByArea(areaId: UUID): Promise<ExternalReference[]>;

  /** Trouve les lieux référençant une entité métier. */
  findPlacesByEntity(entityType: string, entityId: UUID): Promise<UUID[]>;

  /** Trouve les zones référençant une entité métier. */
  findAreasByEntity(entityType: string, entityId: UUID): Promise<UUID[]>;

  /** Supprime une référence. */
  deleteReference(id: UUID): Promise<boolean>;
}

/**
 * Port pour la persistance des entités territoriales et de leur catalogue
 * de types (référentiel géographique global, v1.003).
 */
export interface TerritorialEntityRepositoryPort {
  /** Crée une entité et ses noms dans la même transaction (verrou racine + acyclicité). */
  createTerritorialEntity(entity: TerritorialEntity, names: readonly TerritorialName[]): Promise<void>;

  /** Récupère une entité (noms hydratés) par son ID. */
  getTerritorialEntity(id: UUID): Promise<TerritorialEntity | undefined>;

  /** Liste les entités avec filtres et pagination (recherche préfixe sur nameAscii si query). */
  listTerritorialEntities(filters: {
    countryCode?: string;
    parentId?: UUID;
    kind?: string;
    status?: TerritorialEntity["status"];
    query?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ entities: TerritorialEntity[]; total: number }>;

  /** Ancêtres de l'entité (racine en premier, entité elle-même exclue). */
  getTerritorialAncestors(id: UUID): Promise<TerritorialEntity[]>;

  /** Entités territoriales contenant un point (via leurs géométries liées). */
  findTerritorialEntitiesByPoint(point: Coordinates): Promise<TerritorialEntity[]>;

  /** Type territorial du catalogue par son code. */
  getTerritorialKind(code: string): Promise<TerritorialKind | undefined>;

  /** Catalogue complet des types territoriaux. */
  listTerritorialKinds(): Promise<TerritorialKind[]>;

  /** Lie une géométrie (zone) à une entité territoriale (limite principale par défaut). */
  addAreaToTerritorialEntity(territorialEntityId: UUID, areaId: UUID, isPrimary?: boolean): Promise<void>;
}

/**
 * Port pour la persistance des codes postaux.
 */
export interface PostalCodeRepositoryPort {
  /** Crée un code postal. */
  createPostalCode(postalCode: PostalCode): Promise<void>;

  /** Codes postaux d'un pays pour un code donné (plusieurs localités possibles). */
  getPostalCodesByCountryAndCode(countryCode: string, code: string): Promise<PostalCode[]>;

  /** Codes postaux rattachés à une entité territoriale. */
  listPostalCodesByTerritorialEntity(territorialEntityId: UUID): Promise<PostalCode[]>;

  /** Code postal géolocalisé le plus proche d'un point (dans le rayon), si existant. */
  findNearestPostalCode(
    point: Coordinates,
    radiusMeters: number,
    countryCode?: string,
  ): Promise<PostalCode | undefined>;
}

/**
 * Port unifié pour le géocodage (adaptateurs fournisseurs).
 */
export interface GeocodingProviderPort {
  readonly providerId: string;
  readonly providerName: string;

  /** Géocodage direct : adresse structurée → coordonnées. */
  forwardGeocode(address: StructuredAddress, options?: {
    language?: string;
    countryCode?: string;
    limit?: number;
  }): Promise<import("../../domain/types.js").ForwardGeocodingResult>;

  /** Géocodage inverse : coordonnées → adresse structurée. */
  reverseGeocode(coordinates: Coordinates, options?: {
    language?: string;
    limit?: number;
  }): Promise<import("../../domain/types.js").ReverseGeocodingResult>;

  /** Suggestions d'adresses (autocomplétion). */
  suggestAddresses(query: string, options?: {
    language?: string;
    countryCode?: string;
    limit?: number;
    center?: Coordinates;
    radius?: RadiusMeters;
  }): Promise<import("../../domain/types.js").AddressSuggestion[]>;

  /** Normalise une adresse. */
  normalizeAddress(address: StructuredAddress): Promise<import("../../domain/types.js").NormalizedAddressResult>;

  /** Vérifie la santé du fournisseur. */
  healthCheck(): Promise<{ healthy: boolean; latencyMs?: number; quotaRemaining?: number }>;
}

/**
 * Port unifié pour le routage (adaptateurs fournisseurs).
 */
export interface RoutingProviderPort {
  readonly providerId: string;
  readonly providerName: string;

  /** Calcule un itinéraire entre plusieurs waypoints. */
  getRoute(params: import("../../domain/types.js").RoutingParams): Promise<import("../../domain/types.js").RouteResult>;

  /** Calcule une distance (géodésique ou routière). */
  calculateDistance(params: import("../../domain/types.js").DistanceCalculationParams): Promise<import("../../domain/types.js").DistanceResult>;

  /** Calcule une matrice de distances. */
  calculateMatrix(params: import("../../domain/types.js").DistanceMatrixParams): Promise<import("../../domain/types.js").DistanceMatrixResult>;

  /** Vérifie la santé du fournisseur. */
  healthCheck(): Promise<{ healthy: boolean; latencyMs?: number; quotaRemaining?: number }>;
}

/**
 * Port pour les événements de domaine.
 */
export interface DomainEventPort {
  /** Publie un événement de domaine. */
  publish<T extends Record<string, unknown>>(eventType: string, payload: T, metadata?: {
    spaceId?: UUID;
    causationId?: UUID;
    correlationId?: UUID;
  }): Promise<void>;

  /** S'abonne à un type d'événement. */
  subscribe(eventType: string, handler: (payload: unknown, metadata: Record<string, unknown>) => Promise<void>): Promise<() => void>;
}

/**
 * Note: the former `GeonAdapters` bag (which referenced `DatabasePort`)
 * moved to `infrastructure/geon-adapters.ts` — domain/application port
 * files must not import `@mosaix/ports-database`.
 */