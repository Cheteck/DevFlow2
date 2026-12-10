/**
 * @server — Surface HTTP capability Solara (convergence DEC-14).
 *
 * `POST /api/solara/posts` délègue à `solara.post.create` via le mécanisme
 * capability-http existant (ADR-0043 G3), comme le pilote Portfolio.
 * Le principal est résolu depuis la session serveur ; l'auteur est dérivé
 * du contexte d'exécution vérifié (ADR-0047), jamais du corps.
 *
 * Montage fail-closed, comme le pilote : la surface n'est montée que si le
 * fichier de grants de gouvernance contient une entrée
 * `solara:post:create:tenant`. Sans grant, rien n'est monté (404 inchangé).
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { DatabasePort } from "@mosaix/ports-database";
import type { RuntimeKernel } from "@mosaix/core";
import type {
  CapabilityGrant,
  CapabilityHttpHandler,
  CapabilityHttpRoute,
} from "@mosaix/server";
import type { ApiDispatcherContext } from "./api-dispatcher.js";
import {
  CAPABILITY_GRANTS_FILE,
  resolveCapabilityPrincipal,
  resolveCapabilityTenant,
} from "./capability-http-wiring.js";

export const SOLARA_POST_PERMISSION = "solara:post:create:tenant";

/**
 * Owner canonique (bacId nettoyé) du handler agrégé Solara passé à la
 * façade dispatcher (M-006 T2-2 Lot A) : `removeByOwner("solara")` sur le
 * registre framework retire exactement cette surface capability.
 */
export const SOLARA_CAPABILITY_OWNER = "solara";

const SOLARA_EVENT_PUBLISH_PERMISSIONS = [
  "*:solara.post.published:publish:tenant",
  "*:solara.comment.created:publish:tenant",
  "*:solara.reaction.added:publish:tenant",
  "*:solara.follower.added:publish:tenant",
] as const;

/**
 * Route de publication convergée. `buildInput` ne retient que les champs de
 * contenu : aucun champ d'identité n'est accepté depuis le corps.
 */
export const SOLARA_CAPABILITY_ROUTES: readonly CapabilityHttpRoute[] = [
  {
    method: "POST",
    path: "/api/solara/posts",
    capabilityId: "solara.post.create",
    callerApp: "mosaix.shell",
    buildInput: ({ body }) => {
      const input = (body ?? {}) as Record<string, unknown>;
      return {
        content: typeof input["content"] === "string" ? input["content"] : "",
        targetType:
          typeof input["targetType"] === "string" ? input["targetType"] : "feed",
        targetId:
          typeof input["targetId"] === "string" ? input["targetId"] : "global",
        ...(typeof input["publicationType"] === "string"
          ? { publicationType: input["publicationType"] }
          : {}),
        ...(input["metadata"] && typeof input["metadata"] === "object"
          ? { metadata: input["metadata"] }
          : {}),
        ...(Array.isArray(input["mediaUrls"]) ? { mediaUrls: input["mediaUrls"] } : {}),
      };
    },
  },
  {
    // Lot 4 tranche 1 : lecture de profil authentifiée, paramètres
    // séparés en query. Aucun identifiant d'acteur dans le chemin.
    method: "GET",
    path: "/api/solara/profile",
    capabilityId: "solara.profile.read",
    callerApp: "mosaix.shell",
    buildInput: ({ query }) => ({
      actorNamespace: query["actorNamespace"] ?? "",
      actorType: query["actorType"] ?? "",
      actorId: query["actorId"] ?? "",
    }),
  },
  {
    // Lot 4 tranche 2 : opt-in explicite de visibilité (propriétaire seul).
    method: "POST",
    path: "/api/solara/profile/visibility",
    capabilityId: "solara.profile.visibility.update",
    callerApp: "mosaix.shell",
    buildInput: ({ body, query }) => ({
      actorNamespace: query["actorNamespace"] ?? "",
      actorType: query["actorType"] ?? "",
      actorId: query["actorId"] ?? "",
      visibility:
        body && typeof body === "object"
          ? (body as Record<string, unknown>)["visibility"] ?? ""
          : "",
    }),
  },
  {
    // Lot 7 étape 2 : adaptateur strict vers solara.follower.add.
    // buildInput ne retient que les trois champs de cible ; principal et
    // tenant viennent du contexte serveur, jamais du corps.
    method: "POST",
    path: "/api/solara/followers",
    capabilityId: "solara.follower.add",
    callerApp: "mosaix.shell",
    buildInput: ({ body }) => {
      const input = (body ?? {}) as Record<string, unknown>;
      return {
        targetNamespace:
          typeof input["targetNamespace"] === "string" ? input["targetNamespace"] : "",
        targetType: typeof input["targetType"] === "string" ? input["targetType"] : "",
        targetId: typeof input["targetId"] === "string" ? input["targetId"] : "",
      };
    },
  },
];

export interface SolaraCapabilityKernelOptions {
  /**
   * Port de résolution d'acteur (Lot 1). Absent = `solara.profile.read`
   * fermée (fail-closed) ; les mutations directes fonctionnent sans lui.
   */
  readonly actorResolver?: import("../../apps/solara/src/composition-root.js").ActorResolverPort;
}

export async function createSolaraCapabilityKernel(
  db: DatabasePort,
  grants: readonly CapabilityGrant[],
  options: SolaraCapabilityKernelOptions = {},
): Promise<RuntimeKernel> {
  const { InMemoryMetrics, InMemoryTracer, RuntimeKernel } =
    await import("@mosaix/core");
  const { createSolaraApp } = await import(
    "../../apps/solara/src/index.js"
  );
  const { applyCapabilityGrants } = await import("@mosaix/server");

  const kernel = new RuntimeKernel(
    {},
    {
      observability: {
        // eslint-disable-next-line no-restricted-syntax -- télémétrie volatile by-design (ADR-0047)
        metrics: new InMemoryMetrics(),
        // eslint-disable-next-line no-restricted-syntax -- télémétrie volatile by-design (ADR-0047)
        tracer: new InMemoryTracer(),
      },
    },
  );
  await createSolaraApp(
    kernel,
    { organizationId: "default" },
    {
      databasePort: db,
      ...(options.actorResolver ? { actorResolver: options.actorResolver } : {}),
    },
  );
  applyCapabilityGrants(kernel.permissions, grants);
  // Le bus d'événements exige des grants publish explicites (domaine wildcard).
  for (const permission of SOLARA_EVENT_PUBLISH_PERMISSIONS) {
    kernel.permissions.grant(permission as never, { organizationId: "default" }, "app:@ijideals/solara", {
      allowWildcard: {
        justification: "event bus authorization uses a wildcard domain",
        approvedBy: "ADR-0047",
        scope: "event-bus",
      },
    });
  }
  return kernel;
}

export async function createSolaraCapabilityHandler(
  db: DatabasePort,
  grants: readonly CapabilityGrant[],
  options: SolaraCapabilityKernelOptions = {},
): Promise<CapabilityHttpHandler<ApiDispatcherContext>> {
  const { createCapabilityHttpHandler } = await import("@mosaix/server");
  const kernel = await createSolaraCapabilityKernel(db, grants, options);
  return createCapabilityHttpHandler<ApiDispatcherContext>({
    executeCapability: kernel.executeCapability.bind(kernel),
    routes: SOLARA_CAPABILITY_ROUTES,
    resolveTenant: resolveCapabilityTenant,
    resolvePrincipal: resolveCapabilityPrincipal,
  });
}

let wired = false;

/** M-006 T2-2 lot B : `true` quand la surface Solara est montée (sentinel du wire). */
export function isSolaraCapabilityWired(): boolean {
  return wired;
}

/**
 * M-006 T2-2 lot B : remet le sentinel `wired` à `false` pour autoriser un
 * remontage par `wireSolaraCapabilityHttpSurface` (qui re-vérifie alors les
 * mêmes conditions qu'au boot : grant `solara:post:create:tenant` présent).
 * Le retrait du handler lui-même relève du registre (`removeByOwner`).
 */
export function resetSolaraCapabilityWiredFlag(): void {
  wired = false;
}

export interface SolaraCapabilityWiringOptions {
  readonly grantsPath?: string;
  readonly actorResolver?: SolaraCapabilityKernelOptions["actorResolver"];
  readonly mount?: (
    handler: CapabilityHttpHandler<ApiDispatcherContext>,
  ) => void;
}

/**
 * Monte la surface Solara uniquement si un grant de publication explicite
 * existe dans le fichier de gouvernance. Aucun grant = rien monté.
 */
export async function wireSolaraCapabilityHttpSurface(
  db: DatabasePort,
  options: SolaraCapabilityWiringOptions = {},
): Promise<boolean> {
  if (wired && options.grantsPath === undefined) return true;

  const grantsPath = options.grantsPath ?? join(process.cwd(), CAPABILITY_GRANTS_FILE);
  if (!existsSync(grantsPath)) return false;

  const { loadCapabilityGrants } = await import("@mosaix/server");
  const grants = await loadCapabilityGrants(grantsPath);
  if (!grants.some((grant) => grant.permission === SOLARA_POST_PERMISSION)) {
    return false;
  }

  const handler = await createSolaraCapabilityHandler(db, grants, {
    ...(options.actorResolver ? { actorResolver: options.actorResolver } : {}),
  });
  if (options.mount) {
    options.mount(handler);
  } else {
    const { apiRouteRegistry } = await import("./api-dispatcher.js");
    apiRouteRegistry.register(handler, SOLARA_CAPABILITY_OWNER);
  }

  wired = true;
  return true;
}
