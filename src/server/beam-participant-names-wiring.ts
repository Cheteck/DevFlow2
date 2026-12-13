/**
 * @server — Assemblage du port consommateur « noms des participants » Beam.
 *
 * Le consommateur (Beam) définit le port (`BeamParticipantNameResolver`,
 * contrat public de composition Beam) : projection d'identifiants
 * d'utilisateurs opaques vers leur nom d'affichage humain, pour les
 * participants des conversations du visiteur uniquement (le descripteur
 * Beam ne demande que des ids de conversations accessibles au visiteur).
 *
 * L'identité appartient à Citadelle : l'assemblage lit le `displayName` via
 * le service utilisateur Citadelle (`createCitadelleUserService(db).lookup`)
 * et ne projette QUE ce champ — jamais d'email ni d'autre attribut. Aucun
 * accès direct au schéma Citadelle hors de son service public.
 *
 * Échec d'assemblage → `undefined` (fail-closed, journalisé) : le
 * descripteur Beam affiche alors des libellés neutres, jamais un
 * identifiant technique brut. Échec de résolution d'un id → id omis de la
 * projection (même repli neutre côté consommateur).
 */

import { ConsoleLogger, type Logger } from "@mosaix/core";
import type { DatabasePort } from "@mosaix/ports-database";
import { createCitadelleUserService } from "../../apps/citadelle/src/composition-root.js";
import type { BeamParticipantNameResolver } from "../../apps/beam/src/composition-root.js";

const defaultLogger = new ConsoleLogger("warn", {
  component: "beam-participant-names-wiring",
});

/** Borne défensive : le descripteur Beam ne demande que les participants
 *  des conversations visibles du visiteur ; au-delà, on tronque plutôt que
 *  de multiplier les lectures (les ids omis retombent en libellé neutre). */
const MAX_RESOLVED_IDS = 200;

export type BeamParticipantLookup = (
  userId: string,
) => Promise<{ readonly displayName?: string } | null | undefined>;

/**
 * Projecteur pur (testable sans base) : dédoublonne les ids, borne le lot,
 * projette uniquement un `displayName` non vide une fois émondé, et omet
 * silencieusement tout id introuvable ou en erreur.
 */
export function createBeamParticipantNameResolver(
  lookupUser: BeamParticipantLookup,
): BeamParticipantNameResolver {
  return {
    async resolveDisplayNames(
      ids: readonly string[],
    ): Promise<ReadonlyMap<string, string>> {
      const unique: string[] = [];
      const seen = new Set<string>();
      for (const id of ids) {
        if (typeof id !== "string" || id.trim() === "" || seen.has(id)) continue;
        seen.add(id);
        unique.push(id);
        if (unique.length >= MAX_RESOLVED_IDS) break;
      }
      const entries = await Promise.all(
        unique.map(async (id) => {
          try {
            const user = await lookupUser(id);
            const displayName = user?.displayName?.trim();
            return displayName ? ([id, displayName] as const) : null;
          } catch {
            return null;
          }
        }),
      );
      const names = new Map<string, string>();
      for (const entry of entries) {
        if (entry) names.set(entry[0], entry[1]);
      }
      return names;
    },
  };
}

/**
 * Assemblage adossé à Citadelle : échec de construction du service →
 * `undefined` journalisé (fail-closed, jamais bloquant pour le boot).
 */
export function createBeamParticipantNamesReader(
  db: DatabasePort,
  logger: Logger = defaultLogger,
): BeamParticipantNameResolver | undefined {
  try {
    const userService = createCitadelleUserService(db);
    return createBeamParticipantNameResolver((id) => userService.lookup({ id }));
  } catch (error) {
    logger.error(
      "[beam] participant names assembly failed; descriptor renders neutral labels:",
      { error: error instanceof Error ? error.message : String(error) },
    );
    return undefined;
  }
}
