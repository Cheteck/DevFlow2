/**
 * @server — Capability HTTP surface wiring (ADR-0043, G3).
 *
 * Composition root for the first pilot of ADR-0043 §8:
 * `portfolio.vendable.search` + `portfolio.vendable.read`, both `platform`
 * scope. The routes delegate to a real `RuntimeKernel.executeCapability()` via
 * `@mosaix/server`'s `createCapabilityHttpHandler`; no route-level guard and no
 * second permission table live here.
 *
 * Activation is explicit and fail-closed:
 * `config/capability-grants.json` is the governance-owned grant source
 * (ADR-0034 — Imperia). When it is absent, nothing is mounted and the previous
 * 404 behavior is unchanged. When present but empty, the same no-op applies.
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

export const CAPABILITY_GRANTS_FILE = "config/capability-grants.json";

/**
 * Owner canonique (bacId nettoyé) du handler agrégé Portfolio passé à la
 * façade dispatcher (M-006 T2-2 Lot A) : `removeByOwner("portfolio")` sur
 * le registre framework retire exactement cette surface capability.
 */
export const PORTFOLIO_CAPABILITY_OWNER = "portfolio";

/**
 * Pilot A routes. Paths mirror the BAC controller's public contract
 * (`/portfolio/vendables/{id}`, `/portfolio/vendables/search`) under the BAC
 * route prefix. Inputs are shaped for the capability executors; they never
 * carry an identity.
 */
export const PORTFOLIO_CAPABILITY_ROUTES: readonly CapabilityHttpRoute[] = [
  {
    method: "GET",
    // Reserved collection sub-paths (`search`, `export`, `import`) are not ids.
    path: /^\/api\/portfolio\/vendables\/(?!(?:search|export|import)$)([^/]+)$/u,
    capabilityId: "portfolio.vendable.read",
    callerApp: "mosaix.shell",
    buildInput: ({ params }) => ({ id: params["0"] ?? params.id ?? "" }),
  },
  {
    method: "POST",
    path: "/api/portfolio/vendables/search",
    capabilityId: "portfolio.vendable.search",
    callerApp: "mosaix.shell",
    buildInput: ({ body }) => {
      const criteria =
        body !== null && typeof body === "object" && "criteria" in body
          ? (body as { criteria?: unknown }).criteria
          : body;
      return { criteria: criteria ?? {} };
    },
  },
];

/**
 * Builds the kernel, registers the portfolio BAC through its public
 * composition contract, and applies the explicit grants. The kernel remains
 * the single authorization authority.
 */
export async function createPortfolioCapabilityKernel(
  db: DatabasePort,
  grants: readonly CapabilityGrant[],
): Promise<RuntimeKernel> {
  const { InMemoryMetrics, InMemoryTracer, RuntimeKernel } = await import("@mosaix/core");
  // Source path, like every BAC wiring in `bac-wiring.ts`: the package's `dist`
  // build does not include the frontend entry, so importing the package name
  // would fail at runtime. The Shell composes BAC sources.
  const {
    createPortfolioApp,
    OrmVendableRepository,
    OrmProposalRepository,
  } = await import("../../apps/portfolio/src/index.js");
  const { applyCapabilityGrants } = await import("@mosaix/server");

  // The pilot is a second, capability-only kernel. The platform has no
  // observability provider yet — the plugin context in `startMosaix` also
  // installs in-memory metrics/tracer explicitly. Supplying them here is
  // mandatory: without options, `ObservabilityModule` raises
  // `ProductionInvariantViolation` under NODE_ENV=production, which
  // `wireBacDescriptors` catches and turns into "routes stay unmounted". The
  // governance pilot would then be silently disabled in production.
  // Metrics/traces are telemetry, not persisted business state, so the
  // in-memory guard's storage invariant does not apply to them.
  const kernel = new RuntimeKernel({}, {
    observability: {
      // eslint-disable-next-line no-restricted-syntax -- télémétrie volatile by-design, pas un stockage métier (ADR-0043 G3)
      metrics: new InMemoryMetrics(),
      // eslint-disable-next-line no-restricted-syntax -- télémétrie volatile by-design, pas un stockage métier (ADR-0043 G3)
      tracer: new InMemoryTracer(),
    },
  });
  // Mirror the BAC's own selector (`createVendableRepositoryFor`): the ORM
  // adapters are the single persistence implementation behind DatabasePort and
  // absorb dialect differences (PostgreSQL identifier folding included), so the
  // pilot reads the same rows as the rest of the platform.
  // Registration tenant is neutral: the kernel authorizes against the
  // per-request tenant supplied by the HTTP surface, never this one.
  await createPortfolioApp(kernel, { organizationId: "default" }, {
    vendableRepository: () => new OrmVendableRepository(db),
    proposalRepository: () => new OrmProposalRepository(db),
  });
  applyCapabilityGrants(kernel.permissions, grants);
  return kernel;
}

/**
 * Tenant of the authorization decision, taken from the host context only.
 *
 * The `"default"` fallback lives in exactly one place (`resolveTenantId()` in
 * `src/shell/tenant-context.ts`, configured by `MOSAIX_TENANT_ID`). Repeating it
 * here would silently map a missing tenant onto the `default` grants — an
 * authorization path must never coerce. An absent tenant becomes an empty
 * `organizationId`, which `verifyExecutionScope` rejects (fail-closed).
 */
export function resolveCapabilityTenant(
  context: ApiDispatcherContext,
): { organizationId: string } {
  return { organizationId: context.tenantId ?? "" };
}

/**
 * Principal proven by the shell session. An anonymous request yields none, so
 * the kernel only sees `callerApp` — a label the pilot grants never match.
 */
export function resolveCapabilityPrincipal(
  context: ApiDispatcherContext,
): { userId: string; roles: string[] } | undefined {
  if (context.isAuthenticated === false) return undefined;
  if (!context.currentUser?.id) return undefined;
  return {
    userId: context.currentUser.id,
    roles: [context.currentUser.role],
  };
}

/**
 * Creates the handler, with principal/tenant resolved from the dispatcher
 * context. An anonymous request yields no principal: the kernel then falls
 * back to `callerApp`, which the pilot grants never match — fail-closed.
 */
export async function createPortfolioCapabilityHandler(
  db: DatabasePort,
  grants: readonly CapabilityGrant[],
): Promise<CapabilityHttpHandler<ApiDispatcherContext>> {
  const { createCapabilityHttpHandler } = await import("@mosaix/server");
  const kernel = await createPortfolioCapabilityKernel(db, grants);

  return createCapabilityHttpHandler<ApiDispatcherContext>({
    executeCapability: kernel.executeCapability.bind(kernel),
    routes: PORTFOLIO_CAPABILITY_ROUTES,
    resolveTenant: resolveCapabilityTenant,
    resolvePrincipal: resolveCapabilityPrincipal,
  });
}

let wired = false;

/**
 * M-006 T2-2 lot B : `true` quand la surface Portfolio est montée sur le
 * registre (sentinel du wire ci-dessous).
 */
export function isPortfolioCapabilityWired(): boolean {
  return wired;
}

/**
 * M-006 T2-2 lot B : remet le sentinel `wired` à `false` pour autoriser un
 * remontage par `wirePortfolioCapabilityHttpSurface` (qui re-vérifie alors
 * les mêmes conditions qu'au boot : fichier de grants présent et non vide).
 * Le retrait du handler lui-même relève du registre (`removeByOwner`).
 */
export function resetPortfolioCapabilityWiredFlag(): void {
  wired = false;
}

export interface CapabilityHttpWiringOptions {
  /** Override the grants file (tests, alternative deployments). */
  readonly grantsPath?: string;
  /** Override the mount sink (tests); defaults to the project route registry. */
  readonly mount?: (
    handler: CapabilityHttpHandler<ApiDispatcherContext>,
  ) => void;
}

/**
 * Mounts the pilot routes on the single `apiRouteRegistry` when — and only
 * when — a governance-owned grants file exists with at least one entry.
 *
 * Returns whether the surface was mounted. No grants file = no mount, so the
 * default deployment behavior is untouched.
 */
export async function wirePortfolioCapabilityHttpSurface(
  db: DatabasePort,
  options: CapabilityHttpWiringOptions = {},
): Promise<boolean> {
  if (wired && options.grantsPath === undefined) return true;

  const grantsPath = options.grantsPath ?? join(process.cwd(), CAPABILITY_GRANTS_FILE);
  if (!existsSync(grantsPath)) return false;

  const { loadCapabilityGrants } = await import("@mosaix/server");
  const grants = await loadCapabilityGrants(grantsPath);
  if (grants.length === 0) return false;

  const handler = await createPortfolioCapabilityHandler(db, grants);
  if (options.mount) {
    options.mount(handler);
  } else {
    const { apiRouteRegistry } = await import("./api-dispatcher.js");
    apiRouteRegistry.register(handler, PORTFOLIO_CAPABILITY_OWNER);
  }

  wired = true;
  return true;
}
