/**
 * @server/routes — TEMPORARY theme palette switch (dev convenience).
 *
 * Lets the current user preview ANY theme discovered in `themes/` in real time.
 * The choice is stored in a plain `mosaix_theme_id` cookie and applied at the
 * HIGHEST priority during theme resolution (see `src/start.ts`), above the
 * space / database / environment hierarchy. No database write, no admin role.
 *
 * Endpoints:
 * - GET    /api/theme/palette            → active id + discoverable themes
 * - POST   /api/theme/palette?themeId=X  → persist choice in cookie
 * - DELETE /api/theme/palette            → clear override (back to normal)
 *
 * TO REMOVE THIS FEATURE: delete this file, its registration in
 * `api-dispatcher.ts`, the cookie override block in `start.ts`, the header
 * `<select id="mosaix-theme-palette">` in `bac-page.ts`, and the
 * `setThemePalette` + populate block in `shell-client-scripts.ts`.
 */
import type * as http from "node:http";
import type { URL } from "node:url";
import { themeCatalogueCache } from "../../themes/theme-catalogue-cache.js";
import {
  getActiveThemeId,
  renderThemeStyleTag,
} from "../../shell/theme/theme-bridge.js";

const THEME_COOKIE = "mosaix_theme_id";

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: Record<string, unknown>,
): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

export async function handleThemePaletteRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
): Promise<boolean> {
  if (parsedUrl.pathname !== "/api/theme/palette") {
    return false;
  }

  // GET: active theme + catalogue for the selector.
  if (req.method === "GET") {
    const entries = await themeCatalogueCache.getCatalogEntries();
    sendJson(res, 200, {
      success: true,
      activeThemeId: getActiveThemeId(),
      themes: entries.map((entry) => ({
        id: entry.id,
        name: entry.name,
        primaryColor: entry.primaryColor,
        backgroundColor: entry.backgroundColor,
      })),
    });
    return true;
  }

  // POST: persist the temporary choice as a cookie.
  if (req.method === "POST") {
    const themeId = parsedUrl.searchParams.get("themeId") ?? "";
    if (!themeId || !(await themeCatalogueCache.exists(themeId))) {
      sendJson(res, 400, {
        success: false,
        error: `Thème "${themeId}" inconnu dans themes/`,
      });
      return true;
    }
    // Render the FULL theme style tag (light + dark + --color-* mappings) for
    // the selected theme so the client can swap it in without a page reload.
    const themeInfo = await themeCatalogueCache.getById(themeId);
    const styleTag = themeInfo
      ? renderThemeStyleTag("light", themeInfo.manifest)
      : "";
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Set-Cookie": `${THEME_COOKIE}=${themeId}; Path=/; Max-Age=31536000; SameSite=Lax`,
    });
    res.end(JSON.stringify({ success: true, themeId, styleTag }));
    return true;
  }

  // DELETE: clear the override and fall back to normal resolution.
  if (req.method === "DELETE") {
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Set-Cookie": `${THEME_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`,
    });
    res.end(JSON.stringify({ success: true }));
    return true;
  }

  sendJson(res, 405, { success: false, error: "Méthode non supportée" });
  return true;
}
