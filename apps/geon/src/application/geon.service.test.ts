import { describe, it, expect, beforeEach } from "vitest";
import { GeonDomainService, type AuthorizationContext } from "./geon.service.js";
import type {
  PlaceRepositoryPort,
  AddressRepositoryPort,
  LocationRepositoryPort,
  AreaRepositoryPort,
  ExternalReferenceRepositoryPort,
  GeocodingProviderPort,
  RoutingProviderPort,
  DomainEventPort,
} from "./ports/geon-ports.js";
import type {
  UUID,
  Place,
  Address,
  GeoLocation,
  GeoArea,
  ExternalReference,
  CreatePlaceInput,
  SpatialSearchParams,
  SpatialSearchResult,
  PlaceWithDistance,
  UpdatePlaceInput,
  UpdateAddressInput,
  UpdateAreaInput,
  Coordinates,
  RadiusMeters,
  StructuredAddress,
  ForwardGeocodingResult,
  ReverseGeocodingResult,
  AddressSuggestion,
  NormalizedAddressResult,
  RouteResult,
  DistanceCalculationParams,
  DistanceResult,
  DistanceMatrixParams,
  DistanceMatrixResult,
  GeoFilters,
  AreaType,
} from "../domain/types.js";
import {
  PlaceNotFoundError,
  PermissionDeniedError,
  DuplicateSlugError,
  InvalidCoordinatesError,
  InvalidGeometryError,
  RoutingError,
} from "../domain/types.js";
import { calculateGeodesicDistance } from "../domain/models.js";

// ============================================================
// In-memory repository implementing all five ports
// ============================================================

class InMemoryGeonRepository
  implements
    PlaceRepositoryPort,
    AddressRepositoryPort,
    LocationRepositoryPort,
    AreaRepositoryPort,
    ExternalReferenceRepositoryPort
{
  readonly places = new Map<UUID, Place>();
  readonly addresses = new Map<UUID, Address>();
  readonly locations = new Map<UUID, GeoLocation>();
  readonly areas = new Map<UUID, GeoArea>();
  readonly references = new Map<UUID, ExternalReference>();

  private patchPlace(id: UUID, fn: (place: Place) => Place): void {
    const current = this.places.get(id);
    if (current) this.places.set(id, fn(current));
  }

  // ─── Places ───

  async createPlace(place: Place): Promise<void> {
    this.places.set(place.id, place);
  }

  async getPlace(id: UUID): Promise<Place | undefined> {
    return this.places.get(id);
  }

  async getPlaceBySlug(slug: string, spaceId?: UUID): Promise<Place | undefined> {
    for (const place of this.places.values()) {
      if (place.slug === slug && (spaceId === undefined || place.spaceId === spaceId)) {
        return place;
      }
    }
    return undefined;
  }

  async updatePlace(id: UUID, patch: UpdatePlaceInput): Promise<Place | null> {
    const current = this.places.get(id);
    if (!current) return null;
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() } as Place;
    this.places.set(id, next);
    return next;
  }

  async archivePlace(id: UUID): Promise<Place | null> {
    const current = this.places.get(id);
    if (!current) return null;
    const next = {
      ...current,
      status: "archived",
      archivedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as Place;
    this.places.set(id, next);
    return next;
  }

  async listPlaces(params: SpatialSearchParams): Promise<SpatialSearchResult> {
    const all = [...this.places.values()];
    const offset = params.offset ?? 0;
    const limit = params.limit ?? 50;
    const places = all.slice(offset, offset + limit) as PlaceWithDistance[];
    return { places, total: all.length, limit, offset, hasMore: offset + places.length < all.length };
  }

  async searchNearby(
    center: Coordinates,
    radius: RadiusMeters,
    params?: Partial<SpatialSearchParams>,
  ): Promise<PlaceWithDistance[]> {
    const result = await this.listPlaces({ ...params, center, radius });
    return result.places;
  }

  async searchInArea(areaId: UUID): Promise<PlaceWithDistance[]> {
    return [...this.places.values()]
      .filter((place) => place.areas.includes(areaId))
      .map((place) => place as PlaceWithDistance);
  }

  async searchInGeometry(): Promise<PlaceWithDistance[]> {
    return [];
  }

  async countPlaces(): Promise<number> {
    return this.places.size;
  }

  async isSlugAvailable(slug: string, spaceId?: UUID, excludeId?: UUID): Promise<boolean> {
    for (const place of this.places.values()) {
      if (place.id === excludeId) continue;
      if (place.slug === slug && (spaceId === undefined || place.spaceId === spaceId)) return false;
    }
    return true;
  }

  async addAddressToPlace(placeId: UUID, addressId: UUID): Promise<void> {
    this.patchPlace(placeId, (place) => ({ ...place, addresses: [...place.addresses, addressId] }));
  }

  async removeAddressFromPlace(placeId: UUID, addressId: UUID): Promise<void> {
    this.patchPlace(placeId, (place) => ({
      ...place,
      addresses: place.addresses.filter((id) => id !== addressId),
    }));
  }

  async setPrimaryAddress(placeId: UUID, addressId: UUID): Promise<void> {
    this.patchPlace(placeId, (place) => ({
      ...place,
      primaryAddressId: addressId,
      addresses: place.addresses.includes(addressId) ? place.addresses : [...place.addresses, addressId],
    }));
  }

  async addLocationToPlace(placeId: UUID, locationId: UUID): Promise<void> {
    this.patchPlace(placeId, (place) => ({ ...place, locations: [...place.locations, locationId] }));
  }

  async removeLocationFromPlace(placeId: UUID, locationId: UUID): Promise<void> {
    this.patchPlace(placeId, (place) => ({
      ...place,
      locations: place.locations.filter((id) => id !== locationId),
    }));
  }

  async setPrimaryLocation(placeId: UUID, locationId: UUID): Promise<void> {
    this.patchPlace(placeId, (place) => ({ ...place, primaryLocationId: locationId }));
  }

  async addAreaToPlace(placeId: UUID, areaId: UUID): Promise<void> {
    this.patchPlace(placeId, (place) => ({ ...place, areas: [...place.areas, areaId] }));
  }

  async removeAreaFromPlace(placeId: UUID, areaId: UUID): Promise<void> {
    this.patchPlace(placeId, (place) => ({ ...place, areas: place.areas.filter((id) => id !== areaId) }));
  }

  async addExternalReference(placeId: UUID, reference: ExternalReference): Promise<void> {
    this.patchPlace(placeId, (place) => ({
      ...place,
      externalReferences: [...place.externalReferences, reference],
    }));
  }

  async removeExternalReference(placeId: UUID, referenceId: UUID): Promise<void> {
    this.patchPlace(placeId, (place) => ({
      ...place,
      externalReferences: place.externalReferences.filter((ref) => ref.id !== referenceId),
    }));
  }

  // ─── Addresses ───

  async createAddress(address: Address): Promise<void> {
    this.addresses.set(address.id, address);
  }

  async getAddress(id: UUID): Promise<Address | undefined> {
    return this.addresses.get(id);
  }

  async getAddressesByPlace(placeId: UUID): Promise<Address[]> {
    return [...this.addresses.values()].filter((address) => address.placeId === placeId);
  }

  async updateAddress(id: UUID, patch: UpdateAddressInput): Promise<Address | null> {
    const current = this.addresses.get(id);
    if (!current) return null;
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() } as Address;
    this.addresses.set(id, next);
    return next;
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
    const current = this.addresses.get(id);
    if (!current) return null;
    const next = {
      ...current,
      status: "verified",
      verifiedAt: new Date().toISOString(),
      verifiedBy,
      confidence,
      providerId,
    } as Address;
    this.addresses.set(id, next);
    return next;
  }

  async listAddresses(filters: { placeId?: UUID }): Promise<Address[]> {
    const all = [...this.addresses.values()];
    return filters.placeId ? all.filter((address) => address.placeId === filters.placeId) : all;
  }

  // ─── Locations ───

  async createLocation(location: GeoLocation): Promise<void> {
    this.locations.set(location.id, location);
  }

  async getLocation(id: UUID): Promise<GeoLocation | undefined> {
    return this.locations.get(id);
  }

  async getLocationsByPlace(placeId: UUID): Promise<GeoLocation[]> {
    return [...this.locations.values()].filter((location) => location.placeId === placeId);
  }

  async getExpiredTemporaryLocations(): Promise<GeoLocation[]> {
    return [];
  }

  async updateLocation(id: UUID, patch: Partial<GeoLocation>): Promise<GeoLocation | null> {
    const current = this.locations.get(id);
    if (!current) return null;
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() } as GeoLocation;
    this.locations.set(id, next);
    return next;
  }

  async deleteLocation(id: UUID): Promise<boolean> {
    return this.locations.delete(id);
  }

  async searchLocationsNearby(
    center: Coordinates,
    radius: RadiusMeters,
    options?: { privacyLevel?: GeoLocation["privacyLevel"][]; limit?: number },
  ): Promise<GeoLocation[]> {
    return [...this.locations.values()]
      .filter((location) => calculateGeodesicDistance(center, location.coordinates) <= radius)
      .filter((location) => !options?.privacyLevel || options.privacyLevel.includes(location.privacyLevel))
      .slice(0, options?.limit ?? 50);
  }

  async cleanupExpiredTemporaryLocations(): Promise<number> {
    return 0;
  }

  // ─── Areas ───

  async createArea(area: GeoArea): Promise<void> {
    this.areas.set(area.id, area);
  }

  async getArea(id: UUID): Promise<GeoArea | undefined> {
    return this.areas.get(id);
  }

  async getAreasBySpace(spaceId: UUID): Promise<GeoArea[]> {
    return [...this.areas.values()].filter((area) => area.spaceId === spaceId);
  }

  async getAreasByOwner(ownerId: UUID): Promise<GeoArea[]> {
    return [...this.areas.values()].filter((area) => area.ownerId === ownerId);
  }

  async updateArea(id: UUID, patch: UpdateAreaInput): Promise<GeoArea | null> {
    const current = this.areas.get(id);
    if (!current) return null;
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() } as GeoArea;
    this.areas.set(id, next);
    return next;
  }

  async deleteArea(id: UUID): Promise<boolean> {
    return this.areas.delete(id);
  }

  async containsPoint(areaId: UUID, point: Coordinates): Promise<boolean> {
    const area = this.areas.get(areaId);
    if (!area) return false;
    if (area.geometry.type === "Circle") {
      return calculateGeodesicDistance(area.geometry.center, point) <= area.geometry.radius;
    }
    if (area.geometry.type === "Point") {
      const [longitude, latitude] = area.geometry.coordinates;
      return longitude === point.longitude && latitude === point.latitude;
    }
    // Polygon/MultiPolygon : approximation suffisante pour les tests unitaires.
    return true;
  }

  async findContainingAreas(point: Coordinates): Promise<GeoArea[]> {
    const result: GeoArea[] = [];
    for (const area of this.areas.values()) {
      if (await this.containsPoint(area.id, point)) result.push(area);
    }
    return result;
  }

  async findIntersectingAreas(geometry: GeoFilters["withinGeometry"]): Promise<GeoArea[]> {
    void geometry;
    return [...this.areas.values()];
  }

  async listAreas(filters: { spaceId?: UUID; type?: AreaType[] }): Promise<GeoArea[]> {
    return [...this.areas.values()].filter(
      (area) =>
        (filters.spaceId === undefined || area.spaceId === filters.spaceId) &&
        (filters.type === undefined || filters.type.includes(area.type)),
    );
  }

  // ─── External references ───

  async createReference(reference: ExternalReference): Promise<void> {
    this.references.set(reference.id, reference);
  }

  async getReference(id: UUID): Promise<ExternalReference | undefined> {
    return this.references.get(id);
  }

  async getReferencesByPlace(placeId: UUID): Promise<ExternalReference[]> {
    return [...this.references.values()].filter((ref) => ref.placeId === placeId);
  }

  async getReferencesByArea(areaId: UUID): Promise<ExternalReference[]> {
    return [...this.references.values()].filter((ref) => ref.areaId === areaId);
  }

  async findPlacesByEntity(entityType: string, entityId: UUID): Promise<UUID[]> {
    return [...this.references.values()]
      .filter((ref) => ref.entityType === entityType && ref.entityId === entityId && ref.placeId)
      .map((ref) => ref.placeId as UUID);
  }

  async findAreasByEntity(entityType: string, entityId: UUID): Promise<UUID[]> {
    return [...this.references.values()]
      .filter((ref) => ref.entityType === entityType && ref.entityId === entityId && ref.areaId)
      .map((ref) => ref.areaId as UUID);
  }

  async deleteReference(id: UUID): Promise<boolean> {
    return this.references.delete(id);
  }
}

// ============================================================
// Fake providers
// ============================================================

class FakeGeocodingProvider implements GeocodingProviderPort {
  readonly providerId = "fake-geocoder";
  readonly providerName = "Fake Geocoder";

  async forwardGeocode(address: StructuredAddress): Promise<ForwardGeocodingResult> {
    const now = new Date().toISOString();
    return {
      providerId: this.providerId,
      providerName: this.providerName,
      requestedAt: now,
      respondedAt: now,
      data: [{ address, coordinates: { longitude: 3.0588, latitude: 36.7538 }, confidence: 0.95 }],
      confidence: 0.95,
    };
  }

  async reverseGeocode(coordinates: Coordinates): Promise<ReverseGeocodingResult> {
    const now = new Date().toISOString();
    return {
      providerId: this.providerId,
      providerName: this.providerName,
      requestedAt: now,
      respondedAt: now,
      data: [{ address: { formatted: "Alger, Algérie" }, coordinates, confidence: 0.9 }],
      confidence: 0.9,
    };
  }

  async suggestAddresses(query: string): Promise<AddressSuggestion[]> {
    return [{ address: { formatted: query }, confidence: 0.8 }];
  }

  async normalizeAddress(address: StructuredAddress): Promise<NormalizedAddressResult> {
    return { address, confidence: 1, changes: [] };
  }

  async healthCheck(): Promise<{ healthy: boolean; latencyMs?: number }> {
    return { healthy: true, latencyMs: 1 };
  }
}

class FakeRoutingProvider implements RoutingProviderPort {
  readonly providerId = "fake-router";
  readonly providerName = "Fake Router";

  constructor(private readonly shouldFail = false) {}

  async getRoute(): Promise<RouteResult> {
    if (this.shouldFail) throw new Error("routing failure");
    return {
      routes: [
        {
          distance: 1234,
          duration: 600,
          geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] },
          legs: [],
        },
      ],
      providerId: this.providerId,
      calculatedAt: new Date().toISOString(),
    };
  }

  async calculateDistance(params: DistanceCalculationParams): Promise<DistanceResult> {
    if (this.shouldFail) {
      throw new RoutingError("routing failure", this.providerId);
    }
    return {
      road: 1500,
      duration: 700,
      unit: params.unit ?? "meters",
      mode: "road",
      calculatedAt: new Date().toISOString(),
    };
  }

  async calculateMatrix(params: DistanceMatrixParams): Promise<DistanceMatrixResult> {
    return {
      distances: [[0]],
      durations: [[0]],
      origins: params.origins,
      destinations: params.destinations,
      providerId: this.providerId,
      calculatedAt: new Date().toISOString(),
    };
  }

  async healthCheck(): Promise<{ healthy: boolean }> {
    return { healthy: true };
  }
}

class RecordingEventPort implements DomainEventPort {
  readonly events: { type: string; payload: Record<string, unknown> }[] = [];

  async publish<T extends Record<string, unknown>>(eventType: string, payload: T): Promise<void> {
    this.events.push({ type: eventType, payload });
  }

  async subscribe(): Promise<() => void> {
    return () => undefined;
  }
}

// ============================================================
// Test helpers
// ============================================================

const ALL_PERMISSIONS = [
  "geon:place:create:tenant",
  "geon:place:read:tenant",
  "geon:place:update:tenant",
  "geon:place:archive:tenant",
  "geon:place:manage:tenant",
  "geon:place:manage:tenant",
  "geon:address:create:tenant",
  "geon:address:read:tenant",
  "geon:address:update:tenant",
  "geon:location:create:tenant",
  "geon:location:read:tenant",
  "geon:location:share:tenant",
  "geon:area:create:tenant",
  "geon:area:read:tenant",
  "geon:area:update:tenant",
  "geon:geocoding:use:tenant",
  "geon:routing:use:tenant",
];

function auth(overrides: Partial<AuthorizationContext> = {}): AuthorizationContext {
  return {
    userId: "user-1" as UUID,
    roles: [],
    permissions: ALL_PERMISSIONS,
    tenantId: "tenant-1" as UUID,
    ...overrides,
  };
}

const basePlaceInput: CreatePlaceInput = {
  name: "Café Central",
  type: "cafe",
  visibility: "public",
};

const baseAddress = {
  type: "postal" as const,
  isPrimary: true,
  status: "draft" as const,
  locality: "Alger",
  country: "Algérie",
  countryCode: "dz",
};

const baseLocation = {
  coordinates: { longitude: 3.0588, latitude: 36.7538 },
  observedAt: new Date().toISOString(),
  source: "manual" as const,
  privacyLevel: "public" as const,
};

describe("GeonDomainService — Places", () => {
  let repo: InMemoryGeonRepository;
  let events: RecordingEventPort;
  let service: GeonDomainService;

  beforeEach(() => {
    repo = new InMemoryGeonRepository();
    events = new RecordingEventPort();
    service = new GeonDomainService(
      repo,
      repo,
      repo,
      repo,
      repo,
      new Map([["fake-geocoder", new FakeGeocodingProvider()]]),
      new Map([["fake-router", new FakeRoutingProvider()]]),
      "fake-geocoder",
      "fake-router",
      events,
    );
  });

  it("creates a place with a slug and publishes geon.place.created", async () => {
    const place = await service.createPlace(basePlaceInput, auth());

    expect(place.id).toBeDefined();
    expect(place.slug).toBe("cafe-central");
    expect(place.status).toBe("active");
    expect(repo.places.has(place.id)).toBe(true);
    expect(events.events.map((event) => event.type)).toContain("geon.place.created");
  });

  it("rejects a duplicate slug", async () => {
    await service.createPlace(basePlaceInput, auth());
    await expect(service.createPlace(basePlaceInput, auth())).rejects.toBeInstanceOf(DuplicateSlugError);
  });

  it("rejects creation without the create permission", async () => {
    await expect(service.createPlace(basePlaceInput, auth({ permissions: [] }))).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
  });

  it("archives a place and publishes geon.place.archived", async () => {
    const place = await service.createPlace(basePlaceInput, auth());
    const archived = await service.archivePlace(place.id, auth());

    expect(archived.status).toBe("archived");
    expect(archived.archivedAt).toBeDefined();
    expect(events.events.map((event) => event.type)).toContain("geon.place.archived");
  });

  it("returns undefined for an unknown place", async () => {
    const result = await service.getPlace("missing" as UUID, auth());
    expect(result).toBeUndefined();
  });
});

describe("GeonDomainService — Addresses", () => {
  let repo: InMemoryGeonRepository;
  let service: GeonDomainService;

  beforeEach(() => {
    repo = new InMemoryGeonRepository();
    service = new GeonDomainService(
      repo,
      repo,
      repo,
      repo,
      repo,
      new Map(),
      new Map(),
      "fake-geocoder",
      "fake-router",
    );
  });

  it("creates an address attached to a place and marks it primary", async () => {
    const place = await service.createPlace(basePlaceInput, auth());
    const address = await service.createAddress({ ...baseAddress, placeId: place.id }, auth());

    expect(address.placeId).toBe(place.id);
    expect(address.countryCode).toBe("DZ");
    expect(repo.addresses.has(address.id)).toBe(true);

    const updatedPlace = await repo.getPlace(place.id);
    expect(updatedPlace?.primaryAddressId).toBe(address.id);
  });

  it("rejects an address for a missing place", async () => {
    await expect(
      service.createAddress({ ...baseAddress, placeId: "missing" as UUID }, auth()),
    ).rejects.toBeInstanceOf(PlaceNotFoundError);
  });

  it("verifies an address and publishes geon.address.verified", async () => {
    const events = new RecordingEventPort();
    service = new GeonDomainService(
      repo,
      repo,
      repo,
      repo,
      repo,
      new Map(),
      new Map(),
      "fake-geocoder",
      "fake-router",
      events,
    );

    const place = await service.createPlace(basePlaceInput, auth());
    const address = await service.createAddress({ ...baseAddress, placeId: place.id }, auth());
    const verified = await service.verifyAddress(address.id, auth().userId, 0.99, "manual", auth());

    expect(verified.status).toBe("verified");
    expect(events.events.map((event) => event.type)).toContain("geon.address.verified");
  });
});

describe("GeonDomainService — Locations", () => {
  let repo: InMemoryGeonRepository;
  let service: GeonDomainService;

  beforeEach(() => {
    repo = new InMemoryGeonRepository();
    service = new GeonDomainService(
      repo,
      repo,
      repo,
      repo,
      repo,
      new Map(),
      new Map(),
      "fake-geocoder",
      "fake-router",
    );
  });

  it("requires a consentId for a private location", async () => {
    await expect(
      service.createLocation({ ...baseLocation, privacyLevel: "private" }, auth()),
    ).rejects.toBeInstanceOf(InvalidCoordinatesError);
  });

  it("accepts a private location with a consentId", async () => {
    const location = await service.createLocation(
      { ...baseLocation, privacyLevel: "private", consentId: "consent-1" as UUID },
      auth(),
    );
    expect(location.privacyLevel).toBe("private");
    expect(location.consentId).toBe("consent-1");
  });

  it("sets the first location of a place as primary", async () => {
    const place = await service.createPlace(basePlaceInput, auth());
    const location = await service.createLocation({ ...baseLocation, placeId: place.id }, auth());

    const updatedPlace = await repo.getPlace(place.id);
    expect(updatedPlace?.primaryLocationId).toBe(location.id);
    expect(updatedPlace?.locations).toContain(location.id);
  });

  it("filters nearby locations by radius and privacy level", async () => {
    await service.createLocation(
      { ...baseLocation, coordinates: { longitude: 3.0588, latitude: 36.7538 } },
      auth(),
    );
    await service.createLocation(
      { ...baseLocation, coordinates: { longitude: 2.3488, latitude: 48.8534 } },
      auth(),
    );

    const nearby = await service.searchLocationsNearby(
      { longitude: 3.0588, latitude: 36.7538 },
      5000,
      { privacyLevel: ["public"] },
      auth(),
    );

    expect(nearby).toHaveLength(1);
  });
});

describe("GeonDomainService — Areas", () => {
  let repo: InMemoryGeonRepository;
  let service: GeonDomainService;

  beforeEach(() => {
    repo = new InMemoryGeonRepository();
    service = new GeonDomainService(
      repo,
      repo,
      repo,
      repo,
      repo,
      new Map(),
      new Map(),
      "fake-geocoder",
      "fake-router",
    );
  });

  it("rejects an unclosed polygon", async () => {
    await expect(
      service.createArea(
        {
          name: "Zone ouverte",
          type: "polygon",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [3.0, 36.7],
                [3.1, 36.7],
                [3.1, 36.8],
                [3.0, 36.8],
              ],
            ],
          },
          externalReferences: [],
        },
        auth(),
      ),
    ).rejects.toBeInstanceOf(InvalidGeometryError);
  });

  it("creates a circular area and tests point containment", async () => {
    const area = await service.createArea(
      {
        name: "Zone centre-ville",
        type: "circle",
        geometry: {
          type: "Circle",
          center: { longitude: 3.0588, latitude: 36.7538 },
          radius: 1000,
        },
        externalReferences: [],
      },
      auth(),
    );

    expect(repo.areas.has(area.id)).toBe(true);

    const inside = await service.containsPoint(
      area.id,
      { longitude: 3.0588, latitude: 36.7538 },
      auth(),
    );
    const outside = await service.containsPoint(
      area.id,
      { longitude: 2.3488, latitude: 48.8534 },
      auth(),
    );

    expect(inside).toBe(true);
    expect(outside).toBe(false);
  });
});

describe("GeonDomainService — Geocoding & Routing", () => {
  let repo: InMemoryGeonRepository;

  beforeEach(() => {
    repo = new InMemoryGeonRepository();
  });

  function makeService(routing: RoutingProviderPort): GeonDomainService {
    return new GeonDomainService(
      repo,
      repo,
      repo,
      repo,
      repo,
      new Map([["fake-geocoder", new FakeGeocodingProvider()]]),
      new Map([["fake-router", routing]]),
      "fake-geocoder",
      "fake-router",
    );
  }

  it("forward geocodes through the default provider", async () => {
    const service = makeService(new FakeRoutingProvider());
    const result = await service.forwardGeocode({ locality: "Alger", country: "Algérie" });

    expect(result.providerId).toBe("fake-geocoder");
    expect(result.data[0]?.coordinates).toEqual({ longitude: 3.0588, latitude: 36.7538 });
  });

  it("computes a geodesic distance without a routing provider", async () => {
    const service = makeService(new FakeRoutingProvider());
    const result = await service.calculateDistance({
      from: { longitude: 3.0588, latitude: 36.7538 },
      to: { longitude: 2.3488, latitude: 48.8534 },
      mode: "geodesic",
    });

    expect(result.mode).toBe("geodesic");
    expect(result.geodesic).toBeGreaterThan(1_000_000);
  });

  it("falls back to a geodesic distance when the routing provider fails", async () => {
    const service = makeService(new FakeRoutingProvider(true));
    const result = await service.calculateDistance({
      from: { longitude: 3.0588, latitude: 36.7538 },
      to: { longitude: 3.1, latitude: 36.8 },
    });

    expect(result.mode).toBe("geodesic");
    expect(result.geodesic).toBeGreaterThan(0);
  });

  it("returns a route from the routing provider", async () => {
    const service = makeService(new FakeRoutingProvider());
    const route = await service.getRoute({
      waypoints: [
        { longitude: 3.0588, latitude: 36.7538 },
        { longitude: 3.1, latitude: 36.8 },
      ],
    });

    expect(route.providerId).toBe("fake-router");
    expect(route.routes).toHaveLength(1);
  });
});

// ============================================================
// G1 — confidentialité des lectures (listes/recherches/adresses/positions)
// ============================================================

describe("GeonDomainService — G1 confidentialité des lectures", () => {
  let repo: InMemoryGeonRepository;
  let service: GeonDomainService;

  const owner = () => auth();
  const other = () => auth({ userId: "user-2" as UUID });

  beforeEach(() => {
    repo = new InMemoryGeonRepository();
    service = new GeonDomainService(repo, repo, repo, repo, repo, new Map(), new Map(), "fake-geocoder", "fake-router");
  });

  async function seedPlaces() {
    const publicPlace = await service.createPlace(
      { name: "Cabinet Public", type: "clinic", visibility: "public" },
      owner(),
    );
    const privatePlace = await service.createPlace(
      { name: "Domicile Privé", type: "house", visibility: "private" },
      owner(),
    );
    const unlistedPlace = await service.createPlace(
      { name: "Lieu Non Listé", type: "office", visibility: "unlisted" },
      owner(),
    );
    return { publicPlace, privatePlace, unlistedPlace };
  }

  it("listPlaces ne retourne pas un lieu private/unlisted d'autrui, même avec geon:place:read:tenant", async () => {
    const { publicPlace, privatePlace, unlistedPlace } = await seedPlaces();

    const result = await service.listPlaces({}, other());
    const ids = result.places.map((place) => place.id);

    expect(ids).toContain(publicPlace.id);
    expect(ids).not.toContain(privatePlace.id);
    expect(ids).not.toContain(unlistedPlace.id);
    expect(result.total).toBe(1);
  });

  it("listPlaces retourne tous les lieux au propriétaire", async () => {
    const { publicPlace, privatePlace, unlistedPlace } = await seedPlaces();

    const result = await service.listPlaces({}, owner());
    const ids = result.places.map((place) => place.id);

    expect(ids).toEqual(expect.arrayContaining([publicPlace.id, privatePlace.id, unlistedPlace.id]));
  });

  it("searchNearby ne retourne pas un lieu private d'autrui", async () => {
    const { publicPlace, privatePlace } = await seedPlaces();
    const center = { longitude: 3.0588, latitude: 36.7538 };

    const forOther = await service.searchNearby(center, 5000, {}, other());
    expect(forOther.map((place) => place.id)).toContain(publicPlace.id);
    expect(forOther.map((place) => place.id)).not.toContain(privatePlace.id);

    const forOwner = await service.searchNearby(center, 5000, {}, owner());
    expect(forOwner.map((place) => place.id)).toContain(privatePlace.id);
  });

  it("getPlace d'un lieu private d'autrui retourne undefined", async () => {
    const { privatePlace } = await seedPlaces();
    expect(await service.getPlace(privatePlace.id, other())).toBeUndefined();
    expect((await service.getPlace(privatePlace.id, owner()))?.id).toBe(privatePlace.id);
  });

  it("getAddress vérifie la visibilité du lieu parent, pas seulement la permission", async () => {
    const { privatePlace } = await seedPlaces();
    const address = await service.createAddress({ ...baseAddress, placeId: privatePlace.id }, owner());
    const standalone = await service.createAddress({ ...baseAddress }, owner());

    expect(await service.getAddress(address.id, other())).toBeUndefined();
    expect((await service.getAddress(address.id, owner()))?.id).toBe(address.id);
    // Adresse sans lieu parent : seule la permission address:read s'applique.
    expect((await service.getAddress(standalone.id, other()))?.id).toBe(standalone.id);
  });

  it("searchLocationsNearby exclut private/ephemeral d'autrui par défaut, les inclut pour le propriétaire du lieu", async () => {
    const place = await service.createPlace(
      { name: "Cabinet Public", type: "clinic", visibility: "public" },
      owner(),
    );
    const privateLocation = await service.createLocation(
      { ...baseLocation, placeId: place.id, privacyLevel: "private", consentId: "consent-1" as UUID },
      owner(),
    );
    const ephemeralLocation = await service.createLocation(
      { ...baseLocation, placeId: place.id, privacyLevel: "ephemeral" },
      owner(),
    );
    const publicLocation = await service.createLocation({ ...baseLocation }, owner());
    const standalonePrivate = await service.createLocation(
      { ...baseLocation, privacyLevel: "private", consentId: "consent-2" as UUID },
      owner(),
    );
    const center = { longitude: 3.0588, latitude: 36.7538 };

    const forOther = await service.searchLocationsNearby(center, 5000, {}, other());
    const otherIds = forOther.map((location) => location.id);
    expect(otherIds).toContain(publicLocation.id);
    expect(otherIds).not.toContain(privateLocation.id);
    expect(otherIds).not.toContain(ephemeralLocation.id);
    expect(otherIds).not.toContain(standalonePrivate.id);

    // Demander explicitement le niveau private ne confère aucun droit.
    const forOtherPrivate = await service.searchLocationsNearby(
      center,
      5000,
      { privacyLevel: ["private"] },
      other(),
    );
    expect(forOtherPrivate).toHaveLength(0);

    const forOwner = await service.searchLocationsNearby(center, 5000, {}, owner());
    const ownerIds = forOwner.map((location) => location.id);
    expect(ownerIds).toEqual(
      expect.arrayContaining([publicLocation.id, privateLocation.id, ephemeralLocation.id]),
    );

    // limit transmis au repository (fenêtre appliquée avant pruning).
    const limited = await service.searchLocationsNearby(center, 5000, { limit: 1 }, owner());
    expect(limited).toHaveLength(1);
  });
});

// ============================================================
// G2 — liaison entité → lieu/zone
// ============================================================

describe("GeonDomainService — G2 findPlacesByEntity/listPlacesByEntity", () => {
  let repo: InMemoryGeonRepository;
  let service: GeonDomainService;

  const owner = () => auth();
  const other = () => auth({ userId: "user-2" as UUID });

  beforeEach(() => {
    repo = new InMemoryGeonRepository();
    service = new GeonDomainService(repo, repo, repo, repo, repo, new Map(), new Map(), "fake-geocoder", "fake-router");
  });

  it("listPlacesByEntity retourne les lieux liés et filtre la visibilité (gardes getPlace)", async () => {
    const publicPlace = await service.createPlace(
      {
        name: "Cabinet Lié Public",
        type: "clinic",
        visibility: "public",
        externalReferences: [{ entityType: "cabinet", entityId: "cab-1" as UUID, relationship: "serves" }],
      },
      owner(),
    );
    const privatePlace = await service.createPlace(
      {
        name: "Cabinet Lié Privé",
        type: "clinic",
        visibility: "private",
        externalReferences: [{ entityType: "cabinet", entityId: "cab-1" as UUID, relationship: "serves" }],
      },
      owner(),
    );

    const forOwner = await service.listPlacesByEntity("cabinet", "cab-1" as UUID, owner());
    expect(forOwner.map((p) => p.id)).toEqual(
      expect.arrayContaining([publicPlace.id, privatePlace.id]),
    );

    const forOther = await service.listPlacesByEntity("cabinet", "cab-1" as UUID, other());
    expect(forOther.map((p) => p.id)).toEqual([publicPlace.id]);

    expect(await service.listPlacesByEntity("cabinet", "inconnu" as UUID, owner())).toEqual([]);
  });

  it("listAreasByEntity retourne les zones liées (gardes getArea)", async () => {
    const area = await service.createArea(
      {
        name: "Zone Liée",
        type: "circle",
        geometry: { type: "Circle", center: { longitude: 3.0588, latitude: 36.7538 }, radius: 1000 },
        externalReferences: [
          {
            id: "extref-1" as UUID,
            entityType: "cabinet",
            entityId: "cab-1" as UUID,
            relationship: "serves",
            createdAt: new Date().toISOString(),
          },
        ],
      },
      owner(),
    );

    const areas = await service.listAreasByEntity("cabinet", "cab-1" as UUID, owner());
    expect(areas.map((a) => a.id)).toEqual([area.id]);
    expect(await service.listAreasByEntity("cabinet", "inconnu" as UUID, owner())).toEqual([]);
  });
});

// ============================================================
// G3 — branchement eventPort au boot (setEventPort)
// ============================================================

describe("GeonDomainService — G3 setEventPort", () => {
  it("publie via le port branché après construction, silencieusement sans port", async () => {
    const repo = new InMemoryGeonRepository();
    const service = new GeonDomainService(repo, repo, repo, repo, repo, new Map(), new Map(), "fake-geocoder", "fake-router");

    await service.createPlace({ name: "Avant Branchement", type: "cafe", visibility: "public" }, auth());

    const events = new RecordingEventPort();
    service.setEventPort(events);
    await service.createPlace({ name: "Après Branchement", type: "cafe", visibility: "public" }, auth());

    expect(events.events.map((event) => event.type)).toEqual(["geon.place.created"]);
  });
});
