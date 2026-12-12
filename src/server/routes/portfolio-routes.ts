/**
 * @server/routes — Portfolio API surface (hors médias).
 *
 * Expose le contrôleur Portfolio complet (monté sur le Router du BAC par
 * `src/server/portfolio-api-wiring.ts`) sous `/api/portfolio/*`, même
 * patron que `booking-routes.ts` : principal construit uniquement depuis
 * le contexte authentifié du serveur (permissions effectives gouvernées
 * incluses), écritures refusées aux invités (401).
 *
 * Le préfixe `/api` est retiré avant routage : les routes du BAC sont
 * déclarées `/portfolio/…`. Les chemins média
 * (`/api/portfolio/vendables/{id}/media…`) restent la propriété exclusive
 * de `portfolio-media-routes.ts` (body multipart) : ce handler les laisse
 * passer (`false`) pour ne jamais les traiter en JSON.
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import type { HttpRequest, HttpResponse, Router } from "@mosaix/http";
import type { UserProfile } from "../../shell/profiles.js";
import { resolveEffectivePermissions } from "../effective-permissions.js";
import { readLimitedJson } from "../utils/safe-body-parser.js";

export interface PortfolioRouteDeps {
  currentUser: UserProfile;
  tenantId?: string;
  isAuthenticated?: boolean;
  router: Router;
}

function sendJson(res: http.ServerResponse, response: HttpResponse): void {
  const headers: Record<string, string | number> = {
    "Content-Type": "application/json; charset=utf-8",
    ...(response.headers ?? {}),
  };
  const data =
    response.body === undefined
      ? ""
      : typeof response.body === "string"
        ? response.body
        : JSON.stringify(response.body);
  headers["Content-Length"] = Buffer.byteLength(data, "utf-8");
  res.writeHead(response.statusCode, headers);
  res.end(data);
}

/** Chemins média : propriété exclusive de `portfolio-media-routes.ts`. */
function isMediaPath(pathname: string): boolean {
  return /^\/api\/portfolio\/vendables\/[^/]+\/media(\/|$)/u.test(pathname);
}

async function toHttpRequest(
  req: http.IncomingMessage,
  parsedUrl: URL,
  deps: PortfolioRouteDeps,
): Promise<HttpRequest> {
  const method = req.method ?? "GET";
  const body =
    method === "GET" || method === "HEAD" ? undefined : await readLimitedJson(req).catch(() => undefined);
  return {
    method,
    // Retrait du préfixe public /api : les routes du BAC vivent sous /portfolio/…
    path: parsedUrl.pathname.replace(/^\/api/u, ""),
    headers: req.headers as Record<string, string>,
    query: Object.fromEntries(parsedUrl.searchParams),
    params: {},
    body,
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

export async function handlePortfolioRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: PortfolioRouteDeps,
): Promise<boolean> {
  if (!parsedUrl.pathname.startsWith("/api/portfolio/")) {
    return false;
  }
  if (isMediaPath(parsedUrl.pathname)) {
    return false;
  }
  if (req.method !== "GET" && deps.isAuthenticated !== true) {
    sendJson(res, { statusCode: 401, body: { error: "Authentication required" } });
    return true;
  }
  const httpReq = await toHttpRequest(req, parsedUrl, deps);
  const response = await deps.router.handle(httpReq);
  sendJson(res, response);
  return true;
}
