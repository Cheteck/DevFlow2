/**
 * @server/routes — POST /api/spaces/:spaceId/capabilities (bascule de module).
 *
 * Couvre la matrice d'autorisation exigée avant intégration (lot C4.6 P2b) :
 * invité 401, service absent 503, tenant incorrect 403, non-gestionnaire 403,
 * gestionnaire autorisé avec persistance via le port, formulaire HTML accepté.
 */
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import {
  handleSpacesModuleToggleRoutes,
  type SpaceModuleSubject,
  type SpaceModuleToggleService,
} from "./spaces-routes.js";

const SPACE: SpaceModuleSubject = {
  id: "space-1",
  tenantId: "tenant-1",
  ownerId: "owner-1",
  team: [{ userId: "owner-1", role: "owner" }],
};

function makeRequest(body: string, contentType: string, accept = "application/json") {
  const req = Readable.from([Buffer.from(body)]) as unknown as {
    method: string;
    headers: Record<string, string>;
  };
  req.method = "POST";
  req.headers = { "content-type": contentType, accept };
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

function makeService(space: SpaceModuleSubject | null = SPACE) {
  const calls: Array<{ spaceId: string; capability: string; enabled: boolean }> = [];
  const service: SpaceModuleToggleService = {
    getSpaceAsync: async () => space ?? undefined,
    toggleCapability: async (spaceId, capability, enabled) => {
      calls.push({ spaceId, capability, enabled });
      return { id: spaceId, enabledCapabilities: enabled ? [capability] : [] };
    },
  };
  return { service, calls };
}

const asManager = () => true;
const asMember = () => false;
const manager = { id: "owner-1", roles: ["admin"], permissions: [] };
const url = () => new URL("http://localhost/api/spaces/space-1/capabilities");
const jsonBody = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ capability: "commerce", enabled: false, ...extra });

describe("POST /api/spaces/:spaceId/capabilities", () => {
  it("invité (aucun utilisateur) → 401, aucune mutation", async () => {
    const { service, calls } = makeService();
    const { res, state } = makeResponse();
    const handled = await handleSpacesModuleToggleRoutes(
      makeRequest(jsonBody(), "application/json") as never,
      res as never,
      url(),
      { tenantId: "tenant-1", spaceService: service, canManage: asManager },
    );

    expect(handled).toBe(true);
    expect(state.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("invité (id guest) → 401", async () => {
    const { service, calls } = makeService();
    const { res, state } = makeResponse();
    await handleSpacesModuleToggleRoutes(
      makeRequest(jsonBody(), "application/json") as never,
      res as never,
      url(),
      {
        currentUser: { id: "guest" },
        tenantId: "tenant-1",
        spaceService: service,
        canManage: asManager,
      },
    );

    expect(state.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("service ou canManage absent → 503, aucune mutation", async () => {
    const { res, state } = makeResponse();
    await handleSpacesModuleToggleRoutes(
      makeRequest(jsonBody(), "application/json") as never,
      res as never,
      url(),
      { currentUser: manager, tenantId: "tenant-1" },
    );

    expect(state.status).toBe(503);
    expect(JSON.parse(state.body).error).toContain("unavailable");
  });

  it("tenant de session différent du Space → 403, aucune mutation", async () => {
    const { service, calls } = makeService();
    const { res, state } = makeResponse();
    await handleSpacesModuleToggleRoutes(
      makeRequest(jsonBody(), "application/json") as never,
      res as never,
      url(),
      {
        currentUser: manager,
        tenantId: "tenant-autre",
        spaceService: service,
        canManage: asManager,
      },
    );

    expect(state.status).toBe(403);
    expect(JSON.parse(state.body).code).toBe("forbidden");
    expect(calls).toEqual([]);
  });

  it("membre non gestionnaire → 403, aucune mutation", async () => {
    const { service, calls } = makeService();
    const { res, state } = makeResponse();
    await handleSpacesModuleToggleRoutes(
      makeRequest(jsonBody(), "application/json") as never,
      res as never,
      url(),
      {
        currentUser: { id: "member-1", roles: ["member"], permissions: [] },
        tenantId: "tenant-1",
        spaceService: service,
        canManage: asMember,
      },
    );

    expect(state.status).toBe(403);
    expect(JSON.parse(state.body).code).toBe("forbidden");
    expect(calls).toEqual([]);
  });

  it("gestionnaire autorisé → 200 JSON et toggle persisté via le port", async () => {
    const { service, calls } = makeService();
    const { res, state } = makeResponse();
    await handleSpacesModuleToggleRoutes(
      makeRequest(jsonBody(), "application/json") as never,
      res as never,
      url(),
      {
        currentUser: manager,
        tenantId: "tenant-1",
        spaceService: service,
        canManage: asManager,
      },
    );

    expect(state.status).toBe(200);
    expect(JSON.parse(state.body)).toEqual({ id: "space-1", enabledCapabilities: [] });
    expect(calls).toEqual([{ spaceId: "space-1", capability: "commerce", enabled: false }]);
  });

  it("formulaire HTML autorisé → redirection saved=1 après persistance", async () => {
    const { service, calls } = makeService();
    const { res, state } = makeResponse();
    await handleSpacesModuleToggleRoutes(
      makeRequest(
        "capability=commerce&enabled=true",
        "application/x-www-form-urlencoded",
        "text/html",
      ) as never,
      res as never,
      url(),
      {
        currentUser: manager,
        tenantId: "tenant-1",
        spaceService: service,
        canManage: asManager,
      },
    );

    expect(state.status).toBe(303);
    expect(state.headers["Location"]).toContain("saved=1");
    expect(calls).toEqual([{ spaceId: "space-1", capability: "commerce", enabled: true }]);
  });

  it("espace introuvable → 404", async () => {
    const { service, calls } = makeService(null);
    const { res, state } = makeResponse();
    await handleSpacesModuleToggleRoutes(
      makeRequest(jsonBody(), "application/json") as never,
      res as never,
      url(),
      {
        currentUser: manager,
        tenantId: "tenant-1",
        spaceService: service,
        canManage: asManager,
      },
    );

    expect(state.status).toBe(404);
    expect(calls).toEqual([]);
  });
});
