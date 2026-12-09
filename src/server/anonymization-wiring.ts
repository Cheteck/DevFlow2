/**
 * @server — Enregistrement des contributeurs d'anonymisation RGPD.
 *
 * Chaque BAC anonymise ses propres données via son composition root public ;
 * le Shell n'exécute que la coordination (voir anonymization-orchestrator).
 * L'enregistrement est idempotent par contexte.
 *
 * Citadelle révoque aussi les sessions du compte anonymisé via le
 * SessionManager partagé : un compte effacé ne doit plus ouvrir de session.
 * Les dépendances sont injectables pour les tests.
 */
import type { DatabasePort } from "@mosaix/ports-database";
import { createCitadelleUserService } from "../../apps/citadelle/src/composition-root.js";
import { createSolaraActorAnonymizer } from "../../apps/solara/src/composition-root.js";
import { getSharedAuthComposition } from "../../bootstrap/auth-composition.js";
import { registerAnonymizationContributor } from "../shell/anonymization-orchestrator.js";

export interface AnonymizationWiringDeps {
  /** Anonymise l'enregistrement utilisateur Citadelle. Défaut : UserService. */
  anonymizeCitadelleUser?: (
    db: DatabasePort,
    userId: string,
  ) => Promise<number>;
  /** Révoque toutes les sessions du compte. Défaut : SessionManager partagé. */
  revokeCitadelleSessions?: (userId: string) => Promise<number>;
}

async function defaultAnonymizeCitadelleUser(
  db: DatabasePort,
  userId: string,
): Promise<number> {
  const userService = createCitadelleUserService(db);
  const user = await userService.anonymize(userId);
  if (!user) {
    throw new Error(`Citadelle user not found: ${userId}`);
  }
  return 1;
}

async function defaultRevokeCitadelleSessions(userId: string): Promise<number> {
  const { sessionManager, tokenStore } = getSharedAuthComposition();
  const active = await sessionManager.listActiveForIdentity(userId);
  // Tokens d'abord : si une révocation échoue, les sessions restent intactes
  // et l'opération est reprenable (aucune session déclarée révoquée à tort).
  if (tokenStore) {
    for (const session of active) {
      await tokenStore.revokeAllForSession(session.id);
    }
  }
  await sessionManager.revokeAllForIdentity(userId);
  return active.length;
}

export function registerAnonymizationContributors(
  db: DatabasePort,
  deps: AnonymizationWiringDeps = {},
): void {
  const anonymizeCitadelleUser = deps.anonymizeCitadelleUser ?? defaultAnonymizeCitadelleUser;
  const revokeCitadelleSessions =
    deps.revokeCitadelleSessions ?? defaultRevokeCitadelleSessions;

  registerAnonymizationContributor({
    context: "citadelle",
    async anonymize({ userId }) {
      const usersUpdated = await anonymizeCitadelleUser(db, userId);
      const sessionsRevoked = await revokeCitadelleSessions(userId);
      return { usersUpdated, sessionsRevoked };
    },
  });

  registerAnonymizationContributor({
    context: "solara",
    async anonymize({ userId, pseudonym }) {
      const anonymizer = createSolaraActorAnonymizer(db);
      return anonymizer.anonymizeActor(userId, pseudonym);
    },
  });
}
