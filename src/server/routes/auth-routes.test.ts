/**
 * @server/routes — self-service security endpoints (sessions + MFA status).
 *
 * The shared auth composition is a singleton, so each test resets it and seeds
 * an isolated in-memory session store. No database, no network.
 */

import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Session, SessionStore } from "@mosaix/ports-session-store";
import {
  getSharedAuthComposition,
  resetSharedAuthComposition,
} from "../../../bootstrap/auth-composition.js";
import { handleAuthRoutes } from "./auth-routes.js";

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
    writeHead(status: number) {
      state.status = status;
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
