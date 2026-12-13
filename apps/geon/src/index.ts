/**
 * @ijideals/geon — Canonical Application Entry Point
 * BAC transversal : Geospatial & Location Intelligence.
 * See: .project/architecture/canonical-app-schema.md
 */

import { Container, Router, createBoundedAppBootstrap, MosaixApp, RuntimeKernel, type TenantIdentity } from "@mosaix/sdk";

import { GeonServiceProvider } from "./infrastructure/geon-service-provider.js";
import type { GeonAdapters } from "./infrastructure/geon-adapters.js";
import type { GeonDomainService } from "./application/geon.service.js";
import { registerGeonRoutes } from "./presentation/http/geon-routes.js";
import { MANIFEST } from "./manifest.js";
import {
  toAuthorizationContext,
  withManifestPermissions,
  type GeonCapabilityExecutionContextLike,
} from "./application/authorization-context.js";
import {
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
  parseSpatialSearchParams,
  parseUpdateAddressInput,
  parseUpdatePlaceInput,
  parseByEntityInput,
  parseCreateTerritorialEntityInput,
  parseListTerritorialEntitiesInput,
  parseCreatePostalCodeInput,
  parsePostalCodeLookupInput,
  parseCoordinates,
  parseReverseEnrichedInput,
} from "./application/geon-schemas.js";
import type { AuthorizationContext } from "./domain/authorization.js";

/** Entrée de capability du manifeste, vue structurelle (miroir du registre kernel). */
interface ManifestCapabilityLike {
  readonly id: string;
  readonly permissions?: readonly string[];
  readonly permissionMode?: string;
}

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
  private readonly hasInjectedEventPort: boolean;

  constructor(adapters: GeonAdapters = {}) {
    this.hasInjectedEventPort = adapters.eventPort !== undefined;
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
      { manifest: MANIFEST, tenant },
      kernel
    );

    // G3 — eventPort réel (patron commerce/solidarity) : le service,
    // construit au register() avant que l'app/bus n'existe, reçoit ici
    // le port adossé à `app.publish` (bus du kernel, publication
    // post-écriture puisque le service publie après ses écritures).
    // Un eventPort injecté via les adapters reste prioritaire ; sans
    // injection ni boot (composition directe), le NOOP tracé du provider
    // demeure en place. Aucun bus inventé.
    if (!this.hasInjectedEventPort) {
      container.resolve<GeonDomainService>("geonService").setEventPort({
        publish: async (type, payload, metadata) => {
          await app.publish(type, "1.0.0", payload, {
            ...(metadata?.correlationId ? { correlationId: metadata.correlationId } : {}),
            ...(metadata?.causationId ? { causationId: metadata.causationId } : {}),
            ...(metadata?.spaceId ? { metadata: { spaceId: metadata.spaceId } } : {}),
          });
        },
        subscribe: async () => () => undefined,
      });
    }

    // Enregistrer les capacités geon (liste dérivée du manifeste — plus
    // de liste dupliquée à la main).
    const manifestCapabilities: readonly ManifestCapabilityLike[] = MANIFEST.capabilities;

    for (const capability of manifestCapabilities) {
      app.provideCapability(capability.id, async (input: unknown, context: GeonCapabilityExecutionContextLike) => {
        const svc = container.resolve<GeonDomainService>("geonService");

        // Auth fail-closed + injection Q3-A, résolues seulement pour les
        // capabilities dont le service exige un AuthorizationContext.
        // Preuve kernel : executeCapability vérifie AVANT l'exécuteur que
        // le principal effectif détient chaque permission déclarée (mode
        // `all` par défaut) — l'unique permission du manifeste peut donc
        // être injectée ; en mode `any` une seule est garantie, aucune
        // injection (permissions du principal conservées, mapping 8.1).
        const requireAuth = (): AuthorizationContext =>
          withManifestPermissions(
            toAuthorizationContext(context),
            capability.permissions ?? [],
            capability.permissionMode,
          );

        const parts = capability.id.split(".");
        const domain = parts[1];
        const action = parts[2];

        // Erreurs propagées (throw, Q4) : parsing (InvalidCoordinatesError),
        // PermissionDeniedError du mapping et erreurs métier du service
        // remontent à l'appelant — jamais de retour {error}.
        switch (domain) {
          case "places":
            switch (action) {
              case "create": return svc.createPlace(parseCreatePlaceInput(input), requireAuth());
              case "get": return svc.getPlace(parseIdInput(input), requireAuth());
              case "update": {
                const envelope = parseUpdatePlaceInput(input);
                return svc.updatePlace(envelope.id, envelope.patch, requireAuth());
              }
              case "archive": return svc.archivePlace(parseIdInput(input), requireAuth());
              case "list": return svc.listPlaces(parseSpatialSearchParams(input), requireAuth());
              case "listByEntity": {
                const envelope = parseByEntityInput(input);
                return svc.listPlacesByEntity(envelope.entityType, envelope.entityId, requireAuth());
              }
            }
            break;
          case "addresses":
            switch (action) {
              case "create": return svc.createAddress(parseCreateAddressInput(input), requireAuth());
              case "get": return svc.getAddress(parseIdInput(input), requireAuth());
              case "update": {
                const envelope = parseUpdateAddressInput(input);
                return svc.updateAddress(envelope.id, envelope.patch, requireAuth());
              }
              case "normalize": {
                const envelope = parseNormalizeAddressInput(input);
                return svc.normalizeAddress(envelope.address, envelope.providerId);
              }
            }
            break;
          case "locations":
            switch (action) {
              case "create": return svc.createLocation(parseCreateLocationInput(input), requireAuth());
              case "get": return svc.getLocation(parseIdInput(input), requireAuth());
              case "searchNearby": {
                const envelope = parseSearchNearbyInput(input);
                // G1 : privacyLevel/limit réellement transmis (plus de `{}`).
                return svc.searchLocationsNearby(envelope.center, envelope.radius, {
                  ...(envelope.privacyLevel !== undefined ? { privacyLevel: envelope.privacyLevel } : {}),
                  ...(envelope.limit !== undefined ? { limit: envelope.limit } : {}),
                }, requireAuth());
              }
            }
            break;
          case "areas":
            switch (action) {
              case "create": return svc.createArea(parseCreateAreaInput(input), requireAuth());
              case "get": return svc.getArea(parseIdInput(input), requireAuth());
              case "contains": {
                const envelope = parseContainsAreaInput(input);
                return svc.containsArea(envelope.id, envelope.center, requireAuth());
              }
              case "listByEntity": {
                const envelope = parseByEntityInput(input);
                return svc.listAreasByEntity(envelope.entityType, envelope.entityId, requireAuth());
              }
            }
            break;
          case "territorial":
            switch (action) {
              case "create": return svc.createTerritorialEntity(parseCreateTerritorialEntityInput(input), requireAuth());
              case "get": return svc.getTerritorialEntity(parseIdInput(input), requireAuth());
              case "list": return svc.listTerritorialEntities(parseListTerritorialEntitiesInput(input), requireAuth());
              case "search": return svc.listTerritorialEntities(parseListTerritorialEntitiesInput(input), requireAuth());
              case "ancestors": return svc.getTerritorialAncestors(parseIdInput(input), requireAuth());
              case "byPoint": return svc.findTerritorialEntitiesByPoint(parseCoordinates(input), requireAuth());
              case "listKinds": return svc.listTerritorialKinds(requireAuth());
            }
            break;
          case "postalCodes":
            switch (action) {
              case "create": return svc.createPostalCode(parseCreatePostalCodeInput(input), requireAuth());
              case "get": {
                const envelope = parsePostalCodeLookupInput(input);
                return svc.getPostalCodes(envelope.countryCode, envelope.code, requireAuth());
              }
            }
            break;
          case "geocoding":
            switch (action) {
              case "forward": {
                const envelope = parseForwardGeocodeInput(input);
                return svc.forwardGeocode(envelope.address, envelope.options, envelope.providerId);
              }
              case "reverse": {
                const envelope = parseReverseGeocodeInput(input);
                return svc.reverseGeocode(envelope.coordinates, envelope.options, envelope.providerId);
              }
              case "reverseEnriched": {
                const envelope = parseReverseEnrichedInput(input);
                return svc.reverseGeocodeEnriched(envelope.coordinates, {
                  ...(envelope.language !== undefined ? { language: envelope.language } : {}),
                  ...(envelope.postalRadiusMeters !== undefined ? { postalRadiusMeters: envelope.postalRadiusMeters } : {}),
                  ...(envelope.countryCode !== undefined ? { countryCode: envelope.countryCode } : {}),
                }, requireAuth());
              }
            }
            break;
          case "distance": {
            const envelope = parseCalculateDistanceInput(input);
            return svc.calculateDistance(envelope.params, envelope.providerId);
          }
          case "routing": {
            const envelope = parseGetRouteInput(input);
            return svc.getRoute(envelope.params, envelope.providerId);
          }
        }

        throw new Error(`Capability non implémentée: ${capability.id}`);
      });
    }

    // Enregistrer les événements de domaine
    app.registerEventSchema({
      type: "geon.territorial.created",
      version: "1.0.0",
      schema: {
        type: "object",
        properties: {
          territorialEntityId: { type: "string" },
          kind: { type: "string" },
          countryCode: { type: "string" },
          parentId: { type: "string" },
        },
        required: ["territorialEntityId"],
      },
    });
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
    manifest: MANIFEST,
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
