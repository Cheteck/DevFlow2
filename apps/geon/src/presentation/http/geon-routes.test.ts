/**
 * @ijideals/geon — routes HTTP (lot 8.4) : authentification par
 * `req.principal`, parsing body/query par les schémas 8.1. Service stubbé ;
 * le routeur réel du SDK est utilisé pour retrouver les handlers.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Router, type HttpRequest } from "@mosaix/sdk";
import { registerGeonRoutes } from "./geon-routes.js";
import type { GeonDomainService } from "../../application/geon.service.js";

const svcStub = {
  createPlace: vi.fn(async (input: { name: string }) => ({ id: "place-1", name: input.name })),
  listPlaces: vi.fn(async () => []),
  searchNearby: vi.fn(async () => []),
  getPlace: vi.fn(async () => ({ id: "place-1" })),
  listPlacesByEntity: vi.fn(async () => [{ id: "place-1" }]),
  listAreasByEntity: vi.fn(async () => [{ id: "area-1" }]),
  calculateMatrix: vi.fn(async () => ({ distances: [[0]] })),
};

const router = new Router();
registerGeonRoutes(router, svcStub as GeonDomainService);

function req(overrides: Partial<HttpRequest>): HttpRequest {
  return { method: "GET", path: "/", headers: {}, ...overrides };
}

const authedPrincipal = { sub: "user-1", tenantId: "tenant-1", roles: [], permissions: ["geon:place:create:tenant"] };

async function call(method: string, path: string, request: HttpRequest) {
  const route = router.getRoutes().find((r) => r.method === method && r.path === path);
  if (!route) throw new Error(`route not found: ${method} ${path}`);
  return route.handler(request);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("geon-routes — authentification principal", () => {
  it("401 sans principal (createPlace jamais appelé)", async () => {
    const res = await call("POST", "/places", req({ method: "POST", body: { name: "Café", type: "cafe" } }));
    expect(res.statusCode).toBe(401);
    expect(svcStub.createPlace).not.toHaveBeenCalled();
  });

  it("401 si le principal n'a pas de tenantId (plus de repli « default »)", async () => {
    const res = await call("POST", "/places", req({
      method: "POST",
      principal: { sub: "user-1", tenantId: "  " },
      body: { name: "Café", type: "cafe" },
    }));
    expect(res.statusCode).toBe(401);
    expect(svcStub.createPlace).not.toHaveBeenCalled();
  });

  it("le contexte d'autorisation vient du principal (userId=sub, tenantId)", async () => {
    const res = await call("POST", "/places", req({
      method: "POST",
      principal: authedPrincipal,
      body: { name: "Café", type: "cafe" },
    }));
    expect(res.statusCode).toBe(201);
    const auth = svcStub.createPlace.mock.calls[0]?.[1] as { userId: string; tenantId: string } | undefined;
    expect(auth?.userId).toBe("user-1");
    expect(auth?.tenantId).toBe("tenant-1");
  });
});

describe("geon-routes — parsing des entrées", () => {
  it("400 sur body invalide (nom manquant)", async () => {
    const res = await call("POST", "/places", req({
      method: "POST",
      principal: authedPrincipal,
      body: { type: "cafe" },
    }));
    expect(res.statusCode).toBe(400);
    expect(svcStub.createPlace).not.toHaveBeenCalled();
  });

  it("400 sur query limit non numérique (plus de propagation au service)", async () => {
    const res = await call("GET", "/places", req({
      method: "GET",
      principal: authedPrincipal,
      query: { limit: "abc" },
    }));
    expect(res.statusCode).toBe(400);
    expect(svcStub.listPlaces).not.toHaveBeenCalled();
  });

  it("400 sur nearby sans lon/lat (plus de repli silencieux 0,0)", async () => {
    const res = await call("GET", "/places/search/nearby", req({
      method: "GET",
      principal: authedPrincipal,
      query: {},
    }));
    expect(res.statusCode).toBe(400);
    expect(svcStub.searchNearby).not.toHaveBeenCalled();
  });

  it("400 si le paramètre de route :id est absent", async () => {
    const res = await call("GET", "/places/:id", req({
      method: "GET",
      principal: authedPrincipal,
      params: {},
    }));
    expect(res.statusCode).toBe(400);
    expect(svcStub.getPlace).not.toHaveBeenCalled();
  });

  it("G2 : by-entity lieux — params transmis au service, principal exige", async () => {
    const res = await call("GET", "/places/by-entity/:entityType/:entityId", req({
      method: "GET",
      principal: authedPrincipal,
      params: { entityType: "cabinet", entityId: "cab-1" },
    }));
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual([{ id: "place-1" }]);
    expect(svcStub.listPlacesByEntity).toHaveBeenCalledTimes(1);
    expect(svcStub.listPlacesByEntity.mock.calls[0]?.[0]).toBe("cabinet");
    expect(svcStub.listPlacesByEntity.mock.calls[0]?.[1]).toBe("cab-1");

    const denied = await call("GET", "/places/by-entity/:entityType/:entityId", req({
      method: "GET",
      params: { entityType: "cabinet", entityId: "cab-1" },
    }));
    expect(denied.statusCode).toBe(401);

    const bad = await call("GET", "/areas/by-entity/:entityType/:entityId", req({
      method: "GET",
      principal: authedPrincipal,
      params: { entityType: "cabinet" },
    }));
    expect(bad.statusCode).toBe(400);
    expect(svcStub.listAreasByEntity).not.toHaveBeenCalled();
  });

  it("matrix : body valide parsé puis transmis au service", async () => {
    const res = await call("POST", "/routing/matrix", req({
      method: "POST",
      principal: authedPrincipal,
      body: {
        params: {
          origins: [{ longitude: 1, latitude: 2 }],
          destinations: [{ longitude: 3, latitude: 4 }],
        },
      },
    }));
    expect(res.statusCode).toBe(200);
    expect(svcStub.calculateMatrix).toHaveBeenCalledTimes(1);
  });
});
