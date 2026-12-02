/**
 * @ijideals/geon — Domain Service
 * Core business logic orchestrating Places, Addresses, Locations, Areas.
 */

import { randomUUID } from "node:crypto";
import type {
  UUID,
  Place,
  Address,
  GeoLocation,
  GeoArea,
  ExternalReference,
  CreatePlaceInput,
  CreateAddressInput,
  CreateLocationInput,
  CreateAreaInput,
  CreateExternalReferenceInput,
  UpdatePlaceInput,
  UpdateAddressInput,
  UpdateAreaInput,
  SpatialSearchParams,
  SpatialSearchResult,
  PlaceWithDistance,
  GeoFilters,
  Coordinates,
  RadiusMeters,
  DistanceMeters,
  StructuredAddress,
  ForwardGeocodingResult,
  ReverseGeocodingResult,
  AddressSuggestion,
  NormalizedAddressResult,
  DistanceCalculationParams,
  DistanceResult,
  RoutingParams,
  RouteResult,
  DistanceMatrixParams,
  DistanceMatrixResult,
  TravelMode,
  PlaceType,
  PlaceVisibility,
  PlaceStatus,
  AddressType,
  AreaType,
  PrivacyLevel,
  GeoProvenance,
  GeoAreaGeometry,
} from "./types.js";
import {
  PlaceRepositoryPort as PlaceRepoPort,
  AddressRepositoryPort as AddressRepoPort,
  LocationRepositoryPort as LocationRepoPort,
  AreaRepositoryPort as AreaRepoPort,
  ExternalReferenceRepositoryPort as ExtRefRepoPort,
  GeocodingProviderPort as GeocodingPort,
  RoutingProviderPort as RoutingPort,
  DomainEventPort as EventPort,
  type PlaceRepositoryPort,
  type AddressRepositoryPort,
  type LocationRepositoryPort,
  type AreaRepositoryPort,
  type ExternalReferenceRepositoryPort,
  type GeocodingProviderPort,
  type RoutingProviderPort,
  type DomainEventPort,
} from "./ports.js";
import {
  toPlaceSlug,
  isValidPlaceType,
  isValidPlaceVisibility,
  isValidPlaceStatus,
  isValidAddressType,
  isValidAreaType,
  isValidPrivacyLevel,
  calculateGeodesicDistance,
  calculateBoundingBox,
  boundingBoxesOverlap,
  toConfidenceLevel,
  toRadiusMeters,
  toDistanceMeters,
  DEFAULT_CRS,
} from "./models.js";
import {
  PlaceNotFoundError,
  AddressNotFoundError,
  LocationNotFoundError,
  AreaNotFoundError,
  GeocodingError,
  RoutingError,
  ProviderQuotaExceededError,
  InvalidGeometryError,
  InvalidCoordinatesError,
  PermissionDeniedError,
  DuplicateSlugError,
} from "./types.js";

/**
 * Contexte d'autorisation pour les opérations.
 */
export interface AuthorizationContext {
  readonly userId: UUID;
  readonly roles: readonly string[];
  readonly permissions: readonly string[];
  readonly spaceId?: UUID;
  readonly tenantId: UUID;
}

/**
 * Vérifie si l'utilisateur a une permission.
 */
function hasPermission(ctx: AuthorizationContext, permission: string): boolean {
  if (ctx.permissions.includes("*")) return true;
  if (ctx.permissions.includes(permission)) return true;
  if (ctx.roles.some((r) => ["admin", "superadmin", "super-admin", "platform-admin", "platform_admin"].includes(r))) return true;
  return false;
}

/**
 * Vérifie si l'utilisateur peut gérer une ressource dans un Space.
 */
function canManageInSpace(ctx: AuthorizationContext, resourceSpaceId?: UUID): boolean {
  if (!resourceSpaceId) return hasPermission(ctx, "geon:place:manage") || hasPermission(ctx, "geon:place:manage:tenant");
  if (ctx.spaceId && ctx.spaceId === resourceSpaceId) {
    return hasPermission(ctx, "geon:place:manage") || hasPermission(ctx, "geon:place:manage:tenant");
  }
  return hasPermission(ctx, "geon:place:manage:tenant");
}

/**
 * Service de domaine principal pour Geon.
 */
export class GeonDomainService {
  constructor(
    private readonly placeRepo: PlaceRepositoryPort,
    private readonly addressRepo: AddressRepositoryPort,
    private readonly locationRepo: LocationRepositoryPort,
    private readonly areaRepo: AreaRepositoryPort,
    private readonly extRefRepo: ExternalReferenceRepositoryPort,
    private readonly geocodingProviders: Map<string, GeocodingProviderPort>,
    private readonly routingProviders: Map<string, RoutingProviderPort>,
    private readonly defaultGeocodingProvider: string,
    private readonly defaultRoutingProvider: string,
    private readonly eventPort?: DomainEventPort,
  ) {}

  // ============================================================
  // PLACES
  // ============================================================

  async createPlace(input: CreatePlaceInput, auth: AuthorizationContext): Promise<Place> {
    if (!hasPermission(auth, "geon:place:create:tenant")) {
      throw new PermissionDeniedError("place", "create");
    }
    if (input.spaceId && !canManageInSpace(auth, input.spaceId)) {
      throw new PermissionDeniedError("place", "create", { spaceId: input.spaceId });
    }

    // Validation
    if (!input.name || input.name.trim().length < 2) {
      throw new InvalidCoordinatesError("Le nom doit contenir au moins 2 caractères");
    }
    if (!isValidPlaceType(input.type)) {
      throw new InvalidCoordinatesError(`Type de lieu invalide: ${input.type}`);
    }
    if (input.visibility && !isValidPlaceVisibility(input.visibility)) {
      throw new InvalidCoordinatesError(`Visibilité invalide: ${input.visibility}`);
    }

    const slug = toPlaceSlug(input.name);
    const isAvailable = await this.placeRepo.isSlugAvailable(slug, input.spaceId);
    if (!isAvailable) {
      throw new DuplicateSlugError(slug);
    }

    const now = new Date().toISOString();
    const placeId = `place-${randomUUID()}` as UUID;

    // Créer le lieu (mutable pour construction)
    const place: {
      id: UUID;
      name: string;
      slug: string;
      description?: string;
      type: PlaceType;
      customType?: string;
      status: PlaceStatus;
      visibility: PlaceVisibility;
      primaryAddressId?: UUID;
      addresses: UUID[];
      locations: UUID[];
      primaryLocationId?: UUID;
      areas: UUID[];
      externalReferences: ExternalReference[];
      metadata?: Record<string, unknown>;
      tags?: string[];
      spaceId?: UUID;
      ownerId?: UUID;
      createdAt: string;
      updatedAt: string;
    } = {
      id: placeId,
      name: input.name.trim(),
      slug,
      description: input.description?.trim(),
      type: input.type,
      customType: input.customType,
      status: "active",
      visibility: input.visibility ?? "space",
      primaryAddressId: undefined,
      addresses: [],
      locations: [],
      primaryLocationId: undefined,
      areas: [],
      externalReferences: [],
      metadata: input.metadata,
      tags: input.tags,
      spaceId: input.spaceId,
      ownerId: input.ownerId ?? auth.userId,
      createdAt: now,
      updatedAt: now,
    };

    await this.placeRepo.createPlace(place);

    // Créer l'adresse principale si fournie
    if (input.primaryAddress) {
      const address = await this.createAddress(
        { ...input.primaryAddress, placeId, isPrimary: true },
        auth,
      );
      place.primaryAddressId = address.id;
      place.addresses.push(address.id);
      await this.placeRepo.updatePlace(placeId, { primaryAddressId: address.id, addresses: place.addresses });
    }

    // Créer les adresses additionnelles
    if (input.additionalAddresses) {
      for (const addrInput of input.additionalAddresses) {
        const address = await this.createAddress({ ...addrInput, placeId, isPrimary: false }, auth);
        place.addresses.push(address.id);
      }
      await this.placeRepo.updatePlace(placeId, { addresses: place.addresses });
    }

    // Créer la position principale si fournie
    if (input.primaryLocation) {
      const location = await this.createLocation({ ...input.primaryLocation, placeId }, auth);
      place.primaryLocationId = location.id;
      place.locations.push(location.id);
      await this.placeRepo.updatePlace(placeId, { primaryLocationId: location.id, locations: place.locations });
    }

    // Créer les positions additionnelles
    if (input.additionalLocations) {
      for (const locInput of input.additionalLocations) {
        const location = await this.createLocation({ ...locInput, placeId }, auth);
        place.locations.push(location.id);
      }
      await this.placeRepo.updatePlace(placeId, { locations: place.locations });
    }

    // Créer les références externes
    if (input.externalReferences) {
      for (const refInput of input.externalReferences) {
        const ref = await this.createExternalReference({ ...refInput, placeId }, auth);
        place.externalReferences.push(ref);
      }
    }

    // Publier événement
    await this.publishEvent("geon.place.created", {
      placeId: place.id,
      spaceId: place.spaceId,
      externalRefs: place.externalReferences.map((r) => ({ entityType: r.entityType, entityId: r.entityId })),
    }, { spaceId: place.spaceId });

    return this.getPlace(placeId, auth) as Promise<Place>;
  }

  async getPlace(id: UUID, auth: AuthorizationContext): Promise<Place | undefined> {
    if (!hasPermission(auth, "geon:place:read:tenant")) {
      throw new PermissionDeniedError("place", "read");
    }
    const place = await this.placeRepo.getPlace(id);
    if (!place) return undefined;
    if (!this.canReadPlace(place, auth)) return undefined;
    return this.enrichPlace(place);
  }

  async getPlaceBySlug(slug: string, spaceId: UUID | undefined, auth: AuthorizationContext): Promise<Place | undefined> {
    if (!hasPermission(auth, "geon:place:read:tenant")) {
      throw new PermissionDeniedError("place", "read");
    }
    const place = await this.placeRepo.getPlaceBySlug(slug, spaceId);
    if (!place) return undefined;
    if (!this.canReadPlace(place, auth)) return undefined;
    return this.enrichPlace(place);
  }

  async updatePlace(id: UUID, patch: UpdatePlaceInput, auth: AuthorizationContext): Promise<Place> {
    const place = await this.placeRepo.getPlace(id);
    if (!place) throw new PlaceNotFoundError(id);
    if (!canManageInSpace(auth, place.spaceId)) {
      throw new PermissionDeniedError("place", "update", { placeId: id });
    }

    // Validation
    if (patch.name !== undefined) {
      if (patch.name.trim().length < 2) {
        throw new InvalidCoordinatesError("Le nom doit contenir au moins 2 caractères");
      }
      // Vérifier slug si nom change
      const newSlug = toPlaceSlug(patch.name);
      if (newSlug !== place.slug) {
        const isAvailable = await this.placeRepo.isSlugAvailable(newSlug, place.spaceId, id);
        if (!isAvailable) throw new DuplicateSlugError(newSlug);
        patch = { ...patch, slug: newSlug } as UpdatePlaceInput;
      }
    }
    if (patch.type !== undefined && !isValidPlaceType(patch.type)) {
      throw new InvalidCoordinatesError(`Type de lieu invalide: ${patch.type}`);
    }
    if (patch.visibility !== undefined && !isValidPlaceVisibility(patch.visibility)) {
      throw new InvalidCoordinatesError(`Visibilité invalide: ${patch.visibility}`);
    }
    if (patch.status !== undefined && !isValidPlaceStatus(patch.status)) {
      throw new InvalidCoordinatesError(`Statut invalide: ${patch.status}`);
    }

    const updated = await this.placeRepo.updatePlace(id, patch);
    if (!updated) throw new PlaceNotFoundError(id);

    // Publier événement
    await this.publishEvent("geon.place.updated", {
      placeId: id,
      changes: Object.keys(patch),
      spaceId: place.spaceId,
    }, { spaceId: place.spaceId });

    return this.getPlace(id, auth) as Promise<Place>;
  }

  async archivePlace(id: UUID, auth: AuthorizationContext): Promise<Place> {
    const place = await this.placeRepo.getPlace(id);
    if (!place) throw new PlaceNotFoundError(id);
    if (!canManageInSpace(auth, place.spaceId)) {
      throw new PermissionDeniedError("place", "archive", { placeId: id });
    }

    const archived = await this.placeRepo.archivePlace(id);
    if (!archived) throw new PlaceNotFoundError(id);

    await this.publishEvent("geon.place.archived", {
      placeId: id,
      spaceId: place.spaceId,
    }, { spaceId: place.spaceId });

    return this.getPlace(id, auth) as Promise<Place>;
  }

  async listPlaces(params: SpatialSearchParams, auth: AuthorizationContext): Promise<SpatialSearchResult> {
    if (!hasPermission(auth, "geon:place:read:tenant")) {
      throw new PermissionDeniedError("place", "read");
    }
    // Filtrer par spaceId si pas permission tenant-wide
    const searchParams = { ...params };
    if (!hasPermission(auth, "geon:place:read:tenant") && auth.spaceId) {
      searchParams.spaceId = auth.spaceId;
    }
    return this.placeRepo.listPlaces(searchParams);
  }

  async searchNearby(
    center: Coordinates,
    radius: RadiusMeters,
    params: Partial<SpatialSearchParams> = {},
    auth: AuthorizationContext,
  ): Promise<PlaceWithDistance[]> {
    if (!hasPermission(auth, "geon:place:read:tenant")) {
      throw new PermissionDeniedError("place", "read");
    }
    const searchParams: Partial<SpatialSearchParams> = {
      ...params,
      center,
      radius,
      sortBy: "distance",
      sortOrder: "asc",
      ...(!hasPermission(auth, "geon:place:read:tenant") && auth.spaceId
        ? { spaceId: auth.spaceId }
        : {}),
    };
    return this.placeRepo.searchNearby(center, radius, searchParams);
  }

  async searchInArea(areaId: UUID, params: Partial<SpatialSearchParams> = {}, auth: AuthorizationContext): Promise<PlaceWithDistance[]> {
    if (!hasPermission(auth, "geon:place:read:tenant")) {
      throw new PermissionDeniedError("place", "read");
    }
    const searchParams: Partial<SpatialSearchParams> = {
      ...params,
      ...(!hasPermission(auth, "geon:place:read:tenant") && auth.spaceId
        ? { spaceId: auth.spaceId }
        : {}),
    };
    return this.placeRepo.searchInArea(areaId, searchParams);
  }

  private canReadPlace(place: Place, auth: AuthorizationContext): boolean {
    switch (place.visibility) {
      case "public":
        return true;
      case "space":
        return place.spaceId === auth.spaceId || hasPermission(auth, "geon:place:read:tenant");
      case "private":
        return place.ownerId === auth.userId || hasPermission(auth, "geon:place:read:tenant");
      case "unlisted":
        return place.ownerId === auth.userId || hasPermission(auth, "geon:place:read:tenant");
      default:
        return hasPermission(auth, "geon:place:read:tenant");
    }
  }

  private async enrichPlace(place: Place): Promise<Place> {
    // Les adresses, positions, zones et références sont déjà dans les IDs
    // On pourrait les charger ici si nécessaire, mais pour l'instant on retourne le lieu de base
    return place;
  }

  // ============================================================
  // ADDRESSES
  // ============================================================

  async createAddress(input: CreateAddressInput, auth: AuthorizationContext): Promise<Address> {
    if (!hasPermission(auth, "geon:address:create:tenant")) {
      throw new PermissionDeniedError("address", "create");
    }
    if (input.placeId) {
      const place = await this.placeRepo.getPlace(input.placeId);
      if (!place) throw new PlaceNotFoundError(input.placeId);
      if (!canManageInSpace(auth, place.spaceId)) {
        throw new PermissionDeniedError("address", "create", { placeId: input.placeId });
      }
    }

    if (!isValidAddressType(input.type)) {
      throw new InvalidCoordinatesError(`Type d'adresse invalide: ${input.type}`);
    }

    const now = new Date().toISOString();
    const addressId = `addr-${randomUUID()}` as UUID;

    const address: Address = {
      id: addressId,
      placeId: input.placeId,
      type: input.type,
      isPrimary: input.isPrimary,
      recipient: input.recipient,
      department: input.department,
      thoroughfare: input.thoroughfare,
      premiseNumber: input.premiseNumber,
      subPremise: input.subPremise,
      thoroughfareName: input.thoroughfareName,
      thoroughfareType: input.thoroughfareType,
      dependentLocality: input.dependentLocality,
      locality: input.locality,
      dependentAdministrativeArea: input.dependentAdministrativeArea,
      administrativeArea: input.administrativeArea,
      postalCode: input.postalCode,
      country: input.country,
      countryCode: input.countryCode?.toUpperCase(),
      language: input.language,
      script: input.script,
      formatted: input.formatted,
      coordinates: input.coordinates,
      confidence: input.confidence,
      provenance: input.provenance,
      providerId: input.providerId,
      providerPlaceId: input.providerPlaceId,
      status: input.status ?? "draft",
      metadata: input.metadata,
      createdAt: now,
      updatedAt: now,
    };

    await this.addressRepo.createAddress(address);

    // Si adresse principale, mettre à jour le lieu
    if (input.placeId && input.isPrimary) {
      await this.placeRepo.setPrimaryAddress(input.placeId, addressId);
    } else if (input.placeId) {
      await this.placeRepo.addAddressToPlace(input.placeId, addressId);
    }

    return address;
  }

  async getAddress(id: UUID, auth: AuthorizationContext): Promise<Address | undefined> {
    if (!hasPermission(auth, "geon:address:read:tenant")) {
      throw new PermissionDeniedError("address", "read");
    }
    return this.addressRepo.getAddress(id);
  }

  async updateAddress(id: UUID, patch: UpdateAddressInput, auth: AuthorizationContext): Promise<Address> {
    if (!hasPermission(auth, "geon:address:update:tenant")) {
      throw new PermissionDeniedError("address", "update");
    }
    const address = await this.addressRepo.getAddress(id);
    if (!address) throw new AddressNotFoundError(id);

    if (patch.type !== undefined && !isValidAddressType(patch.type)) {
      throw new InvalidCoordinatesError(`Type d'adresse invalide: ${patch.type}`);
    }

    const updated = await this.addressRepo.updateAddress(id, patch);
    if (!updated) throw new AddressNotFoundError(id);
    return updated;
  }

  async verifyAddress(id: UUID, verifiedBy: UUID, confidence: number, providerId: string, auth: AuthorizationContext): Promise<Address> {
    if (!hasPermission(auth, "geon:address:update:tenant")) {
      throw new PermissionDeniedError("address", "verify");
    }
    const verified = await this.addressRepo.verifyAddress(id, verifiedBy, confidence, providerId);
    if (!verified) throw new AddressNotFoundError(id);

    await this.publishEvent("geon.address.verified", {
      addressId: id,
      placeId: verified.placeId,
      confidence,
      provider: providerId,
    }, { spaceId: verified.placeId ? undefined : undefined }); // TODO: récupérer spaceId via place

    return verified;
  }

  async normalizeAddress(address: StructuredAddress, providerId?: string): Promise<NormalizedAddressResult> {
    const provider = this.getGeocodingProvider(providerId);
    return provider.normalizeAddress(address);
  }

  // ============================================================
  // LOCATIONS
  // ============================================================

  async createLocation(input: CreateLocationInput, auth: AuthorizationContext): Promise<GeoLocation> {
    if (!hasPermission(auth, "geon:location:create:tenant")) {
      throw new PermissionDeniedError("location", "create");
    }
    if (input.placeId) {
      const place = await this.placeRepo.getPlace(input.placeId);
      if (!place) throw new PlaceNotFoundError(input.placeId);
      if (!canManageInSpace(auth, place.spaceId)) {
        throw new PermissionDeniedError("location", "create", { placeId: input.placeId });
      }
    }

    if (!isValidPrivacyLevel(input.privacyLevel)) {
      throw new InvalidCoordinatesError(`Niveau de confidentialité invalide: ${input.privacyLevel}`);
    }

    // Position personnelle : exiger consentement
    if (input.privacyLevel === "private" && !input.consentId) {
      throw new InvalidCoordinatesError("Une position privée requiert un consentId");
    }

    const now = new Date().toISOString();
    const locationId = `loc-${randomUUID()}` as UUID;

    const location: GeoLocation = {
      id: locationId,
      placeId: input.placeId,
      coordinates: input.coordinates,
      accuracy: input.accuracy,
      label: input.label,
      purpose: input.purpose,
      customPurpose: input.customPurpose,
      observedAt: input.observedAt,
      validUntil: input.validUntil,
      source: input.source,
      providerId: input.providerId,
      providerLocationId: input.providerLocationId,
      confidence: input.confidence,
      privacyLevel: input.privacyLevel,
      consentId: input.consentId,
      metadata: input.metadata,
      createdAt: now,
      updatedAt: now,
    };

    await this.locationRepo.createLocation(location);

    if (input.placeId) {
      await this.placeRepo.addLocationToPlace(input.placeId, locationId);
      // Si c'est la première position, la définir comme principale
      const place = await this.placeRepo.getPlace(input.placeId);
      if (place && !place.primaryLocationId) {
        await this.placeRepo.setPrimaryLocation(input.placeId, locationId);
      }
    }

    return location;
  }

  async getLocation(id: UUID, auth: AuthorizationContext): Promise<GeoLocation | undefined> {
    if (!hasPermission(auth, "geon:location:read:tenant")) {
      throw new PermissionDeniedError("location", "read");
    }
    const location = await this.locationRepo.getLocation(id);
    if (!location) return undefined;
    if (!(await this.canReadLocation(location, auth))) return undefined;
    return location;
  }

  async searchLocationsNearby(
    center: Coordinates,
    radius: RadiusMeters,
    options: { privacyLevel?: PrivacyLevel[]; limit?: number } = {},
    auth: AuthorizationContext,
  ): Promise<GeoLocation[]> {
    if (!hasPermission(auth, "geon:location:read:tenant")) {
      throw new PermissionDeniedError("location", "read");
    }
    return this.locationRepo.searchLocationsNearby(center, radius, options);
  }

  private async canReadLocation(location: GeoLocation, auth: AuthorizationContext): Promise<boolean> {
    switch (location.privacyLevel) {
      case "public":
        return true;
      case "space":
        // Vérifier si le lieu associé est dans le même space
        if (location.placeId) {
          const place = await this.placeRepo.getPlace(location.placeId);
          return place?.spaceId === auth.spaceId || hasPermission(auth, "geon:location:read:tenant");
        }
        return hasPermission(auth, "geon:location:read:tenant");
      case "private":
        return location.consentId !== undefined || hasPermission(auth, "geon:location:read:tenant");
      case "ephemeral":
        return hasPermission(auth, "geon:location:read:tenant");
      default:
        return hasPermission(auth, "geon:location:read:tenant");
    }
  }

  // ============================================================
  // AREAS
  // ============================================================

  async createArea(input: CreateAreaInput, auth: AuthorizationContext): Promise<GeoArea> {
    if (!hasPermission(auth, "geon:area:create:tenant")) {
      throw new PermissionDeniedError("area", "create");
    }
    if (input.spaceId && !canManageInSpace(auth, input.spaceId)) {
      throw new PermissionDeniedError("area", "create", { spaceId: input.spaceId });
    }

    if (!isValidAreaType(input.type)) {
      throw new InvalidCoordinatesError(`Type de zone invalide: ${input.type}`);
    }

    // Valider la géométrie
    this.validateGeometry(input.geometry);

    const now = new Date().toISOString();
    const areaId = `area-${randomUUID()}` as UUID;

    const area: GeoArea = {
      id: areaId,
      name: input.name,
      description: input.description,
      type: input.type,
      customType: input.customType,
      geometry: input.geometry,
      externalReferences: input.externalReferences,
      spaceId: input.spaceId,
      ownerId: input.ownerId ?? auth.userId,
      metadata: input.metadata,
      tags: input.tags,
      validFrom: input.validFrom,
      validUntil: input.validUntil,
      createdAt: now,
      updatedAt: now,
    };

    await this.areaRepo.createArea(area);

    // Créer les références externes
    if (input.externalReferences) {
      for (const refInput of input.externalReferences) {
        await this.createExternalReference({ ...refInput, areaId }, auth);
      }
    }

    await this.publishEvent("geon.area.created", {
      areaId: area.id,
      spaceId: area.spaceId,
      externalRef: area.externalReferences[0] ? { entityType: area.externalReferences[0].entityType, entityId: area.externalReferences[0].entityId } : undefined,
    }, { spaceId: area.spaceId });

    return area;
  }

  async getArea(id: UUID, auth: AuthorizationContext): Promise<GeoArea | undefined> {
    if (!hasPermission(auth, "geon:area:read:tenant")) {
      throw new PermissionDeniedError("area", "read");
    }
    const area = await this.areaRepo.getArea(id);
    if (!area) return undefined;
    if (!this.canReadArea(area, auth)) return undefined;
    return area;
  }

  async updateArea(id: UUID, patch: UpdateAreaInput, auth: AuthorizationContext): Promise<GeoArea> {
    const area = await this.areaRepo.getArea(id);
    if (!area) throw new AreaNotFoundError(id);
    if (!canManageInSpace(auth, area.spaceId)) {
      throw new PermissionDeniedError("area", "update", { areaId: id });
    }

    if (patch.type !== undefined && !isValidAreaType(patch.type)) {
      throw new InvalidCoordinatesError(`Type de zone invalide: ${patch.type}`);
    }
    if (patch.geometry !== undefined) {
      this.validateGeometry(patch.geometry);
    }

    const updated = await this.areaRepo.updateArea(id, patch);
    if (!updated) throw new AreaNotFoundError(id);

    await this.publishEvent("geon.area.updated", {
      areaId: id,
      changes: Object.keys(patch),
      spaceId: area.spaceId,
    }, { spaceId: area.spaceId });

    return this.getArea(id, auth) as Promise<GeoArea>;
  }

  async deleteArea(id: UUID, auth: AuthorizationContext): Promise<boolean> {
    const area = await this.areaRepo.getArea(id);
    if (!area) throw new AreaNotFoundError(id);
    if (!canManageInSpace(auth, area.spaceId)) {
      throw new PermissionDeniedError("area", "delete", { areaId: id });
    }
    return this.areaRepo.deleteArea(id);
  }

  async containsPoint(areaId: UUID, point: Coordinates, auth: AuthorizationContext): Promise<boolean> {
    if (!hasPermission(auth, "geon:area:read:tenant")) {
      throw new PermissionDeniedError("area", "read");
    }
    const area = await this.areaRepo.getArea(areaId);
    if (!area) throw new AreaNotFoundError(areaId);
    if (!this.canReadArea(area, auth)) {
      throw new PermissionDeniedError("area", "read", { areaId });
    }
    return this.areaRepo.containsPoint(areaId, point);
  }

  async containsArea(areaId: UUID, point: Coordinates, auth: AuthorizationContext): Promise<boolean> {
    return this.containsPoint(areaId, point, auth);
  }

  async findContainingAreas(point: Coordinates, options: { spaceId?: UUID; type?: AreaType[]; limit?: number } = {}, auth: AuthorizationContext): Promise<GeoArea[]> {
    if (!hasPermission(auth, "geon:area:read:tenant")) {
      throw new PermissionDeniedError("area", "read");
    }
    if (!hasPermission(auth, "geon:area:read:tenant") && auth.spaceId) {
      options.spaceId = auth.spaceId;
    }
    return this.areaRepo.findContainingAreas(point, options);
  }

  private canReadArea(area: GeoArea, auth: AuthorizationContext): boolean {
    if (!area.spaceId) return true; // Zone globale
    return area.spaceId === auth.spaceId || hasPermission(auth, "geon:area:read:tenant");
  }

  private validateGeometry(geometry: GeoAreaGeometry): void {
    switch (geometry.type) {
      case "Point":
        if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2) {
          throw new InvalidGeometryError("Point doit avoir au moins [longitude, latitude]");
        }
        break;
      case "Polygon":
        if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length === 0) {
          throw new InvalidGeometryError("Polygone doit avoir au moins un anneau");
        }
        for (const ring of geometry.coordinates) {
          if (ring.length < 4) throw new InvalidGeometryError("Chaque anneau doit avoir au moins 4 points (fermé)");
          // Vérifier fermeture
          const first = ring[0];
          const last = ring[ring.length - 1];
          if (first[0] !== last[0] || first[1] !== last[1]) {
            throw new InvalidGeometryError("Polygone doit être fermé (premier = dernier point)");
          }
        }
        break;
      case "MultiPolygon":
        if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length === 0) {
          throw new InvalidGeometryError("MultiPolygone doit avoir au moins un polygone");
        }
        for (const polygon of geometry.coordinates) {
          this.validateGeometry({ type: "Polygon", coordinates: polygon });
        }
        break;
      case "Circle":
        if (!geometry.center || geometry.radius === undefined) {
          throw new InvalidGeometryError("Cercle doit avoir center et radius");
        }
        break;
      default:
        throw new InvalidGeometryError(`Type de géométrie non supporté: ${(geometry as GeoAreaGeometry).type}`);
    }
  }

  // ============================================================
  // EXTERNAL REFERENCES
  // ============================================================

  async createExternalReference(input: CreateExternalReferenceInput, auth: AuthorizationContext): Promise<ExternalReference> {
    if (input.placeId) {
      const place = await this.placeRepo.getPlace(input.placeId);
      if (!place) throw new PlaceNotFoundError(input.placeId);
      if (!canManageInSpace(auth, place.spaceId)) {
        throw new PermissionDeniedError("externalReference", "create", { placeId: input.placeId });
      }
    }
    if (input.areaId) {
      const area = await this.areaRepo.getArea(input.areaId);
      if (!area) throw new AreaNotFoundError(input.areaId);
      if (!canManageInSpace(auth, area.spaceId)) {
        throw new PermissionDeniedError("externalReference", "create", { areaId: input.areaId });
      }
    }

    const now = new Date().toISOString();
    const refId = `extref-${randomUUID()}` as UUID;

    const reference: ExternalReference = {
      id: refId,
      placeId: input.placeId,
      areaId: input.areaId,
      entityType: input.entityType,
      entityId: input.entityId,
      relationship: input.relationship,
      customRelationship: input.customRelationship,
      metadata: input.metadata,
      createdAt: now,
    };

    await this.extRefRepo.createReference(reference);
    return reference;
  }

  async findPlacesByEntity(entityType: string, entityId: UUID): Promise<UUID[]> {
    return this.extRefRepo.findPlacesByEntity(entityType, entityId);
  }

  async findAreasByEntity(entityType: string, entityId: UUID): Promise<UUID[]> {
    return this.extRefRepo.findAreasByEntity(entityType, entityId);
  }

  // ============================================================
  // GEOCODING
  // ============================================================

  async forwardGeocode(address: StructuredAddress, options: { language?: string; countryCode?: string; limit?: number } = {}, providerId?: string): Promise<ForwardGeocodingResult> {
    const provider = this.getGeocodingProvider(providerId);
    return provider.forwardGeocode(address, options);
  }

  async reverseGeocode(coordinates: Coordinates, options: { language?: string; limit?: number } = {}, providerId?: string): Promise<ReverseGeocodingResult> {
    const provider = this.getGeocodingProvider(providerId);
    return provider.reverseGeocode(coordinates, options);
  }

  async suggestAddresses(query: string, options: { language?: string; countryCode?: string; limit?: number; center?: Coordinates; radius?: RadiusMeters } = {}, providerId?: string): Promise<AddressSuggestion[]> {
    const provider = this.getGeocodingProvider(providerId);
    return provider.suggestAddresses(query, options);
  }

  private getGeocodingProvider(providerId?: string): GeocodingProviderPort {
    const id = providerId ?? this.defaultGeocodingProvider;
    const provider = this.geocodingProviders.get(id);
    if (!provider) {
      throw new GeocodingError(`Fournisseur de géocodage non trouvé: ${id}`, id);
    }
    return provider;
  }

  // ============================================================
  // ROUTING & DISTANCE
  // ============================================================

  async calculateDistance(params: DistanceCalculationParams, providerId?: string): Promise<DistanceResult> {
    const provider = this.getRoutingProvider(providerId);

    // Toujours calculer la distance géodésique en fallback
    const geodesic = calculateGeodesicDistance(params.from, params.to);

    if (params.mode === "geodesic" || !provider) {
      return {
        geodesic,
        unit: params.unit ?? "meters",
        mode: "geodesic",
        calculatedAt: new Date().toISOString(),
      };
    }

    try {
      const result = await provider.calculateDistance(params);
      return {
        ...result,
        geodesic, // Inclure aussi la distance géodésique pour comparaison
      };
    } catch (error) {
      if (error instanceof RoutingError || error instanceof ProviderQuotaExceededError) {
        // Fallback géodésique
        return {
          geodesic,
          unit: params.unit ?? "meters",
          mode: "geodesic",
          calculatedAt: new Date().toISOString(),
        };
      }
      throw error;
    }
  }

  async getRoute(params: RoutingParams, providerId?: string): Promise<RouteResult> {
    const provider = this.getRoutingProvider(providerId);
    if (!provider) {
      throw new RoutingError("Aucun fournisseur de routage disponible", "none");
    }
    return provider.getRoute(params);
  }

  async calculateMatrix(params: DistanceMatrixParams, providerId?: string): Promise<DistanceMatrixResult> {
    const provider = this.getRoutingProvider(providerId);
    if (!provider) {
      throw new RoutingError("Aucun fournisseur de routage disponible", "none");
    }
    return provider.calculateMatrix(params);
  }

  private getRoutingProvider(providerId?: string): RoutingProviderPort | undefined {
    const id = providerId ?? this.defaultRoutingProvider;
    return this.routingProviders.get(id);
  }

  // ============================================================
  // EVENTS
  // ============================================================

  private async publishEvent<T extends Record<string, unknown>>(
    eventType: string,
    payload: T,
    metadata: { spaceId?: UUID; causationId?: UUID; correlationId?: UUID } = {},
  ): Promise<void> {
    if (this.eventPort) {
      await this.eventPort.publish(eventType, payload, metadata);
    }
  }
}