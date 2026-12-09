/**
 * @server/routes — Self-service account profile ("Compte" Citadelle).
 *
 * Only the authenticated subject may read or update their OWN identity.
 * The target is always `currentUser.id` (never a body-supplied id) so the
 * endpoint cannot be used for IDOR/BOLA against another account.
 *
 * Writes go through the IdentityStore port — raw SQL on the `identities`
 * table is forbidden outside the identity adapters (integrity conformance).
 *
 * Endpoints:
 * - GET   /api/user/profile → current displayName + email
 * - PATCH /api/user/profile → update displayName and/or email
 * - POST  /api/user/profile → same as PATCH (legacy/form fallback)
 * - GET   /api/user/export  → downloadable JSON export of the subject's data
 */
import type * as http from "node:http";
import type { URL } from "node:url";
import type { IdentityStore } from "@mosaix/ports-identity-store";
import type { UserProfile } from "../../shell/profiles.js";
import { readLimitedJson } from "../utils/safe-body-parser.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DISPLAY_NAME_MIN = 2;
const DISPLAY_NAME_MAX = 80;
const MAX_BODY_BYTES = 64 * 1024;

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: Record<string, unknown>,
): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function profilePayload(identity: {
  id: string;
  displayName?: string;
  email?: string;
  tenantId?: string;
  createdAt?: string;
}): Record<string, string> {
  return {
    id: identity.id,
    displayName: identity.displayName ?? "",
    email: identity.email ?? "",
    // Métadonnées de compte affichées par Citadelle (« Locataire »,
    // « Membre depuis »). Lecture seule : le PATCH ignore ces champs.
    tenantId: identity.tenantId ?? "",
    createdAt: identity.createdAt ?? "",
  };
}

export async function handleProfileRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  currentUser: UserProfile,
  identityStore?: IdentityStore,
): Promise<boolean> {
  if (
    parsedUrl.pathname !== "/api/user/profile" &&
    parsedUrl.pathname !== "/api/user/export"
  ) {
    return false;
  }

  if (!identityStore) {
    sendJson(res, 503, {
      success: false,
      error: "Le service d'identité est indisponible.",
    });
    return true;
  }

  // Self-only: always resolve the identity from the session projection.
  const identity = await identityStore.findById(currentUser.id).catch(() => null);

  // GET /api/user/export — real GDPR data export of what the platform holds
  // about the authenticated subject. Credentials and sessions are never
  // included; the response is a downloadable JSON attachment.
  if (parsedUrl.pathname === "/api/user/export") {
    if (req.method !== "GET") {
      sendJson(res, 405, {
        success: false,
        error: "Méthode non supportée.",
      });
      return true;
    }
    if (!identity) {
      sendJson(res, 401, {
        success: false,
        error: "Session non authentifiée.",
      });
      return true;
    }
    const payload = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      subject: {
        id: identity.id,
        tenantId: identity.tenantId,
        email: identity.email ?? "",
        displayName: identity.displayName ?? "",
        status: identity.status,
        createdAt: identity.createdAt,
        updatedAt: identity.updatedAt,
        externalIdentities: identity.externalIdentities ?? [],
        attributes: identity.attributes ?? {},
      },
    };
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="mosaix-account-${identity.id}.json"`,
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(payload, null, 2));
    return true;
  }

  if (req.method === "GET") {
    if (!identity) {
      sendJson(res, 401, {
        success: false,
        error: "Session non authentifiée.",
      });
      return true;
    }
    sendJson(res, 200, {
      success: true,
      profile: profilePayload(identity),
    });
    return true;
  }

  if (req.method === "PATCH" || req.method === "POST") {
    if (!identity) {
      sendJson(res, 401, {
        success: false,
        error: "Session non authentifiée.",
      });
      return true;
    }

    let body: { displayName?: unknown; email?: unknown };
    try {
      body = await readLimitedJson<{ displayName?: unknown; email?: unknown }>(
        req,
        MAX_BODY_BYTES,
      );
    } catch {
      sendJson(res, 400, {
        success: false,
        error: "Corps de requête invalide.",
      });
      return true;
    }

    const updates: { displayName?: string; email?: string } = {};

    if (body.displayName !== undefined) {
      const displayName =
        typeof body.displayName === "string" ? body.displayName.trim() : "";
      if (
        displayName.length < DISPLAY_NAME_MIN ||
        displayName.length > DISPLAY_NAME_MAX
      ) {
        sendJson(res, 400, {
          success: false,
          error: `Le nom d'affichage doit contenir entre ${DISPLAY_NAME_MIN} et ${DISPLAY_NAME_MAX} caractères.`,
        });
        return true;
      }
      updates.displayName = displayName;
    }

    if (body.email !== undefined) {
      const email =
        typeof body.email === "string" ? body.email.toLowerCase().trim() : "";
      if (!EMAIL_PATTERN.test(email)) {
        sendJson(res, 400, {
          success: false,
          error: "Adresse email invalide.",
        });
        return true;
      }
      if (email !== (identity.email ?? "").toLowerCase()) {
        const existing = await identityStore.findByEmail(email).catch(() => null);
        if (existing && existing.id !== identity.id) {
          sendJson(res, 409, {
            success: false,
            error: "Cette adresse email est déjà utilisée par un autre compte.",
          });
          return true;
        }
      }
      updates.email = email;
    }

    if (Object.keys(updates).length === 0) {
      sendJson(res, 400, {
        success: false,
        error: "Aucune modification fournie.",
      });
      return true;
    }

    const next = {
      ...identity,
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    try {
      await identityStore.update(next);
    } catch {
      sendJson(res, 500, {
        success: false,
        error: "Échec de la mise à jour du compte.",
      });
      return true;
    }

    sendJson(res, 200, {
      success: true,
      profile: profilePayload(next),
    });
    return true;
  }

  sendJson(res, 405, {
    success: false,
    error: "Méthode non supportée.",
  });
  return true;
}
