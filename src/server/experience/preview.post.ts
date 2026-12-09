/**
 * POST /api/admin/experience/preview — résolution d'un profil sans publication.
 *
 * Route serveur (ex-BAC `experience-manager`, handler séparé de
 * `profiles.get.ts`) : preview via le moteur, INV-EXP-007 — garde de
 * présentation `isExperienceAdmin`, aucune décision de permission locale.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { CompositionSnapshot } from "@mosaix/contracts";
import { previewExperienceResolver, isExperienceAdmin } from "./engine.js";

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function emptyComposition(): CompositionSnapshot {
  return {
    timestamp: 0,
    route: "/",
    context: { tenant: { id: "admin" } },
    surfaces: [],
    slots: [],
    activePlacementsBySlot: {},
    activeContributions: [],
    rejectedContributions: [],
    metrics: {
      registeredCount: 0,
      eligibleCount: 0,
      visibleCount: 0,
      activeCount: 0,
      rejectedCount: 0,
    },
  };
}

export async function handlePreviewPost(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  role?: string,
): Promise<boolean> {
  if (url.pathname !== "/api/admin/experience/preview") return false;
  if (!isExperienceAdmin(role)) {
    sendJson(res, 403, {
      success: false,
      error: "Privilèges d'administration requis",
    });
    return true;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { success: false, error: "Méthode non supportée" });
    return true;
  }
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk as Buffer));
    const raw = Buffer.concat(chunks).toString("utf8");
    const body =
      raw.length > 0 ? (JSON.parse(raw) as { profileId?: string }) : {};
    const profileId =
      typeof body.profileId === "string" ? body.profileId : "enterprise";
    const result = previewExperienceResolver.resolve({
      profileId,
      context: {
        composition: emptyComposition().context,
        capabilities: { supported: [], unsupported: [] },
      },
    });
    sendJson(res, 200, {
      success: true,
      preview: result.experience,
      valid: result.report.valid,
    });
  } catch (error) {
    sendJson(res, 400, {
      success: false,
      error: error instanceof Error ? error.message : "Preview invalide",
    });
  }
  return true;
}
