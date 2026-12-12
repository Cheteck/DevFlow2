/**
 * @server/routes — Spaces API surface (routeur du BAC).
 *
 * Délègue au routeur Spaces câblé (`createSpacesWiredRouter`) UNIQUEMENT
 * les chemins qu'il possède : liste des Spaces (gardée côté contrôleur
 * BAC), templates, capabilities courtes et members. Les chemins longs
 * `/api/spaces/{id}/proposals|profile|capabilities` et la création
 * `POST /api/spaces` restent aux handlers racine enregistrés avant cette
 * entrée (6b–6e) : ce traducteur retourne `false` pour tout le reste.
 *
 * Même patron que `booking-routes.ts` : principal construit uniquement
 * depuis le contexte authentifié du serveur (permissions effectives
 * gouvernées incluses — c'est elles qui portent
 * `spaces:space:manage:tenant` / `spaces:module:toggle:tenant`).
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import type { HttpRequest, HttpResponse, Router } from "@mosaix/http";
import type { UserProfile } from "../../shell/profiles.js";
import { resolveEffectivePermissions } from "../effective-permissions.js";
import { readLimitedJson } from "../utils/safe-body-parser.js";

export interface SpacesApiRouteDeps {
  currentUser: UserProfile;
  tenantId?: string;
  isAuthenticated?: boolean;
  router: Router;
}

const BAC_OWNED_PATHS = new Set([
  "/api/spaces",
  "/api/spaces/templates",
  "/api/spaces/capabilities",
  "/api/spaces/members",
]);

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

async function toHttpRequest(
  req: http.IncomingMessage,
  parsedUrl: URL,
  deps: SpacesApiRouteDeps,
): Promise<HttpRequest> {
  const method = req.method ?? "GET";
  const body =
    method === "GET" || method === "HEAD" ? undefined : await readLimitedJson(req).catch(() => undefined);
  return {
    method,
    // Retrait du préfixe public /api : les routes du BAC vivent sous /spaces…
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

export async function handleSpacesApiRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: SpacesApiRouteDeps,
): Promise<boolean> {
  if (!BAC_OWNED_PATHS.has(parsedUrl.pathname)) {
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
