/**
 * @ijideals/geon — Service Provider
 * Enregistrement des dépendances, capabilities et routes du BAC Geon.
 */

import type { Container, Router, ServiceProvider, HttpRequest } from "@mosaix/sdk";
import type { DatabasePort } from "@mosaix/ports-database";
import { CommandBus, type Command } from "@mosaix/commands";
import type {
  GeonAdapters,
  GeocodingProviderPort,
  RoutingProviderPort,
  PlaceRepositoryPort,
  AddressRepositoryPort,
  LocationRepositoryPort,
  AreaRepositoryPort,
  ExternalReferenceRepositoryPort,
  DomainEventPort,
} from "../domain/ports.js";
import { GeonDomainService, type AuthorizationContext } from "../domain/geon.service.js";
import { PostgresGeonRepository } from "./postgres-repository.js";
import type { UUID, StructuredAddress, Coordinates } from "../domain/types.js";

export interface GeonServiceProviderOptions {
  databasePort?: DatabasePort;
  geocodingProviders?: GeocodingProviderPort[];
  routingProviders?: RoutingProviderPort[];
  defaultGeocodingProvider?: string;
  defaultRoutingProvider?: string;
  eventPort?: DomainEventPort;
}

interface ResolvedOptions {
  databasePort?: DatabasePort;
  geocodingProviders: GeocodingProviderPort[];
  routingProviders: RoutingProviderPort[];
  defaultGeocodingProvider: string;
  defaultRoutingProvider: string;
  eventPort?: DomainEventPort;
}

/** Contexte d'authentification porté par la requête HTTP. */
interface RequestAuth {
  userId: string;
  permissions?: string[];
  roles?: string[];
  spaceId?: string;
  tenantId?: string;
}

interface CommandPayload {
  input: unknown;
  auth: AuthorizationContext;
}

const unauthorized = () => ({ statusCode: 401, body: { error: "auth_required" } });
const badRequest = (err: unknown) => ({
  statusCode: 400,
  body: { error: err instanceof Error ? err.message : String(err) },
});

function authOf(req: HttpRequest): AuthorizationContext | undefined {
  const raw = (req as unknown as { auth?: RequestAuth }).auth;
  if (!raw) return undefined;
  return {
    userId: raw.userId,
    roles: raw.roles ?? [],
    permissions: raw.permissions ?? [],
    spaceId: raw.spaceId,
    tenantId: raw.tenantId ?? "default",
  };
}

function numeric(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export class GeonServiceProvider implements ServiceProvider {
  private readonly options: ResolvedOptions;

  constructor(options: GeonServiceProviderOptions = {}) {
    this.options = {
      databasePort: options.databasePort,
      geocodingProviders: options.geocodingProviders ?? [],
      routingProviders: options.routingProviders ?? [],
      defaultGeocodingProvider: options.defaultGeocodingProvider ?? "nominatim",
      defaultRoutingProvider: options.defaultRoutingProvider ?? "osrm",
      eventPort: options.eventPort,
    };
  }

  register(container: Container): void {
    // ─── Repositories ───
    const adapters: GeonAdapters = {
      databasePort: this.options.databasePort,
      geocodingProviders: this.options.geocodingProviders,
      routingProviders: this.options.routingProviders,
      defaultGeocodingProvider: this.options.defaultGeocodingProvider,
      defaultRoutingProvider: this.options.defaultRoutingProvider,
      eventPort: this.options.eventPort,
    };

    const repo = PostgresGeonRepository.fromAdapters(adapters);
    if (!repo) {
      throw new Error("GeonServiceProvider requires a DatabasePort");
    }

    container.instance("geonPlaceRepository", repo);
    container.instance("geonAddressRepository", repo);
    container.instance("geonLocationRepository", repo);
    container.instance("geonAreaRepository", repo);
    container.instance("geonExternalReferenceRepository", repo);

    // ─── Providers maps ───
    const geocodingProviders = new Map<string, GeocodingProviderPort>();
    for (const p of this.options.geocodingProviders) {
      geocodingProviders.set(p.providerId, p);
    }

    const routingProviders = new Map<string, RoutingProviderPort>();
    for (const p of this.options.routingProviders) {
      routingProviders.set(p.providerId, p);
    }

    container.instance("geonGeocodingProviders", geocodingProviders);
    container.instance("geonRoutingProviders", routingProviders);

    // ─── Domain service ───
    const geonService = new GeonDomainService(
      repo as PlaceRepositoryPort,
      repo as AddressRepositoryPort,
      repo as LocationRepositoryPort,
      repo as AreaRepositoryPort,
      repo as ExternalReferenceRepositoryPort,
      geocodingProviders,
      routingProviders,
      this.options.defaultGeocodingProvider,
      this.options.defaultRoutingProvider,
      this.options.eventPort,
    );

    container.instance("geonService", geonService);

    // ─── Command bus ───
    if (!container.has(CommandBus)) {
      container.singleton(CommandBus, () => new CommandBus());
    }
    const commandBus = container.resolve<CommandBus>(CommandBus);

    commandBus.register<Command<CommandPayload>, unknown>("CreatePlace", {
      handle: async (command) =>
        geonService.createPlace(command.payload.input as never, command.payload.auth),
    });
    commandBus.register<Command<CommandPayload>, unknown>("CreateAddress", {
      handle: async (command) =>
        geonService.createAddress(command.payload.input as never, command.payload.auth),
    });
    commandBus.register<Command<CommandPayload>, unknown>("CreateArea", {
      handle: async (command) =>
        geonService.createArea(command.payload.input as never, command.payload.auth),
    });
    commandBus.register<Command<CommandPayload>, unknown>("CreateLocation", {
      handle: async (command) =>
        geonService.createLocation(command.payload.input as never, command.payload.auth),
    });
  }

  boot(container: Container, router?: Router): void {
    if (!router) return;

    const svc = container.resolve<GeonDomainService>("geonService");

    // ============================================================
    // PLACES
    // ============================================================
    router.get("/places/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const place = await svc.getPlace(req.params?.id as UUID, auth);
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
        const result = await svc.listPlaces((req.query ?? {}) as never, auth);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/places", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const place = await svc.createPlace(req.body as never, auth);
        return { statusCode: 201, body: place };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.patch("/places/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const place = await svc.updatePlace(req.params?.id as UUID, req.body as never, auth);
        return { statusCode: 200, body: place };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.delete("/places/:id/archive", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const place = await svc.archivePlace(req.params?.id as UUID, auth);
        return { statusCode: 200, body: place };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/places/search/nearby", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const center: Coordinates = {
          longitude: numeric(req.query?.lon, 0),
          latitude: numeric(req.query?.lat, 0),
        };
        const radius = numeric(req.query?.radius, 1000);
        const results = await svc.searchNearby(center, radius, (req.query ?? {}) as never, auth);
        return { statusCode: 200, body: results };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/places/by-slug/:slug", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const place = await svc.getPlaceBySlug(
          req.params?.slug as string,
          req.query?.spaceId as UUID | undefined,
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
        const address = await svc.createAddress(req.body as never, auth);
        return { statusCode: 201, body: address };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/addresses/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const address = await svc.getAddress(req.params?.id as UUID, auth);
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
        const address = await svc.updateAddress(req.params?.id as UUID, req.body as never, auth);
        return { statusCode: 200, body: address };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/addresses/:id/verify", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const { confidence, providerId } = (req.body ?? {}) as { confidence?: number; providerId?: string };
        const address = await svc.verifyAddress(
          req.params?.id as UUID,
          auth.userId,
          confidence ?? 1,
          providerId ?? "manual",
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
        const { address, providerId } = (req.body ?? {}) as { address?: unknown; providerId?: string };
        const result = await svc.normalizeAddress(address as StructuredAddress, providerId);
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
        const location = await svc.createLocation(req.body as never, auth);
        return { statusCode: 201, body: location };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/locations/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const location = await svc.getLocation(req.params?.id as UUID, auth);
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
        const center: Coordinates = {
          longitude: numeric(req.query?.lon, 0),
          latitude: numeric(req.query?.lat, 0),
        };
        const radius = numeric(req.query?.radius, 1000);
        const locations = await svc.searchLocationsNearby(center, radius, (req.query ?? {}) as never, auth);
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
        const area = await svc.createArea(req.body as never, auth);
        return { statusCode: 201, body: area };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/areas/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const area = await svc.getArea(req.params?.id as UUID, auth);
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
        const area = await svc.updateArea(req.params?.id as UUID, req.body as never, auth);
        return { statusCode: 200, body: area };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.delete("/areas/:id", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const deleted = await svc.deleteArea(req.params?.id as UUID, auth);
        return { statusCode: 200, body: { deleted } };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/areas/:id/contains", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const point: Coordinates = {
          longitude: numeric(req.query?.lon, 0),
          latitude: numeric(req.query?.lat, 0),
        };
        const contains = await svc.containsPoint(req.params?.id as UUID, point, auth);
        return { statusCode: 200, body: { contains } };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.get("/areas/containing", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const point: Coordinates = {
          longitude: numeric(req.query?.lon, 0),
          latitude: numeric(req.query?.lat, 0),
        };
        const areas = await svc.findContainingAreas(point, {}, auth);
        return { statusCode: 200, body: areas };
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
        const { address, options, providerId } = (req.body ?? {}) as {
          address?: unknown;
          options?: unknown;
          providerId?: string;
        };
        const result = await svc.forwardGeocode(address as StructuredAddress, options as never, providerId);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/geocoding/reverse", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const { coordinates, options, providerId } = (req.body ?? {}) as {
          coordinates?: unknown;
          options?: unknown;
          providerId?: string;
        };
        const result = await svc.reverseGeocode(coordinates as Coordinates, options as never, providerId);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/geocoding/suggest", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const { query, options, providerId } = (req.body ?? {}) as {
          query?: string;
          options?: unknown;
          providerId?: string;
        };
        const suggestions = await svc.suggestAddresses(query ?? "", options as never, providerId);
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
        const { params, providerId } = (req.body ?? {}) as { params?: unknown; providerId?: string };
        const result = await svc.calculateDistance(params as never, providerId);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/routing/route", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const { params, providerId } = (req.body ?? {}) as { params?: unknown; providerId?: string };
        const result = await svc.getRoute(params as never, providerId);
        return { statusCode: 200, body: result };
      } catch (err) {
        return badRequest(err);
      }
    });

    router.post("/routing/matrix", async (req: HttpRequest) => {
      const auth = authOf(req);
      if (!auth) return unauthorized();
      try {
        const { params, providerId } = (req.body ?? {}) as { params?: unknown; providerId?: string };
        const result = await svc.calculateMatrix(params as never, providerId);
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

  async shutdown(): Promise<void> {
    // Nettoyage des connexions / workers si nécessaire
  }
}
