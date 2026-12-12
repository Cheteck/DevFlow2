/**
 * @server/routes — self-service security endpoints (sessions + MFA status).
 *
 * The shared auth composition is a singleton, so each test resets it and seeds
 * an isolated in-memory session store. No database, no network.
 */

import { Readable } from "node:stream";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "@mosaix/sdk";
import type { Session, SessionStore } from "@mosaix/ports-session-store";
import type { TokenEntry, TokenStore } from "@mosaix/ports-token-store";
import type { IdentityStore } from "@mosaix/ports-identity-store";
import type { EmailMessage } from "@mosaix/ports-email";
import {
  getSharedAuthComposition,
  resetSharedAuthComposition,
  type MfaLoginPort,
} from "../../../bootstrap/auth-composition.js";
import { handleAuthRoutes, registerAuthRoutes } from "./auth-routes.js";

function makeSessionStore(): SessionStore {
  const sessions = new Map<string, Session>();
  return {
    create: async (session) => {
      sessions.set(session.id, session);
    },
    get: async (id) => sessions.get(id) ?? null,
    revoke: async (id) => {
      const session = sessions.get(id);
      if (session) {
        sessions.set(id, { ...session, revokedAt: new Date().toISOString() });
      }
    },
    revokeAllForIdentity: async (identityId) => {
      const now = new Date().toISOString();
      for (const [id, session] of sessions) {
        if (session.identityId === identityId) {
          sessions.set(id, { ...session, revokedAt: now });
        }
      }
    },
    listActiveForIdentity: async (identityId) =>
      Array.from(sessions.values()).filter(
        (session) => session.identityId === identityId,
      ),
  };
}

function makeRequest(method: string, sessionId?: string) {
  const req = Readable.from([Buffer.from("")]) as unknown as {
    method: string;
    headers: Record<string, string>;
    socket: { remoteAddress: string };
  };
  req.method = method;
  req.headers = sessionId
    ? { cookie: `__Host-mosaix_session=${sessionId}` }
    : {};
  req.socket = { remoteAddress: "127.0.0.1" };
  return req;
}

function makeResponse() {
  const state = { status: 0, body: "", headers: {} as Record<string, string> };
  const res = {
    setHeader(name: string, value: string) {
      state.headers[name] = value;
    },
    writeHead(status: number, headers?: Record<string, string>) {
      state.status = status;
      if (headers) Object.assign(state.headers, headers);
      return res;
    },
    end(chunk?: string) {
      if (chunk) state.body += String(chunk);
    },
  };
  return { res, state };
}

async function seedSessions() {
  const { sessionManager } = getSharedAuthComposition();
  const current = await sessionManager.create("identity-1", "default");
  const other = await sessionManager.create("identity-1", "default");
  const foreign = await sessionManager.create("identity-2", "default");
  return { current, other, foreign };
}

beforeEach(() => {
  resetSharedAuthComposition();
  getSharedAuthComposition({ sessionStore: makeSessionStore() });
});

afterEach(() => {
  resetSharedAuthComposition();
});

describe("GET /api/auth/sessions", () => {
  it("rejects an anonymous request", async () => {
    const { res, state } = makeResponse();

    const handled = await handleAuthRoutes(
      makeRequest("GET") as never,
      res as never,
      new URL("http://localhost/api/auth/sessions"),
    );

    expect(handled).toBe(true);
    expect(state.status).toBe(401);
  });

  it("lists only the caller's active sessions and flags the current one", async () => {
    const { current } = await seedSessions();
    const { res, state } = makeResponse();

    await handleAuthRoutes(
      makeRequest("GET", current.id) as never,
      res as never,
      new URL("http://localhost/api/auth/sessions"),
    );

    expect(state.status).toBe(200);
    const body = JSON.parse(state.body);
    expect(body.success).toBe(true);
    expect(body.sessions).toHaveLength(2);
    expect(
      body.sessions.filter((s: { current: boolean }) => s.current),
    ).toHaveLength(1);
    expect(
      body.sessions.find((s: { current: boolean }) => s.current)?.idSuffix,
    ).toBe(current.id.slice(-6));
    // The bearer token is never echoed back, only a display suffix.
    expect(body.sessions[0]).not.toHaveProperty("id");
  });
});

describe("POST /api/auth/sessions/revoke-others", () => {
  it("revokes every other session and keeps the current one alive", async () => {
    const { current, other, foreign } = await seedSessions();
    const { res, state } = makeResponse();

    await handleAuthRoutes(
      makeRequest("POST", current.id) as never,
      res as never,
      new URL("http://localhost/api/auth/sessions/revoke-others"),
    );

    expect(state.status).toBe(200);
    const body = JSON.parse(state.body);
    expect(body.success).toBe(true);
    expect(body.revoked).toBe(1);

    const { sessionManager } = getSharedAuthComposition();
    expect(await sessionManager.get(current.id)).not.toBeNull();
    expect((await sessionManager.get(other.id))?.revokedAt).toBeTruthy();
    // Another identity's session is never touched.
    expect((await sessionManager.get(foreign.id))?.revokedAt).toBeUndefined();
  });

  it("rejects a revoked session", async () => {
    const { current } = await seedSessions();
    const { sessionManager } = getSharedAuthComposition();
    await sessionManager.revoke(current.id);

    const { res, state } = makeResponse();
    await handleAuthRoutes(
      makeRequest("POST", current.id) as never,
      res as never,
      new URL("http://localhost/api/auth/sessions/revoke-others"),
    );

    expect(state.status).toBe(401);
  });
});

describe("GET /api/auth/mfa/status", () => {
  it("reports the real node capability instead of pretending MFA is enabled", async () => {
    const { current } = await seedSessions();
    const { res, state } = makeResponse();

    await handleAuthRoutes(
      makeRequest("GET", current.id) as never,
      res as never,
      new URL("http://localhost/api/auth/mfa/status"),
    );

    expect(state.status).toBe(200);
    const body = JSON.parse(state.body);
    expect(body.success).toBe(true);
    expect(body.available).toBe(false);
    expect(body.enabled).toBe(false);
    expect(typeof body.reason).toBe("string");
  });
});

describe("MFA challenge login (Shell)", () => {
  const mfaLogin: MfaLoginPort = {
    isMfaEnabled: async (identityId) => identityId === "mfa-user" || identityId === "attr-user",
    verifyTotpLogin: async ({ code }) => {
      if (code !== "123456") throw new Error("invalid totp");
    },
  };

  function seedMfaComposition() {
    resetSharedAuthComposition();
    const composition = getSharedAuthComposition({
      sessionStore: makeSessionStore(),
      identityStore: {
        findById: async (id: string) => {
          if (id === "attr-user") {
            return { id, tenantId: "default", status: "active", attributes: { mfa_enabled: true }, createdAt: "", updatedAt: "", externalIdentities: [] };
          }
          if (id === "mfa-user" || id === "plain-user") {
            return { id, tenantId: "default", status: "active", attributes: {}, createdAt: "", updatedAt: "", externalIdentities: [] };
          }
          return null;
        },
      } as never,
      credentialStore: {} as never,
      tokenStore: {} as never,
      mfaLogin,
    });
    const { authManager } = composition;
    if (!authManager) throw new Error("authManager expected");
    // Provider factice fidèle à LocalPasswordProvider : mot de passe vérifié,
    // session créée par le provider, principal renvoyé à AuthManager.
    authManager.registerProvider({
      id: "credentials",
      capabilities: ["password"],
      authenticate: async (req) => {
        const credentials = req.credentials as { email?: string; password?: string };
        if (credentials.password !== "secret123") {
          return { status: "failed", error: { code: "invalid_credentials", message: "Invalid email or password" } };
        }
        const identityId =
          credentials.email === "plain@example.com"
            ? "plain-user"
            : credentials.email === "attr@example.com"
              ? "attr-user"
              : "mfa-user";
        const session = await authManager.createSession(identityId, "default");
        return {
          status: "authenticated",
          principal: {
            subject: identityId,
            tenantId: "default",
            identityId,
            authentication: {
              provider: "credentials",
              method: "password",
              authenticatedAt: new Date().toISOString(),
              assuranceLevel: "1",
            },
            attributes: {},
          },
          session,
        };
      },
    } as never);
    return composition;
  }

  function requestWithBody(method: string, body: unknown, sessionId?: string) {
    const req = Readable.from([Buffer.from(JSON.stringify(body))]) as unknown as {
      method: string;
      headers: Record<string, string>;
      socket: { remoteAddress: string };
    };
    req.method = method;
    req.headers = sessionId ? { cookie: `__Host-mosaix_session=${sessionId}` } : {};
    req.socket = { remoteAddress: "127.0.0.1" };
    return req;
  }

  async function login(email: string) {
    const { res, state } = makeResponse();
    const handled = await handleAuthRoutes(
      requestWithBody("POST", { email, password: "secret123" }) as never,
      res as never,
      new URL("http://localhost/api/auth/login"),
    );
    expect(handled).toBe(true);
    return state;
  }

  it("compte MFA enrôlé : pas de session utilisable avant vérification du code", async () => {
    const { sessionManager } = seedMfaComposition();
    const state = await login("mfa@example.com");
    expect(state.status).toBe(200);
    const body = JSON.parse(state.body);
    expect(body.mfaRequired).toBe(true);
    expect(typeof body.challengeId).toBe("string");
    expect(state.headers["Set-Cookie"]).toBeUndefined();
    const sessions = await sessionManager.listActiveForIdentity("mfa-user");
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every((s) => s.revokedAt)).toBe(true);
  });

  it("code invalide refusé, code valide émet la session (challenge consommé)", async () => {
    seedMfaComposition();
    const loginState = await login("mfa@example.com");
    const { challengeId } = JSON.parse(loginState.body);

    const bad = makeResponse();
    await handleAuthRoutes(
      requestWithBody("POST", { challengeId, code: "000000" }) as never,
      bad.res as never,
      new URL("http://localhost/api/auth/mfa/verify"),
    );
    expect(bad.state.status).toBe(401);
    expect(bad.state.headers["Set-Cookie"]).toBeUndefined();

    const good = makeResponse();
    await handleAuthRoutes(
      requestWithBody("POST", { challengeId, code: "123456" }) as never,
      good.res as never,
      new URL("http://localhost/api/auth/mfa/verify"),
    );
    expect(good.state.status).toBe(200);
    expect(good.state.headers["Set-Cookie"]).toBeTruthy();
    const body = JSON.parse(good.state.body);
    expect(body.mfaVerified).toBe(true);

    const { sessionManager } = getSharedAuthComposition();
    expect((await sessionManager.get(body.sessionId))?.revokedAt).toBeUndefined();

    // Challenge à usage unique : le rejouer est refusé.
    const replay = makeResponse();
    await handleAuthRoutes(
      requestWithBody("POST", { challengeId, code: "123456" }) as never,
      replay.res as never,
      new URL("http://localhost/api/auth/mfa/verify"),
    );
    expect(replay.state.status).toBe(401);
  });

  it("attribut mfa_enabled (challenge AuthManager) : même exigence de second facteur", async () => {
    const { sessionManager } = seedMfaComposition();
    const state = await login("attr@example.com");
    expect(state.status).toBe(200);
    const body = JSON.parse(state.body);
    expect(body.mfaRequired).toBe(true);
    expect(state.headers["Set-Cookie"]).toBeUndefined();
    // La session créée par le provider avant le challenge est révoquée aussi.
    const sessions = await sessionManager.listActiveForIdentity("attr-user");
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every((s) => s.revokedAt)).toBe(true);
  });

  it("compte sans MFA enrôlée : session immédiate inchangée", async () => {
    seedMfaComposition();
    const state = await login("plain@example.com");
    expect(state.status).toBe(200);
    expect(state.headers["Set-Cookie"]).toBeTruthy();
    const body = JSON.parse(state.body);
    expect(body.mfaRequired).toBeUndefined();
    expect(body.success).toBe(true);
  });

  it("challenge inconnu refusé et champs manquants rejetés", async () => {
    seedMfaComposition();
    const bogus = makeResponse();
    await handleAuthRoutes(
      requestWithBody("POST", { challengeId: "inconnu", code: "123456" }) as never,
      bogus.res as never,
      new URL("http://localhost/api/auth/mfa/verify"),
    );
    expect(bogus.state.status).toBe(401);

    const missing = makeResponse();
    await handleAuthRoutes(
      requestWithBody("POST", {}) as never,
      missing.res as never,
      new URL("http://localhost/api/auth/mfa/verify"),
    );
    expect(missing.state.status).toBe(400);
  });

  it("statut MFA reflète l'enrôlement réel quand le port est monté", async () => {
    const { sessionManager } = seedMfaComposition();
    const session = await sessionManager.create("mfa-user", "default");
    const { res, state } = makeResponse();
    await handleAuthRoutes(
      makeRequest("GET", session.id) as never,
      res as never,
      new URL("http://localhost/api/auth/mfa/status"),
    );
    expect(state.status).toBe(200);
    const body = JSON.parse(state.body);
    expect(body.available).toBe(true);
    expect(body.enabled).toBe(true);
    expect(body.factors).toEqual(["totp"]);
  });

  it("chemin Router : login MFA exigé puis vérification émet le cookie", async () => {
    seedMfaComposition();
    const router = new Router();
    registerAuthRoutes(router);
    const routes = ((router as unknown) as {
      routes: Array<{
        path: string;
        method: string;
        handler: (req: never) => Promise<{ statusCode: number; headers?: Record<string, string>; body: Record<string, unknown> }>;
      }>;
    }).routes;
    const loginRoute = routes.find((r) => r.path === "/api/auth/login" && r.method === "POST")!;
    const verifyRoute = routes.find((r) => r.path === "/api/auth/mfa/verify" && r.method === "POST")!;
    expect(verifyRoute).toBeDefined();

    const loginRes = await loginRoute.handler({ body: { email: "mfa@example.com", password: "secret123" } } as never);
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.body["mfaRequired"]).toBe(true);
    expect(loginRes.headers?.["Set-Cookie"]).toBeUndefined();

    const verifyRes = await verifyRoute.handler({
      body: { challengeId: loginRes.body["challengeId"], code: "123456" },
    } as never);
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.headers?.["Set-Cookie"]).toBeTruthy();
    expect(verifyRes.body["mfaVerified"]).toBe(true);
  });
});

describe("password reset — Lot 4 (dispatcher + Router twin)", () => {
  function makePasswordResetTokenStore() {
    const entries = new Map<string, TokenEntry>();
    const store: TokenStore = {
      save: async (entry) => {
        entries.set(entry.tokenId, { ...entry });
      },
      findById: async (tokenId) => entries.get(tokenId) ?? null,
      revoke: async (tokenId) => {
        const entry = entries.get(tokenId);
        if (entry) {
          entries.set(tokenId, { ...entry, revokedAt: new Date().toISOString() });
        }
      },
      revokeAllForSession: async (sessionId) => {
        const now = new Date().toISOString();
        for (const [tokenId, entry] of entries) {
          if (entry.sessionId === sessionId && !entry.revokedAt) {
            entries.set(tokenId, { ...entry, revokedAt: now });
          }
        }
      },
    };
    return { entries, store };
  }

  const KNOWN = {
    id: "reset-user-1",
    tenantId: "default",
    email: "user@example.com",
    displayName: "Reset User",
    status: "active" as const,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    externalIdentities: [],
    attributes: {},
  };
  const DISABLED = {
    ...KNOWN,
    id: "reset-user-disabled",
    email: "disabled@example.com",
    status: "disabled" as const,
  };

  function seedPasswordResetComposition(
    options: { withEmail?: boolean; resetCapable?: boolean } = {},
  ) {
    resetSharedAuthComposition();
    const tokenFake = makePasswordResetTokenStore();
    const sent: EmailMessage[] = [];
    const emailPort =
      options.withEmail === false
        ? undefined
        : {
            send: vi.fn(async (message: EmailMessage) => {
              sent.push(message);
              return { messageId: "message-1" };
            }),
          };
    const identities = [KNOWN, DISABLED];
    const identityStore = {
      findById: async (id: string) =>
        identities.find((identity) => identity.id === id) ?? null,
      findByExternalIdentity: async () => null,
      findByEmail: async (email: string) =>
        identities.find((identity) => identity.email === email) ?? null,
      create: async () => undefined,
      update: async () => undefined,
      linkExternalIdentity: async () => {
        throw new Error("not used in tests");
      },
      unlinkExternalIdentity: async () => undefined,
    } as unknown as IdentityStore;
    const composition = getSharedAuthComposition({
      sessionStore: makeSessionStore(),
      identityStore: identityStore as never,
      credentialStore: {} as never,
      tokenStore: tokenFake.store,
      ...(emailPort ? { emailPort } : {}),
    });
    if (!composition.authManager) throw new Error("authManager expected");
    const resetPassword = vi.fn(
      async (input: { identityId: string; newPassword: string }) => {
        void input.identityId;
        return { ok: true as const, credentialId: "cred-reset" };
      },
    );
    composition.authManager.registerProvider({
      id: "local",
      capabilities: ["password"],
      authenticate: async () => ({
        status: "failed",
        error: { code: "not_used", message: "not used" },
      }),
      ...(options.resetCapable === false ? {} : { resetPassword }),
    } as never);
    return { tokenFake, sent, emailPort, resetPassword, composition };
  }

  function jsonRequest(method: string, body: unknown) {
    const req = Readable.from([Buffer.from(JSON.stringify(body))]) as unknown as {
      method: string;
      headers: Record<string, string>;
      socket: { remoteAddress: string };
    };
    req.method = method;
    req.headers = {};
    req.socket = { remoteAddress: "127.0.0.1" };
    return req;
  }

  async function dispatch(path: string, body: unknown) {
    const { res, state } = makeResponse();
    const handled = await handleAuthRoutes(
      jsonRequest("POST", body) as never,
      res as never,
      new URL(`http://localhost${path}`),
    );
    expect(handled).toBe(true);
    return state;
  }

  function sha256Hex(value: string): string {
    return createHash("sha256").update(value, "utf8").digest("hex");
  }

  function extractRawToken(sent: EmailMessage[], index = 0): string {
    const match = /token=([A-Za-z0-9_-]+)/.exec(sent[index]?.text ?? "");
    if (!match?.[1]) throw new Error("raw reset token not found in sent e-mail");
    return match[1];
  }

  it("e-mail inconnu : 200 générique exact, aucun token ni e-mail", async () => {
    const { tokenFake, sent } = seedPasswordResetComposition();
    const state = await dispatch("/api/auth/password-reset/request", {
      email: "nobody@example.com",
    });
    expect(state.status).toBe(200);
    expect(JSON.parse(state.body)).toEqual({ success: true });
    expect(tokenFake.entries.size).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it("identité désactivée : traitée comme inexistante (générique, aucun token)", async () => {
    const { tokenFake, sent } = seedPasswordResetComposition();
    const state = await dispatch("/api/auth/password-reset/request", {
      email: "disabled@example.com",
    });
    expect(state.status).toBe(200);
    expect(JSON.parse(state.body)).toEqual({ success: true });
    expect(tokenFake.entries.size).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it("e-mail connu : token SHA-256 stocké (TTL 15 min, sentinelle), brut uniquement dans l'e-mail", async () => {
    const { tokenFake, sent } = seedPasswordResetComposition();
    const state = await dispatch("/api/auth/password-reset/request", {
      email: "User@Example.com ",
    });
    expect(state.status).toBe(200);
    expect(JSON.parse(state.body)).toEqual({ success: true });

    const rawToken = extractRawToken(sent);
    expect(state.body).not.toContain(rawToken);
    expect(tokenFake.entries.size).toBe(1);
    const entry = tokenFake.entries.get(sha256Hex(rawToken));
    expect(entry).toBeDefined();
    expect(entry?.tokenId).toMatch(/^[0-9a-f]{64}$/);
    expect(entry?.tokenId).not.toBe(rawToken);
    expect(entry?.type).toBe("password-reset");
    expect(entry?.identityId).toBe(KNOWN.id);
    expect(entry?.sessionId).toBe(`pwd-reset:${KNOWN.id}`);
    expect(entry?.attributes).toEqual({ identityId: KNOWN.id });
    const ttlMs = Date.parse(entry!.expiresAt) - Date.now();
    expect(ttlMs).toBeGreaterThan(14 * 60 * 1000);
    expect(ttlMs).toBeLessThanOrEqual(15 * 60 * 1000);
    expect(sent[0]?.to).toBe("user@example.com");
  });

  it("consommation : mot de passe changé via le provider, token brûlé, toutes les sessions révoquées, rejeu refusé", async () => {
    const { tokenFake, sent, resetPassword, composition } =
      seedPasswordResetComposition();
    const ownSession = await composition.sessionManager.create(KNOWN.id, "default");
    const otherSession = await composition.sessionManager.create(KNOWN.id, "default");
    const foreignSession = await composition.sessionManager.create("foreign-1", "default");

    await dispatch("/api/auth/password-reset/request", { email: KNOWN.email });
    const rawToken = extractRawToken(sent);

    const state = await dispatch("/api/auth/password-reset/reset", {
      token: rawToken,
      newPassword: "brand-new-password",
    });
    expect(state.status).toBe(200);
    expect(JSON.parse(state.body).success).toBe(true);
    expect(state.body).not.toContain(rawToken);
    expect(resetPassword).toHaveBeenCalledTimes(1);
    expect(resetPassword).toHaveBeenCalledWith({
      identityId: KNOWN.id,
      newPassword: "brand-new-password",
    });
    expect(tokenFake.entries.get(sha256Hex(rawToken))?.revokedAt).toBeTruthy();
    expect((await composition.sessionManager.get(ownSession.id))?.revokedAt).toBeTruthy();
    expect((await composition.sessionManager.get(otherSession.id))?.revokedAt).toBeTruthy();
    expect((await composition.sessionManager.get(foreignSession.id))?.revokedAt).toBeUndefined();

    const replay = await dispatch("/api/auth/password-reset/reset", {
      token: rawToken,
      newPassword: "another-password",
    });
    expect(replay.status).toBe(400);
    expect(resetPassword).toHaveBeenCalledTimes(1);
  });

  it("token expiré refusé sans appel provider", async () => {
    const { tokenFake, resetPassword } = seedPasswordResetComposition();
    const rawToken = "raw-expired-token-value";
    tokenFake.entries.set(sha256Hex(rawToken), {
      tokenId: sha256Hex(rawToken),
      identityId: KNOWN.id,
      sessionId: `pwd-reset:${KNOWN.id}`,
      type: "password-reset",
      expiresAt: new Date(Date.now() - 1000).toISOString(),
      attributes: { identityId: KNOWN.id },
    });

    const state = await dispatch("/api/auth/password-reset/reset", {
      token: rawToken,
      newPassword: "brand-new-password",
    });
    expect(state.status).toBe(400);
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it("token révoqué ou mauvais type refusé sans appel provider", async () => {
    const { tokenFake, resetPassword } = seedPasswordResetComposition();
    const future = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    tokenFake.entries.set(sha256Hex("raw-revoked"), {
      tokenId: sha256Hex("raw-revoked"),
      identityId: KNOWN.id,
      sessionId: `pwd-reset:${KNOWN.id}`,
      type: "password-reset",
      expiresAt: future,
      revokedAt: new Date().toISOString(),
      attributes: { identityId: KNOWN.id },
    });
    tokenFake.entries.set(sha256Hex("raw-wrong-type"), {
      tokenId: sha256Hex("raw-wrong-type"),
      identityId: KNOWN.id,
      sessionId: "some-session",
      type: "session",
      expiresAt: future,
      attributes: {},
    });

    for (const token of ["raw-revoked", "raw-wrong-type"]) {
      const state = await dispatch("/api/auth/password-reset/reset", {
        token,
        newPassword: "brand-new-password",
      });
      expect(state.status).toBe(400);
    }
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it("policy d'abord : mot de passe trop court refusé sans brûler le token, retry valide accepté", async () => {
    const { tokenFake, sent, resetPassword } = seedPasswordResetComposition();
    await dispatch("/api/auth/password-reset/request", { email: KNOWN.email });
    const rawToken = extractRawToken(sent);

    const short = await dispatch("/api/auth/password-reset/reset", {
      token: rawToken,
      newPassword: "short",
    });
    expect(short.status).toBe(400);
    expect(JSON.parse(short.body).error).toContain("8 caractères");
    expect(resetPassword).not.toHaveBeenCalled();
    expect(tokenFake.entries.get(sha256Hex(rawToken))?.revokedAt).toBeUndefined();

    const retry = await dispatch("/api/auth/password-reset/reset", {
      token: rawToken,
      newPassword: "brand-new-password",
    });
    expect(retry.status).toBe(200);
    expect(resetPassword).toHaveBeenCalledTimes(1);
  });

  it("une seconde demande invalide le token précédent", async () => {
    const { tokenFake, sent, resetPassword } = seedPasswordResetComposition();
    await dispatch("/api/auth/password-reset/request", { email: KNOWN.email });
    const firstRaw = extractRawToken(sent, 0);
    await dispatch("/api/auth/password-reset/request", { email: KNOWN.email });
    const secondRaw = extractRawToken(sent, 1);

    expect(tokenFake.entries.get(sha256Hex(firstRaw))?.revokedAt).toBeTruthy();

    const stale = await dispatch("/api/auth/password-reset/reset", {
      token: firstRaw,
      newPassword: "brand-new-password",
    });
    expect(stale.status).toBe(400);
    expect(resetPassword).not.toHaveBeenCalled();

    const fresh = await dispatch("/api/auth/password-reset/reset", {
      token: secondRaw,
      newPassword: "brand-new-password",
    });
    expect(fresh.status).toBe(200);
    expect(resetPassword).toHaveBeenCalledTimes(1);
  });

  it("production sans expéditeur e-mail : 503 honnête pour un compte livrable, générique pour un inconnu", async () => {
    const { tokenFake } = seedPasswordResetComposition({ withEmail: false });
    const previousEnv = process.env.MOSAIX_ENV;
    process.env.MOSAIX_ENV = "production";
    try {
      const known = await dispatch("/api/auth/password-reset/request", {
        email: KNOWN.email,
      });
      expect(known.status).toBe(503);
      expect(JSON.parse(known.body).success).toBe(false);
      expect(tokenFake.entries.size).toBe(0);

      const unknown = await dispatch("/api/auth/password-reset/request", {
        email: "nobody@example.com",
      });
      expect(unknown.status).toBe(200);
      expect(JSON.parse(unknown.body)).toEqual({ success: true });
    } finally {
      if (previousEnv === undefined) {
        delete process.env.MOSAIX_ENV;
      } else {
        process.env.MOSAIX_ENV = previousEnv;
      }
    }
  });

  it("provider sans capacité reset : 503 avant brûlage du token", async () => {
    const { tokenFake, sent } = seedPasswordResetComposition({
      resetCapable: false,
    });
    await dispatch("/api/auth/password-reset/request", { email: KNOWN.email });
    const rawToken = extractRawToken(sent);

    const state = await dispatch("/api/auth/password-reset/reset", {
      token: rawToken,
      newPassword: "brand-new-password",
    });
    expect(state.status).toBe(503);
    expect(tokenFake.entries.get(sha256Hex(rawToken))?.revokedAt).toBeUndefined();
  });

  it("champs manquants rejetés (token ou mot de passe)", async () => {
    seedPasswordResetComposition();
    const noToken = await dispatch("/api/auth/password-reset/reset", {
      newPassword: "brand-new-password",
    });
    expect(noToken.status).toBe(400);
    const noPassword = await dispatch("/api/auth/password-reset/reset", {
      token: "anything",
    });
    expect(noPassword.status).toBe(400);
  });

  it("chemin Router : mêmes helpers partagés (request puis reset)", async () => {
    const { sent, resetPassword } = seedPasswordResetComposition();
    const router = new Router();
    registerAuthRoutes(router);
    const routes = ((router as unknown) as {
      routes: Array<{
        path: string;
        method: string;
        handler: (req: never) => Promise<{ statusCode: number; body: Record<string, unknown> }>;
      }>;
    }).routes;
    const requestRoute = routes.find(
      (r) => r.path === "/api/auth/password-reset/request" && r.method === "POST",
    )!;
    const resetRoute = routes.find(
      (r) => r.path === "/api/auth/password-reset/reset" && r.method === "POST",
    )!;
    expect(requestRoute).toBeDefined();
    expect(resetRoute).toBeDefined();

    const requestRes = await requestRoute.handler({
      body: { email: KNOWN.email },
    } as never);
    expect(requestRes.statusCode).toBe(200);
    expect(requestRes.body).toEqual({ success: true });

    const rawToken = extractRawToken(sent);
    const resetRes = await resetRoute.handler({
      body: { token: rawToken, newPassword: "brand-new-password" },
    } as never);
    expect(resetRes.statusCode).toBe(200);
    expect(resetRes.body["success"]).toBe(true);
    expect(resetPassword).toHaveBeenCalledWith({
      identityId: KNOWN.id,
      newPassword: "brand-new-password",
    });
  });
});

describe("unknown route", () => {
  it("declines to handle paths it does not own", async () => {
    const { res } = makeResponse();

    const handled = await handleAuthRoutes(
      makeRequest("GET") as never,
      res as never,
      new URL("http://localhost/api/auth/unknown"),
    );

    expect(handled).toBe(false);
  });
});
