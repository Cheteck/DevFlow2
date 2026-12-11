/**
 * @server/routes — Solidarity API surface.
 *
 * Expose les routes HTTP du BAC Solidarity (montées sur le Router SDK par
 * `src/server/solidarity-api-wiring.ts`) sous `/api/solidarity/*`, même
 * patron que `booking-routes.ts`/`commerce-routes.ts` : principal construit
 * uniquement depuis le contexte authentifié du serveur, écritures refusées
 * aux invités (401). Les routes gardées du BAC appliquent ensuite leurs
 * permissions fines (Guard solidarity:<action>:tenant).
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import type { HttpRequest, HttpResponse, Router } from "@mosaix/http";
import type { UserProfile } from "../../shell/profiles.js";
import { resolveEffectivePermissions } from "../effective-permissions.js";
import { readLimitedJson } from "../utils/safe-body-parser.js";

export interface SolidarityRouteDeps {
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
  deps: SolidarityRouteDeps,
): Promise<HttpRequest> {
  const method = req.method ?? "GET";
  const body =
    method === "GET" || method === "HEAD" ? undefined : await readLimitedJson(req).catch(() => undefined);
  return {
    method,
    path: parsedUrl.pathname,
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

export async function handleSolidarityRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: SolidarityRouteDeps,
): Promise<boolean> {
  if (!parsedUrl.pathname.startsWith("/api/solidarity/")) {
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
