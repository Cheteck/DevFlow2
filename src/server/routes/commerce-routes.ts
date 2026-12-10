/**
 * @server/routes — Commerce API surface.
 *
 * Expose le contrôleur du BAC Commerce (monté sur le Router SDK par
 * `src/server/commerce-api-wiring.ts`) sous `/api/commerce/*` sans importer
 * ses couches internes : le Shell traduit (req, res, parsedUrl, ctx) -> SDK
 * HttpRequest/HttpResponse, même patron que `solara-routes.ts`.
 *
 * Le principal est construit uniquement depuis le contexte authentifié du
 * serveur — jamais depuis le body. Invité : les écritures sont refusées
 * (401) avant dispatch ; le Router SDK ne connaît pas `:param`, `params.id`
 * est dérivé du dernier segment du chemin ici (seul endroit).
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import type { HttpRequest, HttpResponse, Router } from "@mosaix/http";
import type { UserProfile } from "../../shell/profiles.js";
import { resolveEffectivePermissions } from "../effective-permissions.js";
import { readLimitedJson } from "../utils/safe-body-parser.js";

export interface CommerceRouteDeps {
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
  const data = response.body === undefined ? "" : JSON.stringify(response.body);
  headers["Content-Length"] = Buffer.byteLength(data, "utf-8");
  res.writeHead(response.statusCode, headers);
  res.end(data);
}

async function toHttpRequest(
  req: http.IncomingMessage,
  parsedUrl: URL,
  deps: CommerceRouteDeps,
): Promise<HttpRequest> {
  const method = req.method ?? "GET";
  const body =
    method === "GET" || method === "HEAD" ? undefined : await readLimitedJson(req).catch(() => undefined);
  const segments = parsedUrl.pathname.split("/").filter(Boolean);
  const last = segments[segments.length - 1] ?? "";
  const params: Record<string, string> =
    (parsedUrl.pathname.startsWith("/api/commerce/orders/") && last && last !== "orders") ||
    (parsedUrl.pathname.startsWith("/api/commerce/cart/items/") && last && last !== "items")
      ? { id: decodeURIComponent(last) }
      : {};
  return {
    method,
    path: parsedUrl.pathname,
    headers: req.headers as Record<string, string>,
    query: Object.fromEntries(parsedUrl.searchParams),
    params,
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

/**
 * Dispatches one `/api/commerce/*` request to the BAC's mounted Router.
 * Returns `false` when the path is not under the prefix so the registry can
 * continue with the next handler.
 */
export async function handleCommerceRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: CommerceRouteDeps,
): Promise<boolean> {
  if (!parsedUrl.pathname.startsWith("/api/commerce/")) {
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
