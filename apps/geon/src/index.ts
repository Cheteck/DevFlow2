/**
 * @ijideals/geon — Canonical Application Entry Point
 * BAC transversal : Geospatial & Location Intelligence.
 * See: .project/architecture/canonical-app-schema.md
 */

import { Container, Router, createBoundedAppBootstrap, MosaixApp, RuntimeKernel, type TenantIdentity } from "@mosaix/sdk";
import type { ApplicationManifest } from "@mosaix/contracts";

import { GeonServiceProvider } from "./infrastructure/geon-service-provider.js";
import type { GeonAdapters } from "./infrastructure/geon-adapters.js";
import type { GeonDomainService } from "./application/geon.service.js";
import { registerGeonRoutes } from "./presentation/http/geon-routes.js";
import { MANIFEST } from "./manifest.js";

// =============================================================
// SECTION 1 — MANIFEST
// =============================================================
export { MANIFEST };

// =============================================================
// SECTION 2 — ADAPTERS
// =============================================================
export type { GeonAdapters };

// =============================================================
// SECTION 3 — SERVICE PROVIDER
// =============================================================
export class GeonAppServiceProvider {
  private readonly innerProvider: GeonServiceProvider;

  constructor(adapters: GeonAdapters = {}) {
    this.innerProvider = new GeonServiceProvider({
      databasePort: adapters.databasePort,
      geocodingProviders: adapters.geocodingProviders,
      routingProviders: adapters.routingProviders,
      defaultGeocodingProvider: adapters.defaultGeocodingProvider,
      defaultRoutingProvider: adapters.defaultRoutingProvider,
      eventPort: adapters.eventPort,
    });
  }

  register(container: Container): void {
    this.innerProvider.register(container);
  }

  async boot(container: Container, router: Router): Promise<MosaixApp> {
    this.innerProvider.boot(container, router);
    registerGeonRoutes(router, container.resolve<GeonDomainService>("geonService"));

    const kernel = container.resolve<RuntimeKernel>("kernel");
    const tenant = container.resolve<TenantIdentity>("tenant");
    const app = MosaixApp.register(
      { manifest: MANIFEST as unknown as ApplicationManifest, tenant },
      kernel
    );

    // Enregistrer les capacités geon
    const capabilities = [
      "geon.places.create",
      "geon.places.get",
      "geon.places.update",
      "geon.places.archive",
      "geon.places.list",
      "geon.addresses.create",
      "geon.addresses.get",
      "geon.addresses.update",
      "geon.addresses.normalize",
      "geon.locations.create",
      "geon.locations.get",
      "geon.locations.searchNearby",
      "geon.areas.create",
      "geon.areas.get",
      "geon.areas.contains",
      "geon.geocoding.forward",
      "geon.geocoding.reverse",
      "geon.distance.calculate",
      "geon.routing.getRoute",
    ] as const;

    for (const capId of capabilities) {
      app.provideCapability(capId, async (input: unknown) => {
        const svc = container.resolve<GeonDomainService>("geonService");
        const auth = container.resolve<TenantIdentity>("tenant") as unknown as {
          userId: string;
          permissions: string[];
          roles: string[];
          spaceId?: string;
        };

        const parts = capId.split(".");
        const domain = parts[1];
        const action = parts[2];

        try {
          switch (domain) {
            case "places":
              switch (action) {
                case "create": return svc.createPlace(input as never, auth as never);
                case "get": return svc.getPlace((input as { id?: string }).id as never, auth as never);
                case "update": {
                  const { id, ...patch } = input as { id?: string; [key: string]: unknown };
                  return svc.updatePlace(id as never, patch as never, auth as never);
                }
                case "archive": return svc.archivePlace((input as { id?: string }).id as never, auth as never);
                case "list": return svc.listPlaces(input as never, auth as never);
              }
              break;
            case "addresses":
              switch (action) {
                case "create": return svc.createAddress(input as never, auth as never);
                case "get": return svc.getAddress((input as { id?: string }).id as never, auth as never);
                case "update": {
                  const { id, ...patch } = input as { id?: string; [key: string]: unknown };
                  return svc.updateAddress(id as never, patch as never, auth as never);
                }
                case "normalize": return svc.normalizeAddress(input as never);
              }
              break;
            case "locations":
              switch (action) {
                case "create": return svc.createLocation(input as never, auth as never);
                case "get": return svc.getLocation((input as { id?: string }).id as never, auth as never);
                case "searchNearby": return svc.searchLocationsNearby(
                  (input as { center?: { longitude: number; latitude: number } }).center as never,
                  (input as { center?: { longitude: number; latitude: number }; radius?: number }).radius as never,
                  {},
                  auth as never,
                );
              }
              break;
            case "areas":
              switch (action) {
                case "create": return svc.createArea(input as never, auth as never);
                case "get": return svc.getArea((input as { id?: string }).id as never, auth as never);
                case "contains": return svc.containsArea(
                  (input as { id?: string; center?: { longitude: number; latitude: number } }).id as never,
                  (input as { center?: { longitude: number; latitude: number } }).center as never,
                  auth as never,
                );
              }
              break;
            case "geocoding":
              switch (action) {
                case "forward": return svc.forwardGeocode(input as never);
                case "reverse": return svc.reverseGeocode(input as never);
              }
              break;
            case "distance":
              return svc.calculateDistance(input as never);
            case "routing":
              return svc.getRoute(input as never);
          }
        } catch (err: unknown) {
          return { error: (err as Error).message };
        }

        return { error: `Capability non implémentée: ${capId}` };
      });
    }

    // Enregistrer les événements de domaine
    app.registerEventSchema({
      type: "geon.place.created",
      version: "1.0.0",
      schema: {
        type: "object",
        properties: {
          placeId: { type: "string" },
          spaceId: { type: "string" },
          externalRefs: { type: "array" },
        },
        required: ["placeId"],
      },
    });
    app.registerEventSchema({
      type: "geon.place.updated",
      version: "1.0.0",
      schema: {
        type: "object",
        properties: {
          placeId: { type: "string" },
          changes: { type: "array" },
          spaceId: { type: "string" },
        },
        required: ["placeId"],
      },
    });
    app.registerEventSchema({
      type: "geon.place.archived",
      version: "1.0.0",
      schema: {
        type: "object",
        properties: {
          placeId: { type: "string" },
          spaceId: { type: "string" },
        },
        required: ["placeId"],
      },
    });
    app.registerEventSchema({
      type: "geon.address.verified",
      version: "1.0.0",
      schema: {
        type: "object",
        properties: {
          addressId: { type: "string" },
          placeId: { type: "string" },
          confidence: { type: "number" },
          provider: { type: "string" },
        },
        required: ["addressId"],
      },
    });
    app.registerEventSchema({
      type: "geon.area.created",
      version: "1.0.0",
      schema: {
        type: "object",
        properties: {
          areaId: { type: "string" },
          spaceId: { type: "string" },
          externalRef: { type: "object" },
        },
        required: ["areaId"],
      },
    });
    app.registerEventSchema({
      type: "geon.area.updated",
      version: "1.0.0",
      schema: {
        type: "object",
        properties: {
          areaId: { type: "string" },
          changes: { type: "array" },
          spaceId: { type: "string" },
        },
        required: ["areaId"],
      },
    });

    return app;
  }
}

// =============================================================
// SECTION 4 — BOOTSTRAP FACTORY
// =============================================================
export async function createGeonApp(
  kernel: RuntimeKernel,
  tenant: TenantIdentity,
  adapters?: GeonAdapters
): Promise<{ container: Container; router: Router; app: MosaixApp }> {
  return createBoundedAppBootstrap({
    manifest: MANIFEST as unknown as ApplicationManifest,
    tenant,
    kernel,
    provider: new GeonAppServiceProvider(adapters),
  });
}

// Legacy Composition Root compatibility
export function createGeonComposition(parentContainer?: Container) {
  const container = parentContainer ? parentContainer.createChild() : new Container();
  const router = new Router();

  const provider = new GeonServiceProvider();
  provider.register(container);
  provider.boot(container, router);
  registerGeonRoutes(router, container.resolve<GeonDomainService>("geonService"));

  return {
    container,
    router,
    geonService: container.resolve("geonService"),
  };
}

// =============================================================
// SECTION 5 — DOMAIN EXPORTS
// =============================================================
export * from "./domain/index.js";
export * from "./application/ports/geon-ports.js";
export * from "./application/geon.service.js";
// Concrete infrastructure adapters (PostgresGeonRepository,
// GeonServiceProvider) are intentionally not re-exported here:
// no shell/server consumer imports them (checked Phase 2).
