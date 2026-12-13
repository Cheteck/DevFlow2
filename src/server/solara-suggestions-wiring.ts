/**
 * @server — Assemblage du port consommateur « Spaces suggérables » (Solara).
 *
 * Dogfooding Spaces : le consommateur (Solara) définit le port
 * (`SolaraSuggestionsReaderPort`, contrat public de composition Solara) ;
 * la composition du Shell exécute la capability `spaces.space.read` sur un
 * kernel runtime dédié assemblé par `createSpacesCapabilityKernel` —
 * même mécanisme que la surface HTTP Spaces, aucun accès direct au
 * schéma Spaces, aucun import du code interne d'un BAC (compositions
 * publiques uniquement).
 *
 * Grant explicite limité à l'organisation `default` (déploiement actuel,
 * sujet `app:@ijideals/solara`) : tout autre tenant fait échouer
 * l'exécution, et le consommateur retombe gracieusement sur les acteurs
 * Space résolus de son feed.
 *
 * Échec d'assemblage → `undefined` (fail-closed, journalisé) : le
 * descriptor Solara omet alors le reader au lieu de fabriquer des
 * suggestions. Le kernel est assemblé au chargement du descriptor
 * (échec visible au boot, jamais bloquant pour le reste du Shell).
 */

import { ConsoleLogger, type Logger } from "@mosaix/core";
import type { DatabasePort } from "@mosaix/ports-database";
import type {
  SolaraSuggestedSpace,
  SolaraSuggestionsReaderPort,
} from "../../apps/solara/src/composition-root.js";
import { createSpacesCapabilityKernel } from "./spaces-capability-wiring.js";

const defaultLogger = new ConsoleLogger("warn", {
  component: "solara-suggestions-wiring",
});

export const SOLARA_SUGGESTIONS_CALLER_APP = "@ijideals/solara";
export const SOLARA_SUGGESTIONS_CAPABILITY_ID = "spaces.space.read";
const SPACE_READ_PERMISSION = "spaces:space:read:tenant";

type SpaceReadExecutor = (
  capabilityId: string,
  callerApp: string,
  tenant: { organizationId: string },
  input: unknown,
) => Promise<unknown>;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Projection défensive du résultat de `spaces.space.read` vers le contrat
 * consommateur Solara : seuls les champs du résumé sont retenus
 * (`ownerId` sert au filtrage propriétaire, jamais rendu côté vue) ; les
 * entrées malformées sont écartées (jamais de suggestion inventée).
 */
export function normalizeSuggestedSpaces(result: unknown): SolaraSuggestedSpace[] {
  if (!Array.isArray(result)) return [];
  const spaces: SolaraSuggestedSpace[] = [];
  for (const entry of result) {
    const record = asRecord(entry);
    if (!record) continue;
    const id = typeof record["id"] === "string" ? record["id"] : "";
    const name = typeof record["name"] === "string" ? record["name"] : "";
    const ownerId = typeof record["ownerId"] === "string" ? record["ownerId"] : "";
    if (!id || !name || !ownerId) continue;
    const slug = typeof record["slug"] === "string" && record["slug"] !== "" ? record["slug"] : undefined;
    spaces.push({ id, name, slug, ownerId });
  }
  return spaces;
}

export function createSolaraSuggestionsReaderFromExecutor(
  execute: SpaceReadExecutor,
): SolaraSuggestionsReaderPort {
  return {
    async listPublicSpaces(tenantId) {
      const organizationId = tenantId.trim() || "default";
      const result = await execute(
        SOLARA_SUGGESTIONS_CAPABILITY_ID,
        SOLARA_SUGGESTIONS_CALLER_APP,
        { organizationId },
        {},
      );
      return normalizeSuggestedSpaces(result);
    },
  };
}

export async function createSolaraSuggestionsReader(
  db: DatabasePort,
  logger: Logger = defaultLogger,
): Promise<SolaraSuggestionsReaderPort | undefined> {
  try {
    const kernel = await createSpacesCapabilityKernel(db, []);
    // Autorisation explicite de l'appelant applicatif, scope default
    // uniquement (voir l'en-tête) : sujet `app:` utilisé par le kernel
    // quand aucun principal n'est fourni.
    kernel.permissions.grant(
      SPACE_READ_PERMISSION,
      { organizationId: "default" },
      `app:${SOLARA_SUGGESTIONS_CALLER_APP}`,
    );
    return createSolaraSuggestionsReaderFromExecutor((capabilityId, callerApp, tenant, input) =>
      kernel.executeCapability(
        capabilityId,
        callerApp,
        tenant,
        input,
      ) as Promise<unknown>,
    );
  } catch (error) {
    logger.error(
      "[solara-suggestions] reader wiring failed; Suggestions fall back to feed actors:",
      { error: error instanceof Error ? error.message : String(error) },
    );
    return undefined;
  }
}
