/**
 * @server/routes — Solara API surface.
 *
 * Expose le contrôleur du BAC Solara (monté sur le Router SDK par
 * `src/server/solara-api-wiring.ts`) sous `/api/solara/*` sans importer ses
 * couches internes : le Shell traduit (req, res, parsedUrl, ctx) -> SDK
 * HttpRequest/HttpResponse, même patron que `imperia-routes.ts`.
 *
 * Le principal est construit uniquement depuis le contexte authentifié du
 * serveur — jamais depuis le body ou les paramètres HTTP. Invité
 * (isAuthenticated false) : principal absent, les gardes du contrôleur
 * refusent les écritures (401) ; aucun auteur démo n'est persisté.
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import { join } from "node:path";
import type { HttpRequest, HttpResponse, Router } from "@mosaix/http";
import { PermissionRegistry } from "@mosaix/core";
import {
  applyCapabilityGrants,
  loadCapabilityGrants,
  type CapabilityGrant,
} from "@mosaix/server";
import { resolveGrantPrincipal, type PermissionString } from "@mosaix/types";
import type { UserProfile } from "../../shell/profiles.js";
import { readLimitedJson } from "../utils/safe-body-parser.js";

export interface SolaraRouteDeps {
  currentUser: UserProfile;
  tenantId?: string;
  isAuthenticated?: boolean;
  router: Router;
  /** Injectable pour les tests ; défaut = grants gouvernés du dépôt. */
  loadGrants?: () => Promise<readonly CapabilityGrant[]>;
}

const GRANTS_PATH = join(process.cwd(), "config", "capability-grants.json");
let grantsCache: Promise<readonly CapabilityGrant[]> | null = null;

function loadGrantsOnce(): Promise<readonly CapabilityGrant[]> {
  let pending = grantsCache;
  if (!pending) {
    // Un échec n'est jamais mis en cache définitivement : la tentative
    // suivante recharge le fichier gouverné.
    pending = loadCapabilityGrants(GRANTS_PATH).catch((err: unknown) => {
      grantsCache = null;
      throw err;
    });
    grantsCache = pending;
  }
  return pending;
}

/**
 * Permissions effectives du principal authentifié : celles du profil SSR
 * UNION les grants gouvernés (config/capability-grants.json) du tenant
 * serveur actif dont le sujet matche l'identité/rôle — jamais enrichies
 * pour un invité, et sans aucun ajout si le chargement échoue (fail-closed :
 * la garde du contrôleur refusra alors l'accès).
 */
async function effectivePermissions(
  deps: SolaraRouteDeps,
): Promise<string[]> {
  const base = deps.currentUser?.permissions ?? [];
  // Jamais d'enrichissement sans authentification strictement positive et
  // tenant résolu côté serveur : aucun fallback inventé ici.
  if (deps.isAuthenticated !== true || !deps.tenantId || !deps.currentUser) return base;
  try {
    const grants = await (deps.loadGrants ?? loadGrantsOnce)();
    const tenantId = deps.tenantId;
    const principal = resolveGrantPrincipal({
      userId: deps.currentUser.id,
      roles: [deps.currentUser.role],
    });
    const registry = new PermissionRegistry();
    applyCapabilityGrants(registry, grants);
    const candidates = [...new Set(grants.map((grant) => grant.permission))];
    const granted = candidates.filter((permission) =>
      registry.check(permission as PermissionString, { organizationId: tenantId }, principal),
    );
    return [...new Set([...base, ...granted])];
  } catch {
    return [...base];
  }
}

function sendJson(res: http.ServerResponse, response: HttpResponse): void {
  const headers: Record<string, string | number> = {
    "Content-Type": "application/json; charset=utf-8",
    ...(response.headers ?? {}),
  };
  const data =
    response.body === undefined ? "" : JSON.stringify(response.body);
  headers["Content-Length"] = Buffer.byteLength(data, "utf-8");
  res.writeHead(response.statusCode, headers);
  res.end(data);
}

async function toHttpRequest(
  req: http.IncomingMessage,
  parsedUrl: URL,
  deps: SolaraRouteDeps,
): Promise<HttpRequest> {
  const method = req.method ?? "GET";
  const body =
    method === "GET" || method === "HEAD"
      ? undefined
      : await readLimitedJson(req).catch(() => undefined);

  return {
    method,
    path: parsedUrl.pathname,
    headers: req.headers as Record<string, string>,
    query: Object.fromEntries(parsedUrl.searchParams),
    params: {},
    body,
    // Principal uniquement sur authentification strictement positive ET
    // tenant résolu par le serveur : un état indéterminé ne produit jamais
    // de principal (la demande retombe en lecture anonyme bornée du
    // contrôleur, et les écritures sont refusées par ses gardes).
    principal:
      deps.isAuthenticated === true && deps.tenantId && deps.currentUser
        ? {
            sub: deps.currentUser.id,
            tenantId: deps.tenantId,
            roles: [deps.currentUser.role],
            permissions: await effectivePermissions(deps),
          }
        : undefined,
  };
}

/**
 * Dispatches one `/api/solara/*` request to the BAC's mounted Router.
 * Returns `false` when the path is not an API path so the registry can
 * continue with the next handler (SSR pages `/solara` stay with the
 * descriptor).
 */
export async function handleSolaraRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: SolaraRouteDeps,
): Promise<boolean> {
  if (!parsedUrl.pathname.startsWith("/api/solara/")) {
    return false;
  }

  const httpReq = await toHttpRequest(req, parsedUrl, deps);
  const response = await deps.router.handle(httpReq);
  sendJson(res, response);
  return true;
}
