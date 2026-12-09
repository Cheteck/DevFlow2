/**
 * @ijideals/geon — Service Provider (wiring only).
 *
 * Enregistrement des dépendances du BAC Geon. Les routes HTTP ont été
 * extraites vers presentation/http/geon-routes.ts (Phase 2 hexagonale) ;
 * elles sont enregistrées par la composition racine (src/index.ts),
 * car la couche infrastructure ne peut pas dépendre de la présentation.
 */

import type { Container, Router, ServiceProvider } from "@mosaix/sdk";
import type { DatabasePort } from "@mosaix/ports-database";
import { CommandBus, type Command } from "@mosaix/commands";
import type {
  GeocodingProviderPort,
  RoutingProviderPort,
  PlaceRepositoryPort,
  AddressRepositoryPort,
  LocationRepositoryPort,
  AreaRepositoryPort,
  ExternalReferenceRepositoryPort,
  DomainEventPort,
} from "../application/ports/geon-ports.js";
import type { GeonAdapters } from "./geon-adapters.js";
import { GeonDomainService, type AuthorizationContext } from "../application/geon.service.js";
import { PostgresGeonRepository } from "./postgres-repository.js";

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

interface CommandPayload {
  input: unknown;
  auth: AuthorizationContext;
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

  boot(_container: Container, _router?: Router): void {
    // Wiring only: HTTP routes are registered by the composition root
    // (src/index.ts) via presentation/http/geon-routes.ts, because the
    // infrastructure layer must not depend on presentation. The
    // ServiceProvider boot hook is kept for interface compatibility.
  }

  async shutdown(): Promise<void> {
    // Nettoyage des connexions / workers si nécessaire
  }
}
