/**
 * @server/routes — User & Space Context Switching API Routes
 *
 * S2 : le cookie `mosaix_active_space` n'est qu'une sélection souhaitée. Pour
 * poser un Space actif, la route exige une session authentifiée puis demande
 * au BAC Spaces (via `SpaceContextPort`) de résoudre le candidat pour ce
 * principal. Inexistant, inaccessible ou autre tenant : `404` uniforme et
 * cookie effacé, sans jamais sélectionner un autre Space.
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import {
  buildActiveSpaceCookie,
  clearActiveSpaceCookie,
  hasSpaceContextPort,
  resolveSpaceContextForViewer,
} from "../../shell/space-context.js";

export interface UserAndSpaceRouteDeps {
  /** Vrai uniquement si la requête porte une session réelle. */
  readonly isAuthenticated?: boolean;
  /** Identité serveur du principal (jamais un champ du corps). */
  readonly principalId?: string;
}

function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  body: unknown,
  cookie?: string,
): void {
  if (cookie !== undefined) res.setHeader("Set-Cookie", cookie);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
  });
  res.end(JSON.stringify(body));
}

export async function handleUserAndSpaceRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: UserAndSpaceRouteDeps = {},
): Promise<boolean> {
  const pathname = parsedUrl.pathname;

  // Switch Space Context
  if (pathname === "/api/space/switch") {
    const requestedSpace = (parsedUrl.searchParams.get("spaceId") ?? "").trim();

    // Sélection vide ou explicite « none » : simple effacement de la sélection.
    if (requestedSpace === "" || requestedSpace === "none") {
      sendJson(res, 200, { success: true, spaceId: null }, clearActiveSpaceCookie());
      return true;
    }

    const principalId = deps.isAuthenticated ? deps.principalId?.trim() : undefined;
    if (!principalId) {
      sendJson(
        res,
        401,
        { success: false, error: "Authentication required" },
        clearActiveSpaceCookie(),
      );
      return true;
    }

    if (!hasSpaceContextPort()) {
      sendJson(
        res,
        503,
        { success: false, error: "Space resolution unavailable" },
        clearActiveSpaceCookie(),
      );
      return true;
    }

    const context = await resolveSpaceContextForViewer(requestedSpace, principalId);
    if (!context) {
      sendJson(
        res,
        404,
        { success: false, error: "Space not found" },
        clearActiveSpaceCookie(),
      );
      return true;
    }

    sendJson(
      res,
      200,
      { success: true, spaceId: context.id },
      buildActiveSpaceCookie(context.id),
    );
    return true;
  }

  return false;
}
