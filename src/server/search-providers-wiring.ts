/**
 * @server — Providers de recherche modulaire (un par BAC intégré).
 *
 * Chaque provider exécute la capability de recherche de SON BAC sur le kernel
 * dédié du BAC (helpers existants), avec le sujet applicatif
 * `app:@mosaix/shell-search` et le tenant vérifié du contexte — jamais un
 * principal utilisateur propagé dans le kernel (un grant applicatif ne
 * matche pas un sujet user: ; l'exclusion du viewer est faite côté Shell).
 * Les hits sont validés défensivement (forme + kind namespacé du BAC +
 * href local) avant tout usage : un provider déviant ne peut pas injecter
 * d'URL externe ni de résultat d'un autre BAC.
 *
 * Échec d'assemblage/exécution = provider absent (undefined journalisé),
 * jamais de blocage du boot ni de la page de recherche.
 */
import type { Logger } from "@mosaix/core";
import type { DatabasePort } from "@mosaix/ports-database";
import type { SearchHit, SearchProviderPort } from "@mosaix/contracts";
import { createActorResolverPort } from "./actor-wiring.js";
import { createSolaraCapabilityKernel } from "./solara-capability-wiring.js";
import { createSpacesCapabilityKernel } from "./spaces-capability-wiring.js";

export const SHELL_SEARCH_CALLER_APP = "@mosaix/shell-search";

/** Scope de grant aligné sur le déploiement single-tenant (même repli que le Shell). */
function searchTenantScope(): string {
  return process.env.MOSAIX_TENANT_ID?.trim() || "default";
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Valide la forme brute renvoyée par un kernel : hits corrompus écartés silencieusement. */
export function validateSearchHits(raw: unknown, bacId: string): SearchHit[] {
  if (!Array.isArray(raw)) return [];
  const hits: SearchHit[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const hit = entry as Record<string, unknown>;
    const id = typeof hit.id === "string" ? hit.id.trim() : "";
    const kind = typeof hit.kind === "string" ? hit.kind.trim() : "";
    const label = typeof hit.label === "string" ? hit.label.trim() : "";
    if (!id || !label || !kind.startsWith(`${bacId}.`)) continue;
    const description = typeof hit.description === "string" && hit.description.trim()
      ? hit.description.trim()
      : undefined;
    const hrefRaw = typeof hit.href === "string" ? hit.href.trim() : "";
    const href = hrefRaw.startsWith("/") && !hrefRaw.startsWith("//") && !hrefRaw.includes("://")
      ? hrefRaw
      : undefined;
    hits.push({
      id,
      kind,
      label,
      ...(description ? { description } : {}),
      ...(href ? { href } : {}),
    });
  }
  return hits;
}

export async function createSpacesSearchProvider(
  db: DatabasePort,
  logger: Logger,
): Promise<SearchProviderPort | undefined> {
  try {
    const kernel = await createSpacesCapabilityKernel(db, []);
    kernel.permissions.grant(
      "spaces:space:search:tenant" as never,
      { organizationId: searchTenantScope() } as never,
      `app:${SHELL_SEARCH_CALLER_APP}` as never,
    );
    return {
      bacId: "spaces",
      async search(request, context) {
        const raw = await kernel.executeCapability(
          "spaces.space.search",
          SHELL_SEARCH_CALLER_APP,
          { organizationId: context.tenantId },
          { query: request.query, limit: request.limit ?? 10 },
        );
        return validateSearchHits(raw, "spaces");
      },
    };
  } catch (err) {
    logger.error("[search] provider spaces indisponible (section absente):", {
      error: errorMessage(err),
    });
    return undefined;
  }
}

export async function createSolaraSearchProvider(
  db: DatabasePort,
  logger: Logger,
): Promise<SearchProviderPort | undefined> {
  try {
    const kernel = await createSolaraCapabilityKernel(db, [], {
      actorResolver: createActorResolverPort(db),
    });
    kernel.permissions.grant(
      "solara:profile:search:tenant" as never,
      { organizationId: searchTenantScope() } as never,
      `app:${SHELL_SEARCH_CALLER_APP}` as never,
    );
    return {
      bacId: "solara",
      async search(request, context) {
        const raw = await kernel.executeCapability(
          "solara.profile.search",
          SHELL_SEARCH_CALLER_APP,
          { organizationId: context.tenantId },
          { query: request.query, limit: request.limit ?? 10 },
        );
        return validateSearchHits(raw, "solara");
      },
    };
  } catch (err) {
    logger.error("[search] provider solara indisponible (section absente):", {
      error: errorMessage(err),
    });
    return undefined;
  }
}
