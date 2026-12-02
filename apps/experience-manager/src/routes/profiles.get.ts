/**
 * Routes d'administration Experience (Phase 6).
 *
 * SRP : exposition read-only des profils et preview via le moteur.
 * INV-EXP-007 : aucune décision de permission ici — l'autorisation est reçue
 * du middleware admin du serveur, exactement comme `platform-theme-routes.ts`.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  BUILT_IN_PROFILES,
  ProfileValidator,
  createExperienceResolver,
  createProfileRegistry,
} from "@mosaix/experience-engine";
import type { CompositionSnapshot } from "@mosaix/contracts";

const registry = createProfileRegistry({ defaults: BUILT_IN_PROFILES });
const validator = new ProfileValidator();
const resolver = createExperienceResolver(registry);

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function isAdmin(role: string | undefined): boolean {
  return role === "admin";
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

export async function handleProfilesGet(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  role?: string,
): Promise<boolean> {
  if (url.pathname !== "/api/admin/experience/profiles") return false;
  if (!isAdmin(role)) {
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
    profiles: registry.list().map((profile) => ({
      id: profile.id,
      version: profile.version,
      name: profile.name,
      description: profile.description,
      capabilities: profile.capabilities,
      valid: validator.validate(profile).valid,
    })),
  });
  return true;
}

export async function handlePreviewPost(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  role?: string,
): Promise<boolean> {
  if (url.pathname !== "/api/admin/experience/preview") return false;
  if (!isAdmin(role)) {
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
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    const body =
      raw.length > 0 ? (JSON.parse(raw) as { profileId?: string }) : {};
    const profileId =
      typeof body.profileId === "string" ? body.profileId : "enterprise";
    const result = resolver.resolve({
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
