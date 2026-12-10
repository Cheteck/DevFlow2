/**
 * @server/routes — Portfolio media API surface (ADR-0054 Media-1).
 *
 * Expose UNIQUEMENT les trois handlers média du PortfolioController
 * (uploadMedia, deleteMedia, reorderMedia) sous le préfixe public
 * `/api/portfolio/vendables/…`. Le préfixe `/api/` est imposé par le
 * dispatcher (`dispatchApiRequest` ne route vers les handlers API que sur
 * `/api/*`) ; l'adaptateur traduit le path public vers la forme attendue
 * par le contrôleur (`/portfolio/vendables/{id}/media…`, ses entrées/sorties
 * exactes : id et mediaId extraits du path, body multipart ou JSON).
 *
 * Le routeur Portfolio complet n'est jamais monté : chaque handler est
 * appelé directement, comme `imperia-routes.ts` appelle son contrôleur.
 * L'autorisation reste celle du contrôleur (`Guard.authorize`, permission
 * `portfolio:vendable:write:platform`) : le principal est construit
 * uniquement depuis le contexte serveur authentifié (règle Solara) —
 * invité ou tenant non résolu => principal absent => refus 401 par la
 * garde existante. Aucune permission n'est inventée ici : celles du profil
 * de session sont transmises telles quelles (aucun grant gouverné
 * `write` n'existe dans `config/capability-grants.json`).
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import type { HttpRequest, HttpResponse } from "@mosaix/http";
import type { PortfolioController } from "../../../apps/portfolio/src/composition-root.js";
import type { UserProfile } from "../../shell/profiles.js";
import { readLimitedBody, readLimitedJson } from "../utils/safe-body-parser.js";

export interface PortfolioMediaRouteDeps {
  currentUser: UserProfile;
  tenantId?: string;
  isAuthenticated?: boolean;
  controller: PortfolioController;
}

const PUBLIC_PREFIX = "/api/portfolio/vendables/";
/** Upload ceiling: the media service itself rejects files over 10 MB. */
const MULTIPART_MAX_BYTES = 12 * 1024 * 1024;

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

function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

interface MediaRouteMatch {
  kind: "upload" | "delete" | "reorder";
  vendableId: string;
  mediaId?: string;
}

function matchMediaRoute(method: string, pathname: string): MediaRouteMatch | null {
  if (!pathname.startsWith(PUBLIC_PREFIX)) return null;
  const segments = pathname
    .substring(PUBLIC_PREFIX.length)
    .split("/")
    .filter((s) => s.length > 0)
    .map(decodeSegment);
  if (segments.some((s) => s === null)) return null;
  const parts = segments as string[];
  if (parts.length < 2) return null;
  const [vendableId, marker, ...rest] = parts as [string, string, ...string[]];
  if (!vendableId || vendableId.trim().length === 0 || marker !== "media") return null;

  const verb = method.toUpperCase();
  if (verb === "POST" && rest.length === 0) {
    return { kind: "upload", vendableId };
  }
  if (verb === "PATCH" && rest.length === 1 && rest[0] === "reorder") {
    return { kind: "reorder", vendableId };
  }
  if (verb === "DELETE" && rest.length === 1 && rest[0]) {
    return { kind: "delete", vendableId, mediaId: rest[0] };
  }
  return null;
}

/**
 * Dispatches one Portfolio media request to the controller handler.
 * Returns `false` when the path/method is not one of the three media
 * routes so the registry can continue (honest 404 downstream).
 */
export async function handlePortfolioMediaRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: PortfolioMediaRouteDeps,
): Promise<boolean> {
  const match = matchMediaRoute(req.method ?? "GET", parsedUrl.pathname);
  if (!match) return false;

  const method = (req.method ?? "GET").toUpperCase();
  const enc = encodeURIComponent;
  const translatedPath =
    match.kind === "upload"
      ? `/portfolio/vendables/${enc(match.vendableId)}/media`
      : match.kind === "reorder"
        ? `/portfolio/vendables/${enc(match.vendableId)}/media/reorder`
        : `/portfolio/vendables/${enc(match.vendableId)}/media/${enc(match.mediaId ?? "")}`;

  // Upload carries a raw multipart body (the controller parses it);
  // reorder carries JSON. Anything else is rejected by the controller.
  const body =
    match.kind === "upload"
      ? await readLimitedBody(req, MULTIPART_MAX_BYTES).catch(() => undefined)
      : match.kind === "reorder"
        ? await readLimitedJson(req).catch(() => undefined)
        : undefined;

  const httpReq: HttpRequest = {
    method,
    path: translatedPath,
    headers: req.headers as Record<string, string>,
    query: Object.fromEntries(parsedUrl.searchParams),
    params: {},
    body,
    // Principal uniquement sur authentification strictement positive ET
    // tenant résolu par le serveur (règle Solara) : un invité n'en reçoit
    // jamais, et la garde du contrôleur refuse alors l'écriture (401).
    principal:
      deps.isAuthenticated === true && deps.tenantId && deps.currentUser
        ? {
            sub: deps.currentUser.id,
            tenantId: deps.tenantId,
            roles: [deps.currentUser.role],
            permissions: deps.currentUser.permissions,
          }
        : undefined,
  };

  const controller = deps.controller;
  const response =
    match.kind === "upload"
      ? await controller.uploadMedia(httpReq)
      : match.kind === "reorder"
        ? await controller.reorderMedia(httpReq)
        : await controller.deleteMedia(httpReq);
  sendJson(res, response);
  return true;
}
