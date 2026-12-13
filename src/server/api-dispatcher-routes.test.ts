/**
 * @server — Dispatch effectif des routes Citadelle/Imperia/Spaces/User
 * (lot C4.6 P3c) : garde admin Imperia, principal non falsifiable par le
 * corps (Citadelle), toggle Spaces revérifié, switch Space fail-closed.
 * Aucun service injecté = route non enregistrée (404), jamais de donnée
 * fabriquée.
 */
import { Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Router } from "@mosaix/http";
import { dispatchApiRequest, type ApiDispatcherContext } from "./api-dispatcher.js";
import { handleSolaraRoutes } from "./routes/solara-routes.js";
import {
  createTrustService,
  createTrustStore,
} from "../../packages/trust/src/index.js";
import {
  setSpaceContextPort,
  type SpaceContextPort,
} from "../shell/space-context.js";

function makeRequest(method: string, url: string, body = "") {
  const req = Readable.from([Buffer.from(body)]) as unknown as {
    method: string;
    url: string;
    headers: Record<string, string>;
  };
  req.method = method;
  req.url = url;
  req.headers = { "content-type": "application/json", accept: "application/json" };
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

function makeCtx(overrides: Record<string, unknown> = {}): ApiDispatcherContext {
  return {
    activeMode: "dark",
    currentUser: { id: "user-1", role: "member", permissions: [] },
    tenantId: "tenant-1",
    db: { capabilities: { dialect: "sqlite" } },
    isAuthenticated: true,
    ...overrides,
  } as unknown as ApiDispatcherContext;
}

afterEach(() => {
  setSpaceContextPort(undefined);
});

describe("dispatch /api/imperia/*", () => {
  it("non-admin → 403, le controller n'est pas appelé", async () => {
    const getHealth = vi.fn(async () => ({ statusCode: 200, body: { status: "ok" } }));
    const { res, state } = makeResponse();
    const handled = await dispatchApiRequest(
      makeRequest("GET", "/api/imperia/health") as never,
      res as never,
      new URL("http://localhost/api/imperia/health"),
      makeCtx({
        buildImperiaServices: async () => ({ controller: { getHealth } }),
      }),
    );

    expect(handled).toBe(true);
    expect(state.status).toBe(403);
    expect(getHealth).not.toHaveBeenCalled();
  });

  it("admin plateforme → la réponse du controller est transmise", async () => {
    const getHealth = vi.fn(async () => ({ statusCode: 200, body: { status: "ok" } }));
    const { res, state } = makeResponse();
    await dispatchApiRequest(
      makeRequest("GET", "/api/imperia/health") as never,
      res as never,
      new URL("http://localhost/api/imperia/health"),
      makeCtx({
        currentUser: { id: "admin-1", role: "admin", permissions: [] },
        buildImperiaServices: async () => ({ controller: { getHealth } }),
      }),
    );

    expect(state.status).toBe(200);
    expect(JSON.parse(state.body)).toEqual({ status: "ok" });
    expect(getHealth).toHaveBeenCalledTimes(1);
  });

  it("sans factory injectée → 404 (fail-closed, aucune donnée fabriquée)", async () => {
    const { res, state } = makeResponse();
    const handled = await dispatchApiRequest(
      makeRequest("GET", "/api/imperia/health") as never,
      res as never,
      new URL("http://localhost/api/imperia/health"),
      makeCtx({
        currentUser: { id: "admin-1", role: "admin", permissions: [] },
      }),
    );

    expect(handled).toBe(true);
    expect(state.status).toBe(404);
  });
});

describe("dispatch /api/admin/users (Citadelle)", () => {
  const fakeUserService = () => ({
    listUsers: vi.fn(async () => ({ users: [], total: 0, limit: 50, offset: 0 })),
    create: vi.fn(async (data: Record<string, unknown>) => ({ id: "u-new", ...data })),
    lookup: vi.fn(async () => null),
    updateUser: vi.fn(async () => null),
    deleteUser: vi.fn(async () => false),
  });

  it("un principal forgé dans le corps ne confère pas l'admin → 403, create jamais appelé", async () => {
    const userService = fakeUserService();
    const { res, state } = makeResponse();
    const body = JSON.stringify({
      email: "x@example.com",
      displayName: "X",
      password: "secret",
      principal: { sub: "admin-1", roles: ["admin"] },
      roles: ["admin"],
    });
    await dispatchApiRequest(
      makeRequest("POST", "/api/admin/users", body) as never,
      res as never,
      new URL("http://localhost/api/admin/users"),
      makeCtx({ buildCitadelleServices: () => ({ userService }) }),
    );

    expect(state.status).toBe(403);
    expect(userService.create).not.toHaveBeenCalled();
  });

  it("admin de session → create appelé avec les champs du corps", async () => {
    const userService = fakeUserService();
    const { res, state } = makeResponse();
    const body = JSON.stringify({
      email: "x@example.com",
      displayName: "X",
      password: "secret",
    });
    await dispatchApiRequest(
      makeRequest("POST", "/api/admin/users", body) as never,
      res as never,
      new URL("http://localhost/api/admin/users"),
      makeCtx({
        currentUser: { id: "admin-1", role: "admin", permissions: [] },
        buildCitadelleServices: () => ({ userService }),
      }),
    );

    expect(state.status).toBe(201);
    expect(userService.create).toHaveBeenCalledTimes(1);
  });
});

describe("dispatch /api/spaces/:id/capabilities", () => {
  const fakeServices = (canManage: boolean) => {
    const toggleCapability = vi.fn(async () => ({ id: "space-1", enabledCapabilities: [] }));
    return {
      toggleCapability,
      buildSpaceServices: () => ({
        spaceService: {},
        spaceModuleService: {
          getSpaceAsync: async () => ({
            id: "space-1",
            tenantId: "tenant-1",
            ownerId: "owner-1",
            team: [{ userId: "owner-1", role: "owner" }],
          }),
          toggleCapability,
        },
        canManageSpace: () => canManage,
      }),
    };
  };

  it("non-gestionnaire → 403, toggle jamais appelé", async () => {
    const { toggleCapability, buildSpaceServices } = fakeServices(false);
    const { res, state } = makeResponse();
    await dispatchApiRequest(
      makeRequest(
        "POST",
        "/api/spaces/space-1/capabilities",
        JSON.stringify({ capability: "commerce", enabled: false }),
      ) as never,
      res as never,
      new URL("http://localhost/api/spaces/space-1/capabilities"),
      makeCtx({ buildSpaceServices }),
    );

    expect(state.status).toBe(403);
    expect(JSON.parse(state.body).code).toBe("forbidden");
    expect(toggleCapability).not.toHaveBeenCalled();
  });

  it("gestionnaire → 200 et toggle persisté via le port", async () => {
    const { toggleCapability, buildSpaceServices } = fakeServices(true);
    const { res, state } = makeResponse();
    await dispatchApiRequest(
      makeRequest(
        "POST",
        "/api/spaces/space-1/capabilities",
        JSON.stringify({ capability: "commerce", enabled: false }),
      ) as never,
      res as never,
      new URL("http://localhost/api/spaces/space-1/capabilities"),
      makeCtx({ buildSpaceServices }),
    );

    expect(state.status).toBe(200);
    expect(toggleCapability).toHaveBeenCalledWith("space-1", "commerce", false);
  });

  it("sans buildSpaceServices → 404, rien n'est monté", async () => {
    const { res, state } = makeResponse();
    await dispatchApiRequest(
      makeRequest(
        "POST",
        "/api/spaces/space-1/capabilities",
        JSON.stringify({ capability: "commerce", enabled: true }),
      ) as never,
      res as never,
      new URL("http://localhost/api/spaces/space-1/capabilities"),
      makeCtx(),
    );

    expect(state.status).toBe(404);
  });
});

describe("dispatch /api/space/switch", () => {
  it("session absente → 401 et cookie de sélection effacé", async () => {
    const { res, state } = makeResponse();
    await dispatchApiRequest(
      makeRequest("POST", "/api/space/switch?spaceId=space-1") as never,
      res as never,
      new URL("http://localhost/api/space/switch?spaceId=space-1"),
      makeCtx({ isAuthenticated: false }),
    );

    expect(state.status).toBe(401);
    expect(state.headers["Set-Cookie"] ?? state.headers["set-cookie"] ?? "").toContain("Max-Age=0");
  });

  it("membre authentifié → 200 et cookie posé par le port Spaces", async () => {
    const port: SpaceContextPort = {
      resolveForViewer: async (spaceId, viewer) =>
        spaceId === "space-1" && viewer.principalId === "user-1"
          ? { id: spaceId, name: "Space 1", slug: spaceId, enabledCapabilities: [] }
          : undefined,
      listForViewer: async () => [],
    };
    setSpaceContextPort(port);
    const { res, state } = makeResponse();
    await dispatchApiRequest(
      makeRequest("POST", "/api/space/switch?spaceId=space-1") as never,
      res as never,
      new URL("http://localhost/api/space/switch?spaceId=space-1"),
      makeCtx(),
    );

    expect(state.status).toBe(200);
    expect(JSON.parse(state.body)).toEqual({ success: true, spaceId: "space-1" });
    expect(state.headers["Set-Cookie"] ?? state.headers["set-cookie"] ?? "").toContain(
      "mosaix_active_space=space-1",
    );
  });

  it("principal non membre → 404 uniforme et cookie effacé", async () => {
    const port: SpaceContextPort = {
      resolveForViewer: async () => undefined,
      listForViewer: async () => [],
    };
    setSpaceContextPort(port);
    const { res, state } = makeResponse();
    await dispatchApiRequest(
      makeRequest("POST", "/api/space/switch?spaceId=space-1") as never,
      res as never,
      new URL("http://localhost/api/space/switch?spaceId=space-1"),
      makeCtx(),
    );

    expect(state.status).toBe(404);
    expect(state.headers["Set-Cookie"] ?? state.headers["set-cookie"] ?? "").toContain("Max-Age=0");
  });
});

describe("dispatch /api/solara/*", () => {
  function makeSolaraRouter(captured: { req?: unknown }) {
    const router = new Router();
    router.post("/api/solara/comments", async (req) => {
      captured.req = req;
      return { statusCode: 201, body: { message: "Commentaire ajouté" } };
    });
    router.get("/api/solara/comments", async (req) => {
      captured.req = req;
      return { statusCode: 200, body: { comments: [] } };
    });
    return router;
  }

  it("authentifié → principal construit depuis le contexte serveur, body transmis", async () => {
    const captured: { req?: unknown } = {};
    const router = makeSolaraRouter(captured);
    const { res, state } = makeResponse();
    const handled = await dispatchApiRequest(
      makeRequest("POST", "/api/solara/comments", JSON.stringify({ postId: "p1", content: "salut" })) as never,
      res as never,
      new URL("http://localhost/api/solara/comments"),
      makeCtx({
        currentUser: { id: "user-9", role: "member", permissions: ["solara:comment:add:tenant"] },
        buildSolaraServices: () => ({ router }),
      }),
    );

    expect(handled).toBe(true);
    expect(state.status).toBe(201);
    const req = captured.req as {
      principal?: { sub: string; tenantId: string; roles: string[]; permissions: string[] };
      body?: unknown;
    };
    expect(req.principal).toEqual({
      sub: "user-9",
      tenantId: "tenant-1",
      roles: ["member"],
      permissions: ["solara:comment:add:tenant"],
    });
    expect(req.body).toEqual({ postId: "p1", content: "salut" });
  });

  it("invité (isAuthenticated false) → principal absent, jamais l'identité démo", async () => {
    const captured: { req?: unknown } = {};
    const router = makeSolaraRouter(captured);
    const { res, state } = makeResponse();
    await dispatchApiRequest(
      makeRequest("POST", "/api/solara/comments", JSON.stringify({ postId: "p1", content: "salut" })) as never,
      res as never,
      new URL("http://localhost/api/solara/comments"),
      makeCtx({ isAuthenticated: false, buildSolaraServices: () => ({ router }) }),
    );

    expect(state.status).toBe(201);
    const req = captured.req as { principal?: unknown };
    expect(req.principal).toBeUndefined();
  });

  it("sans factory injectée → 404 (fail-closed)", async () => {
    const { res, state } = makeResponse();
    const handled = await dispatchApiRequest(
      makeRequest("GET", "/api/solara/comments?postId=p1") as never,
      res as never,
      new URL("http://localhost/api/solara/comments?postId=p1"),
      makeCtx(),
    );

    expect(handled).toBe(true);
    expect(state.status).toBe(404);
  });

  it("tenant default + rôle gouverné → permissions enrichies depuis les grants", async () => {
    const captured: { req?: unknown } = {};
    const router = makeSolaraRouter(captured);
    const { res, state } = makeResponse();
    await dispatchApiRequest(
      makeRequest("GET", "/api/solara/comments?postId=p1") as never,
      res as never,
      new URL("http://localhost/api/solara/comments?postId=p1"),
      makeCtx({
        tenantId: "default",
        currentUser: { id: "owner-1", role: "admin", permissions: [] },
        buildSolaraServices: () => ({ router }),
      }),
    );

    expect(state.status).toBe(200);
    const req = captured.req as { principal?: { permissions: string[] } };
    expect(req.principal?.permissions).toContain("solara:feed:read:tenant");
    expect(req.principal?.permissions).toContain("solara:comment:add:tenant");
    expect(req.principal?.permissions).toContain("solara:reaction:add:tenant");
    // Union sans doublons.
    expect(new Set(req.principal?.permissions).size).toBe(req.principal?.permissions.length);
  });

  it("tenant différent → aucun enrichissement (permissions de base seules)", async () => {
    const captured: { req?: unknown } = {};
    const router = makeSolaraRouter(captured);
    const { res } = makeResponse();
    await dispatchApiRequest(
      makeRequest("GET", "/api/solara/comments?postId=p1") as never,
      res as never,
      new URL("http://localhost/api/solara/comments?postId=p1"),
      makeCtx({
        tenantId: "autre-tenant",
        currentUser: { id: "owner-1", role: "admin", permissions: ["base:perm"] },
        buildSolaraServices: () => ({ router }),
      }),
    );

    const req = captured.req as { principal?: { permissions: string[] } };
    expect(req.principal?.permissions).toEqual(["base:perm"]);
  });

  it("isAuthenticated indéterminé (undefined) → aucun principal construit", async () => {
    const captured: { req?: unknown } = {};
    const router = makeSolaraRouter(captured);
    const { res } = makeResponse();
    await handleSolaraRoutes(
      makeRequest("GET", "/api/solara/comments?postId=p1") as never,
      res as never,
      new URL("http://localhost/api/solara/comments?postId=p1"),
      {
        currentUser: { id: "owner-1", role: "admin", permissions: [] } as never,
        tenantId: "default",
        router,
      },
    );

    const req = captured.req as { principal?: unknown };
    expect(req.principal).toBeUndefined();
  });

  it("authentifié mais tenant serveur absent → aucun principal (aucun fallback inventé)", async () => {
    const captured: { req?: unknown } = {};
    const router = makeSolaraRouter(captured);
    const { res } = makeResponse();
    await handleSolaraRoutes(
      makeRequest("GET", "/api/solara/comments?postId=p1") as never,
      res as never,
      new URL("http://localhost/api/solara/comments?postId=p1"),
      {
        currentUser: { id: "owner-1", role: "admin", permissions: [] } as never,
        isAuthenticated: true,
        router,
      },
    );

    const req = captured.req as { principal?: unknown };
    expect(req.principal).toBeUndefined();
  });

  it("currentUser absent malgré isAuthenticated → aucun principal", async () => {
    const captured: { req?: unknown } = {};
    const router = makeSolaraRouter(captured);
    const { res } = makeResponse();
    await handleSolaraRoutes(
      makeRequest("GET", "/api/solara/comments?postId=p1") as never,
      res as never,
      new URL("http://localhost/api/solara/comments?postId=p1"),
      {
        currentUser: undefined as never,
        tenantId: "default",
        isAuthenticated: true,
        router,
      },
    );

    const req = captured.req as { principal?: unknown };
    expect(req.principal).toBeUndefined();
  });

  it("chargement des grants impossible → repli fail-closed sur les permissions de base", async () => {
    const captured: { req?: unknown } = {};
    const router = makeSolaraRouter(captured);
    const { res, state } = makeResponse();
    const handled = await handleSolaraRoutes(
      makeRequest("GET", "/api/solara/comments?postId=p1") as never,
      res as never,
      new URL("http://localhost/api/solara/comments?postId=p1"),
      {
        currentUser: { id: "owner-1", role: "admin", permissions: ["base:perm"] } as never,
        tenantId: "default",
        isAuthenticated: true,
        router,
        loadGrants: async () => {
          throw new Error("grants unreadable");
        },
      },
    );

    expect(handled).toBe(true);
    expect(state.status).toBe(200);
    const req = captured.req as { principal?: { permissions: string[] } };
    expect(req.principal?.permissions).toEqual(["base:perm"]);
  });
});

describe("dispatch /api/trust/*", () => {
  function trustStatementBody(): string {
    return JSON.stringify({
      subject: { namespace: "solara", type: "card", id: "card-1" },
      kind: "author-verified",
      evidence: [{ kind: "attestation", ref: "evidence://attestation-1" }],
      observedAt: "2026-12-01T00:00:00.000Z",
      provenance: { source: "solara", contextRef: "card/card-1" },
    });
  }

  it("sans factory injectée → 404 (fail-closed, mirror Solara)", async () => {
    const { res, state } = makeResponse();
    const handled = await dispatchApiRequest(
      makeRequest("POST", "/api/trust/statements", trustStatementBody()) as never,
      res as never,
      new URL("http://localhost/api/trust/statements"),
      makeCtx(),
    );

    expect(handled).toBe(true);
    expect(state.status).toBe(404);
  });

  it("admin tenant default + factory → 201, tenant imposé par le contexte serveur", async () => {
    const service = createTrustService(createTrustStore());
    const { res, state } = makeResponse();
    const handled = await dispatchApiRequest(
      makeRequest("POST", "/api/trust/statements", trustStatementBody()) as never,
      res as never,
      new URL("http://localhost/api/trust/statements"),
      makeCtx({
        tenantId: "default",
        currentUser: { id: "admin-1", role: "admin", permissions: [] },
        buildTrustServices: () => ({ service }),
      }),
    );

    expect(handled).toBe(true);
    expect(state.status).toBe(201);
    const { statement } = JSON.parse(state.body) as {
      statement: { claimedBy: string; provenance: { tenantId: string } };
    };
    expect(statement.claimedBy).toBe("admin-1");
    expect(statement.provenance.tenantId).toBe("default");
  });

  it("membre (raise seul) → 403 sur record via le dispatcher", async () => {
    const service = createTrustService(createTrustStore());
    const { res, state } = makeResponse();
    await dispatchApiRequest(
      makeRequest("POST", "/api/trust/statements", trustStatementBody()) as never,
      res as never,
      new URL("http://localhost/api/trust/statements"),
      makeCtx({
        tenantId: "default",
        currentUser: { id: "member-1", role: "member", permissions: [] },
        buildTrustServices: () => ({ service }),
      }),
    );

    expect(state.status).toBe(403);
  });
});
