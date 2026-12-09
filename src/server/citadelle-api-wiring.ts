/**
 * @server — Citadelle API wiring (composition root helper).
 *
 * Les routes `/api/admin/users` partagent le même service de domaine
 * (donc le même repository Postgres). Mémoïsé par `DatabasePort`
 * pour éviter de recréer un service à chaque requête.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { createCitadelleUserService } from "../../apps/citadelle/src/composition-root.js";
import type { UserService } from "../../apps/citadelle/src/composition-root.js";

let cached: { db: DatabasePort; userService: UserService } | null = null;

export function buildCitadelleServices(db: DatabasePort): {
  userService: UserService;
} {
  if (!cached || cached.db !== db) {
    cached = { db, userService: createCitadelleUserService(db) };
  }
  return { userService: cached.userService };
}