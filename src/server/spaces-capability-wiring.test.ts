/**
 * @server — Surface HTTP Spaces (bascule de module) + route formulaire.
 * Le principal et le tenant viennent de la session ; le corps ne contient
 * que la cible et l'action. Le gestionnaire est revérifié par le BAC.
 */
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";

vi.mock("@mosaix/server", async () => {
  const surface = await vi.importActual(
    "../../packages/server/src/capability-http-surface.js",
  );
  const grants = await vi.importActual(
    "../../packages/server/src/capability-grants.js",
  );
  return { ...(surface as object), ...(grants as object) };
});

vi.setConfig({ testTimeout: 30_000 });
import type * as http from "node:http";
import {
  createSpacesCapabilityHandler,
  wireSpacesCapabilityHttpSurface,
} from "./spaces-capability-wiring.js";
import { handleSpacesModuleToggleRoutes } from "./routes/spaces-routes.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Faux DatabasePort émulant uniquement les requêtes du
 * `PostgresSpaceRepository` (stockage du blob `data` par id).
 */
function fakeDb() {
  const rows = new Map<string, string>();
  const statements: Array<{ sql: string; params: unknown[] }> = [];
  // Application d'état partagée query/execute (les writes ORM passent par
  // les deux canaux selon la méthode Repository utilisée).
  const applyWrite = (sql: string, args: unknown[]): boolean => {
    const paramForColumn = (column: string): unknown => {
      const insertMatch = /\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/.exec(sql);
      if (insertMatch) {
        const cols = insertMatch[1].split(",").map((c) => c.trim().replaceAll('"', ""));
        const idx = cols.indexOf(column);
        if (idx >= 0) return args[idx];
      }
      const assign = new RegExp(`"${column}"\\s*=\\s*\\$(\\d+)`).exec(sql);
      if (assign) return args[Number(assign[1]) - 1];
      return undefined;
    };
    if (sql.includes('INSERT INTO "spaces"."spaces"')) {
      rows.set(String(paramForColumn("id")), String(paramForColumn("data")));
      return true;
    }
    if (sql.includes('UPDATE "spaces"."spaces"')) {
      rows.set(String(args[args.length - 1]), String(paramForColumn("data")));
      return true;
    }
    return false;
  };
  const db = {
    capabilities: { dialect: "postgres", transactions: true, lock: {} },
    query: async (sql: string, params?: unknown[]) => {
      const args = params ?? [];
      statements.push({ sql, params: [...args] });
      if (applyWrite(sql, args)) return [];
      if (sql.includes('"spaces"."spaces"')) {
        const key = args.find((p) => typeof p === "string" && rows.has(p));
        return key ? [{ data: rows.get(key as string) }] : [];
      }
      return [];
    },
    execute: async (sql: string, params?: unknown[]) => {
      const args = params ?? [];
      statements.push({ sql, params: [...args] });
      applyWrite(sql, args);
      return 1;
    },
    transaction: async (fn: (tx: never) => Promise<never>) => fn(db as never),
    acquireMigrationLock: async () => ({ release: async () => {} }),
  };
  return { statements, rows, db };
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

function toggleReq(body: unknown, path = "/api/spaces/capabilities"): http.IncomingMessage {
  const stream = new PassThrough() as unknown as http.IncomingMessage & {
    headers: Record<string, string>;
    method: string;
    url: string;
  };
  stream.headers = { "content-type": "application/json" };
  stream.method = "POST";
  stream.url = path;
  stream.write(JSON.stringify(body));
  stream.end();
  return stream;
}

const GRANTS = [
  { permission: "spaces:module:toggle:tenant", tenantId: "default", subject: "user:user-1" },
  { permission: "spaces:module:toggle:tenant", tenantId: "default", subject: "user:user-2" },
];

function ctx(userId: string, isAuthenticated = true, tenantId = "default") {
  return {
    currentUser: { id: userId, role: "member" },
    isAuthenticated,
    tenantId,
  } as never;
}

async function seededHandler() {
  const { statements, rows, db } = fakeDb();
  const { createSpacesService } = await import(
    "../../apps/spaces/src/composition-root.js"
  );
  const service = createSpacesService(db as never);
  const space = await service.createSpaceFromTemplate(
    "Atelier Wiring",
    "business",
    "user-1",
    "default",
  );
  const handler = await createSpacesCapabilityHandler(db as never, GRANTS);
  return { handler, statements, rows, space };
}

describe("surface capability Spaces — module.toggle", () => {
  it("active puis désactive un module pour le gestionnaire, avec persistance", async () => {
    const { handler, rows, space } = await seededHandler();

    const resOn = new FakeRes();
    const handledOn = await handler(
      toggleReq({ spaceId: space.id, capability: "commerce.orders", enabled: true }),
      resOn as never,
      new URL("http://localhost/api/spaces/capabilities"),
      ctx("user-1"),
    );
    expect(handledOn).toBe(true);
    expect(resOn.status).toBe(200);
    const on = JSON.parse(resOn.body) as { enabledCapabilities: string[] };
    expect(on.enabledCapabilities).toContain("commerce.orders");
    expect(JSON.parse(rows.get(space.id) as string).enabledCapabilities).toContain(
      "commerce.orders",
    );

    const resOff = new FakeRes();
    await handler(
      toggleReq({ spaceId: space.id, capability: "commerce.orders", enabled: false }),
      resOff as never,
      new URL("http://localhost/api/spaces/capabilities"),
      ctx("user-1"),
    );
    expect(resOff.status).toBe(200);
    const off = JSON.parse(resOff.body) as { enabledCapabilities: string[] };
    expect(off.enabledCapabilities).not.toContain("commerce.orders");
    expect(JSON.parse(rows.get(space.id) as string).enabledCapabilities).not.toContain(
      "commerce.orders",
    );
  });

  it("non-gestionnaire → refus, aucune mutation", async () => {
    const { handler, rows, space } = await seededHandler();
    const before = rows.get(space.id);
    const res = new FakeRes();
    await handler(
      toggleReq({ spaceId: space.id, capability: "commerce.orders", enabled: true }),
      res as never,
      new URL("http://localhost/api/spaces/capabilities"),
      ctx("user-2"),
    );
    expect(res.status).not.toBe(200);
    expect(rows.get(space.id)).toBe(before);
  });

  it("anonyme → refus ; autre tenant → refus", async () => {
    const { handler, rows, space } = await seededHandler();
    const before = rows.get(space.id);

    const resAnon = new FakeRes();
    await handler(
      toggleReq({ spaceId: space.id, capability: "commerce.orders", enabled: true }),
      resAnon as never,
      new URL("http://localhost/api/spaces/capabilities"),
      ctx("user-1", false),
    );
    expect(resAnon.status).not.toBe(200);

    const resTenant = new FakeRes();
    await handler(
      toggleReq({ spaceId: space.id, capability: "commerce.orders", enabled: true }),
      resTenant as never,
      new URL("http://localhost/api/spaces/capabilities"),
      ctx("user-1", true, "other-tenant"),
    );
    expect(resTenant.status).not.toBe(200);
    expect(rows.get(space.id)).toBe(before);
  });

  it("sans grant spaces dans le fichier : surface non montée", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mosaix-spaces-grants-"));
    try {
      const file = join(dir, "grants.json");
      writeFileSync(file, JSON.stringify([
        { permission: "solara:post:create:tenant", tenantId: "default", subject: "role:member" },
      ]));
      let mounted = false;
      const { db } = fakeDb();
      const result = await wireSpacesCapabilityHttpSurface(db as never, {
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

// --- Route formulaire (dashboard) ---

function formReq(raw: string, acceptHtml: boolean): http.IncomingMessage {
  const stream = new PassThrough() as unknown as http.IncomingMessage & {
    headers: Record<string, string>;
    method: string;
    url: string;
  };
  stream.headers = {
    "content-type": "application/x-www-form-urlencoded",
    ...(acceptHtml ? { accept: "text/html" } : {}),
  };
  stream.method = "POST";
  stream.url = "/api/spaces/space-1/capabilities";
  stream.write(raw);
  stream.end();
  return stream;
}

const formDeps = (overrides: Record<string, unknown> = {}) => ({
  currentUser: { id: "owner-1", roles: ["member"], permissions: [] },
  tenantId: "default",
  spaceService: {
    getSpaceAsync: async () => ({
      id: "space-1",
      tenantId: "default",
      ownerId: "owner-1",
      team: [{ userId: "owner-1", role: "owner" }],
    }),
    toggleCapability: async (_id: string, capability: string, enabled: boolean) => ({
      id: "space-1",
      enabledCapabilities: enabled ? [capability] : [],
    }),
  },
  canManage: () => true,
  ...overrides,
});

describe("route formulaire — POST /api/spaces/:spaceId/capabilities", () => {
  it("HTML : redirection saved=1 après bascule", async () => {
    const calls: unknown[] = [];
    const deps = formDeps({
      spaceService: {
        getSpaceAsync: async () => ({
          id: "space-1", tenantId: "default", ownerId: "owner-1", team: [],
        }),
        toggleCapability: async (...args: unknown[]) => {
          calls.push(args);
          return { id: "space-1", enabledCapabilities: ["commerce.orders"] };
        },
      },
    });
    const res = new FakeRes();
    const handled = await handleSpacesModuleToggleRoutes(
      formReq("capability=commerce.orders&enabled=true", true),
      res as never,
      new URL("http://localhost/api/spaces/space-1/capabilities"),
      deps as never,
    );
    expect(handled).toBe(true);
    expect(res.status).toBe(303);
    expect(res.headers["Location"]).toContain("saved=1");
    expect(calls).toEqual([["space-1", "commerce.orders", true]]);
  });

  it("JSON : 200 avec l'état résultant ; enabled invalide → 400", async () => {
    const res = new FakeRes();
    await handleSpacesModuleToggleRoutes(
      formReq("capability=commerce.orders&enabled=false", false),
      res as never,
      new URL("http://localhost/api/spaces/space-1/capabilities"),
      formDeps() as never,
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ id: "space-1", enabledCapabilities: [] });

    const resBad = new FakeRes();
    await handleSpacesModuleToggleRoutes(
      formReq("capability=commerce.orders&enabled=yes", false),
      resBad as never,
      new URL("http://localhost/api/spaces/space-1/capabilities"),
      formDeps() as never,
    );
    expect(resBad.status).toBe(400);
    expect(JSON.parse(resBad.body).code).toBe("invalid_enabled");
  });

  it("non-gestionnaire → 403 ; autre tenant → 403 ; anonyme → 401", async () => {
    const url = new URL("http://localhost/api/spaces/space-1/capabilities");

    const resForbidden = new FakeRes();
    await handleSpacesModuleToggleRoutes(
      formReq("capability=commerce.orders&enabled=true", false),
      resForbidden as never,
      url,
      formDeps({ canManage: () => false }) as never,
    );
    expect(resForbidden.status).toBe(403);

    const resTenant = new FakeRes();
    await handleSpacesModuleToggleRoutes(
      formReq("capability=commerce.orders&enabled=true", false),
      resTenant as never,
      url,
      formDeps({
        spaceService: {
          getSpaceAsync: async () => ({
            id: "space-1", tenantId: "other", ownerId: "owner-1", team: [],
          }),
          toggleCapability: async () => ({ id: "space-1", enabledCapabilities: [] }),
        },
      }) as never,
    );
    expect(resTenant.status).toBe(403);

    const resAnon = new FakeRes();
    await handleSpacesModuleToggleRoutes(
      formReq("capability=commerce.orders&enabled=true", false),
      resAnon as never,
      url,
      formDeps({ currentUser: { id: "guest" } }) as never,
    );
    expect(resAnon.status).toBe(401);
  });
});
