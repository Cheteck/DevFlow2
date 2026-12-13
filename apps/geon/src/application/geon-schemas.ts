/**
 * @ijideals/geon — Application: schémas d'entrée des capabilities (lot 8.1).
 *
 * Schémas zod alignés structurellement sur les DTO du domaine
 * (`domain/types.ts`) : chaque fonction `parse*` retourne le type domaine
 * exact attendu par `GeonDomainService`, sans aucun cast. Les schémas
 * exposent `safeParse`, donc ils satisfont structurellement le contrat
 * `PayloadValidator` du kernel/SDK (`registerCapabilityContract`,
 * `packages/sdk/src/index.ts`) et peuvent être bindés comme
 * `inputValidator` au lot 8.2.
 *
 * Politique clés inconnues : **strip** (défaut zod `z.object`) — les champs
 * non déclarés sont ignorés, jamais rejetés ni transmis au service.
 *
 * Erreurs : tout échec de parsing est converti en `InvalidCoordinatesError`
 * (l'erreur d'entrée invalide déjà utilisée par le service,
 * `geon.service.ts`), message construit à partir des issues zod. Les
 * raffinements sémantiques de géométrie (`validateAreaGeometry`,
 * `domain/models.ts`) propagent leur `InvalidGeometryError` du domaine
 * tel quel — type le plus adapté, non converti.
 *
 * Les IDs du domaine sont préfixés (`place-…`, `area-…`) et `UUID` n'est
 * qu'un alias de `string` (`domain/types.ts:9`) : aucun format UUID RFC
 * n'est exigé, seule une chaîne non vide (après trim) est requise.
 */

import { z } from "zod";
import {
  PLACE_TYPES,
  InvalidCoordinatesError,
  type UUID,
  type Coordinates,
  type StructuredAddress,
  type GeoProvenance,
  type PlaceVisibility,
  type PlaceStatus,
  type AddressType,
  type AreaType,
  type PrivacyLevel,
  type TravelMode,
  type DistanceUnit,
  type GeoAreaGeometry,
  type CreatePlaceInput,
  type CreateAddressInput,
  type UpdatePlaceInput,
  type UpdateAddressInput,
  type CreateLocationInput,
  type CreateAreaInput,
  type UpdateAreaInput,
  type SpatialSearchParams,
  type DistanceCalculationParams,
  type RoutingParams,
  type DistanceMatrixParams,
  type RadiusMeters,
  type CreateTerritorialEntityInput,
  type CreatePostalCodeInput,
  type TerritorialEntity,
} from "../domain/types.js";
import { validateAreaGeometry } from "../domain/models.js";

// ============================================================
// Énumérations miroirs des listes du domaine
// (PLACE_TYPES est la constante domaine exportée, réutilisée telle quelle ;
// les autres listes sont des unions de types sans constante exportée —
// elles sont reflétées ici et bornées par `satisfies`.)
// ============================================================

export const PLACE_VISIBILITIES = ["public", "private", "space", "unlisted"] as const satisfies readonly PlaceVisibility[];
export const PLACE_STATUSES = ["active", "archived", "pending_verification", "rejected"] as const satisfies readonly PlaceStatus[];
export const ADDRESS_TYPES = ["postal", "physical", "billing", "shipping", "registered", "other"] as const satisfies readonly AddressType[];
export const ADDRESS_STATUSES = ["draft", "verified", "disputed", "obsolete"] as const;
export const AREA_TYPES = [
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
] as const satisfies readonly AreaType[];
export const PRIVACY_LEVELS = ["public", "space", "private", "ephemeral"] as const satisfies readonly PrivacyLevel[];
export const TRAVEL_MODES = ["driving", "walking", "cycling", "transit", "driving-traffic"] as const satisfies readonly TravelMode[];
export const DISTANCE_UNITS = ["meters", "kilometers", "miles", "nautical_miles"] as const satisfies readonly DistanceUnit[];
export const GEO_PROVENANCES = [
  "manual",
  "user_input",
  "import",
  "geocoding",
  "reverse_geocoding",
  "survey",
  "official",
  "osm",
  "provider:nominatim",
  "provider:google",
  "provider:mapbox",
  "provider:here",
  "provider:tomtom",
  "provider:custom",
] as const satisfies readonly GeoProvenance[];
export const LOCATION_PURPOSES = ["primary", "entrance", "access", "delivery", "parking", "centroid", "custom"] as const;
export const EXTERNAL_REFERENCE_RELATIONSHIPS = ["owns", "operates", "serves", "hosts", "references", "custom"] as const;

// ============================================================
// Primitives
// ============================================================

/** ID domaine : chaîne non vide après trim (aucun format UUID imposé). */
export const idSchema = z.string().trim().min(1);

/** Longitude/latitude : mêmes plages que `createCoordinates` (types.ts) + finitude. */
export const longitudeSchema = z.number().finite().min(-180).max(180);
export const latitudeSchema = z.number().finite().min(-90).max(90);

/** Coordonnées `[longitude, latitude]` (miroir de `Coordinates`). */
export const coordinatesSchema = z.object({
  longitude: longitudeSchema,
  latitude: latitudeSchema,
  altitude: z.number().finite().optional(),
});

const geoPositionSchema = z.union([
  z.tuple([longitudeSchema, latitudeSchema]),
  z.tuple([longitudeSchema, latitudeSchema, z.number().finite()]),
]);

const ringSchema = z.array(geoPositionSchema);
const polygonCoordinatesSchema = z.array(ringSchema);

/**
 * Géométrie d'aire : union Point / Polygon / MultiPolygon / Circle
 * (`GeoAreaGeometry`). Le champ GeoJSON `crs` n'est pas déclaré : il est
 * strippé (le domaine retient `EPSG:4326` par défaut, `DEFAULT_CRS`).
 * La validité sémantique (anneaux fermés ≥ 4 points, etc.) est raffinée
 * par `validateAreaGeometry` dans les parseurs, pas dans le schéma.
 */
export const geoAreaGeometrySchema = z.union([
  z.object({ type: z.literal("Point"), coordinates: geoPositionSchema }),
  z.object({ type: z.literal("Polygon"), coordinates: polygonCoordinatesSchema }),
  z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(polygonCoordinatesSchema) }),
  z.object({
    type: z.literal("Circle"),
    center: coordinatesSchema,
    radius: z.number().finite().nonnegative(),
  }),
]);

/** Adresse structurée : tous les champs optionnels (miroir `StructuredAddress`). */
export const structuredAddressSchema = z.object({
  recipient: z.string().optional(),
  department: z.string().optional(),
  thoroughfare: z.string().optional(),
  premiseNumber: z.string().optional(),
  subPremise: z.string().optional(),
  thoroughfareName: z.string().optional(),
  thoroughfareType: z.string().optional(),
  dependentLocality: z.string().optional(),
  locality: z.string().optional(),
  territorialEntityId: idSchema.optional(),
  dependentAdministrativeArea: z.string().optional(),
  administrativeArea: z.string().optional(),
  postalCode: z.string().optional(),
  country: z.string().optional(),
  countryCode: z.string().optional(),
  language: z.string().optional(),
  script: z.string().optional(),
  formatted: z.string().optional(),
});

const metadataSchema = z.record(z.unknown());
const confidenceSchema = z.number().finite().min(0).max(1);
const providerIdSchema = z.string().trim().min(1);
const dateTimeStringSchema = z.string().trim().min(1);

/** Référence externe complète (entité persistée, utilisée dans les patches). */
const externalReferenceSchema = z.object({
  id: idSchema,
  placeId: idSchema.optional(),
  areaId: idSchema.optional(),
  territorialEntityId: idSchema.optional(),
  entityType: z.string().trim().min(1),
  entityId: idSchema,
  relationship: z.enum(EXTERNAL_REFERENCE_RELATIONSHIPS),
  customRelationship: z.string().optional(),
  metadata: metadataSchema.optional(),
  createdAt: dateTimeStringSchema,
});

/** Référence externe à la création (`CreateExternalReferenceInput`). */
const createExternalReferenceSchema = z.object({
  placeId: idSchema.optional(),
  areaId: idSchema.optional(),
  territorialEntityId: idSchema.optional(),
  entityType: z.string().trim().min(1),
  entityId: idSchema,
  relationship: z.enum(EXTERNAL_REFERENCE_RELATIONSHIPS),
  customRelationship: z.string().optional(),
  metadata: metadataSchema.optional(),
});

// ============================================================
// DTOs de création
// ============================================================

/** `CreateAddressInput` : `type`, `isPrimary` et `status` sont requis. */
export const createAddressSchema = z.object({
  // StructuredAddress (tous optionnels)
  recipient: z.string().optional(),
  department: z.string().optional(),
  thoroughfare: z.string().optional(),
  premiseNumber: z.string().optional(),
  subPremise: z.string().optional(),
  thoroughfareName: z.string().optional(),
  thoroughfareType: z.string().optional(),
  dependentLocality: z.string().optional(),
  locality: z.string().optional(),
  territorialEntityId: idSchema.optional(),
  dependentAdministrativeArea: z.string().optional(),
  administrativeArea: z.string().optional(),
  postalCode: z.string().optional(),
  country: z.string().optional(),
  countryCode: z.string().optional(),
  language: z.string().optional(),
  script: z.string().optional(),
  formatted: z.string().optional(),
  // Champs propres à Address (hors id/createdAt/updatedAt/verifiedAt)
  placeId: idSchema.optional(),
  type: z.enum(ADDRESS_TYPES),
  isPrimary: z.boolean(),
  coordinates: coordinatesSchema.optional(),
  confidence: confidenceSchema.optional(),
  provenance: z.enum(GEO_PROVENANCES).optional(),
  providerId: z.string().optional(),
  providerPlaceId: z.string().optional(),
  verifiedBy: idSchema.optional(),
  status: z.enum(ADDRESS_STATUSES),
  metadata: metadataSchema.optional(),
});

/** `CreateLocationInput` : `coordinates`, `observedAt`, `source`, `privacyLevel` requis. */
export const createLocationSchema = z.object({
  placeId: idSchema.optional(),
  coordinates: coordinatesSchema,
  accuracy: z.number().finite().nonnegative().optional(),
  label: z.string().optional(),
  purpose: z.enum(LOCATION_PURPOSES).optional(),
  customPurpose: z.string().optional(),
  observedAt: dateTimeStringSchema,
  validUntil: dateTimeStringSchema.optional(),
  source: z.enum(GEO_PROVENANCES),
  providerId: z.string().optional(),
  providerLocationId: z.string().optional(),
  confidence: confidenceSchema.optional(),
  privacyLevel: z.enum(PRIVACY_LEVELS),
  consentId: idSchema.optional(),
  metadata: metadataSchema.optional(),
});

/** `CreatePlaceInput` : `name` et `type` requis. */
export const createPlaceSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().optional(),
  type: z.enum([...PLACE_TYPES]),
  customType: z.string().optional(),
  visibility: z.enum(PLACE_VISIBILITIES).optional(),
  territorialEntityId: idSchema.optional(),
  primaryAddress: createAddressSchema.optional(),
  additionalAddresses: z.array(createAddressSchema).optional(),
  primaryLocation: createLocationSchema.optional(),
  additionalLocations: z.array(createLocationSchema).optional(),
  externalReferences: z.array(createExternalReferenceSchema).optional(),
  metadata: metadataSchema.optional(),
  tags: z.array(z.string()).optional(),
  spaceId: idSchema.optional(),
  ownerId: idSchema.optional(),
});

/** `CreateAreaInput` : `name`, `type`, `geometry` et `externalReferences` requis. */
export const createAreaSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().optional(),
  type: z.enum(AREA_TYPES),
  customType: z.string().optional(),
  geometry: geoAreaGeometrySchema,
  externalReferences: z.array(externalReferenceSchema),
  spaceId: idSchema.optional(),
  ownerId: idSchema.optional(),
  metadata: metadataSchema.optional(),
  tags: z.array(z.string()).optional(),
  validFrom: dateTimeStringSchema.optional(),
  validUntil: dateTimeStringSchema.optional(),
});

// ============================================================
// DTOs de mise à jour (patches partiels) et enveloppes {id, …}
// ============================================================

/** Patch lieu : `Partial<Omit<Place, id|createdAt|updatedAt|archivedAt|slug>>`. */
export const updatePlacePatchSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  type: z.enum([...PLACE_TYPES]).optional(),
  customType: z.string().optional(),
  status: z.enum(PLACE_STATUSES).optional(),
  visibility: z.enum(PLACE_VISIBILITIES).optional(),
  primaryAddressId: idSchema.optional(),
  territorialEntityId: idSchema.optional(),
  addresses: z.array(idSchema).optional(),
  locations: z.array(idSchema).optional(),
  primaryLocationId: idSchema.optional(),
  areas: z.array(idSchema).optional(),
  externalReferences: z.array(externalReferenceSchema).optional(),
  metadata: metadataSchema.optional(),
  tags: z.array(z.string()).optional(),
  spaceId: idSchema.optional(),
  ownerId: idSchema.optional(),
});

/** Patch adresse : `Partial<Omit<Address, id|createdAt|updatedAt|verifiedAt>>`. */
export const updateAddressPatchSchema = createAddressSchema.partial();

/** Patch zone : `Partial<Omit<GeoArea, id|createdAt|updatedAt>>`. */
export const updateAreaPatchSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  type: z.enum(AREA_TYPES).optional(),
  customType: z.string().optional(),
  geometry: geoAreaGeometrySchema.optional(),
  externalReferences: z.array(externalReferenceSchema).optional(),
  spaceId: idSchema.optional(),
  ownerId: idSchema.optional(),
  metadata: metadataSchema.optional(),
  tags: z.array(z.string()).optional(),
  validFrom: dateTimeStringSchema.optional(),
  validUntil: dateTimeStringSchema.optional(),
});

/** Entrée `{id}` des capabilities get/archive. */
export const idInputSchema = z.object({ id: idSchema });

/**
 * Forme filaire plate des capabilities update (`{id, ...patch}`), celle
 * déstructurée aujourd'hui par les handlers (`src/index.ts`).
 */
export const updatePlaceInputSchema = updatePlacePatchSchema.extend({ id: idSchema });
export const updateAddressInputSchema = updateAddressPatchSchema.extend({ id: idSchema });

const updatePlaceNestedSchema = z.object({ id: idSchema, patch: updatePlacePatchSchema });
const updateAddressNestedSchema = z.object({ id: idSchema, patch: updateAddressPatchSchema });
const updateAreaNestedSchema = z.object({ id: idSchema, patch: updateAreaPatchSchema });
const updateAreaFlatSchema = updateAreaPatchSchema.extend({ id: idSchema });

// ============================================================
// Recherche spatiale
// ============================================================

export const spatialSearchParamsSchema = z.object({
  center: coordinatesSchema.optional(),
  radius: z.number().finite().nonnegative().optional(),
  areaId: idSchema.optional(),
  geometry: geoAreaGeometrySchema.optional(),
  placeTypes: z.array(z.enum([...PLACE_TYPES])).optional(),
  tags: z.array(z.string()).optional(),
  spaceId: idSchema.optional(),
  visibility: z.array(z.enum(PLACE_VISIBILITIES)).optional(),
  limit: z.number().int().nonnegative().optional(),
  offset: z.number().int().nonnegative().optional(),
  sortBy: z.enum(["distance", "name", "createdAt", "relevance"]).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});

/** Rayon par défaut de la recherche de proximité (mètres), explicite. */
export const DEFAULT_SEARCH_RADIUS: RadiusMeters = 1000;

export const searchNearbyInputSchema = z.object({
  center: coordinatesSchema,
  radius: z.number().finite().nonnegative().default(DEFAULT_SEARCH_RADIUS),
  // G1 : transmis réellement par la capability `geon.locations.searchNearby`
  // au service/repository (auparavant strippés puis jetés en `{}` dans
  // index.ts). Optionnels : les routes places les ignorent.
  privacyLevel: z.array(z.enum(PRIVACY_LEVELS)).optional(),
  limit: z.number().int().nonnegative().optional(),
});

/** Entrée `{entityType, entityId}` des capabilities G2 `*.listByEntity`. */
export const byEntityInputSchema = z.object({
  entityType: z.string().trim().min(1),
  entityId: idSchema,
});

export const containsAreaInputSchema = z.object({
  id: idSchema,
  center: coordinatesSchema,
});

// ============================================================
// Enveloppes sans-auth alignées sur les routes HTTP
// (`{address|coordinates|params, options?, providerId?}`)
// ============================================================

export interface GeocodeOptions {
  readonly language?: string;
  readonly countryCode?: string;
  readonly limit?: number;
}

const geocodeOptionsSchema = z.object({
  language: z.string().optional(),
  countryCode: z.string().optional(),
  limit: z.number().int().nonnegative().optional(),
});

export interface NormalizeAddressInput {
  readonly address: StructuredAddress;
  readonly providerId?: string;
}

export interface ForwardGeocodeInput {
  readonly address: StructuredAddress;
  readonly options: GeocodeOptions;
  readonly providerId?: string;
}

export interface ReverseGeocodeInput {
  readonly coordinates: Coordinates;
  readonly options: GeocodeOptions;
  readonly providerId?: string;
}

export interface CalculateDistanceInput {
  readonly params: DistanceCalculationParams;
  readonly providerId?: string;
}

export interface GetRouteInput {
  readonly params: RoutingParams;
  readonly providerId?: string;
}

export const normalizeAddressInputSchema = z.object({
  address: structuredAddressSchema,
  providerId: providerIdSchema.optional(),
});

export const forwardGeocodeInputSchema = z.object({
  address: structuredAddressSchema,
  options: geocodeOptionsSchema.optional(),
  providerId: providerIdSchema.optional(),
});

export const reverseGeocodeInputSchema = z.object({
  coordinates: coordinatesSchema,
  options: geocodeOptionsSchema.optional(),
  providerId: providerIdSchema.optional(),
});

export const distanceCalculationParamsSchema = z.object({
  from: coordinatesSchema,
  to: coordinatesSchema,
  mode: z.enum(["geodesic", "road", "both"]).optional(),
  travelMode: z.enum(TRAVEL_MODES).optional(),
  unit: z.enum(DISTANCE_UNITS).optional(),
});

export const calculateDistanceInputSchema = z.object({
  params: distanceCalculationParamsSchema,
  providerId: providerIdSchema.optional(),
});

export const routingParamsSchema = z.object({
  waypoints: z.array(coordinatesSchema),
  travelMode: z.enum(TRAVEL_MODES).optional(),
  optimize: z.boolean().optional(),
  avoid: z.array(z.enum(["tolls", "highways", "ferries", "indoor"])).optional(),
  unit: z.enum(DISTANCE_UNITS).optional(),
  language: z.string().optional(),
  alternatives: z.boolean().optional(),
  instructions: z.boolean().optional(),
});

export const getRouteInputSchema = z.object({
  params: routingParamsSchema,
  providerId: providerIdSchema.optional(),
});

export interface SuggestAddressesOptions {
  readonly language?: string;
  readonly countryCode?: string;
  readonly limit?: number;
  readonly center?: Coordinates;
  readonly radius?: RadiusMeters;
}

export interface SuggestAddressesInput {
  readonly query: string;
  readonly options: SuggestAddressesOptions;
  readonly providerId?: string;
}

const suggestAddressesOptionsSchema = z.object({
  language: z.string().optional(),
  countryCode: z.string().optional(),
  limit: z.number().int().nonnegative().optional(),
  center: coordinatesSchema.optional(),
  radius: z.number().finite().nonnegative().optional(),
});

export const suggestAddressesInputSchema = z.object({
  query: z.string().default(""),
  options: suggestAddressesOptionsSchema.optional(),
  providerId: providerIdSchema.optional(),
});

export interface CalculateMatrixInput {
  readonly params: DistanceMatrixParams;
  readonly providerId?: string;
}

export const distanceMatrixParamsSchema = z.object({
  origins: z.array(coordinatesSchema),
  destinations: z.array(coordinatesSchema),
  travelMode: z.enum(TRAVEL_MODES).optional(),
  unit: z.enum(DISTANCE_UNITS).optional(),
});

export const calculateMatrixInputSchema = z.object({
  params: distanceMatrixParamsSchema,
  providerId: providerIdSchema.optional(),
});

/** Options de `searchLocationsNearby` (service) — utilisées par la route HTTP. */
export interface SearchLocationsNearbyOptions {
  readonly privacyLevel?: PrivacyLevel[];
  readonly limit?: number;
}

export const searchLocationsNearbyOptionsSchema = z.object({
  privacyLevel: z.array(z.enum(PRIVACY_LEVELS)).optional(),
  limit: z.number().int().nonnegative().optional(),
});

// ============================================================
// Types enveloppes retournés par les parseurs update/recherche
// ============================================================

export interface UpdatePlaceInputEnvelope {
  readonly id: UUID;
  readonly patch: UpdatePlaceInput;
}

export interface UpdateAddressInputEnvelope {
  readonly id: UUID;
  readonly patch: UpdateAddressInput;
}

export interface UpdateAreaInputEnvelope {
  readonly id: UUID;
  readonly patch: UpdateAreaInput;
}

export interface SearchNearbyInput {
  readonly center: Coordinates;
  readonly radius: RadiusMeters;
  readonly privacyLevel?: PrivacyLevel[];
  readonly limit?: number;
}

export interface ByEntityInput {
  readonly entityType: string;
  readonly entityId: UUID;
}

export interface ContainsAreaInput {
  readonly id: UUID;
  readonly center: Coordinates;
}

// ============================================================
// Entités territoriales + codes postaux (v1.003 — T2)
// ============================================================

export const TERRITORIAL_ENTITY_STATUSES = ["active", "historical", "merged"] as const satisfies readonly TerritorialEntity["status"][];
export const TERRITORIAL_NAME_TYPES_SCHEMA = ["official", "alternate", "historic", "short", "colloquial"] as const;

export const createTerritorialNameSchema = z.object({
  language: z.string().trim().min(1),
  script: z.string().optional(),
  name: z.string().trim().min(1),
  type: z.enum(TERRITORIAL_NAME_TYPES_SCHEMA).optional(),
  isPreferred: z.boolean().optional(),
});

/** `CreateTerritorialEntityInput` : `kind` et `name` requis (kind validé contre le catalogue par le service). */
export const createTerritorialEntitySchema = z.object({
  parentId: idSchema.optional(),
  countryCode: z.string().trim().optional(),
  kind: z.string().trim().min(1),
  code: z.string().trim().min(1).optional(),
  codeAuthority: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1),
  names: z.array(createTerritorialNameSchema).optional(),
  population: z.number().int().nonnegative().optional(),
  populationYear: z.number().int().optional(),
  timezone: z.string().optional(),
  centroid: coordinatesSchema.optional(),
  bbox: z.object({
    minLon: longitudeSchema,
    minLat: latitudeSchema,
    maxLon: longitudeSchema,
    maxLat: latitudeSchema,
  }).optional(),
  iso3166Alpha3: z.string().optional(),
  iso3166Numeric: z.string().optional(),
  capitalName: z.string().optional(),
  phoneCode: z.string().optional(),
  currencyCode: z.string().optional(),
  tld: z.string().optional(),
  flagEmoji: z.string().optional(),
  continentCode: z.string().optional(),
  languages: z.array(z.string()).optional(),
  provenance: z.enum(GEO_PROVENANCES).optional(),
  providerId: z.string().optional(),
  providerEntityId: z.string().optional(),
  confidence: confidenceSchema.optional(),
  validFrom: dateTimeStringSchema.optional(),
  validUntil: dateTimeStringSchema.optional(),
  metadata: metadataSchema.optional(),
});

/** Filtres de `listTerritorialEntities` / `search` (query = préfixe normalisé). */
export const listTerritorialEntitiesSchema = z.object({
  countryCode: z.string().trim().optional(),
  parentId: idSchema.optional(),
  kind: z.string().trim().min(1).optional(),
  status: z.enum(TERRITORIAL_ENTITY_STATUSES).optional(),
  query: z.string().optional(),
  limit: z.number().int().nonnegative().optional(),
  offset: z.number().int().nonnegative().optional(),
});

/** `CreatePostalCodeInput` : `countryCode` et `code` requis. */
export const createPostalCodeSchema = z.object({
  countryCode: z.string().trim().min(1),
  code: z.string().trim().min(1),
  territorialEntityId: idSchema.optional(),
  label: z.string().optional(),
  coordinates: coordinatesSchema.optional(),
  accuracy: z.number().finite().nonnegative().optional(),
  provenance: z.enum(GEO_PROVENANCES).optional(),
  providerId: z.string().optional(),
  metadata: metadataSchema.optional(),
});

export const postalCodeLookupSchema = z.object({
  countryCode: z.string().trim().min(1),
  code: z.string().trim().min(1),
});

export const reverseEnrichedInputSchema = z.object({
  coordinates: coordinatesSchema,
  language: z.string().optional(),
  postalRadiusMeters: z.number().finite().nonnegative().optional(),
  countryCode: z.string().optional(),
  providerId: providerIdSchema.optional(),
});

export interface ReverseEnrichedInput {
  readonly coordinates: Coordinates;
  readonly language?: string;
  readonly postalRadiusMeters?: number;
  readonly countryCode?: string;
  readonly providerId?: string;
}

export function parseReverseEnrichedInput(input: unknown): ReverseEnrichedInput {
  return parseOrThrow(reverseEnrichedInputSchema, input, "reverseGeocodeEnriched");
}

export interface PostalCodeLookupInput {
  readonly countryCode: string;
  readonly code: string;
}

export function parseCreateTerritorialEntityInput(input: unknown): CreateTerritorialEntityInput {
  return parseOrThrow(createTerritorialEntitySchema, input, "createTerritorialEntity");
}

export function parseListTerritorialEntitiesInput(input: unknown): {
  countryCode?: string;
  parentId?: UUID;
  kind?: string;
  status?: TerritorialEntity["status"];
  query?: string;
  limit?: number;
  offset?: number;
} {
  return parseOrThrow(listTerritorialEntitiesSchema, input, "listTerritorialEntities");
}

export function parseCreatePostalCodeInput(input: unknown): CreatePostalCodeInput {
  return parseOrThrow(createPostalCodeSchema, input, "createPostalCode");
}

export function parsePostalCodeLookupInput(input: unknown): PostalCodeLookupInput {
  return parseOrThrow(postalCodeLookupSchema, input, "getPostalCodes");
}

// ============================================================
// Carte des schémas d'entrée des 21 capabilities (`manifest.ts`)
// Valeurs `PayloadValidator`-compatibles (safeParse structurel).
// ============================================================

export const geonCapabilityInputSchemas = {
  "geon.places.create": createPlaceSchema,
  "geon.places.get": idInputSchema,
  "geon.places.update": updatePlaceInputSchema,
  "geon.places.archive": idInputSchema,
  "geon.places.list": spatialSearchParamsSchema,
  "geon.places.listByEntity": byEntityInputSchema,
  "geon.addresses.create": createAddressSchema,
  "geon.addresses.get": idInputSchema,
  "geon.addresses.update": updateAddressInputSchema,
  "geon.addresses.normalize": normalizeAddressInputSchema,
  "geon.locations.create": createLocationSchema,
  "geon.locations.get": idInputSchema,
  "geon.locations.searchNearby": searchNearbyInputSchema,
  "geon.areas.create": createAreaSchema,
  "geon.areas.get": idInputSchema,
  "geon.areas.contains": containsAreaInputSchema,
  "geon.areas.listByEntity": byEntityInputSchema,
  "geon.territorial.create": createTerritorialEntitySchema,
  "geon.territorial.get": idInputSchema,
  "geon.territorial.list": listTerritorialEntitiesSchema,
  "geon.territorial.search": listTerritorialEntitiesSchema,
  "geon.territorial.ancestors": idInputSchema,
  "geon.territorial.byPoint": coordinatesSchema,
  "geon.territorial.listKinds": z.object({}).passthrough(),
  "geon.postalCodes.create": createPostalCodeSchema,
  "geon.postalCodes.get": postalCodeLookupSchema,
  "geon.geocoding.forward": forwardGeocodeInputSchema,
  "geon.geocoding.reverse": reverseGeocodeInputSchema,
  "geon.geocoding.reverseEnriched": reverseEnrichedInputSchema,
  "geon.distance.calculate": calculateDistanceInputSchema,
  "geon.routing.getRoute": getRouteInputSchema,
} as const;

export type GeonCapabilityId = keyof typeof geonCapabilityInputSchemas;

// ============================================================
// Helpers de parsing
// ============================================================

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toInvalidInput(label: string, error: z.ZodError): InvalidCoordinatesError {
  const issues = error.issues
    .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
    .join("; ");
  return new InvalidCoordinatesError(`Entrée invalide (${label}): ${issues}`);
}

function parseOrThrow<S extends z.ZodTypeAny>(schema: S, input: unknown, label: string): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw toInvalidInput(label, result.error);
  return result.data;
}

function assertValidGeometry(geometry: GeoAreaGeometry): void {
  validateAreaGeometry(geometry);
}

// ============================================================
// Parseurs (annotés vers les types du domaine)
// ============================================================

export function parseCreatePlaceInput(input: unknown): CreatePlaceInput {
  return parseOrThrow(createPlaceSchema, input, "createPlace");
}

export function parseCreateAddressInput(input: unknown): CreateAddressInput {
  return parseOrThrow(createAddressSchema, input, "createAddress");
}

export function parseCreateLocationInput(input: unknown): CreateLocationInput {
  return parseOrThrow(createLocationSchema, input, "createLocation");
}

export function parseCreateAreaInput(input: unknown): CreateAreaInput {
  const data = parseOrThrow(createAreaSchema, input, "createArea");
  assertValidGeometry(data.geometry);
  return data;
}

/**
 * Accepte la forme plate `{id, ...patch}` (convention actuelle des
 * handlers) comme la forme imbriquée `{id, patch}` ; la forme imbriquée
 * est prioritaire si la clé `patch` est présente. Retourne `{id, patch}`.
 */
export function parseUpdatePlaceInput(input: unknown): UpdatePlaceInputEnvelope {
  if (isRecord(input) && "patch" in input) {
    const data = parseOrThrow(updatePlaceNestedSchema, input, "updatePlace");
    return { id: data.id, patch: data.patch };
  }
  const flat = parseOrThrow(updatePlaceInputSchema, input, "updatePlace");
  const { id, ...patch } = flat;
  return { id, patch };
}

export function parseUpdateAddressInput(input: unknown): UpdateAddressInputEnvelope {
  if (isRecord(input) && "patch" in input) {
    const data = parseOrThrow(updateAddressNestedSchema, input, "updateAddress");
    return { id: data.id, patch: data.patch };
  }
  const flat = parseOrThrow(updateAddressInputSchema, input, "updateAddress");
  const { id, ...patch } = flat;
  return { id, patch };
}

/**
 * Même contrat que les deux autres updates. Pas de capability
 * `geon.areas.update` au manifeste : utile au lot routes HTTP (8.3).
 */
export function parseUpdateAreaInput(input: unknown): UpdateAreaInputEnvelope {
  if (isRecord(input) && "patch" in input) {
    const data = parseOrThrow(updateAreaNestedSchema, input, "updateArea");
    if (data.patch.geometry !== undefined) assertValidGeometry(data.patch.geometry);
    return { id: data.id, patch: data.patch };
  }
  const flat = parseOrThrow(updateAreaFlatSchema, input, "updateArea");
  const { id, ...patch } = flat;
  if (patch.geometry !== undefined) assertValidGeometry(patch.geometry);
  return { id, patch };
}

/** Accepte un ID nu (`string`) ou l'enveloppe `{id}` des capabilities. */
export function parseIdInput(input: unknown): UUID {
  if (typeof input === "string") {
    return parseOrThrow(idSchema, input, "id");
  }
  const data = parseOrThrow(idInputSchema, input, "id");
  return data.id;
}

export function parseSpatialSearchParams(input: unknown): SpatialSearchParams {
  const data = parseOrThrow(spatialSearchParamsSchema, input, "spatialSearch");
  if (data.geometry !== undefined) assertValidGeometry(data.geometry);
  return data;
}

/** `{center, radius}` — `radius` défaut = `DEFAULT_SEARCH_RADIUS` (1000 m). */
export function parseSearchNearbyInput(input: unknown): SearchNearbyInput {
  const data = parseOrThrow(searchNearbyInputSchema, input, "searchNearby");
  return {
    center: data.center,
    radius: data.radius,
    ...(data.privacyLevel !== undefined ? { privacyLevel: [...data.privacyLevel] } : {}),
    ...(data.limit !== undefined ? { limit: data.limit } : {}),
  };
}

/** `{entityType, entityId}` pour les capabilities G2 `*.listByEntity`. */
export function parseByEntityInput(input: unknown): ByEntityInput {
  const data = parseOrThrow(byEntityInputSchema, input, "byEntity");
  return { entityType: data.entityType, entityId: data.entityId };
}

/** `{id, center}` pour la capability `geon.areas.contains`. */
export function parseContainsAreaInput(input: unknown): ContainsAreaInput {
  const data = parseOrThrow(containsAreaInputSchema, input, "containsArea");
  return { id: data.id, center: data.center };
}

export function parseNormalizeAddressInput(input: unknown): NormalizeAddressInput {
  const data = parseOrThrow(normalizeAddressInputSchema, input, "normalizeAddress");
  return {
    address: data.address,
    ...(data.providerId !== undefined ? { providerId: data.providerId } : {}),
  };
}

export function parseForwardGeocodeInput(input: unknown): ForwardGeocodeInput {
  const data = parseOrThrow(forwardGeocodeInputSchema, input, "forwardGeocode");
  return {
    address: data.address,
    options: data.options ?? {},
    ...(data.providerId !== undefined ? { providerId: data.providerId } : {}),
  };
}

export function parseReverseGeocodeInput(input: unknown): ReverseGeocodeInput {
  const data = parseOrThrow(reverseGeocodeInputSchema, input, "reverseGeocode");
  return {
    coordinates: data.coordinates,
    options: data.options ?? {},
    ...(data.providerId !== undefined ? { providerId: data.providerId } : {}),
  };
}

export function parseCalculateDistanceInput(input: unknown): CalculateDistanceInput {
  const data = parseOrThrow(calculateDistanceInputSchema, input, "calculateDistance");
  return {
    params: data.params,
    ...(data.providerId !== undefined ? { providerId: data.providerId } : {}),
  };
}

export function parseGetRouteInput(input: unknown): GetRouteInput {
  const data = parseOrThrow(getRouteInputSchema, input, "getRoute");
  return {
    params: data.params,
    ...(data.providerId !== undefined ? { providerId: data.providerId } : {}),
  };
}

/** Coordonnées seules (routes HTTP `contains`/`containing` : centre en query). */
export function parseCoordinates(input: unknown): Coordinates {
  return parseOrThrow(coordinatesSchema, input, "coordinates");
}

export function parseSuggestAddressesInput(input: unknown): SuggestAddressesInput {
  const data = parseOrThrow(suggestAddressesInputSchema, input, "suggestAddresses");
  return {
    query: data.query,
    options: data.options ?? {},
    ...(data.providerId !== undefined ? { providerId: data.providerId } : {}),
  };
}

export function parseCalculateMatrixInput(input: unknown): CalculateMatrixInput {
  const data = parseOrThrow(calculateMatrixInputSchema, input, "calculateMatrix");
  return {
    params: data.params,
    ...(data.providerId !== undefined ? { providerId: data.providerId } : {}),
  };
}

export function parseSearchLocationsNearbyOptions(input: unknown): SearchLocationsNearbyOptions {
  const data = parseOrThrow(searchLocationsNearbyOptionsSchema, input, "searchLocationsNearbyOptions");
  return {
    ...(data.privacyLevel !== undefined ? { privacyLevel: [...data.privacyLevel] } : {}),
    ...(data.limit !== undefined ? { limit: data.limit } : {}),
  };
}
