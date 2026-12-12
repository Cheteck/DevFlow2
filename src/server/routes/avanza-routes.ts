/**
 * @server/routes - Avenza API surface.
 *
 * Expose le contrôleur événements du BAC Avenza (monté sur le Router SDK
 * par `src/server/avanza-api-wiring.ts`) sous `/api/avanza/*`, même patron
 * que `booking-routes.ts` / `solidarity-routes.ts` : principal construit
 * uniquement depuis le contexte authentifié du serveur (permissions
 * effectives = profil ∪ grants), écritures refusées aux invités (401).
 * Les lectures restent filtrées par les AccessPolicy du service Avenza.
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import type { HttpRequest, HttpResponse, Router } from "@mosaix/http";
import type { UserProfile } from "../../shell/profiles.js";
import { resolveEffectivePermissions } from "../effective-permissions.js";
import { readLimitedJson } from "../utils/safe-body-parser.js";

export interface AvanzaRouteDeps {
  currentUser: UserProfile;
  tenantId?: string;
  isAuthenticated?: boolean;
  router: Router;
  /** Export ICS d'un événement visible (grille/ICS) — intercepté avant le router. */
  resolveEventIcs?: (
    eventId: string,
    actor: { actorType: string; actorId: string; actorOrigin?: string } | null,
  ) => Promise<string>;
}

function sendJson(res: http.ServerResponse, response: HttpResponse): void {
  const headers: Record<string, string | number> = {
    "Content-Type": "application/json; charset=utf-8",
    ...(response.headers ?? {}),
  };
  // Corps texte brut (pages HTML de contenu négocié, ex. publications) :
  // jamais re-sérialisé en chaîne JSON — même patron que booking-routes.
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
  deps: AvanzaRouteDeps,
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

export async function handleAvanzaRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: AvanzaRouteDeps,
): Promise<boolean> {
  if (!parsedUrl.pathname.startsWith("/api/avanza/")) {
    return false;
  }
  // Export iCalendar d'un événement (grille/ICS) : résolu à la visibilité près,
  // 404 générique si invisible — avant le router (aucune route /ics dans le BAC).
  const icsMatch = /^\/api\/avanza\/events\/([^/]+)\/ics$/.exec(parsedUrl.pathname);
  if (icsMatch && req.method === "GET" && deps.resolveEventIcs) {
    const actor =
      deps.isAuthenticated === true && deps.currentUser
        ? {
            actorType: "individual",
            actorId: deps.currentUser.id,
            actorOrigin: "citadelle",
          }
        : null;
    try {
      const ics = await deps.resolveEventIcs(decodeURIComponent(icsMatch[1]!), actor);
      res.writeHead(200, {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="avanza-${icsMatch[1]}.ics"`,
      });
      res.end(ics);
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name === "EventNotVisibleError" || name === "EventNotFoundError") {
        sendJson(res, { statusCode: 404, body: { error: "Not Found" } });
      } else {
        sendJson(res, { statusCode: 500, body: { error: "Internal Server Error" } });
      }
    }
    return true;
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
