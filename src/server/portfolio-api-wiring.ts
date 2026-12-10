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
 * base, jamais recréé par requête. Seuls les handlers média du contrôleur
 * sont exposés par `portfolio-media-routes.ts` — le routeur Portfolio
 * complet n'est jamais monté par le Shell.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { createPortfolioWiredController } from "../../apps/portfolio/src/composition-root.js";
import type { PortfolioController } from "../../apps/portfolio/src/composition-root.js";

export interface PortfolioApiServices {
  controller: PortfolioController;
}

const cache = new WeakMap<DatabasePort, PortfolioApiServices>();

export function buildPortfolioServices(db: DatabasePort): PortfolioApiServices {
  let services = cache.get(db);
  if (!services) {
    services = { controller: createPortfolioWiredController(db) };
    cache.set(db, services);
  }
  return services;
}
