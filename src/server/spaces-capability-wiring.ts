/**
 * @server — Surface HTTP capability Spaces (bascule de module).
 *
 * `POST /api/spaces/capabilities` délègue à `spaces.module.toggle` via le
 * mécanisme capability-http (ADR-0043 G3), comme la surface Solara.
 * Principal et tenant viennent de la session serveur ; aucun champ
 * d'identité n'est accepté depuis le corps. L'autorisation métier
 * (gestionnaire du Space, tenant) est revérifiée par le BAC.
 *
 * Montage fail-closed : la surface n'est montée que si le fichier de
 * grants de gouvernance contient `spaces:module:toggle:tenant`.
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

export const SPACES_MODULE_TOGGLE_PERMISSION = "spaces:module:toggle:tenant";

/**
 * Owner canonique (bacId nettoyé) du handler agrégé Spaces passé à la
 * façade dispatcher (M-006 T2-2 Lot A) : `removeByOwner("spaces")` sur le
 * registre framework retire exactement cette surface capability.
 */
export const SPACES_CAPABILITY_OWNER = "spaces";

const SPACES_EVENT_PUBLISH_PERMISSIONS = [
  "*:spaces.space.created:publish:tenant",
  "*:spaces.module.enabled:publish:tenant",
  "*:spaces.module.disabled:publish:tenant",
] as const;

/**
 * Route de bascule de module. `buildInput` ne retient que la cible et
 * l'action ; `enabled` absent = activation (défaut de la capability),
 * une valeur non booléenne est transmise telle quelle pour être refusée
 * par la validation du BAC.
 */
export const SPACES_CAPABILITY_ROUTES: readonly CapabilityHttpRoute[] = [
  {
    method: "POST",
    path: "/api/spaces/capabilities",
    capabilityId: "spaces.module.toggle",
    callerApp: "mosaix.shell",
    buildInput: ({ body }) => {
      const input = (body ?? {}) as Record<string, unknown>;
      return {
        spaceId: typeof input["spaceId"] === "string" ? input["spaceId"] : "",
        capability:
          typeof input["capability"] === "string" ? input["capability"] : "",
        ...("enabled" in input ? { enabled: input["enabled"] } : {}),
      };
    },
  },
];

export async function createSpacesCapabilityKernel(
  db: DatabasePort,
  grants: readonly CapabilityGrant[],
): Promise<RuntimeKernel> {
  const { InMemoryMetrics, InMemoryTracer, RuntimeKernel } =
    await import("@mosaix/core");
  const { createSpacesApp } = await import(
    "../../apps/spaces/src/index.js"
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
  // Registration tenant is neutral: the kernel authorizes against the
  // per-request tenant supplied by the HTTP surface, never this one.
  await createSpacesApp(kernel, { organizationId: "default" }, { databasePort: db });
  applyCapabilityGrants(kernel.permissions, grants);
  // Le bus d'événements exige des grants publish explicites (domaine wildcard).
  for (const permission of SPACES_EVENT_PUBLISH_PERMISSIONS) {
    kernel.permissions.grant(permission as never, { organizationId: "default" }, "app:@ijideals/spaces", {
      allowWildcard: {
        justification: "event bus authorization uses a wildcard domain",
        approvedBy: "ADR-0047",
        scope: "event-bus",
      },
    });
  }
  return kernel;
}

export async function createSpacesCapabilityHandler(
  db: DatabasePort,
  grants: readonly CapabilityGrant[],
): Promise<CapabilityHttpHandler<ApiDispatcherContext>> {
  const { createCapabilityHttpHandler } = await import("@mosaix/server");
  const kernel = await createSpacesCapabilityKernel(db, grants);
  return createCapabilityHttpHandler<ApiDispatcherContext>({
    executeCapability: kernel.executeCapability.bind(kernel),
    routes: SPACES_CAPABILITY_ROUTES,
    resolveTenant: resolveCapabilityTenant,
    resolvePrincipal: resolveCapabilityPrincipal,
  });
}

let wired = false;

/** M-006 T2-2 lot B : `true` quand la surface Spaces est montée (sentinel du wire). */
export function isSpacesCapabilityWired(): boolean {
  return wired;
}

/**
 * M-006 T2-2 lot B : remet le sentinel `wired` à `false` pour autoriser un
 * remontage par `wireSpacesCapabilityHttpSurface` (qui re-vérifie alors les
 * mêmes conditions qu'au boot : grant `spaces:module:toggle:tenant` présent).
 * Le retrait du handler lui-même relève du registre (`removeByOwner`).
 */
export function resetSpacesCapabilityWiredFlag(): void {
  wired = false;
}

export interface SpacesCapabilityWiringOptions {
  readonly grantsPath?: string;
  readonly mount?: (
    handler: CapabilityHttpHandler<ApiDispatcherContext>,
  ) => void;
}

/**
 * Monte la surface Spaces uniquement si un grant explicite de bascule
 * existe dans le fichier de gouvernance. Aucun grant = rien monté.
 */
export async function wireSpacesCapabilityHttpSurface(
  db: DatabasePort,
  options: SpacesCapabilityWiringOptions = {},
): Promise<boolean> {
  if (wired && options.grantsPath === undefined) return true;

  const grantsPath = options.grantsPath ?? join(process.cwd(), CAPABILITY_GRANTS_FILE);
  if (!existsSync(grantsPath)) return false;

  const { loadCapabilityGrants } = await import("@mosaix/server");
  const grants = await loadCapabilityGrants(grantsPath);
  if (!grants.some((grant) => grant.permission === SPACES_MODULE_TOGGLE_PERMISSION)) {
    return false;
  }

  const handler = await createSpacesCapabilityHandler(db, grants);
  if (options.mount) {
    options.mount(handler);
  } else {
    const { apiRouteRegistry } = await import("./api-dispatcher.js");
    apiRouteRegistry.register(handler, SPACES_CAPABILITY_OWNER);
  }

  wired = true;
  return true;
}
