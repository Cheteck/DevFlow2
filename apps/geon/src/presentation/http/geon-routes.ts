/**
 * @ijideals/geon — Presentation HTTP routes.
 *
 * Extracted verbatim from infrastructure/geon-service-provider.ts
 * (hexagonal Phase 2): route registration/handlers live in the
 * presentation layer and only call the application service.
 * The composition root (src/index.ts, app-public) registers them.
 *
 * Lot 8.4 : l'authentification lit `req.principal` (posé par le
 * dispatcher/gateway — `AuthenticatedPrincipal` de @mosaix/http), jamais un
 * champ ad-hoc ; entrées body/query parsées par les schémas 8.1 avant tout
 * appel au service (400 sur entrée invalide, plus aucun cast).
 */

import type { Router, HttpRequest } from "@mosaix/sdk";
import type { GeonDomainService, AuthorizationContext } from "../../application/geon.service.js";
import {
  parseCreatePlaceInput,
  parseCreateAddressInput,
  parseCreateLocationInput,
  parseCreateAreaInput,
  parseUpdatePlaceInput,
  parseUpdateAddressInput,
  parseUpdateAreaInput,
  parseSpatialSearchParams,
  parseSearchNearbyInput,
  parseCoordinates,
  parseNormalizeAddressInput,
  parseForwardGeocodeInput,
  parseReverseGeocodeInput,
  parseSuggestAddressesInput,
  parseCalculateDistanceInput,
  parseGetRouteInput,
  parseCalculateMatrixInput,
  parseSearchLocationsNearbyOptions,
  parseByEntityInput,
  parseCreateTerritorialEntityInput,
  parseListTerritorialEntitiesInput,
  parseCreatePostalCodeInput,
  parsePostalCodeLookupInput,
  parseReverseEnrichedInput,
} from "../../application/geon-schemas.js";

const unauthorized = () => ({ statusCode: 401, body: { error: "auth_required" } });
const badRequest = (err: unknown) => ({
  statusCode: 400,
  body: { error: err instanceof Error ? err.message : String(err) },
});

/**
 * Principal HTTP (`req.principal`, posé par le dispatcher) → contexte
 * d'autorisation du domaine. Fail-closed : `sub` ou `tenantId` absent/vide
 * → `undefined` (les routes répondent 401) — aucun tenant de repli.
 * `spaceId` n'est pas porté par le principal HTTP : les contrôles du
 * service se rabattent alors sur les permissions tenant-wide.
 */
function authOf(req: HttpRequest): AuthorizationContext | undefined {
  const userId = req.principal?.sub?.trim() ?? "";
  if (!userId) return undefined;
  const tenantId = req.principal?.tenantId?.trim() ?? "";
  if (!tenantId) return undefined;
  return {
    userId,
    roles: [...(req.principal?.roles ?? [])],
    permissions: [...(req.principal?.permissions ?? [])],
    tenantId,
  };
}

/** Paramètre de route requis (chaîne non vide) — sinon erreur → 400. */
function requireParam(req: HttpRequest, name: string): string {
  const value = req.params?.[name]?.trim() ?? "";
  if (!value) throw new Error(`missing param: ${name}`);
  return value;
}

function requiredNumber(value: string | undefined, name: string): number {
  if (value === undefined || value.trim() === "") throw new Error(`missing query param: ${name}`);
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`invalid query param: ${name}`);
  return parsed;
}

function optionalNumber(value: string | undefined, name: string): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`invalid query param: ${name}`);
  return parsed;
}

function optionalInt(value: string | undefined, name: string): number | undefined {
  const parsed = optionalNumber(value, name);
  if (parsed === undefined) return undefined;
  if (!Number.isInteger(parsed)) throw new Error(`invalid query param: ${name}`);
  return parsed;
}

/** Liste séparée par virgules (`tags=a,b`) ; absente/vide → `undefined`. */
function listParam(value: string | undefined): string[] | undefined {
  if (!value) return undefined;
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 ? parts : undefined;
}

/** Centre requis depuis `lon`/`lat` (plages validées par les schémas 8.1). */
function centerFromQuery(query: Record<string, string> | undefined): { longitude: number; latitude: number } {
  return {
    longitude: requiredNumber(query?.lon, "lon"),
    latitude: requiredNumber(query?.lat, "lat"),
  };
}

/**
 * Query → objet brut passé au schéma `SpatialSearchParams` (validation des
 * enums/nombres par le schéma). `includeCenter` reproduit le comportement
 * de `/places` (centre optionnel) ; les routes nearby l'excluent (centre
 * déjà extrait et validé séparément).
 */
function spatialParamsRaw(
  query: Record<string, string> | undefined,
  includeCenter: boolean,
): Record<string, unknown> {
  const raw: Record<string, unknown> = {};
  if (includeCenter && (query?.lon !== undefined || query?.lat !== undefined)) {
    raw.center = centerFromQuery(query);
  }
  const radius = optionalNumber(query?.radius, "radius");
  if (radius !== undefined) raw.radius = radius;
  if (query?.areaId) raw.areaId = query.areaId;
  const placeTypes = listParam(query?.placeTypes);
  if (placeTypes) raw.placeTypes = placeTypes;
  const tags = listParam(query?.tags);
  if (tags) raw.tags = tags;
  if (query?.spaceId) raw.spaceId = query.spaceId;
  const visibility = listParam(query?.visibility);
  if (visibility) raw.visibility = visibility;
  const limit = optionalInt(query?.limit, "limit");
  if (limit !== undefined) raw.limit = limit;
  const offset = optionalInt(query?.offset, "offset");
  if (offset !== undefined) raw.offset = offset;
  if (query?.sortBy) raw.sortBy = query.sortBy;
  if (query?.sortOrder) raw.sortOrder = query.sortOrder;
  return raw;
}

export function registerGeonRoutes(router: Router, svc: GeonDomainService): void {
    // ============================================================
    // PLACES
    // ============================================================
    router.get("/places/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const place = await svc.getPlace(requireParam(req, "id"), auth);
        if (!place) return { statusCode: 404, body: { error: "place_not_found" } };
        return { statusCode: 200, body: place };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/places", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const result = await svc.listPlaces(parseSpatialSearchParams(spatialParamsRaw(req.query, true)), auth);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/places", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const place = await svc.createPlace(parseCreatePlaceInput(req.body), auth);
        return { statusCode: 201, body: place };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.patch("/places/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseUpdatePlaceInput({ id: requireParam(req, "id"), patch: req.body });
        const place = await svc.updatePlace(envelope.id, envelope.patch, auth);
        return { statusCode: 200, body: place };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.delete("/places/:id/archive", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const place = await svc.archivePlace(requireParam(req, "id"), auth);
        return { statusCode: 200, body: place };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/places/search/nearby", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const nearby = parseSearchNearbyInput({
          center: centerFromQuery(req.query),
          radius: optionalNumber(req.query?.radius, "radius"),
        });
        const params = parseSpatialSearchParams(spatialParamsRaw(req.query, false));
        const results = await svc.searchNearby(nearby.center, nearby.radius, params, auth);
        return { statusCode: 200, body: results };
      } catch (err) {
        return badRequest(err);
      }
    });

    // G2 — lien entité → lieux (patron by-slug ci-dessous) : résolution
    // par références externes, gardes de visibilité de getPlace dans le
    // service. Les lieux illisibles sont absents du résultat.
    router.get("/places/by-entity/:entityType/:entityId", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseByEntityInput({
          entityType: requireParam(req, "entityType"),
          entityId: requireParam(req, "entityId"),
        });
        const places = await svc.listPlacesByEntity(envelope.entityType, envelope.entityId, auth);
        return { statusCode: 200, body: places };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/places/by-slug/:slug", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const place = await svc.getPlaceBySlug(
          requireParam(req, "slug"),
          req.query?.spaceId?.trim() || undefined,
          auth,
        );
        if (!place) return { statusCode: 404, body: { error: "place_not_found" } };
        return { statusCode: 200, body: place };
      } catch (err) {
        return badRequest(err);
      }
    });

    // ============================================================
    // ADDRESSES
    // ============================================================
    router.post("/addresses", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const address = await svc.createAddress(parseCreateAddressInput(req.body), auth);
        return { statusCode: 201, body: address };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/addresses/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const address = await svc.getAddress(requireParam(req, "id"), auth);
        if (!address) return { statusCode: 404, body: { error: "address_not_found" } };
        return { statusCode: 200, body: address };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.patch("/addresses/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseUpdateAddressInput({ id: requireParam(req, "id"), patch: req.body });
        const address = await svc.updateAddress(envelope.id, envelope.patch, auth);
        return { statusCode: 200, body: address };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/addresses/:id/verify", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const body = (req.body ?? {}) as { confidence?: unknown; providerId?: unknown };
        if (body.confidence !== undefined && (typeof body.confidence !== "number" || !Number.isFinite(body.confidence))) {
          throw new Error("invalid confidence");
        }
        if (body.providerId !== undefined && typeof body.providerId !== "string") {
          throw new Error("invalid providerId");
        }
        const address = await svc.verifyAddress(
          requireParam(req, "id"),
          auth.userId,
          body.confidence ?? 1,
          body.providerId ?? "manual",
          auth,
        );
        return { statusCode: 200, body: address };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/addresses/normalize", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseNormalizeAddressInput(req.body);
        const result = await svc.normalizeAddress(envelope.address, envelope.providerId);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    // ============================================================
    // LOCATIONS
    // ============================================================
    router.post("/locations", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const location = await svc.createLocation(parseCreateLocationInput(req.body), auth);
        return { statusCode: 201, body: location };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/locations/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const location = await svc.getLocation(requireParam(req, "id"), auth);
        if (!location) return { statusCode: 404, body: { error: "location_not_found" } };
        return { statusCode: 200, body: location };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/locations/search/nearby", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const nearby = parseSearchNearbyInput({
          center: centerFromQuery(req.query),
          radius: optionalNumber(req.query?.radius, "radius"),
        });
        const options = parseSearchLocationsNearbyOptions({
          privacyLevel: listParam(req.query?.privacyLevel),
          limit: optionalInt(req.query?.limit, "limit"),
        });
        const locations = await svc.searchLocationsNearby(nearby.center, nearby.radius, options, auth);
        return { statusCode: 200, body: locations };
      } catch (err) {
        return badRequest(err);
      }
    });

    // ============================================================
    // AREAS
    // ============================================================
    router.post("/areas", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const area = await svc.createArea(parseCreateAreaInput(req.body), auth);
        return { statusCode: 201, body: area };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/areas/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const area = await svc.getArea(requireParam(req, "id"), auth);
        if (!area) return { statusCode: 404, body: { error: "area_not_found" } };
        return { statusCode: 200, body: area };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.patch("/areas/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseUpdateAreaInput({ id: requireParam(req, "id"), patch: req.body });
        const area = await svc.updateArea(envelope.id, envelope.patch, auth);
        return { statusCode: 200, body: area };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.delete("/areas/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const deleted = await svc.deleteArea(requireParam(req, "id"), auth);
        return { statusCode: 200, body: { deleted } };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/areas/:id/contains", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const point = parseCoordinates(centerFromQuery(req.query));
        const contains = await svc.containsPoint(requireParam(req, "id"), point, auth);
        return { statusCode: 200, body: { contains } };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/areas/containing", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const point = parseCoordinates(centerFromQuery(req.query));
        const areas = await svc.findContainingAreas(point, {}, auth);
        return { statusCode: 200, body: areas };
      } catch (err) {
        return badRequest(err);
      }
    });

    // G2 — lien entité → zones : gardes de getArea dans le service.
    router.get("/areas/by-entity/:entityType/:entityId", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseByEntityInput({
          entityType: requireParam(req, "entityType"),
          entityId: requireParam(req, "entityId"),
        });
        const areas = await svc.listAreasByEntity(envelope.entityType, envelope.entityId, auth);
        return { statusCode: 200, body: areas };
      } catch (err) {
        return badRequest(err);
      }
    });

    // ============================================================
    // TERRITORIAL ENTITIES (référentiel v1.003)
    // ============================================================
    const territorialFiltersRaw = (req: HttpRequest): Record<string, unknown> => {
      const raw: Record<string, unknown> = {};
      if (req.query?.countryCode) raw.countryCode = req.query.countryCode;
      if (req.query?.parentId) raw.parentId = req.query.parentId;
      if (req.query?.kind) raw.kind = req.query.kind;
      if (req.query?.status) raw.status = req.query.status;
      if (req.query?.q) raw.query = req.query.q;
      const limit = optionalInt(req.query?.limit, "limit");
      if (limit !== undefined) raw.limit = limit;
      const offset = optionalInt(req.query?.offset, "offset");
      if (offset !== undefined) raw.offset = offset;
      return raw;
    };

    router.get("/territorial-entities/search", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const result = await svc.listTerritorialEntities(
          parseListTerritorialEntitiesInput(territorialFiltersRaw(req)),
          auth,
        );
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/territorial-entities/by-point", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const point = parseCoordinates(centerFromQuery(req.query));
        const entities = await svc.findTerritorialEntitiesByPoint(point, auth);
        return { statusCode: 200, body: entities };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/territorial-kinds", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const kinds = await svc.listTerritorialKinds(auth);
        return { statusCode: 200, body: kinds };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/territorial-entities", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const entity = await svc.createTerritorialEntity(parseCreateTerritorialEntityInput(req.body), auth);
        return { statusCode: 201, body: entity };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/territorial-entities", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const result = await svc.listTerritorialEntities(
          parseListTerritorialEntitiesInput(territorialFiltersRaw(req)),
          auth,
        );
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/territorial-entities/:id/ancestors", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const ancestors = await svc.getTerritorialAncestors(requireParam(req, "id"), auth);
        return { statusCode: 200, body: ancestors };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/territorial-entities/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const entity = await svc.getTerritorialEntity(requireParam(req, "id"), auth);
        if (!entity) return { statusCode: 404, body: { error: "territorial_entity_not_found" } };
        return { statusCode: 200, body: entity };
      } catch (err) {
        return badRequest(err);
      }
    });

    // ============================================================
    // POSTAL CODES
    // ============================================================
    router.post("/postal-codes", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const postalCode = await svc.createPostalCode(parseCreatePostalCodeInput(req.body), auth);
        return { statusCode: 201, body: postalCode };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/postal-codes/:countryCode/:code", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parsePostalCodeLookupInput({
          countryCode: requireParam(req, "countryCode"),
          code: requireParam(req, "code"),
        });
        const postalCodes = await svc.getPostalCodes(envelope.countryCode, envelope.code, auth);
        return { statusCode: 200, body: postalCodes };
      } catch (err) {
        return badRequest(err);
      }
    });

    // ============================================================
    // GEOCODING
    // ============================================================
    router.post("/geocoding/forward", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseForwardGeocodeInput(req.body);
        const result = await svc.forwardGeocode(envelope.address, envelope.options, envelope.providerId);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/geocoding/reverse", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseReverseGeocodeInput(req.body);
        const result = await svc.reverseGeocode(envelope.coordinates, envelope.options, envelope.providerId);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/geocoding/reverse-enriched", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseReverseEnrichedInput(req.body);
        const result = await svc.reverseGeocodeEnriched(envelope.coordinates, {
          ...(envelope.language !== undefined ? { language: envelope.language } : {}),
          ...(envelope.postalRadiusMeters !== undefined ? { postalRadiusMeters: envelope.postalRadiusMeters } : {}),
          ...(envelope.countryCode !== undefined ? { countryCode: envelope.countryCode } : {}),
        }, auth);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/geocoding/suggest", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseSuggestAddressesInput(req.body);
        const suggestions = await svc.suggestAddresses(envelope.query, envelope.options, envelope.providerId);
        return { statusCode: 200, body: suggestions };
      } catch (err) {
        return badRequest(err);
      }
    });

    // ============================================================
    // ROUTING & DISTANCE
    // ============================================================
    router.post("/distance/calculate", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseCalculateDistanceInput(req.body);
        const result = await svc.calculateDistance(envelope.params, envelope.providerId);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/routing/route", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseGetRouteInput(req.body);
        const result = await svc.getRoute(envelope.params, envelope.providerId);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/routing/matrix", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const envelope = parseCalculateMatrixInput(req.body);
        const result = await svc.calculateMatrix(envelope.params, envelope.providerId);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    // ============================================================
    // HEALTH
    // ============================================================
    router.get("/health", async () => {
      return { statusCode: 200, body: { status: "ok", app: "@ijideals/geon", version: "1.0.0" } };
    });
}
