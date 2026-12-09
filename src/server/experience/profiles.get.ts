/**
 * GET /api/admin/experience/profiles — catalogue read-only des profils Experience.
 *
 * Route serveur (ex-BAC `experience-manager`) : exposition read-only via le
 * moteur. INV-EXP-007 : aucune décision de permission ici — garde de
 * présentation `isExperienceAdmin` (rôle de session fourni par le dispatcher),
 * exactement comme `platform-theme-routes.ts`.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  experienceProfileRegistry,
  experienceProfileValidator,
  isExperienceAdmin,
} from "./engine.js";

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

export async function handleProfilesGet(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  role?: string,
): Promise<boolean> {
  if (url.pathname !== "/api/admin/experience/profiles") return false;
  if (!isExperienceAdmin(role)) {
    sendJson(res, 403, {
      success: false,
      error: "Privilèges d'administration requis",
    });
    return true;
  }
  if (req.method !== "GET") {
    sendJson(res, 405, { success: false, error: "Méthode non supportée" });
    return true;
  }
  sendJson(res, 200, {
    success: true,
    profiles: experienceProfileRegistry.list().map((profile) => ({
      id: profile.id,
      version: profile.version,
      name: profile.name,
      description: profile.description,
      capabilities: profile.capabilities,
      valid: experienceProfileValidator.validate(profile).valid,
    })),
  });
  return true;
}
