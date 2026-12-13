import { describe, it, expect } from "vitest";
import {
  DEFAULT_SEARCH_RADIUS,
  geonCapabilityInputSchemas,
  parseCalculateDistanceInput,
  parseContainsAreaInput,
  parseCreateAddressInput,
  parseCreateAreaInput,
  parseCreateLocationInput,
  parseCreatePlaceInput,
  parseForwardGeocodeInput,
  parseGetRouteInput,
  parseIdInput,
  parseNormalizeAddressInput,
  parseReverseGeocodeInput,
  parseSearchNearbyInput,
  parseByEntityInput,
  parseSpatialSearchParams,
  parseUpdateAddressInput,
  parseUpdateAreaInput,
  parseUpdatePlaceInput,
  type GeonCapabilityId,
} from "./geon-schemas.js";
import { MANIFEST } from "../manifest.js";
import {
  InvalidCoordinatesError,
  InvalidGeometryError,
  type CreateAddressInput,
  type CreateAreaInput,
  type CreateLocationInput,
  type CreatePlaceInput,
  type SpatialSearchParams,
  type UpdateAddressInput,
  type UpdateAreaInput,
  type UpdatePlaceInput,
  type UUID,
} from "../domain/types.js";

const coordinates = { longitude: 3.0588, latitude: 36.7538 };
const observedAt = "2026-12-10T08:00:00.000Z";

const validAddress = {
  type: "postal",
  isPrimary: true,
  status: "draft",
  locality: "Alger",
  country: "Algérie",
  countryCode: "dz",
  coordinates,
};

const validLocation = {
  coordinates,
  observedAt,
  source: "manual",
  privacyLevel: "public",
};

const validPolygon = {
  type: "Polygon",
  coordinates: [
    [
      [3, 36],
      [4, 36],
      [4, 37],
      [3, 37],
      [3, 36],
    ],
  ],
};

const validArea = {
  name: "Zone centre",
  type: "polygon",
  geometry: validPolygon,
  externalReferences: [],
};

// ============================================================
// Créations : valide → DTO conforme au type domaine
// ============================================================

describe("parseCreatePlaceInput", () => {
  it("parse un lieu complet avec adresse, position et référence externe", () => {
    const parsed: CreatePlaceInput = parseCreatePlaceInput({
      name: "Café Central",
      type: "cafe",
      visibility: "public",
      tags: ["centre-ville"],
      primaryAddress: validAddress,
      primaryLocation: validLocation,
      externalReferences: [
        { entityType: "space", entityId: "space-1", relationship: "serves" },
      ],
    });
    expect(parsed).toEqual({
      name: "Café Central",
      type: "cafe",
      visibility: "public",
      tags: ["centre-ville"],
      primaryAddress: validAddress,
      primaryLocation: validLocation,
      externalReferences: [
        { entityType: "space", entityId: "space-1", relationship: "serves" },
      ],
    });
  });

  it("strip les clés inconnues", () => {
    const parsed = parseCreatePlaceInput({ name: "Café", type: "cafe", evil: 1 });
    expect(parsed).toEqual({ name: "Café", type: "cafe" });
    expect(parsed).not.toHaveProperty("evil");
  });

  it("rejette les entrées invalides en InvalidCoordinatesError", () => {
    expect(() => parseCreatePlaceInput({ type: "cafe" })).toThrow(InvalidCoordinatesError);
    expect(() => parseCreatePlaceInput({ name: "Café", type: "unknown-type" })).toThrow(
      InvalidCoordinatesError,
    );
    expect(() =>
      parseCreatePlaceInput({ name: "Café", type: "cafe", visibility: "hidden" }),
    ).toThrow(InvalidCoordinatesError);
    expect(() =>
      parseCreatePlaceInput({
        name: "Café",
        type: "cafe",
        primaryLocation: { ...validLocation, coordinates: { longitude: 3, latitude: 91 } },
      }),
    ).toThrow(InvalidCoordinatesError);
    expect(() => parseCreatePlaceInput("garbage")).toThrow(InvalidCoordinatesError);
    expect(() => parseCreatePlaceInput(null)).toThrow(InvalidCoordinatesError);
  });

  it("inclut le chemin de l'issue dans le message", () => {
    expect(() => parseCreatePlaceInput({ name: "Café", type: "cafe", visibility: "hidden" })).toThrow(
      /visibility/,
    );
  });
});

describe("parseCreateAddressInput", () => {
  it("parse une adresse minimale (champs requis présents)", () => {
    const parsed: CreateAddressInput = parseCreateAddressInput(validAddress);
    expect(parsed).toEqual(validAddress);
  });

  it("exige type, isPrimary et status", () => {
    expect(() =>
      parseCreateAddressInput({ isPrimary: true, status: "draft" }),
    ).toThrow(InvalidCoordinatesError);
    expect(() =>
      parseCreateAddressInput({ type: "postal", status: "draft" }),
    ).toThrow(InvalidCoordinatesError);
    expect(() =>
      parseCreateAddressInput({ type: "postal", isPrimary: true }),
    ).toThrow(InvalidCoordinatesError);
    expect(() =>
      parseCreateAddressInput({ ...validAddress, status: "published" }),
    ).toThrow(InvalidCoordinatesError);
    expect(() =>
      parseCreateAddressInput({ ...validAddress, confidence: 1.5 }),
    ).toThrow(InvalidCoordinatesError);
    expect(() =>
      parseCreateAddressInput({ ...validAddress, provenance: "provider:unknown" }),
    ).toThrow(InvalidCoordinatesError);
  });
});

describe("parseCreateLocationInput", () => {
  it("parse une position minimale", () => {
    const parsed: CreateLocationInput = parseCreateLocationInput(validLocation);
    expect(parsed).toEqual(validLocation);
  });

  it("valide les plages de coordonnées (miroir createCoordinates)", () => {
    expect(() =>
      parseCreateLocationInput({
        ...validLocation,
        coordinates: { longitude: 181, latitude: 36 },
      }),
    ).toThrow(InvalidCoordinatesError);
    expect(() =>
      parseCreateLocationInput({
        ...validLocation,
        coordinates: { longitude: 3, latitude: Number.NaN },
      }),
    ).toThrow(InvalidCoordinatesError);
  });

  it("exige observedAt, source et privacyLevel valides", () => {
    expect(() =>
      parseCreateLocationInput({ coordinates, source: "manual", privacyLevel: "public" }),
    ).toThrow(InvalidCoordinatesError);
    expect(() =>
      parseCreateLocationInput({ ...validLocation, source: "gps" }),
    ).toThrow(InvalidCoordinatesError);
    expect(() =>
      parseCreateLocationInput({ ...validLocation, privacyLevel: "friends" }),
    ).toThrow(InvalidCoordinatesError);
    expect(() =>
      parseCreateLocationInput({ ...validLocation, purpose: "visit" }),
    ).toThrow(InvalidCoordinatesError);
  });
});

describe("parseCreateAreaInput", () => {
  it("parse une zone Polygon fermé avec externalReferences", () => {
    const parsed: CreateAreaInput = parseCreateAreaInput(validArea);
    expect(parsed).toEqual(validArea);
  });

  it("accepte Point, MultiPolygon et Circle", () => {
    expect(
      parseCreateAreaInput({
        ...validArea,
        geometry: { type: "Point", coordinates: [3.0588, 36.7538] },
      }).geometry.type,
    ).toBe("Point");
    expect(
      parseCreateAreaInput({
        ...validArea,
        geometry: {
          type: "MultiPolygon",
          coordinates: [validPolygon.coordinates],
        },
      }).geometry.type,
    ).toBe("MultiPolygon");
    const circle = parseCreateAreaInput({
      ...validArea,
      type: "circle",
      geometry: { type: "Circle", center: coordinates, radius: 500 },
    });
    expect(circle.geometry).toEqual({ type: "Circle", center: coordinates, radius: 500 });
  });

  it("raffine la géométrie via validateAreaGeometry (InvalidGeometryError)", () => {
    expect(() =>
      parseCreateAreaInput({
        ...validArea,
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [3, 36],
              [4, 36],
              [4, 37],
              [3, 37],
            ],
          ],
        },
      }),
    ).toThrow(InvalidGeometryError);
    expect(() =>
      parseCreateAreaInput({
        ...validArea,
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [3, 36],
              [4, 36],
              [3, 36],
            ],
          ],
        },
      }),
    ).toThrow(InvalidGeometryError);
  });

  it("exige externalReferences et rejette les types hors union", () => {
    expect(() =>
      parseCreateAreaInput({ name: "Zone", type: "polygon", geometry: validPolygon }),
    ).toThrow(InvalidCoordinatesError);
    expect(() =>
      parseCreateAreaInput({
        ...validArea,
        geometry: { type: "LineString", coordinates: [[3, 36], [4, 37]] },
      }),
    ).toThrow(InvalidCoordinatesError);
    expect(() => parseCreateAreaInput({ ...validArea, type: "radius" })).toThrow(
      InvalidCoordinatesError,
    );
    expect(() =>
      parseCreateAreaInput({
        ...validArea,
        geometry: { type: "Circle", center: coordinates, radius: -1 },
      }),
    ).toThrow(InvalidCoordinatesError);
  });
});

// ============================================================
// Updates {id, patch} — formes plate et imbriquée
// ============================================================

describe("parseUpdatePlaceInput / parseUpdateAddressInput", () => {
  it("forme plate {id, ...patch} → {id, patch}", () => {
    const result = parseUpdatePlaceInput({
      id: "place-123",
      name: "Nouveau nom",
      status: "archived",
    });
    const patch: UpdatePlaceInput = result.patch;
    expect(result.id).toBe("place-123");
    expect(patch).toEqual({ name: "Nouveau nom", status: "archived" });
  });

  it("forme imbriquée {id, patch} → même résultat", () => {
    const result = parseUpdatePlaceInput({
      id: "place-123",
      patch: { name: "Nouveau nom", status: "archived" },
    });
    expect(result).toEqual({
      id: "place-123",
      patch: { name: "Nouveau nom", status: "archived" },
    });
  });

  it("strip les clés inconnues du patch", () => {
    const result = parseUpdatePlaceInput({ id: "place-123", name: "X", evil: 1 });
    expect(result.patch).toEqual({ name: "X" });
  });

  it("rejette un patch invalide ou un id absent", () => {
    expect(() => parseUpdatePlaceInput({ id: "place-123", type: "nope" })).toThrow(
      InvalidCoordinatesError,
    );
    expect(() => parseUpdatePlaceInput({ name: "X" })).toThrow(InvalidCoordinatesError);
    expect(() => parseUpdatePlaceInput({ id: "place-123", patch: { type: "nope" } })).toThrow(
      InvalidCoordinatesError,
    );
  });

  it("adresse : patch partiel accepté, champs invalides rejetés", () => {
    const result = parseUpdateAddressInput({
      id: "address-1",
      locality: "Oran",
      isPrimary: false,
    });
    const patch: UpdateAddressInput = result.patch;
    expect(patch).toEqual({ locality: "Oran", isPrimary: false });
    expect(() => parseUpdateAddressInput({ id: "address-1", status: "published" })).toThrow(
      InvalidCoordinatesError,
    );
  });

  it("zone : géométrie du patch raffinée", () => {
    const ok = parseUpdateAreaInput({
      id: "area-1",
      geometry: { type: "Circle", center: coordinates, radius: 250 },
    });
    const patch: UpdateAreaInput = ok.patch;
    expect(patch.geometry).toEqual({ type: "Circle", center: coordinates, radius: 250 });
    expect(() =>
      parseUpdateAreaInput({
        id: "area-1",
        patch: {
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [3, 36],
                [4, 36],
                [4, 37],
                [3, 37],
              ],
            ],
          },
        },
      }),
    ).toThrow(InvalidGeometryError);
  });
});

// ============================================================
// IDs, recherche spatiale, proximité, contenance
// ============================================================

describe("parseIdInput", () => {
  it("accepte ID nu préfixé et enveloppe {id}", () => {
    const bare: UUID = parseIdInput("place-abc-123");
    expect(bare).toBe("place-abc-123");
    expect(parseIdInput({ id: "area-xyz" })).toBe("area-xyz");
  });

  it("rejette les IDs vides ou non-chaînes (aucun format UUID exigé)", () => {
    expect(() => parseIdInput("")).toThrow(InvalidCoordinatesError);
    expect(() => parseIdInput("   ")).toThrow(InvalidCoordinatesError);
    expect(() => parseIdInput(42)).toThrow(InvalidCoordinatesError);
    expect(() => parseIdInput({})).toThrow(InvalidCoordinatesError);
    expect(() => parseIdInput({ id: "" })).toThrow(InvalidCoordinatesError);
    expect(() => parseIdInput(null)).toThrow(InvalidCoordinatesError);
  });
});

describe("parseSpatialSearchParams", () => {
  it("accepte {} et un jeu complet valide", () => {
    const empty: SpatialSearchParams = parseSpatialSearchParams({});
    expect(empty).toEqual({});
    const full = parseSpatialSearchParams({
      center: coordinates,
      radius: 2000,
      placeTypes: ["cafe", "hotel"],
      visibility: ["public"],
      limit: 10,
      offset: 20,
      sortBy: "distance",
      sortOrder: "asc",
      geometry: { type: "Point", coordinates: [3.0588, 36.7538] },
    });
    expect(full.placeTypes).toEqual(["cafe", "hotel"]);
    expect(full.limit).toBe(10);
  });

  it("rejette les enums invalides et raffine la géométrie", () => {
    expect(() => parseSpatialSearchParams({ sortBy: "popularity" })).toThrow(
      InvalidCoordinatesError,
    );
    expect(() => parseSpatialSearchParams({ placeTypes: ["nope"] })).toThrow(
      InvalidCoordinatesError,
    );
    expect(() =>
      parseSpatialSearchParams({
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [3, 36],
              [4, 36],
              [4, 37],
              [3, 37],
            ],
          ],
        },
      }),
    ).toThrow(InvalidGeometryError);
  });
});

describe("parseSearchNearbyInput", () => {
  it("radius par défaut explicite = 1000", () => {
    const parsed = parseSearchNearbyInput({ center: coordinates });
    expect(parsed).toEqual({ center: coordinates, radius: DEFAULT_SEARCH_RADIUS });
    expect(DEFAULT_SEARCH_RADIUS).toBe(1000);
  });

  it("radius explicite conservé, négatif rejeté", () => {
    expect(parseSearchNearbyInput({ center: coordinates, radius: 250 }).radius).toBe(250);
    expect(() => parseSearchNearbyInput({ center: coordinates, radius: -5 })).toThrow(
      InvalidCoordinatesError,
    );
    expect(() => parseSearchNearbyInput({ radius: 250 })).toThrow(InvalidCoordinatesError);
  });

  it("G1 : privacyLevel et limit réellement transmis (plus strippés)", () => {
    const parsed = parseSearchNearbyInput({
      center: coordinates,
      radius: 500,
      privacyLevel: ["public", "space"],
      limit: 7,
    });
    expect(parsed.privacyLevel).toEqual(["public", "space"]);
    expect(parsed.limit).toBe(7);
    expect(() => parseSearchNearbyInput({ center: coordinates, privacyLevel: ["friends"] })).toThrow(
      InvalidCoordinatesError,
    );
    expect(() => parseSearchNearbyInput({ center: coordinates, limit: -1 })).toThrow(
      InvalidCoordinatesError,
    );
  });
});

describe("parseByEntityInput (G2)", () => {
  it("parse {entityType, entityId}", () => {
    expect(parseByEntityInput({ entityType: "space", entityId: "space-1" })).toEqual({
      entityType: "space",
      entityId: "space-1",
    });
  });

  it("exige entityType et entityId non vides", () => {
    expect(() => parseByEntityInput({ entityId: "space-1" })).toThrow(InvalidCoordinatesError);
    expect(() => parseByEntityInput({ entityType: "  ", entityId: "space-1" })).toThrow(
      InvalidCoordinatesError,
    );
    expect(() => parseByEntityInput({ entityType: "space", entityId: "" })).toThrow(
      InvalidCoordinatesError,
    );
  });
});

describe("parseContainsAreaInput", () => {
  it("parse {id, center}", () => {
    expect(parseContainsAreaInput({ id: "area-1", center: coordinates })).toEqual({
      id: "area-1",
      center: coordinates,
    });
  });

  it("exige id et center valides", () => {
    expect(() => parseContainsAreaInput({ id: "area-1" })).toThrow(InvalidCoordinatesError);
    expect(() => parseContainsAreaInput({ center: coordinates })).toThrow(
      InvalidCoordinatesError,
    );
  });
});

// ============================================================
// Enveloppes sans-auth (alignées HTTP)
// ============================================================

describe("enveloppes géocodage / distance / routage", () => {
  it("normalize : {address, providerId?}", () => {
    expect(parseNormalizeAddressInput({ address: { locality: "Alger" } })).toEqual({
      address: { locality: "Alger" },
    });
    expect(
      parseNormalizeAddressInput({ address: { locality: "Alger" }, providerId: " nominatim " })
        .providerId,
    ).toBe("nominatim");
    expect(() => parseNormalizeAddressInput({})).toThrow(InvalidCoordinatesError);
  });

  it("forward : options par défaut {} et providerId optionnel", () => {
    expect(parseForwardGeocodeInput({ address: { locality: "Alger" } })).toEqual({
      address: { locality: "Alger" },
      options: {},
    });
    const withOpts = parseForwardGeocodeInput({
      address: { locality: "Alger" },
      options: { limit: 3, countryCode: "dz" },
      providerId: "nominatim",
    });
    expect(withOpts.options).toEqual({ limit: 3, countryCode: "dz" });
    expect(() => parseForwardGeocodeInput({ address: {}, options: { limit: -1 } })).toThrow(
      InvalidCoordinatesError,
    );
  });

  it("reverse : {coordinates, options?, providerId?}", () => {
    expect(parseReverseGeocodeInput({ coordinates }).coordinates).toEqual(coordinates);
    expect(() =>
      parseReverseGeocodeInput({ coordinates: { longitude: 200, latitude: 0 } }),
    ).toThrow(InvalidCoordinatesError);
  });

  it("calculateDistance : {params, providerId?}", () => {
    const parsed = parseCalculateDistanceInput({
      params: { from: coordinates, to: { longitude: 4, latitude: 37 }, mode: "geodesic" },
    });
    expect(parsed.params.mode).toBe("geodesic");
    expect(() =>
      parseCalculateDistanceInput({ params: { from: coordinates, mode: "teleport" } }),
    ).toThrow(InvalidCoordinatesError);
  });

  it("getRoute : {params, providerId?}", () => {
    const parsed = parseGetRouteInput({
      params: {
        waypoints: [coordinates, { longitude: 4, latitude: 37 }],
        travelMode: "driving",
        avoid: ["tolls"],
      },
    });
    expect(parsed.params.waypoints).toHaveLength(2);
    expect(() => parseGetRouteInput({ params: {} })).toThrow(InvalidCoordinatesError);
    expect(() =>
      parseGetRouteInput({ params: { waypoints: [{ longitude: 999, latitude: 0 }] } }),
    ).toThrow(InvalidCoordinatesError);
  });
});

// ============================================================
// Cohérence carte des schémas ↔ manifeste (21 capabilities, G2 inclus)
// ============================================================

describe("geonCapabilityInputSchemas", () => {
  const validInputs: Record<GeonCapabilityId, unknown> = {
    "geon.places.create": { name: "Café", type: "cafe" },
    "geon.places.get": { id: "place-1" },
    "geon.places.update": { id: "place-1", name: "Nouveau" },
    "geon.places.archive": { id: "place-1" },
    "geon.places.list": {},
    "geon.places.listByEntity": { entityType: "space", entityId: "space-1" },
    "geon.addresses.create": { type: "postal", isPrimary: true, status: "draft" },
    "geon.addresses.get": { id: "address-1" },
    "geon.addresses.update": { id: "address-1", locality: "Alger" },
    "geon.addresses.normalize": { address: { locality: "Alger" } },
    "geon.locations.create": validLocation,
    "geon.locations.get": { id: "location-1" },
    "geon.locations.searchNearby": { center: coordinates },
    "geon.areas.create": {
      name: "Zone",
      type: "circle",
      geometry: { type: "Circle", center: coordinates, radius: 500 },
      externalReferences: [],
    },
    "geon.areas.get": { id: "area-1" },
    "geon.areas.contains": { id: "area-1", center: coordinates },
    "geon.areas.listByEntity": { entityType: "space", entityId: "space-1" },
    "geon.territorial.create": { kind: "city", name: "Mila", countryCode: "DZ" },
    "geon.territorial.get": { id: "terr-1" },
    "geon.territorial.list": {},
    "geon.territorial.search": { query: "mil" },
    "geon.territorial.ancestors": { id: "terr-1" },
    "geon.territorial.byPoint": coordinates,
    "geon.territorial.listKinds": {},
    "geon.postalCodes.create": { countryCode: "DZ", code: "43000" },
    "geon.postalCodes.get": { countryCode: "DZ", code: "43000" },
    "geon.geocoding.forward": { address: { locality: "Alger" } },
    "geon.geocoding.reverse": { coordinates },
    "geon.geocoding.reverseEnriched": { coordinates },
    "geon.distance.calculate": {
      params: { from: coordinates, to: { longitude: 4, latitude: 37 } },
    },
    "geon.routing.getRoute": {
      params: { waypoints: [coordinates, { longitude: 4, latitude: 37 }] },
    },
  };

  it("couvre exactement les 31 capabilities du manifeste (30 + reverseEnriched T3)", () => {
    const manifestIds = MANIFEST.capabilities.map((c) => c.id).sort();
    const schemaIds = Object.keys(geonCapabilityInputSchemas).sort();
    expect(schemaIds).toHaveLength(31);
    expect(schemaIds).toEqual(manifestIds);
  });

  it("chaque schéma expose safeParse (PayloadValidator) et accepte son entrée valide minimale", () => {
    for (const [capabilityId, schema] of Object.entries(geonCapabilityInputSchemas)) {
      expect(typeof schema.safeParse, capabilityId).toBe("function");
      expect(
        schema.safeParse(validInputs[capabilityId as GeonCapabilityId]).success,
        capabilityId,
      ).toBe(true);
      expect(schema.safeParse("___garbage___").success, capabilityId).toBe(false);
    }
  });
});
