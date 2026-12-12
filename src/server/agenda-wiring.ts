/**
 * @server — Wiring « Mon agenda » (composition Shell lecture seule).
 *
 * Assemble les ports viewer depuis les factories publiques câblées des BAC
 * (composition roots uniquement — jamais leurs infrastructures), sur le
 * même repository Postgres que leurs surfaces HTTP/SSR. Mémoïsé par
 * DatabasePort, même patron que booking-api-wiring / avanza-api-wiring.
 * Aucune donnée n'est copiée : les services relisent à chaque requête.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { createAvenzaWiredService } from "../../apps/avanza/src/composition-root.js";
import { createBookingWiredService } from "../../apps/booking/src/composition-root.js";
import type { AgendaPorts } from "./agenda-composition.js";

const cache = new WeakMap<DatabasePort, AgendaPorts>();

export function createAgendaPorts(db: DatabasePort): AgendaPorts {
  let ports = cache.get(db);
  if (!ports) {
    ports = {
      avanza: createAvenzaWiredService(db),
      booking: createBookingWiredService(db),
    };
    cache.set(db, ports);
  }
  return ports;
}
