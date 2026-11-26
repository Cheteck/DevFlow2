/**
 * @mosaix/shell — SSR authentication context (AUTH-07 step 1).
 *
 * Discriminated request identity for server-side rendering. The anonymous
 * state is explicit — never a default `UserProfile` standing in for a
 * session. Real sessions resolve via `SessionResolver` (@mosaix/auth
 * primitive); demo personas only exist when demo mode is explicitly on.
 *
 * This module resolves identity. It never renders HTML and never touches
 * authorization (permissions are evaluated at protected operations, not
 * for navbar display).
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import { isDemoMode } from "@mosaix/support";
import { getSharedAuthComposition } from "../../bootstrap/auth-composition.js";
import {
  USER_PROFILES,
  type UserProfile,
} from "./profiles.js";

export type SsrAuthContext =
  | { kind: "anonymous" }
  | {
      kind: "authenticated";
      session: { sessionId: string; identityId: string; expiresAt: string };
      profile: UserProfile;
    }
  | { kind: "demo"; profile: UserProfile };

export function readOpaqueSessionId(req: http.IncomingMessage): string | null {
  const cookieHeader = req.headers.cookie || "";
  const match = cookieHeader.match(/__Host-mosaix_session=([^;]+)/);
  const raw = match?.[1]?.trim();
  return raw ? raw : null;
}

function resolveDemoPersona(parsedUrl: URL, req: http.IncomingMessage): UserProfile {
  // Demo persona: resolved through project composition root / Runtime.
  // No hardcoded IJIDeals profiles in the autonomous Shell.
  const roleQuery = parsedUrl.searchParams.get("role") || parsedUrl.searchParams.get("user");
  if (roleQuery) {
    return {
      id: "demo-user",
      name: "Utilisateur Démo",
      handle: `@${roleQuery.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 12) || "compte"}`,
      role: "member",
      roleLabel: "Membre",
      badgeClass: "bg-blue-500/20 text-blue-300 border-blue-500/30",
      avatar: "👤",
      allowedBacs: [],
      permissions: [],
    };
  }
  // Fallback: neutral local profile (access level matches member, no fake name/handle)
  return {
    id: "local-user",
    name: "Utilisateur local",
    handle: "@local",
    role: "member",
    roleLabel: "Membre",
    badgeClass: "bg-blue-500/20 text-blue-300 border-blue-500/30",
    avatar: "👤",
    allowedBacs: [],
    permissions: [],
  };
}

/**
 * Identity facts needed to project a real session into a display profile.
 * Sourced from the identity row (not a cookie, not the URL).
 */
export interface AuthenticatedIdentityProfileSource {
  displayName?: string;
  email?: string;
  roles?: readonly string[];
}

/** Roles that map onto the platform-admin display profile. */
const PLATFORM_ADMIN_ROLE_IDS = [
  "admin",
  "superadmin",
  "super-admin",
  "platform-admin",
  "platform_admin",
] as const;

function resolveProfileRole(
  roles: readonly string[],
): "member" | "moderator" | "admin" {
  if (roles.some((role) => (PLATFORM_ADMIN_ROLE_IDS as readonly string[]).includes(role))) {
    return "admin";
  }
  if (roles.includes("moderator")) return "moderator";
  return "member";
}

function resolveRoleLabel(roles: readonly string[]): string {
  if (roles.includes("superadmin") || roles.includes("super-admin")) {
    return "Superadmin";
  }
  if (roles.some((role) => (PLATFORM_ADMIN_ROLE_IDS as readonly string[]).includes(role))) {
    return "Administrateur";
  }
  if (roles.includes("moderator")) return "Modérateur";
  return "Membre";
}

function resolveDisplayName(
  identityId: string,
  identity?: AuthenticatedIdentityProfileSource,
): { name: string; handle: string } {
  const short =
    identityId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12) || "compte";
  const raw = identity?.displayName?.trim() || identity?.email?.split("@")[0]?.trim();
  if (!raw) return { name: "Mon compte", handle: `@${short}` };
  const slug =
    raw
      .toLowerCase()
      .replace(/[^a-z0-9_.-]+/g, "-")
      .replace(/^-+|-+$/g, "") || short;
  return { name: raw, handle: `@${slug}` };
}

/**
 * Transitional authenticated display profile, derived from the server-side
 * session record plus the identity row (roles/display name/email). The role
 * projection is presentation only — authorization stays in
 * `resolveBacAccess()` / the Runtime, never in this profile.
 */
export function toAuthenticatedDisplayProfile(
  identityId: string,
  identity?: AuthenticatedIdentityProfileSource,
): UserProfile {
  const roles = identity?.roles ?? [];
  const profileRole = resolveProfileRole(roles);
  const { name, handle } = resolveDisplayName(identityId, identity);
  // Build display profile from identity row data; no hardcoded IJIDeals profiles.
  const defaultProfile: UserProfile = {
    id: "",
    name: "Utilisateur",
    handle: "@user",
    role: "member",
    roleLabel: "Membre",
    badgeClass: "bg-blue-500/20 text-blue-300 border-blue-500/30",
    avatar: "👤",
    allowedBacs: [],
    permissions: [],
  };
  return {
    ...defaultProfile,
    id: identityId,
    name,
    handle,
    role: profileRole,
    roleLabel: resolveRoleLabel(roles),
    ...(identity?.email ? { email: identity.email } : {}),
  };
}

export interface SsrAuthResolverDeps {
  resolveSession?: (sessionId: string) => Promise<{
    sessionId: string;
    identityId: string;
    expiresAt: string;
  } | null>;
  /**
   * Identity lookup used to project roles/display name into the display
   * profile. Optional: when absent (or failing) the neutral member profile
   * is used — never a privilege upgrade.
   */
  resolveIdentity?: (
    identityId: string,
  ) => Promise<AuthenticatedIdentityProfileSource | null>;
  demoMode?: () => boolean;
}

/**
 * Single per-request identity resolution for SSR pages. Precedence:
 * valid real session > demo persona (demo mode only) > anonymous.
 */
export async function buildSsrAuthContext(
  req: http.IncomingMessage,
  parsedUrl: URL,
  deps: SsrAuthResolverDeps = {},
): Promise<SsrAuthContext> {
  const resolveSession =
    deps.resolveSession ??
    (async (sessionId: string) => {
      // NOTE: resolved through the shared composition's SessionManager
      // (already loaded by this process via auth routes) with explicit
      // expiry/revocation checks — not via a direct SessionResolver import,
      // to keep the SSR hot path on proven-working module graph.
      const { sessionManager } = getSharedAuthComposition();
      // A store failure must never resolve to an authenticated context.
      // Fail closed to anonymous; the outage stays visible in server logs.
      const session = await sessionManager.get(sessionId).catch((err: unknown) => {
        console.error("[ssr-auth] session store failure, failing closed:", err);
        return null;
      });
      if (!session) return null;
      if (sessionManager.isExpired(session)) return null;
      if (sessionManager.isRevoked(session)) return null;
      return {
        sessionId: session.id,
        identityId: session.identityId,
        expiresAt: session.expiresAt,
      };
    });
  const demoMode = deps.demoMode ?? isDemoMode;

  const sessionId = readOpaqueSessionId(req);
  if (sessionId) {
    // Any resolver failure (store down, malformed record, forged id) maps
    // to anonymous. A resolution error must never become an authenticated
    // context, nor crash a public page into a 500.
    try {
      const session = await resolveSession(sessionId);
      if (session) {
        // Roles come from the identity row, via an injected lookup. A
        // lookup failure falls back to the neutral member profile (no
        // privilege upgrade, page still renders).
        let identityProfile: AuthenticatedIdentityProfileSource | null = null;
        if (deps.resolveIdentity) {
          try {
            identityProfile = await deps.resolveIdentity(session.identityId);
          } catch (err) {
            console.error(
              "[ssr-auth] identity resolution failure, using neutral profile:",
              err,
            );
          }
        }
        return {
          kind: "authenticated",
          session,
          profile: toAuthenticatedDisplayProfile(
            session.identityId,
            identityProfile ?? undefined,
          ),
        };
      }
    } catch (err) {
      console.error("[ssr-auth] session resolution failure, failing closed:", err);
    }
    // Invalid/expired/revoked/forged session → fall through to demo or
    // anonymous. Never upgrade to an authenticated state here.
  }

  if (demoMode()) {
    return { kind: "demo", profile: resolveDemoPersona(parsedUrl, req) };
  }
  return { kind: "anonymous" };
}
