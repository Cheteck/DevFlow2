/**
 * @ijideals/geon — Infrastructure: adapter bag.
 *
 * `GeonAdapters` used to live in domain/ports.ts; it carries a
 * `DatabasePort`, so it belongs to the wiring/infrastructure side.
 * The domain layer must never import `@mosaix/ports-database`.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import type {
  GeocodingProviderPort,
  RoutingProviderPort,
  DomainEventPort,
} from "../application/ports/geon-ports.js";

/**
 * Configuration des adaptateurs pour le BAC geon.
 */
export interface GeonAdapters {
  databasePort?: DatabasePort;
  geocodingProviders?: GeocodingProviderPort[];
  routingProviders?: RoutingProviderPort[];
  defaultGeocodingProvider?: string;
  defaultRoutingProvider?: string;
  eventPort?: DomainEventPort;
}
