/**
 * @server - Solidarity API wiring (composition root helper).
 *
 * `/api/solidarity/*` sert les routes HTTP du BAC (même service Postgres
 * que le descriptor SSR) via le composition root public du BAC :
 * `createSolidarityComposition` monte déjà listes + contrôleur gardé sur
 * son Router (double préfixe `/solidarity/*` et `/api/solidarity/*`).
 * Le dispatcher ne connaît que la factory injectée `buildSolidarityServices`
 * (OCP, même règle que Commerce/Booking). Mémoïsé par DatabasePort.
 *
 * Sans cette factory injectée dans le contexte du dispatcher, la surface
 * reste 404 (honnête, jamais fabriquée) — c'est le pipeline Shell qui
 * l'injecte en production.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { createSolidarityComposition } from "../../apps/solidarity/src/composition-root.js";
import type { Router } from "@mosaix/http";

export interface SolidarityApiServices {
  router: Router;
}

const cache = new WeakMap<DatabasePort, SolidarityApiServices>();

export function buildSolidarityServices(db: DatabasePort): SolidarityApiServices {
  let services = cache.get(db);
  if (!services) {
    // Secret d'ancrage Merkle (ADR-0053 G3) : clé applicative plateforme
    // chargée depuis .env au boot du shell ; absent ⇒ ancrage fail-closed.
    const governanceAnchorSecret = process.env.MOSAIX_APP_KEY?.trim() || undefined;
    const composition = createSolidarityComposition(undefined, { databasePort: db, governanceAnchorSecret });
    services = { router: composition.router };
    cache.set(db, services);
  }
  return services;
}
