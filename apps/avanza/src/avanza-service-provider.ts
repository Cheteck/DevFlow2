import type { Container, Router, ServiceProvider } from "@mosaix/sdk";
import type { DatabasePort } from "@mosaix/ports-database";
import { AvanzaService } from "./application/avanza.service.js";
import type { AvanzaRepository } from "./application/ports/avanza-repository.port.js";
import type { ActorReference } from "./domain/avanza.model.js";
import type { SpaceMembershipReader } from "@mosaix/contracts";
import { AvanzaController } from "./presentation/http/avanza-controller.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import { OrmAvanzaRepository } from "./infrastructure/orm-avanza-repository.js";

/**
 * Composition du BAC Avenza (racine du BAC, patron @ijideals/booking) :
 * persistance PostgreSQL via @mosaix/orm si un DatabasePort est fourni,
 * sinon le repository mémoire explicite (opt-in documenté, réservé aux
 * compositions sans base — tests/dev — jamais choisi par le service).
 * DIP respecté côté domaine : le service ne dépend que du port.
 */
export interface AvanzaAppServiceProviderOptions {
  databasePort?: DatabasePort;
  delegationChecker?: (actor: ActorReference) => Promise<boolean>;
  spaceMembershipReader?: SpaceMembershipReader;
}

export class AvanzaAppServiceProvider implements ServiceProvider {
  private avanzaService: AvanzaService;
  private avanzaRepo: AvanzaRepository;

  constructor(private readonly options: AvanzaAppServiceProviderOptions = {}) {
    this.avanzaRepo = this.options.databasePort
      ? new OrmAvanzaRepository(this.options.databasePort)
      : // eslint-disable-next-line no-restricted-syntax -- opt-in explicite documenté ci-dessus : fallback mémoire uniquement sans DatabasePort (tests/compositions légères), signalé par InMemoryGuard.
        new InMemoryAvanzaRepository();
    this.avanzaService = new AvanzaService(this.avanzaRepo, {
      delegationChecker: this.options.delegationChecker,
      spaceMembershipReader: this.options.spaceMembershipReader,
    });
  }

  register(container: Container): void {
    // Tokens string uniquement : les tokens-classe du Container sont
    // typés strictement dans le SDK courant (Booking échoue au même
    // endroit) — les clés string restent runtime-compatibles.
    container.instance("avanzaRepository", this.avanzaRepo);
    container.instance("avanzaService", this.avanzaService);
    container.instance("avanzaController", new AvanzaController(this.avanzaService));
  }

  boot(container: Container, router?: Router): void {
    if (!router) return;
    const controller = container.resolve<AvanzaController>("avanzaController");
    controller.registerRoutes(router);
  }
}
