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
import {
  parseCreateAddressInput,
  parseCreateAreaInput,
  parseCreateLocationInput,
  parseCreatePlaceInput,
} from "../application/geon-schemas.js";
import type {
  CreateAddressInput,
  CreateAreaInput,
  CreateLocationInput,
  CreatePlaceInput,
} from "../domain/types.js";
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

interface CommandPayload<TInput> {
  readonly input: TInput;
  readonly auth: AuthorizationContext;
}

/** Événement abandonné par le NOOP tracé (trace inspectable en test/exploitation). */
export interface DroppedGeonEvent {
  readonly type: string;
  readonly payload: Record<string, unknown>;
}

/**
 * NOOP tracé (G3) : port d'événements de repli quand aucun bus n'est
 * disponible (composition directe sans boot `MosaixApp`, cf. index.ts qui
 * branche le bus réel au boot). Les publications ne partent nulle part,
 * mais elles sont consignées dans `dropped` — exposé via le conteneur
 * sous `geonEventPort` — au lieu d'être silencieusement perdues.
 */
export interface TracedNoopEventPort extends DomainEventPort {
  readonly dropped: DroppedGeonEvent[];
}

export function createTracedNoopEventPort(): TracedNoopEventPort {
  const dropped: DroppedGeonEvent[] = [];
  return {
    dropped,
    async publish<T extends Record<string, unknown>>(eventType: string, payload: T): Promise<void> {
      dropped.push({ type: eventType, payload: { ...payload } });
    },
    async subscribe(): Promise<() => void> {
      return () => undefined;
    },
  };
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
    container.instance("geonTerritorialRepository", repo);
    container.instance("geonPostalCodeRepository", repo);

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
    // G3 : eventPort injecté, sinon NOOP tracé (remplacé au boot par le
    // bus réel via setEventPort quand le boot MosaixApp a lieu — index.ts).
    const eventPort = this.options.eventPort ?? createTracedNoopEventPort();
    container.instance("geonEventPort", eventPort);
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
      eventPort,
      repo,
      repo,
    );

    container.instance("geonService", geonService);

    // ─── Command bus ───
    if (!container.has(CommandBus)) {
      container.singleton(CommandBus, () => new CommandBus());
    }
    const commandBus = container.resolve<CommandBus>(CommandBus);

    commandBus.register<Command<CommandPayload<CreatePlaceInput>>, unknown>("CreatePlace", {
      handle: async (command) =>
        geonService.createPlace(parseCreatePlaceInput(command.payload.input), command.payload.auth),
    });
    commandBus.register<Command<CommandPayload<CreateAddressInput>>, unknown>("CreateAddress", {
      handle: async (command) =>
        geonService.createAddress(parseCreateAddressInput(command.payload.input), command.payload.auth),
    });
    commandBus.register<Command<CommandPayload<CreateAreaInput>>, unknown>("CreateArea", {
      handle: async (command) =>
        geonService.createArea(parseCreateAreaInput(command.payload.input), command.payload.auth),
    });
    commandBus.register<Command<CommandPayload<CreateLocationInput>>, unknown>("CreateLocation", {
      handle: async (command) =>
        geonService.createLocation(parseCreateLocationInput(command.payload.input), command.payload.auth),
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
