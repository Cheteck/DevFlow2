/**
 * @server — Trust API wiring (composition root helper, ADR-0053 lot 4a).
 *
 * `/api/trust/*` sert le service `@mosaix/trust` sur l'adaptateur
 * PostgreSQL (`createPostgresTrustStore`) composé par
 * `createTrustService`. Le dispatcher ne connaît que la factory
 * `buildTrustServices` injectée (OCP, même règle que Solara/Portfolio) ;
 * sans elle, les routes restent non enregistrées (404 honnête).
 *
 * Mémoïsé par DatabasePort (WeakMap) : une seule instance service par
 * base, jamais recréée par requête.
 *
 * Aucun publisher dans ce lot : `createTrustService(store)` est appelé
 * sans deps, donc `publisher` reste `undefined` (notification post-commit
 * désactivée, journal inchangé). Le package `@mosaix/trust` n'étant pas
 * encore lié dans le root, l'import suit le patron relatif de
 * `bac-migrations.ts` vers l'entrée publique du package (exception
 * ciblée `tools/eslint/architecture-data.mjs`, résorption : spécifieur
 * `@mosaix/trust` après le `pnpm install` du lot d'intégration).
 */

import type { DatabasePort } from "@mosaix/ports-database";
import {
  createPostgresTrustStore,
  createTrustService,
} from "../../packages/trust/src/index.js";
import type { TrustService } from "../../packages/trust/src/index.js";

export interface TrustApiServices {
  service: TrustService;
}

const cache = new WeakMap<DatabasePort, TrustApiServices>();

export function buildTrustServices(db: DatabasePort): TrustApiServices {
  let services = cache.get(db);
  if (!services) {
    const store = createPostgresTrustStore(db);
    services = { service: createTrustService(store) };
    cache.set(db, services);
  }
  return services;
}
