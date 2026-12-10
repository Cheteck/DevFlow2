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
import type { HttpRequest, HttpResponse, Router } from "@mosaix/http";
import type { CapabilityGrant } from "@mosaix/server";
import type { UserProfile } from "../../shell/profiles.js";
import { resolveEffectivePermissions } from "../effective-permissions.js";
import { readLimitedJson } from "../utils/safe-body-parser.js";

export interface SolaraRouteDeps {
  currentUser: UserProfile;
  tenantId?: string;
  isAuthenticated?: boolean;
  router: Router;
  /** Injectable pour les tests ; défaut = grants gouvernés du dépôt. */
  loadGrants?: () => Promise<readonly CapabilityGrant[]>;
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
            permissions: await resolveEffectivePermissions(deps),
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
