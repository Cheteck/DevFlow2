/**
 * @server — Portfolio API wiring (composition root helper, ADR-0054 Media-1).
 *
 * `/api/portfolio/vendables/{id}/media…` doit servir le contrôleur Portfolio
 * câblé par le composition root public du BAC
 * (`createPortfolioWiredController` : service ORM + MediaManagementService
 * réel construit par la factory partagée `createMediaManagementService`).
 * Le dispatcher ne connaît que la factory `buildPortfolioServices` injectée
 * (OCP, même règle qu'Imperia/Solara).
 *
 * Mémoïsé par DatabasePort (WeakMap) : une seule instance controller par
 * base, jamais recréé par requête. Les handlers média sont exposés par
 * `portfolio-media-routes.ts` ; le routeur complet (même contrôleur) est
 * délégué par `portfolio-routes.ts` sous `/api/portfolio/*` — les deux
 * surfaces partagent l'instance, jamais deux contrôleurs divergents.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { Router } from "@mosaix/http";
import { createPortfolioWiredController } from "../../apps/portfolio/src/composition-root.js";
import type { PortfolioController } from "../../apps/portfolio/src/composition-root.js";
import { mountPortfolioControllerRoutes } from "../../apps/portfolio/src/presentation/http/portfolio-controller.js";

export interface PortfolioApiServices {
  controller: PortfolioController;
  router: Router;
}

const cache = new WeakMap<DatabasePort, PortfolioApiServices>();

export function buildPortfolioServices(db: DatabasePort): PortfolioApiServices {
  let services = cache.get(db);
  if (!services) {
    const controller = createPortfolioWiredController(db);
    const router = new Router();
    mountPortfolioControllerRoutes(router, controller);
    services = { controller, router };
    cache.set(db, services);
  }
  return services;
}
