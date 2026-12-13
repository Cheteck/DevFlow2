/**
 * @server — Assemblage du port consommateur « publications d'un Space ».
 *
 * Dogfooding Solara : le consommateur (Spaces) définit le port
 * (`SpacePublicationsReaderPort`, contrat public de composition Spaces) ;
 * la composition du Shell exécute la capability `solara.feed.read`
 * (`targetType=space`, `targetId=<id du Space>`) sur un kernel runtime
 * dédié assemblé par `createSolaraCapabilityKernel` — même mécanisme que la
 * surface HTTP Solara, aucun accès direct au schéma Solara, aucun import
 * du code interne d'un BAC (compositions publiques uniquement).
 *
 * Échec d'assemblage → `undefined` (fail-closed, journalisé) : le descriptor
 * Spaces omet alors la section Publications au lieu de fabriquer du contenu.
 * Le kernel est assemblé au chargement du descriptor (échec visible au boot,
 * jamais bloquant pour le reste du Shell).
 */

import { ConsoleLogger, type Logger } from "@mosaix/core";
import type { DatabasePort } from "@mosaix/ports-database";
import type {
  SpacePublication,
  SpacePublicationsReaderPort,
} from "../../apps/spaces/src/composition-root.js";
import { createSolaraCapabilityKernel } from "./solara-capability-wiring.js";

const defaultLogger = new ConsoleLogger("warn", {
  component: "spaces-publications-wiring",
});

export const SPACES_PUBLICATIONS_CALLER_APP = "@ijideals/spaces";
export const SPACES_PUBLICATIONS_CAPABILITY_ID = "solara.feed.read";
const FEED_READ_PERMISSION = "solara:feed:read:tenant";

type FeedReadExecutor = (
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
 * Projection défensive du résultat de `solara.feed.read` vers le contrat
 * consommateur Spaces : seuls les champs affichables sont retenus, les
 * entrées malformées sont écartées (jamais de contenu inventé).
 */
export function normalizeSpacePublications(
  result: unknown,
): SpacePublication[] {
  if (!Array.isArray(result)) return [];
  const publications: SpacePublication[] = [];
  for (const entry of result) {
    const record = asRecord(entry);
    if (!record) continue;
    const id = typeof record["id"] === "string" ? record["id"] : "";
    const actorType =
      typeof record["actorType"] === "string" ? record["actorType"] : "";
    const actorId = typeof record["actorId"] === "string" ? record["actorId"] : "";
    const content = typeof record["content"] === "string" ? record["content"] : "";
    const createdAt = record["createdAt"];
    if (!id || !actorId || !content) continue;
    if (!(createdAt instanceof Date) && typeof createdAt !== "string") continue;
    publications.push({ id, actorType, actorId, content, createdAt });
  }
  return publications;
}

export function createSpacePublicationsReaderFromExecutor(
  execute: FeedReadExecutor,
): SpacePublicationsReaderPort {
  return {
    async listSpacePublications(spaceId, tenantId) {
      const organizationId = tenantId.trim() || "default";
      const result = await execute(
        SPACES_PUBLICATIONS_CAPABILITY_ID,
        SPACES_PUBLICATIONS_CALLER_APP,
        { organizationId },
        { targetType: "space", targetId: spaceId },
      );
      return normalizeSpacePublications(result);
    },
  };
}

export async function createSpacesPublicationsReader(
  db: DatabasePort,
  logger: Logger = defaultLogger,
): Promise<SpacePublicationsReaderPort | undefined> {
  try {
    const kernel = await createSolaraCapabilityKernel(db, []);
    // Autorisation explicite de l'appelant applicatif (scope tenant) :
    // sujet `app:` utilisé par le kernel quand aucun principal n'est fourni.
    kernel.permissions.grant(
      FEED_READ_PERMISSION,
      { organizationId: "default" },
      `app:${SPACES_PUBLICATIONS_CALLER_APP}`,
    );
    return createSpacePublicationsReaderFromExecutor((capabilityId, callerApp, tenant, input) =>
      kernel.executeCapability(
        capabilityId,
        callerApp,
        tenant,
        input,
      ) as Promise<unknown>,
    );
  } catch (error) {
    logger.error(
      "[spaces-publications] reader wiring failed; Publications section stays omitted:",
      { error: error instanceof Error ? error.message : String(error) },
    );
    return undefined;
  }
}
