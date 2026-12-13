/**
 * @ijideals/geon — Public composition contract (G5).
 *
 * Le Shell composition root (`src/server/bac-wiring.ts`) ne peut importer
 * que ce fichier depuis le BAC — jamais `presentation/`, `domain/` ou
 * `infrastructure/`. Il expose le descripteur câblé ORM et le montage des
 * routes HTTP câblé ORM (patron booking `composition-root.ts`).
 *
 * G5 ne fait qu'ajouter ce contrat : le BAC n'est NI inscrit dans
 * `config/bacs.json`, NI activé. L'activation reste une décision ultérieure
 * (critères de sortie du dormant, étude GEON-LOCATION-WORKFLOWS §5).
 */

import type { DatabasePort } from "@mosaix/ports-database";
import type { Router } from "@mosaix/sdk";
import { GeonDomainService } from "./application/geon.service.js";
import { PostgresGeonRepository } from "./infrastructure/postgres-repository.js";
import { createTracedNoopEventPort } from "./infrastructure/geon-service-provider.js";
import { NominatimGeocodingProvider } from "./infrastructure/providers/nominatim-geocoding-provider.js";
import { OsrmRoutingProvider } from "./infrastructure/providers/osrm-routing-provider.js";
import type {
  GeocodingProviderPort,
  RoutingProviderPort,
} from "./application/ports/geon-ports.js";
import { createGeonDescriptor } from "./presentation/geon-view.js";
import { registerGeonRoutes } from "./presentation/http/geon-routes.js";

export { createGeonDescriptor };

/**
 * Service applicatif câblé ORM Postgres. Sans bus de boot ici (montage
 * Shell direct), l'eventPort est le NOOP tracé du provider : les
 * événements sont consignés, jamais inventés vers un bus absent.
 */
/**
 * Fournisseurs externes : surcharge par variable d'environnement
 * (`GEON_NOMINATIM_BASE_URL`, `GEON_OSRM_BASE_URL`, `GEON_GEOCODING_USER_AGENT`
 * optionnel), sinon instances publiques de démonstration
 * (nominatim.openstreetmap.org / router.project-osrm.org, profil driving
 * seul pour OSRM public). En production, une instance auto-hébergée
 * DOIT être configurée (politique d'usage Nominatim, profils OSRM).
 */
const DEFAULT_NOMINATIM_BASE_URL = "https://nominatim.openstreetmap.org";
const DEFAULT_OSRM_BASE_URL = "https://router.project-osrm.org";

function createEnvProviders(): {
  geocoding: Map<string, GeocodingProviderPort>;
  routing: Map<string, RoutingProviderPort>;
} {
  const geocoding = new Map<string, GeocodingProviderPort>();
  const nominatim = new NominatimGeocodingProvider({
    baseUrl: process.env.GEON_NOMINATIM_BASE_URL?.trim() || DEFAULT_NOMINATIM_BASE_URL,
    userAgent: process.env.GEON_GEOCODING_USER_AGENT?.trim() || undefined,
  });
  geocoding.set(nominatim.providerId, nominatim);
  const routing = new Map<string, RoutingProviderPort>();
  const osrm = new OsrmRoutingProvider({
    baseUrl: process.env.GEON_OSRM_BASE_URL?.trim() || DEFAULT_OSRM_BASE_URL,
  });
  routing.set(osrm.providerId, osrm);
  return { geocoding, routing };
}

export function createGeonWiredService(db: DatabasePort): GeonDomainService {
  const repository = new PostgresGeonRepository({ databasePort: db });
  const providers = createEnvProviders();
  return new GeonDomainService(
    repository,
    repository,
    repository,
    repository,
    repository,
    providers.geocoding,
    providers.routing,
    "nominatim",
    "osrm",
    createTracedNoopEventPort(),
    repository,
    repository,
  );
}

/**
 * Descripteur câblé (production) : la liste des lieux passe par le service
 * (pruning G1 inclus), adossé au repository ORM Postgres.
 */
export function createGeonWiredDescriptor(db: DatabasePort) {
  const service = createGeonWiredService(db);
  return createGeonDescriptor({
    placeSource: {
      async listPlaces(auth, limit) {
        const result = await service.listPlaces(limit === undefined ? {} : { limit }, auth);
        return result.places;
      },
    },
  });
}

/** Alias factory standard — délègue à {@link createGeonWiredDescriptor}. */
export function createWiredDescriptor(db: DatabasePort, _ctx?: unknown) {
  return createGeonWiredDescriptor(db);
}

/** Service câblé ORM pour la surface HTTP (`/api/geon/*`). */
export function createGeonWiredController(db: DatabasePort): GeonDomainService {
  return createGeonWiredService(db);
}

/** Montage des routes HTTP câblé ORM (même repository que le descripteur). */
export function mountGeonWiredRoutes(router: Router, db: DatabasePort): void {
  registerGeonRoutes(router, createGeonWiredService(db));
}
