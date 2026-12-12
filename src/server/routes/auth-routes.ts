/**
 * src/server/routes/auth-routes.ts — Flagged HTTP Auth Bridge Endpoints (AUTH-06, AUTH-07).
 */

import { Router } from "@mosaix/sdk";
import type * as http from "node:http";
import type { URL } from "node:url";
import type { Session } from "@mosaix/contracts";
import type { AuthManager, SessionManager } from "@mosaix/auth";
import {
  isPasswordResetCapable,
  isPasswordRotationCapable,
} from "@mosaix/adapter-auth-local";
import type { IdentityStore } from "@mosaix/ports-identity-store";
import type { TokenStore } from "@mosaix/ports-token-store";
import type { EmailPort } from "@mosaix/ports-email";
import { ConsoleLogger } from "@mosaix/core";
import { getCookieValue } from "@mosaix/support";
import {
  buildSessionCookie,
  clearSessionCookie,
  SESSION_COOKIE_NAME,
} from "@mosaix/http";
import { strictRateLimiter } from "../../shell/rate-limiter.js";
import { SecurityGuard } from "../../shell/security-guard.js";
import { getSharedAuthComposition, type MfaLoginPort } from "../../../bootstrap/auth-composition.js";
import * as crypto from "node:crypto";

/**
 * Challenge MFA login (Shell) : après un mot de passe valide sur un compte
 * avec MFA enrôlée, aucune session n'est émise tant que le code TOTP n'a
 * pas été vérifié via le port MFA de la composition. Le pending challenge
 * lie la vérification au seul login déjà authentifié par mot de passe
 * (jamais à un userId fourni par le client).
 */
interface PendingMfaChallenge {
  identityId: string;
  tenantId: string;
  expiresAt: number;
}

const pendingMfaChallenges = new Map<string, PendingMfaChallenge>();
const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;

function createPendingMfaChallenge(identityId: string, tenantId: string): string {
  const challengeId = crypto.randomUUID();
  pendingMfaChallenges.set(challengeId, {
    identityId,
    tenantId,
    expiresAt: Date.now() + MFA_CHALLENGE_TTL_MS,
  });
  return challengeId;
}

function getPendingMfaChallenge(challengeId: string): PendingMfaChallenge | null {
  const pending = pendingMfaChallenges.get(challengeId);
  if (!pending) return null;
  if (pending.expiresAt <= Date.now()) {
    pendingMfaChallenges.delete(challengeId);
    return null;
  }
  return pending;
}

type MfaLoginDecision =
  | { kind: "none" }
  | { kind: "challenge"; challengeId: string }
  | { kind: "unavailable" };

/**
 * Révoque les sessions créées pendant ce login (depuis `sinceMs`) pour
 * l'identité : le provider local en crée une avant le challenge
 * AuthManager, AuthManager une seconde — aucune ne doit survivre tant que
 * le second facteur n'est pas vérifié. Les sessions antérieures (autres
 * appareils) sont préservées.
 */
async function revokeRecentLoginSessions(
  sessionManager: Pick<SessionManager, "revoke" | "listActiveForIdentity">,
  identityId: string,
  sinceMs: number,
  sessionIdToRevoke?: string,
): Promise<void> {
  if (sessionIdToRevoke) {
    await sessionManager.revoke(sessionIdToRevoke);
  }
  const active = await sessionManager.listActiveForIdentity(identityId);
  for (const session of active) {
    if (session.id === sessionIdToRevoke || session.revokedAt) continue;
    const createdMs = Date.parse(session.createdAt);
    if (Number.isFinite(createdMs) && createdMs >= sinceMs - 1000) {
      await sessionManager.revoke(session.id);
    }
  }
}

/**
 * Décide, après authentification par mot de passe réussie, si la session
 * peut être émise ou si un challenge TOTP est exigé. Fail-closed : toute
 * erreur du service MFA révoque la session fraîchement créée.
 */
async function mfaChallengeForLogin(input: {
  resultStatus: string;
  identityId?: string;
  tenantId: string;
  sessionIdToRevoke?: string;
  mfaLogin?: MfaLoginPort;
  revokeSession: (sessionId: string) => Promise<void>;
  /** Révoque toutes les sessions fraîches de ce login (provider + AuthManager). Prioritaire sur revokeSession quand fourni. */
  revokeLoginSessions?: () => Promise<void>;
}): Promise<MfaLoginDecision> {
  const revokeFreshSessions = async (): Promise<void> => {
    if (input.revokeLoginSessions) {
      await input.revokeLoginSessions();
    } else if (input.sessionIdToRevoke) {
      await input.revokeSession(input.sessionIdToRevoke);
    }
  };
  if (input.resultStatus === "challenge") {
    if (!input.mfaLogin || !input.identityId) return { kind: "unavailable" };
    try {
      await revokeFreshSessions();
    } catch (_err) {
      return { kind: "unavailable" };
    }
    return { kind: "challenge", challengeId: createPendingMfaChallenge(input.identityId, input.tenantId) };
  }
  if (!input.mfaLogin || !input.identityId) return { kind: "none" };
  let enrolled: boolean;
  try {
    enrolled = await input.mfaLogin.isMfaEnabled(input.identityId, input.tenantId);
  } catch (_err) {
    try {
      await revokeFreshSessions();
    } catch (_revokeErr) {
      /* fail-closed quand même : aucune session n'est émise */
    }
    return { kind: "unavailable" };
  }
  if (!enrolled) return { kind: "none" };
  try {
    await revokeFreshSessions();
  } catch (_err) {
    return { kind: "unavailable" };
  }
  return { kind: "challenge", challengeId: createPendingMfaChallenge(input.identityId, input.tenantId) };
}

type MfaVerifyOutcome =
  | { outcome: "authenticated"; sessionId: string; identityId: string }
  | { outcome: "invalid"; error: string }
  | { outcome: "unavailable" };

/**
 * Vérifie un code TOTP contre un pending challenge issu du login. Un code
 * invalide laisse le challenge utilisable jusqu'à expiration (le service
 * MFA applique son verrouillage après échecs répétés) ; un succès consomme
 * le challenge (usage unique) puis émet la session.
 */
async function completeMfaVerification(input: {
  challengeId: string;
  code: string;
  mfaLogin?: MfaLoginPort;
  createSession: (identityId: string, tenantId: string, attributes: Record<string, unknown>) => Promise<{ id: string }>;
}): Promise<MfaVerifyOutcome> {
  if (!input.mfaLogin) return { outcome: "unavailable" };
  const pending = getPendingMfaChallenge(input.challengeId);
  if (!pending) return { outcome: "invalid", error: "Challenge MFA invalide ou expiré" };
  try {
    await input.mfaLogin.verifyTotpLogin({
      userId: pending.identityId,
      tenantId: pending.tenantId,
      code: input.code,
    });
  } catch (_err) {
    return { outcome: "invalid", error: "Code MFA invalide" };
  }
  pendingMfaChallenges.delete(input.challengeId);
  const session = await input.createSession(pending.identityId, pending.tenantId, { mfaVerified: true });
  return { outcome: "authenticated", sessionId: session.id, identityId: pending.identityId };
}

// ─── Récupération de mot de passe (Lot 4) ────────────────────────────────────
// Log sink reachable from this module (api-dispatcher owns its own logger for
// its routes): the dev-only reset-link log uses the same ConsoleLogger
// pattern. NEVER invoked in production (see delivery branch below).
const passwordResetLogger = new ConsoleLogger("info", {
  component: "AuthPasswordReset",
});

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 200;
const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000;
const PASSWORD_RESET_TOKEN_TYPE = "password-reset";

/**
 * Shared new-password policy (rotation + reset): required length bounds
 * only, messages identical to the pre-existing rotation wording so the two
 * endpoints cannot diverge.
 */
function newPasswordPolicyError(newPassword: string): string | null {
  if (newPassword.length < PASSWORD_MIN_LENGTH) {
    return `Le nouveau mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`;
  }
  if (newPassword.length > PASSWORD_MAX_LENGTH) {
    return `Le nouveau mot de passe est trop long (${PASSWORD_MAX_LENGTH} caractères maximum).`;
  }
  return null;
}

function hashPasswordResetToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

interface PasswordResetDeps {
  authManager: AuthManager | null;
  sessionManager: SessionManager;
  identityStore?: IdentityStore;
  tokenStore?: TokenStore;
  emailPort?: EmailPort;
  emailFrom?: string;
  /** Production predicate (SecurityGuard by default); injectable for tests. */
  isProduction?: () => boolean;
  /** Dev-only delivery sink; the raw token must never reach it in production. */
  logResetLink?: (resetUrl: string, email: string) => void;
}

type PasswordResetOutcome = {
  status: number;
  body: Record<string, unknown>;
};

const PASSWORD_RESET_UNCONFIGURED: PasswordResetOutcome = {
  status: 503,
  body: {
    success: false,
    error: "La réinitialisation du mot de passe n'est pas configurée sur ce nœud.",
  },
};

/**
 * POST /api/auth/password-reset/request core (shared dispatcher + Router).
 *
 * Always the same generic 200 `{ success: true }` for an unknown e-mail, a
 * disabled identity (treated as nonexistent) or an identity with no local
 * credential yet — no token is issued in the first two cases, and the
 * response never reveals which case occurred. For a deliverable identity a
 * single-use token is issued: raw secret = 32 random bytes base64url, only
 * its SHA-256 hex is stored (`tokens` table via TokenStore) under the
 * sentinel session `pwd-reset:<identityId>`, after revoking every prior
 * reset token of that identity. TTL 15 minutes.
 *
 * Delivery: `emailPort` when the composition provides one; otherwise the
 * reset URL is logged server-side outside production only; in production
 * without a mailer the honest answer is 503 and no token is saved.
 */
async function requestPasswordReset(
  deps: PasswordResetDeps,
  input: { email?: unknown },
  options?: { origin?: string },
): Promise<PasswordResetOutcome> {
  const email =
    typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (!email) {
    return { status: 400, body: { error: "Missing email" } };
  }
  if (!deps.authManager || !deps.identityStore || !deps.tokenStore) {
    return PASSWORD_RESET_UNCONFIGURED;
  }

  let identity;
  try {
    identity = await deps.identityStore.findByEmail(email);
  } catch (_err) {
    return PASSWORD_RESET_UNCONFIGURED;
  }
  if (!identity || identity.status === "disabled") {
    return { status: 200, body: { success: true } };
  }

  const isProduction = deps.isProduction
    ? deps.isProduction()
    : SecurityGuard.isProductionEnvironment();
  if (!deps.emailPort && isProduction) {
    return {
      status: 503,
      body: {
        success: false,
        error:
          "La réinitialisation par e-mail n'est pas configurée sur ce nœud.",
      },
    };
  }

  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenId = hashPasswordResetToken(rawToken);
  const sentinelSessionId = `pwd-reset:${identity.id}`;
  const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString();
  try {
    await deps.tokenStore.revokeAllForSession(sentinelSessionId);
    await deps.tokenStore.save({
      tokenId,
      identityId: identity.id,
      sessionId: sentinelSessionId,
      type: PASSWORD_RESET_TOKEN_TYPE,
      expiresAt,
      attributes: { identityId: identity.id },
    });
  } catch (_err) {
    return PASSWORD_RESET_UNCONFIGURED;
  }

  const origin = options?.origin ?? "";
  const resetUrl = `${origin}/reset-password?token=${rawToken}`;
  if (deps.emailPort) {
    try {
      await deps.emailPort.send({
        to: identity.email ?? email,
        from: deps.emailFrom ?? "no-reply@mosaix.local",
        subject: "Réinitialisation de votre mot de passe MosaiX",
        text: [
          "Une réinitialisation de mot de passe a été demandée pour votre compte.",
          `Ouvrez ce lien dans les 15 minutes pour choisir un nouveau mot de passe : ${resetUrl}`,
          "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : votre mot de passe reste inchangé.",
        ].join("\n\n"),
      });
    } catch (_err) {
      try {
        await deps.tokenStore.revoke(tokenId);
      } catch (_revokeErr) {
        /* the token is unusable without delivery either way */
      }
      return PASSWORD_RESET_UNCONFIGURED;
    }
  } else if (!isProduction) {
    const logResetLink =
      deps.logResetLink ??
      ((url: string, targetEmail: string) => {
        passwordResetLogger.info(
          `[password-reset:dev] reset link for ${targetEmail}: ${url}`,
        );
      });
    logResetLink(resetUrl, email);
  }

  return { status: 200, body: { success: true } };
}

/**
 * POST /api/auth/password-reset/reset core (shared dispatcher + Router).
 *
 * Order is security-critical: the new-password policy is validated FIRST
 * (a typo must not burn the link), then the token (type, revocation,
 * expiry checked here against the stored SHA-256 — the raw token never
 * appears in any response), then the token is revoked BEFORE the new
 * password is written (burn-on-failure: a failed write still consumes the
 * link). On success every session of the identity is revoked. MFA
 * enrollment is untouched: a reset account still faces its TOTP challenge
 * at the next login.
 */
async function resetPasswordWithToken(
  deps: PasswordResetDeps,
  input: { token?: unknown; newPassword?: unknown; password?: unknown },
): Promise<PasswordResetOutcome> {
  const token = typeof input.token === "string" ? input.token : "";
  const newPasswordRaw = input.newPassword ?? input.password;
  const newPassword =
    typeof newPasswordRaw === "string" ? newPasswordRaw : "";
  if (!token || !newPassword) {
    return {
      status: 400,
      body: {
        success: false,
        error: "Token et nouveau mot de passe requis.",
      },
    };
  }
  const policyError = newPasswordPolicyError(newPassword);
  if (policyError) {
    return { status: 400, body: { success: false, error: policyError } };
  }

  if (!deps.authManager || !deps.tokenStore) {
    return PASSWORD_RESET_UNCONFIGURED;
  }

  const tokenId = hashPasswordResetToken(token);
  let entry;
  try {
    entry = await deps.tokenStore.findById(tokenId);
  } catch (_err) {
    return PASSWORD_RESET_UNCONFIGURED;
  }
  const invalidToken: PasswordResetOutcome = {
    status: 400,
    body: {
      success: false,
      error: "Lien de réinitialisation invalide ou expiré.",
    },
  };
  if (
    !entry ||
    entry.type !== PASSWORD_RESET_TOKEN_TYPE ||
    entry.revokedAt ||
    !(Date.parse(entry.expiresAt) > Date.now())
  ) {
    return invalidToken;
  }
  const identityId =
    entry.identityId ||
    (typeof entry.attributes?.["identityId"] === "string"
      ? (entry.attributes["identityId"] as string)
      : "");
  if (!identityId) {
    return invalidToken;
  }

  const provider = deps.authManager.getProvider("local");
  if (!isPasswordResetCapable(provider)) {
    return {
      status: 503,
      body: {
        success: false,
        error:
          "La réinitialisation du mot de passe n'est pas disponible sur ce nœud.",
      },
    };
  }

  // Burn-on-failure: consume the token before writing the new password.
  try {
    await deps.tokenStore.revoke(tokenId);
  } catch (_err) {
    return {
      status: 503,
      body: {
        success: false,
        error: "La réinitialisation a échoué. Demandez un nouveau lien.",
      },
    };
  }

  let result: unknown;
  try {
    result = await provider.resetPassword({ identityId, newPassword });
  } catch (_err) {
    return {
      status: 503,
      body: {
        success: false,
        error: "La réinitialisation a échoué. Demandez un nouveau lien.",
      },
    };
  }
  if (
    result !== null &&
    typeof result === "object" &&
    "ok" in (result as Record<string, unknown>) &&
    (result as { ok?: unknown }).ok === false
  ) {
    return invalidToken;
  }

  try {
    await deps.sessionManager.revokeAllForIdentity(identityId);
  } catch (_err) {
    // The password already changed; a session-cleanup failure must not
    // turn the response into an error the user would retry blindly
    // (the token is already consumed — same precedent as rotation).
  }

  return {
    status: 200,
    body: { success: true, message: "Mot de passe mis à jour." },
  };
}

export function registerAuthRoutes(router: Router): void {
  const {
    authManager,
    sessionManager,
    mfaLogin,
    identityStore,
    tokenStore,
    emailPort,
    emailFrom,
  } = getSharedAuthComposition();
  const passwordResetDeps: PasswordResetDeps = {
    authManager,
    sessionManager,
    identityStore,
    tokenStore,
    emailPort,
    emailFrom,
  };

  router.post("/api/auth/login", async (req) => {
    const body = req.body as { email?: string; password?: string } | undefined;
    if (!body?.email || !body?.password) {
      return {
        statusCode: 400,
        body: { error: "Missing email or password" },
      };
    }
    // No providers/stores in the shared Shell composition (Citadelle owns
    // login): honest 503 instead of a fabricated 401.
    if (!authManager) {
      return {
        statusCode: 503,
        body: { error: "Login is not configured on this node." },
      };
    }

    try {
      const loginStartedAt = Date.now();
      const result = await authManager.authenticate({
        provider: "credentials",
        credentials: { email: body.email, password: body.password },
        tenantId: "default",
      });
      const challengeData = result.status === "challenge" ? result.challenge.data : undefined;
      const loginIdentityId =
        result.status === "authenticated"
          ? result.principal.identityId
          : typeof challengeData?.["identityId"] === "string"
            ? (challengeData["identityId"] as string)
            : undefined;
      const decision = await mfaChallengeForLogin({
        resultStatus: result.status,
        identityId: loginIdentityId,
        tenantId: typeof challengeData?.["tenantId"] === "string" ? (challengeData["tenantId"] as string) : "default",
        sessionIdToRevoke: result.status === "authenticated" ? result.session.id : undefined,
        mfaLogin,
        revokeSession: async (sessionId) => {
          await sessionManager.revoke(sessionId);
        },
        revokeLoginSessions: loginIdentityId
          ? async () => {
              await revokeRecentLoginSessions(
                sessionManager,
                loginIdentityId,
                loginStartedAt,
                result.status === "authenticated" ? result.session.id : undefined,
              );
            }
          : undefined,
      });
      if (decision.kind === "challenge") {
        return {
          statusCode: 200,
          body: {
            mfaRequired: true,
            challengeId: decision.challengeId,
            message: "Authentification multifactorielle requise",
          },
        };
      }
      if (decision.kind === "unavailable") {
        return {
          statusCode: 503,
          body: { error: "MFA verification is not configured on this node." },
        };
      }
      if (result.status !== "authenticated") {
        return {
          statusCode: 401,
          body: { error: "Invalid credentials" },
        };
      }

      return {
        statusCode: 200,
        headers: {
          "Set-Cookie": buildSessionCookie(result.session.id),
        },
        body: {
          success: true,
          sessionId: result.session.id,
          identityId: result.principal.identityId,
        },
      };
    } catch (_err) {
      return {
        statusCode: 401,
        body: { error: "Invalid credentials" },
      };
    }
  });

  // POST /api/auth/mfa/verify — second facteur du login Shell.
  // Exige le challengeId émis par /api/auth/login après mot de passe valide :
  // jamais de session sur un simple couple userId/code fourni par le client.
  router.post("/api/auth/mfa/verify", async (req) => {
    const body = req.body as { challengeId?: string; code?: string; mfaCode?: string } | undefined;
    const challengeId = typeof body?.challengeId === "string" ? body.challengeId : "";
    const code = typeof body?.code === "string" ? body.code : typeof body?.mfaCode === "string" ? body.mfaCode : "";
    if (!challengeId || !code) {
      return { statusCode: 400, body: { error: "Missing challengeId or code" } };
    }
    if (!authManager) {
      return { statusCode: 503, body: { error: "MFA verification is not configured on this node." } };
    }
    const outcome = await completeMfaVerification({
      challengeId,
      code,
      mfaLogin,
      createSession: (identityId, tenantId, attributes) =>
        authManager.createSession(identityId, tenantId, attributes),
    });
    if (outcome.outcome === "unavailable") {
      return { statusCode: 503, body: { error: "MFA verification is not configured on this node." } };
    }
    if (outcome.outcome === "invalid") {
      return { statusCode: 401, body: { error: outcome.error } };
    }
    return {
      statusCode: 200,
      headers: { "Set-Cookie": buildSessionCookie(outcome.sessionId) },
      body: { success: true, sessionId: outcome.sessionId, identityId: outcome.identityId, mfaVerified: true },
    };
  });

    router.post("/api/auth/logout", async (req) => {

    const sessionId = getCookieValue(req.headers?.cookie, SESSION_COOKIE_NAME);

    if (sessionId) {
      await sessionManager.revoke(sessionId);
    }

    return {
      statusCode: 200,
      headers: {
        "Set-Cookie": clearSessionCookie(),
      },
      body: { success: true, message: "Logged out successfully" },
    };
  });

  router.post("/api/auth/register", async (req) => {
    const body = req.body as {
      email?: string;
      password?: string;
      displayName?: string;
      role?: unknown;
    } | undefined;

    // --- Validation des données d'entrée ---
    if (!body?.email || !body?.password) {
      return {
        statusCode: 400,
        body: { error: "Missing email or password" },
      };
    }

    if (!authManager) {
      return {
        statusCode: 503,
        body: { error: "Registration is not configured on this node." },
      };
    }

    const email = String(body.email).toLowerCase().trim();
    const displayName = String(body.displayName || email).trim();
    const password = String(body.password);

    // Format email
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return {
        statusCode: 400,
        body: { error: "Invalid email address" },
      };
    }

    // Password strength (align with RegistrationWizardService step 1)
    if (password.length < 8) {
      return {
        statusCode: 400,
        body: { error: "Password must be at least 8 characters" },
      };
    }

    // Display name minimum length
    if (displayName.length < 2) {
      return {
        statusCode: 400,
        body: { error: "Display name must be at least 2 characters" },
      };
    }

    // --- Sécurité : rôle forcé par défaut, jamais lu du formulaire ---
    // Public registration always gets the standard non-privileged role.
    // Any `role` provided by the client is ignored.
    const attributes: Record<string, unknown> = {
      role: "member",
      registrationSource: "public",
      emailVerified: false,
    };

    try {
      const identityId = await authManager.registerUser({
        provider: "credentials",
        tenantId: "default",
        email,
        displayName,
        password,
        attributes,
      });

      return {
        statusCode: 201,
        body: {
          success: true,
          identityId,
          message: "Account created successfully",
        },
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Registration failed";
      // Unique constraint violation on email (concurrent registration)
      if (
        /UNIQUE|unique|already exists|duplicate/i.test(message)
      ) {
        return {
          statusCode: 409,
          body: { error: "Email already in use" },
        };
      }
      // Never expose internal details to the client
      return {
        statusCode: 400,
        body: { error: "Registration failed" },
      };
    }
  });

  // POST /api/auth/password-reset/request — thin adapter over the shared
  // Lot 4 core (generic 200, SHA-256 token, dev-log/prod honest delivery).
  router.post("/api/auth/password-reset/request", async (req) => {
    const body = req.body as { email?: string } | undefined;
    const outcome = await requestPasswordReset(passwordResetDeps, {
      email: body?.email,
    });
    return { statusCode: outcome.status, body: outcome.body };
  });

  // POST /api/auth/password-reset/reset — thin adapter over the shared
  // Lot 4 core (policy first, burn-on-failure, revoke all sessions).
  router.post("/api/auth/password-reset/reset", async (req) => {
    const body = req.body as
      | { token?: string; newPassword?: string; password?: string }
      | undefined;
    const outcome = await resetPasswordWithToken(passwordResetDeps, {
      token: body?.token,
      newPassword: body?.newPassword,
      password: body?.password,
    });
    return { statusCode: outcome.status, body: outcome.body };
  });

  router.get("/api/auth/session", async (req) => {
    const sessionId = getCookieValue(req.headers?.cookie, SESSION_COOKIE_NAME);

    if (!sessionId) {
      return {
        statusCode: 200,
        body: { authenticated: false, session: null },
      };
    }

    const session = await sessionManager.get(sessionId);
    if (
      !session ||
      sessionManager.isExpired(session) ||
      sessionManager.isRevoked(session)
    ) {
      return {
        statusCode: 200,
        body: { authenticated: false, session: null },
      };
    }

    return {
      statusCode: 200,
      body: {
        authenticated: true,
        session: {
          id: session.id,
          identityId: session.identityId,
          expiresAt: session.expiresAt,
        },
      },
    };
  });
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += String(chunk);
    });
    req.on("end", () => {
      try {
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}

function readSessionId(req: http.IncomingMessage): string | undefined {
  return getCookieValue(req.headers?.cookie, SESSION_COOKIE_NAME);
}

/**
 * Resolve the caller's session from the HttpOnly cookie, rejecting missing,
 * expired and revoked sessions. Shared by the self-service security routes so
 * none of them can drift from the password-rotation checks.
 */
async function resolveActiveSession(
  req: http.IncomingMessage,
  sessionManager: SessionManager,
): Promise<Session | null> {
  const sessionId = readSessionId(req);
  if (!sessionId) return null;
  const session = await sessionManager.get(sessionId);
  if (
    !session ||
    sessionManager.isExpired(session) ||
    sessionManager.isRevoked(session)
  ) {
    return null;
  }
  return session;
}

function json(res: http.ServerResponse, statusCode: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(statusCode, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

/**
 * Legacy dispatcher-style adapter (`ApiRouteHandler` contract in
 * `api-dispatcher.ts`). Same three endpoints as `registerAuthRoutes`,
 * implemented on raw `IncomingMessage/ServerResponse`.
 */
export async function handleAuthRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
): Promise<boolean> {
  const pathname = parsedUrl.pathname;
  if (
    pathname !== "/api/auth/login" &&
    pathname !== "/api/auth/logout" &&
    pathname !== "/api/auth/register" &&
    pathname !== "/api/auth/password" &&
    pathname !== "/api/auth/sessions" &&
    pathname !== "/api/auth/sessions/revoke-others" &&
    pathname !== "/api/auth/mfa/status" &&
    pathname !== "/api/auth/mfa/verify" &&
    pathname !== "/api/auth/password-reset/request" &&
    pathname !== "/api/auth/password-reset/reset" &&
    pathname !== "/api/auth/session"
  ) {
    return false;
  }

  const {
    authManager,
    sessionManager,
    mfaLogin,
    identityStore,
    tokenStore,
    emailPort,
    emailFrom,
  } = getSharedAuthComposition();
  const passwordResetDeps: PasswordResetDeps = {
    authManager,
    sessionManager,
    identityStore,
    tokenStore,
    emailPort,
    emailFrom,
  };

  if (pathname === "/api/auth/login") {
    if (req.method !== "POST") {
      json(res, 405, { error: "Method not allowed" });
      return true;
    }
    const body = await readJsonBody(req);
    if (typeof body["email"] !== "string" || typeof body["password"] !== "string") {
      json(res, 400, { error: "Missing email or password" });
      return true;
    }
    if (!authManager) {
      json(res, 503, { error: "Login is not configured on this node." });
      return true;
    }
    try {
      const loginStartedAt = Date.now();
      const result = await authManager.authenticate({
        provider: "credentials",
        credentials: { email: body["email"], password: body["password"] },
        tenantId: "default",
      });
      const challengeData = result.status === "challenge" ? result.challenge.data : undefined;
      const loginIdentityId =
        result.status === "authenticated"
          ? result.principal.identityId
          : typeof challengeData?.["identityId"] === "string"
            ? (challengeData["identityId"] as string)
            : undefined;
      const decision = await mfaChallengeForLogin({
        resultStatus: result.status,
        identityId: loginIdentityId,
        tenantId: typeof challengeData?.["tenantId"] === "string" ? (challengeData["tenantId"] as string) : "default",
        sessionIdToRevoke: result.status === "authenticated" ? result.session.id : undefined,
        mfaLogin,
        revokeSession: async (sessionId) => {
          await sessionManager.revoke(sessionId);
        },
        revokeLoginSessions: loginIdentityId
          ? async () => {
              await revokeRecentLoginSessions(
                sessionManager,
                loginIdentityId,
                loginStartedAt,
                result.status === "authenticated" ? result.session.id : undefined,
              );
            }
          : undefined,
      });
      if (decision.kind === "challenge") {
        json(res, 200, {
          mfaRequired: true,
          challengeId: decision.challengeId,
          message: "Authentification multifactorielle requise",
        });
        return true;
      }
      if (decision.kind === "unavailable") {
        json(res, 503, { error: "MFA verification is not configured on this node." });
        return true;
      }
      if (result.status !== "authenticated") {
        json(res, 401, { error: "Invalid credentials" });
        return true;
      }
      json(
        res,
        200,
        { success: true, sessionId: result.session.id, identityId: result.principal.identityId },
        {
          "Set-Cookie": buildSessionCookie(result.session.id),
        },
      );
    } catch (_err) {
      json(res, 401, { error: "Invalid credentials" });
    }
    return true;
  }

  if (pathname === "/api/auth/logout") {
    const sessionId = readSessionId(req);
    if (sessionId) {
      await sessionManager.revoke(sessionId);
    }
    json(
      res,
      200,
      { success: true, message: "Logged out successfully" },
      {
        "Set-Cookie": clearSessionCookie(),
      },
    );
    return true;
  }

  // POST /api/auth/password-reset/request — Lot 4 : demande générique
  // (réponse identique inconnu/désactivé/sans credential), token SHA-256
  // 15 min, livraison e-mail ou journal dev uniquement (jamais en prod).
  if (pathname === "/api/auth/password-reset/request") {
    if (req.method !== "POST") {
      json(res, 405, { error: "Method not allowed" });
      return true;
    }
    if (!strictRateLimiter.middleware("auth:password-reset:request")(req, res)) {
      return true;
    }
    const body = await readJsonBody(req);
    const host = typeof req.headers.host === "string" ? req.headers.host : "";
    const proto = (req.socket as { encrypted?: boolean } | undefined)
      ?.encrypted
      ? "https"
      : "http";
    const outcome = await requestPasswordReset(
      passwordResetDeps,
      { email: body["email"] },
      { origin: host ? `${proto}://${host}` : "" },
    );
    json(res, outcome.status, outcome.body);
    return true;
  }

  // POST /api/auth/password-reset/reset — Lot 4 : policy d'abord, token
  // brûlé avant écriture, toutes les sessions révoquées au succès.
  if (pathname === "/api/auth/password-reset/reset") {
    if (req.method !== "POST") {
      json(res, 405, { error: "Method not allowed" });
      return true;
    }
    if (!strictRateLimiter.middleware("auth:password-reset:reset")(req, res)) {
      return true;
    }
    const body = await readJsonBody(req);
    const outcome = await resetPasswordWithToken(passwordResetDeps, {
      token: body["token"],
      newPassword: body["newPassword"],
      password: body["password"],
    });
    json(res, outcome.status, outcome.body);
    return true;
  }

  const sessionId = readSessionId(req);

  // POST /api/auth/password — self-service password rotation.
  // Requires the current password (never a body-supplied identity), rotates
  // the scrypt credential and revokes every OTHER active session.
  if (pathname === "/api/auth/password") {
    if (req.method !== "POST") {
      json(res, 405, { error: "Method not allowed" });
      return true;
    }
    if (!strictRateLimiter.middleware("auth:password")(req, res)) {
      return true;
    }
    if (!sessionId) {
      json(res, 401, { success: false, error: "Session non authentifiée." });
      return true;
    }
    const session = await sessionManager.get(sessionId);
    if (
      !session ||
      sessionManager.isExpired(session) ||
      sessionManager.isRevoked(session)
    ) {
      json(res, 401, {
        success: false,
        error: "Session expirée ou révoquée. Reconnectez-vous.",
      });
      return true;
    }
    if (!authManager) {
      json(res, 503, {
        success: false,
        error: "La gestion des mots de passe n'est pas configurée sur ce nœud.",
      });
      return true;
    }

    const body = await readJsonBody(req);
    const currentPassword =
      typeof body["currentPassword"] === "string" ? body["currentPassword"] : "";
    const newPassword =
      typeof body["newPassword"] === "string" ? body["newPassword"] : "";

    if (!currentPassword || !newPassword) {
      json(res, 400, {
        success: false,
        error: "Mot de passe actuel et nouveau mot de passe requis.",
      });
      return true;
    }
    const policyError = newPasswordPolicyError(newPassword);
    if (policyError) {
      json(res, 400, { success: false, error: policyError });
      return true;
    }
    if (newPassword === currentPassword) {
      json(res, 400, {
        success: false,
        error: "Le nouveau mot de passe doit être différent de l'actuel.",
      });
      return true;
    }

    // The local provider owns the scrypt/pepper pipeline; a provider without
    // password rotation (OIDC/WebAuthn) is an honest 503, not a fake success.
    const provider = authManager.getProvider("local");
    if (!isPasswordRotationCapable(provider)) {
      json(res, 503, {
        success: false,
        error: "La rotation de mot de passe n'est pas disponible sur ce nœud.",
      });
      return true;
    }

    const result = await provider.changePassword({
      identityId: session.identityId,
      currentPassword,
      newPassword,
    });

    if (!result.ok) {
      if (result.code === "invalid_current_password") {
        json(res, 400, { success: false, error: "Mot de passe actuel incorrect." });
        return true;
      }
      if (result.code === "no_password") {
        json(res, 409, {
          success: false,
          error: "Aucun mot de passe local n'est défini pour ce compte.",
        });
        return true;
      }
      json(res, 400, {
        success: false,
        error: "Le nouveau mot de passe doit être différent de l'actuel.",
      });
      return true;
    }

    // Invalidate every other terminal. The current session stays valid so the
    // user is not logged out by their own security action.
    let revokedSessions = 0;
    try {
      const activeSessions = await sessionManager.listActiveForIdentity(
        session.identityId,
      );
      for (const active of activeSessions) {
        if (active.id === session.id) continue;
        await sessionManager.revoke(active.id);
        revokedSessions += 1;
      }
    } catch (_err) {
      // Rotation already succeeded; a session cleanup failure must not turn
      // the response into an error the user would retry blindly.
      revokedSessions = 0;
    }

    json(res, 200, {
      success: true,
      message: "Mot de passe mis à jour.",
      revokedSessions,
    });
    return true;
  }

  // GET /api/auth/sessions — list the caller's real active sessions.
  // Self-only: the identity always comes from the server-side session.
  if (pathname === "/api/auth/sessions") {
    if (req.method !== "GET") {
      json(res, 405, { error: "Method not allowed" });
      return true;
    }
    const active = await resolveActiveSession(req, sessionManager);
    if (!active) {
      json(res, 401, {
        success: false,
        error: "Session non authentifiée.",
      });
      return true;
    }
    const sessions = (await sessionManager.listActiveForIdentity(
      active.identityId,
    ))
      .filter(
        (candidate) =>
          !sessionManager.isRevoked(candidate) &&
          !sessionManager.isExpired(candidate),
      )
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .map((candidate) => ({
        // Never echo the bearer token itself: the session id IS the cookie
        // value, so only a non-reversible display suffix leaves the server.
        idSuffix: candidate.id.slice(-6),
        createdAt: candidate.createdAt,
        expiresAt: candidate.expiresAt,
        current: candidate.id === active.id,
        applicationId: candidate.applicationId ?? null,
      }));

    json(res, 200, { success: true, sessions });
    return true;
  }

  // POST /api/auth/sessions/revoke-others — revoke every session except the
  // one performing the request. The current session is never killed by its
  // own security action.
  if (pathname === "/api/auth/sessions/revoke-others") {
    if (req.method !== "POST") {
      json(res, 405, { error: "Method not allowed" });
      return true;
    }
    if (!strictRateLimiter.middleware("auth:sessions:revoke")(req, res)) {
      return true;
    }
    const active = await resolveActiveSession(req, sessionManager);
    if (!active) {
      json(res, 401, {
        success: false,
        error: "Session non authentifiée.",
      });
      return true;
    }

    let revoked = 0;
    const others = await sessionManager.listActiveForIdentity(active.identityId);
    for (const candidate of others) {
      if (candidate.id === active.id) continue;
      if (sessionManager.isRevoked(candidate)) continue;
      await sessionManager.revoke(candidate.id);
      revoked += 1;
    }

    json(res, 200, {
      success: true,
      revoked,
      message:
        revoked > 0
          ? `${revoked} autre(s) session(s) révoquée(s).`
          : "Aucune autre session active à révoquer.",
    });
    return true;
  }

  // GET /api/auth/mfa/status — report the MFA capability of THIS node.
  // Sans port MFA dans la composition (Citadelle non montée ici), la réponse
  // honnête reste "not available". Avec le port, l'état reflète l'enrôlement
  // réel du compte de la session — jamais un "enabled" fabriqué.
  if (pathname === "/api/auth/mfa/status") {
    if (req.method !== "GET") {
      json(res, 405, { error: "Method not allowed" });
      return true;
    }
    const active = await resolveActiveSession(req, sessionManager);
    if (!active) {
      json(res, 401, {
        success: false,
        error: "Session non authentifiée.",
      });
      return true;
    }
    if (!mfaLogin) {
      json(res, 200, {
        success: true,
        available: false,
        enabled: false,
        factors: [],
        reason:
          "Le service MFA (Citadelle) n'est pas monté sur ce nœud : l'authentification à deux facteurs n'est pas appliquée ici.",
      });
      return true;
    }
    let enabled: boolean;
    try {
      enabled = await mfaLogin.isMfaEnabled(active.identityId, "default");
    } catch (_err) {
      json(res, 503, {
        success: false,
        available: true,
        error: "Le service MFA est temporairement indisponible.",
      });
      return true;
    }
    json(res, 200, {
      success: true,
      available: true,
      enabled,
      factors: enabled ? ["totp"] : [],
      reason: enabled
        ? "Second facteur TOTP enrôlé pour ce compte : il est exigé à chaque login."
        : "Aucune inscription TOTP pour ce compte.",
    });
    return true;
  }

  // POST /api/auth/mfa/verify — second facteur du login Shell (dispatcher).
  // Même contrat que la route Router : challengeId issu du login requis.
  if (pathname === "/api/auth/mfa/verify") {
    if (req.method !== "POST") {
      json(res, 405, { error: "Method not allowed" });
      return true;
    }
    if (!strictRateLimiter.middleware("auth:mfa:verify")(req, res)) {
      return true;
    }
    if (!authManager) {
      json(res, 503, { error: "MFA verification is not configured on this node." });
      return true;
    }
    const body = await readJsonBody(req);
    const challengeId = typeof body["challengeId"] === "string" ? body["challengeId"] : "";
    const code =
      typeof body["code"] === "string" ? body["code"] : typeof body["mfaCode"] === "string" ? body["mfaCode"] : "";
    if (!challengeId || !code) {
      json(res, 400, { error: "Missing challengeId or code" });
      return true;
    }
    const outcome = await completeMfaVerification({
      challengeId,
      code,
      mfaLogin,
      createSession: (identityId, tenantId, attributes) =>
        authManager.createSession(identityId, tenantId, attributes),
    });
    if (outcome.outcome === "unavailable") {
      json(res, 503, { error: "MFA verification is not configured on this node." });
      return true;
    }
    if (outcome.outcome === "invalid") {
      json(res, 401, { error: outcome.error });
      return true;
    }
    json(
      res,
      200,
      { success: true, sessionId: outcome.sessionId, identityId: outcome.identityId, mfaVerified: true },
      { "Set-Cookie": buildSessionCookie(outcome.sessionId) },
    );
    return true;
  }

  if (pathname === "/api/auth/register") {
    if (req.method !== "POST") {
      json(res, 405, { error: "Method not allowed" });
      return true;
    }
    // Rate limit: strict bucket for registration (anti-spam)
    if (!strictRateLimiter.middleware("auth:register")(req, res)) {
      return true;
    }
    const body = await readJsonBody(req);
    const email =
      typeof body.email === "string" ? body.email.toLowerCase().trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const displayName =
      typeof body.displayName === "string"
        ? body.displayName.trim()
        : email || "";

    if (!email || !password) {
      json(res, 400, { error: "Missing email or password" });
      return true;
    }

    if (!authManager) {
      json(res, 503, { error: "Registration is not configured on this node." });
      return true;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      json(res, 400, { error: "Invalid email address" });
      return true;
    }

    if (password.length < 8) {
      json(res, 400, { error: "Password must be at least 8 characters" });
      return true;
    }

    if (displayName.length < 2) {
      json(res, 400, { error: "Display name must be at least 2 characters" });
      return true;
    }

    // Rôle forcé par défaut — jamais lu du formulaire client
    const attributes: Record<string, unknown> = {
      role: "member",
      registrationSource: "public",
      emailVerified: false,
    };

    try {
      const identityId = await authManager.registerUser({
        provider: "credentials",
        tenantId: "default",
        email,
        displayName,
        password,
        attributes,
      });
      json(res, 201, { success: true, identityId, message: "Account created successfully" });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Registration failed";
      if (/UNIQUE|unique|already exists|duplicate/i.test(message)) {
        json(res, 409, { error: "Email already in use" });
      } else {
        json(res, 400, { error: "Registration failed" });
      }
    }
    return true;
  }
  if (!sessionId) {
    json(res, 200, { authenticated: false, session: null });
    return true;
  }
  const session = await sessionManager.get(sessionId);
  if (
    !session ||
    sessionManager.isExpired(session) ||
    sessionManager.isRevoked(session)
  ) {
    json(res, 200, { authenticated: false, session: null });
    return true;
  }
  json(res, 200, {
    authenticated: true,
    session: { id: session.id, identityId: session.identityId, expiresAt: session.expiresAt },
  });
  return true;
}
