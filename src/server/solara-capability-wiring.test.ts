/**
 * @server — Surface HTTP capability Solara (convergence DEC-14).
 * Le principal vient de la session ; l'auteur est dérivé du contexte
 * vérifié ; les champs d'identité du corps sont ignorés.
 */
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";

// Le package @mosaix/server est consommé via son dist en production ; en test
// on charge les vraies sources du handler/grants sans la chaîne bac-discovery
// (même patron que capability-http-wiring.test.ts).
vi.mock("@mosaix/server", async () => {
  const surface = await vi.importActual(
    "../../packages/server/src/capability-http-surface.js",
  );
  const grants = await vi.importActual(
    "../../packages/server/src/capability-grants.js",
  );
  return { ...(surface as object), ...(grants as object) };
});

// Cold imports of the Solara composition exceed the default 5s timeout under parallel load.
vi.setConfig({ testTimeout: 30_000 });
import type * as http from "node:http";
import {
  createSolaraCapabilityHandler,
  wireSolaraCapabilityHttpSurface,
} from "./solara-capability-wiring.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function fakeDb() {
  const statements: Array<{ sql: string; params: unknown[] }> = [];
  // Lot 1A : profils réellement stockés — l'update ORM est suivi d'une
  // relecture (plus de UPDATE…RETURNING), le fake doit appliquer l'update.
  const profiles = new Map<string, Record<string, unknown>>();
  const profileKey = (ns: unknown, type: unknown, id: unknown, tenant: unknown) =>
    `${String(tenant)}|${String(ns)}|${String(type)}|${String(id)}`;
  const db = {
      capabilities: { dialect: "postgres", transactions: true, lock: {} },
      query: async (sql: string, params?: unknown[]) => {
        statements.push({ sql, params: params ? [...params] : [] });
        // Lot 4 : la création paresseuse relit le profil stocké ; répondre
        // une ligne pour les SELECT social_profiles (params: ns, type, id, tenant).
        if (sql.includes('"social_profiles"') && sql.includes("SELECT")) {
          const [namespace, type, id, tenantId] = params ?? [];
          const key = profileKey(namespace, type, id, tenantId);
          let row = profiles.get(key);
          if (!row) {
            row = {
              id: "sp-fake",
              actorNamespace: namespace,
              actorType: type,
              actorId: id,
              tenantId,
              visibility: "private",
              createdAt: new Date(),
              updatedAt: null,
            };
            profiles.set(key, row);
          }
          return [row];
        }
        return [];
      },
      execute: async (sql: string, params?: unknown[]) => {
        statements.push({ sql, params: params ? [...params] : [] });
        // updateWhere ORM visibilité : params [visibility, updatedAt, ns, type, id, tenant].
        if (sql.includes('"social_profiles"') && sql.includes("UPDATE") && params) {
          const [visibility, updatedAt, namespace, type, id, tenantId] = params;
          const row = profiles.get(profileKey(namespace, type, id, tenantId));
          if (row) {
            row["visibility"] = visibility;
            row["updatedAt"] = updatedAt;
          }
        }
        return 1;
      },
      // Lot 7 P1 : la tx est le même queryable (composites profil+écriture).
      transaction: async (fn: (tx: never) => Promise<never>) => fn(db as never),
      acquireMigrationLock: async () => ({ release: async () => {} }),
  };
  return { statements, db };
}

class FakeRes {
  status = 0;
  body = "";
  headers: Record<string, string> = {};
  setHeader(name: string, value: string): void {
    this.headers[name] = value;
  }
  writeHead(status: number, headers?: Record<string, string>): void {
    this.status = status;
    if (headers) Object.assign(this.headers, headers);
  }
  end(body?: unknown): void {
    this.body = typeof body === "string" ? body : JSON.stringify(body ?? null);
  }
}

function postReq(body: unknown): http.IncomingMessage {
  const stream = new PassThrough() as unknown as http.IncomingMessage & {
    headers: Record<string, string>;
    method: string;
    url: string;
  };
  stream.headers = { "content-type": "application/json" };
  stream.method = "POST";
  stream.url = "/api/solara/posts";
  stream.write(JSON.stringify(body));
  stream.end();
  return stream;
}

const GRANTS = [
  {
    permission: "solara:post:create:tenant",
    tenantId: "default",
    subject: "user:user-1",
  },
];

function ctx(isAuthenticated: boolean) {
  return {
    currentUser: { id: "user-1", role: "member" },
    isAuthenticated,
    tenantId: "default",
  } as never;
}

describe("surface capability Solara", () => {
  it("publie avec l'auteur du principal, actorId du corps ignoré", async () => {
    const { statements, db } = fakeDb();
    const handler = await createSolaraCapabilityHandler(db as never, GRANTS);
    const res = new FakeRes();

    const handled = await handler(
      postReq({ content: "bonjour", actorId: "forged", actorType: "space" }),
      res as never,
      new URL("http://localhost/api/solara/posts"),
      ctx(true),
    );

    expect(handled).toBe(true);
    expect(res.status).toBe(200);
    const value = JSON.parse(res.body) as { actorId?: string; actorType?: string };
    expect(value.actorId).toBe("user-1");
    expect(value.actorType).toBe("user");
    const insert = statements.find((s) => s.sql.includes('INSERT INTO "solara"."posts"'));
    expect(insert?.params).toContain("user-1");
    expect(insert?.params).not.toContain("forged");
  });

  it("anonyme : aucun principal → refus, aucune persistance", async () => {
    const { statements, db } = fakeDb();
    const handler = await createSolaraCapabilityHandler(db as never, GRANTS);
    const res = new FakeRes();

    await handler(
      postReq({ content: "anonyme" }),
      res as never,
      new URL("http://localhost/api/solara/posts"),
      ctx(false),
    );

    expect(res.status).not.toBe(200);
    expect(
      statements.some((s) => s.sql.includes('INSERT INTO "solara"."posts"')),
    ).toBe(false);
  });

  it("GET /api/solara/profile : propriétaire authentifié → projection, anonyme → refus", async () => {
    const grants = [
      ...GRANTS,
      {
        permission: "solara:profile:read:tenant",
        tenantId: "default",
        subject: "user:user-1",
      },
    ];
    const actorResolver = {
      resolve: async (reference: never, _principalId: string) => {
        void _principalId;
        return {
          reference,
          identity: { displayName: "User user-1" },
          activeFeatures: { features: [] },
          access: { isOwner: true },
          resolvedAt: new Date().toISOString(),
        } as never;
      },
      checkOwnership: async () => true,
    };
    const { db } = fakeDb();
    const handler = await createSolaraCapabilityHandler(db as never, grants, {
      actorResolver: actorResolver as never,
    });

    const getReq = () => {
      const stream = new PassThrough() as unknown as http.IncomingMessage & {
        headers: Record<string, string>;
        method: string;
        url: string;
      };
      stream.headers = {};
      stream.method = "GET";
      stream.url = "/api/solara/profile?actorNamespace=citadelle&actorType=user&actorId=user-1";
      stream.end();
      return stream;
    };

    const resOk = new FakeRes();
    const handled = await handler(
      getReq(),
      resOk as never,
      new URL("http://localhost/api/solara/profile?actorNamespace=citadelle&actorType=user&actorId=user-1"),
      ctx(true),
    );
    expect(handled).toBe(true);
    expect(resOk.status).toBe(200);
    const value = JSON.parse(resOk.body) as {
      identity?: { displayName?: string };
      profile?: { visibility?: string } | null;
    };
    expect(value.identity?.displayName).toBe("User user-1");
    expect(value.profile?.visibility).toBe("private");

    const resAnon = new FakeRes();
    await handler(
      getReq(),
      resAnon as never,
      new URL("http://localhost/api/solara/profile?actorNamespace=citadelle&actorType=user&actorId=user-1"),
      ctx(false),
    );
    expect(resAnon.status).not.toBe(200);
  });

  it("POST /api/solara/profile/visibility : opt-in propriétaire → public", async () => {
    const grants = [
      ...GRANTS,
      {
        permission: "solara:profile:update-visibility:tenant",
        tenantId: "default",
        subject: "user:user-1",
      },
    ];
    const actorResolver = {
      resolve: async (reference: never) =>
        ({
          reference,
          identity: { displayName: "User user-1" },
          activeFeatures: { features: [] },
          access: { isOwner: true },
          resolvedAt: new Date().toISOString(),
        }) as never,
      checkOwnership: async () => true,
    };
    const { statements, db } = fakeDb();
    const handler = await createSolaraCapabilityHandler(db as never, grants, {
      actorResolver: actorResolver as never,
    });

    const req = new PassThrough() as unknown as http.IncomingMessage & {
      headers: Record<string, string>;
      method: string;
      url: string;
    };
    req.headers = { "content-type": "application/json" };
    req.method = "POST";
    req.url = "/api/solara/profile/visibility?actorNamespace=citadelle&actorType=user&actorId=user-1";
    req.write(JSON.stringify({ visibility: "public" }));
    req.end();

    const res = new FakeRes();
    const handled = await handler(
      req,
      res as never,
      new URL("http://localhost/api/solara/profile/visibility?actorNamespace=citadelle&actorType=user&actorId=user-1"),
      ctx(true),
    );

    expect(handled).toBe(true);
    expect(res.status).toBe(200);
    const value = JSON.parse(res.body) as { profile?: { visibility?: string } | null };
    expect(value.profile?.visibility).toBe("public");
    expect(
      statements.some((s) => s.sql.includes('UPDATE "solara"."social_profiles"')),
    ).toBe(true);
  });

  it("réserve clôture : erreur repository en lecture profil → refus sans fuite d'identité", async () => {
    const grants = [
      ...GRANTS,
      { permission: "solara:profile:read:tenant", tenantId: "default", subject: "user:user-1" },
    ];
    const actorResolver = {
      resolve: async (reference: never) =>
        ({
          reference,
          identity: { displayName: "User user-1" },
          activeFeatures: { features: [] },
          access: { isOwner: true },
          resolvedAt: new Date().toISOString(),
        }) as never,
      checkOwnership: async () => true,
    };
    const { db } = fakeDb();
    const failingDb = {
      ...db,
      query: async (sql: string, params?: unknown[]) => {
        if (sql.includes('"social_profiles"') && sql.includes("SELECT")) {
          throw new Error("repository down");
        }
        return db.query(sql, params);
      },
    };
    const handler = await createSolaraCapabilityHandler(failingDb as never, grants, {
      actorResolver: actorResolver as never,
    });

    const req = new PassThrough() as unknown as http.IncomingMessage & {
      headers: Record<string, string>;
      method: string;
      url: string;
    };
    req.headers = {};
    req.method = "GET";
    req.url = "/api/solara/profile?actorNamespace=citadelle&actorType=user&actorId=user-1";
    req.end();

    const res = new FakeRes();
    await handler(
      req,
      res as never,
      new URL("http://localhost/api/solara/profile?actorNamespace=citadelle&actorType=user&actorId=user-1"),
      ctx(true),
    );

    expect(res.status).toBe(500);
    expect(res.body).not.toContain("User user-1");
  });

  it("réserve clôture : tenant du contexte serveur divergent des grants → refus", async () => {
    const { db } = fakeDb();
    const handler = await createSolaraCapabilityHandler(db as never, GRANTS);
    const res = new FakeRes();

    await handler(
      postReq({ content: "mauvais tenant" }),
      res as never,
      new URL("http://localhost/api/solara/posts"),
      {
        currentUser: { id: "user-1", role: "member" },
        isAuthenticated: true,
        tenantId: "other-tenant",
      } as never,
    );

    expect(res.status).not.toBe(200);
  });

  it("réserve clôture : GET profil avec tenant de contexte divergent des grants → refus sans fuite", async () => {
    const grants = [
      ...GRANTS,
      { permission: "solara:profile:read:tenant", tenantId: "default", subject: "user:user-1" },
    ];
    const actorResolver = {
      resolve: async (reference: never) =>
        ({
          reference,
          identity: { displayName: "User user-1" },
          activeFeatures: { features: [] },
          access: { isOwner: true },
          resolvedAt: new Date().toISOString(),
        }) as never,
      checkOwnership: async () => true,
    };
    const { db } = fakeDb();
    const handler = await createSolaraCapabilityHandler(db as never, grants, {
      actorResolver: actorResolver as never,
    });

    const req = new PassThrough() as unknown as http.IncomingMessage & {
      headers: Record<string, string>;
      method: string;
      url: string;
    };
    req.headers = {};
    req.method = "GET";
    req.url = "/api/solara/profile?actorNamespace=citadelle&actorType=user&actorId=user-1";
    req.end();

    const res = new FakeRes();
    await handler(
      req,
      res as never,
      new URL("http://localhost/api/solara/profile?actorNamespace=citadelle&actorType=user&actorId=user-1"),
      {
        currentUser: { id: "user-1", role: "member" },
        isAuthenticated: true,
        tenantId: "other-tenant",
      } as never,
    );

    expect(res.status).not.toBe(200);
    expect(res.body).not.toContain("User user-1");
  });

  it("POST /api/solara/followers : Space public → 200 relation, champs hors cible ignorés", async () => {
    const grants = [
      ...GRANTS,
      { permission: "solara:follower:add:tenant", tenantId: "default", subject: "user:user-1" },
    ];
    const actorResolver = {
      resolve: async (reference: never) =>
        ({
          reference,
          identity: { displayName: "Space One" },
          activeFeatures: { features: [] },
          access: { isOwner: false },
          resolvedAt: new Date().toISOString(),
        }) as never,
      checkOwnership: async () => false,
    };
    const { statements, db } = fakeDb();
    // Profil Space public pour ce test (le fake de base répond private).
    const publicProfileDb = {
      ...db,
      query: async (sql: string, params?: unknown[]) => {
        if (sql.includes('"social_profiles"') && sql.includes("SELECT")) {
          const [namespace, type, id, tenantId] = params ?? [];
          return [{
            id: "sp-public",
            actorNamespace: namespace,
            actorType: type,
            actorId: id,
            tenantId,
            visibility: "public",
            createdAt: new Date(),
            updatedAt: null,
          }];
        }
        return db.query(sql, params);
      },
    };
    const handler = await createSolaraCapabilityHandler(publicProfileDb as never, grants, {
      actorResolver: actorResolver as never,
    });

    const res = new FakeRes();
    const handled = await handler(
      postReq({
        targetNamespace: "spaces",
        targetType: "space",
        targetId: "space-1",
        actorId: "forged",
        principalId: "forged",
      }),
      res as never,
      new URL("http://localhost/api/solara/followers"),
      ctx(true),
    );

    expect(handled).toBe(true);
    expect(res.status).toBe(200);
    const value = JSON.parse(res.body) as {
      followerActorId?: string;
      targetActorId?: string;
      targetActorType?: string;
    };
    expect(value.followerActorId).toBe("user-1");
    expect(value.targetActorId).toBe("space-1");
    expect(value.targetActorType).toBe("space");
    expect(
      statements.some((s) => s.sql.includes('INSERT INTO "solara"."followers"')),
    ).toBe(true);
  });

  it("POST /api/solara/followers : cible utilisateur → 400 sans relation ; profil privé → 404", async () => {
    const grants = [
      ...GRANTS,
      { permission: "solara:follower:add:tenant", tenantId: "default", subject: "user:user-1" },
    ];
    const actorResolver = {
      resolve: async (reference: never) =>
        ({
          reference,
          identity: { displayName: "Space One" },
          activeFeatures: { features: [] },
          access: { isOwner: false },
          resolvedAt: new Date().toISOString(),
        }) as never,
      checkOwnership: async () => false,
    };
    const { statements, db } = fakeDb();
    const handler = await createSolaraCapabilityHandler(db as never, grants, {
      actorResolver: actorResolver as never,
    });

    const resUser = new FakeRes();
    await handler(
      postReq({ targetNamespace: "citadelle", targetType: "user", targetId: "user-2" }),
      resUser as never,
      new URL("http://localhost/api/solara/followers"),
      ctx(true),
    );
    expect(resUser.status).toBe(400);
    expect(resUser.body).toContain("INVALID_INPUT");

    const resPrivate = new FakeRes();
    await handler(
      postReq({ targetNamespace: "spaces", targetType: "space", targetId: "space-1" }),
      resPrivate as never,
      new URL("http://localhost/api/solara/followers"),
      ctx(true),
    );
    expect(resPrivate.status).toBe(404);
    expect(resPrivate.body).not.toContain("Space One");
    expect(
      statements.some((s) => s.sql.includes('INSERT INTO "solara"."followers"')),
    ).toBe(false);
  });

  it("POST /api/solara/followers : anonyme → refus", async () => {
    const grants = [
      ...GRANTS,
      { permission: "solara:follower:add:tenant", tenantId: "default", subject: "user:user-1" },
    ];
    const { db } = fakeDb();
    const handler = await createSolaraCapabilityHandler(db as never, grants);
    const res = new FakeRes();

    await handler(
      postReq({ targetNamespace: "spaces", targetType: "space", targetId: "space-1" }),
      res as never,
      new URL("http://localhost/api/solara/followers"),
      ctx(false),
    );

    expect(res.status).not.toBe(200);
  });

  it("sans grant solara dans le fichier : surface non montée", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mosaix-solara-grants-"));
    try {
      const file = join(dir, "grants.json");
      writeFileSync(file, JSON.stringify([
        { permission: "portfolio:vendable:read:platform", tenantId: "default", subject: "role:admin" },
      ]));
      let mounted = false;
      const { db } = fakeDb();
      const result = await wireSolaraCapabilityHttpSurface(db as never, {
        grantsPath: file,
        mount: () => {
          mounted = true;
        },
      });
      expect(result).toBe(false);
      expect(mounted).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
