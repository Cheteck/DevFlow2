/**
 * @server/routes — Portfolio API surface (hors médias).
 * Délégation du routeur BAC complet : retrait du préfixe /api, principal
 * effectif, chemins média laissés à portfolio-media-routes, 401 invité
 * sur les écritures.
 */

import { describe, expect, it } from "vitest";
import { Readable } from "node:stream";
import type * as http from "node:http";
import type { HttpRequest, HttpResponse, Router } from "@mosaix/http";
import type { UserProfile } from "../../shell/profiles.js";
import { handlePortfolioRoutes } from "./portfolio-routes.js";

const CURRENT_USER = {
  id: "usr_admin",
  role: "admin",
  permissions: ["portfolio:vendable:read:platform"],
} as unknown as UserProfile;

function makeRequest(method: string, rawBody = "") {
  const req = Readable.from([Buffer.from(rawBody, "utf-8")]) as unknown as {
    method: string;
    headers: Record<string, string>;
  };
  req.method = method;
  req.headers = {
    "content-type": "application/json",
    "content-length": String(Buffer.byteLength(rawBody)),
  };
  return req as unknown as http.IncomingMessage;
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
  return { res: res as unknown as http.ServerResponse, state };
}

function makeFakeRouter(response: HttpResponse = { statusCode: 200, body: { ok: true } }) {
  const calls: HttpRequest[] = [];
  const router = {
    handle: async (req: HttpRequest): Promise<HttpResponse> => {
      calls.push(req);
      return response;
    },
  } as unknown as Router;
  return { router, calls };
}

describe("handlePortfolioRoutes", () => {
  it("délègue GET /api/portfolio/analytics au routeur BAC avec le préfixe retiré et le principal effectif", async () => {
    const { router, calls } = makeFakeRouter({
      statusCode: 200,
      body: { total: 3, byStatus: { Published: 1 }, byType: {}, avgCompleteness: 80 },
    });
    const { res, state } = makeResponse();
    const handled = await handlePortfolioRoutes(
      makeRequest("GET"),
      res,
      new URL("http://localhost/api/portfolio/analytics"),
      { currentUser: CURRENT_USER, tenantId: "tenant_test", isAuthenticated: true, router },
    );
    expect(handled).toBe(true);
    expect(state.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.path).toBe("/portfolio/analytics");
    expect(calls[0]!.principal?.sub).toBe("usr_admin");
    expect(calls[0]!.principal?.permissions).toContain("portfolio:vendable:read:platform");
  });

  it("propage la query (?status=) vers le routeur", async () => {
    const { router, calls } = makeFakeRouter({ statusCode: 200, body: { proposals: [], count: 0 } });
    const { res } = makeResponse();
    await handlePortfolioRoutes(
      makeRequest("GET"),
      res,
      new URL("http://localhost/api/portfolio/proposals?status=Submitted"),
      { currentUser: CURRENT_USER, tenantId: "tenant_test", isAuthenticated: true, router },
    );
    expect(calls[0]!.path).toBe("/portfolio/proposals");
    expect(calls[0]!.query).toEqual({ status: "Submitted" });
  });

  it("laisse les chemins média à portfolio-media-routes (retourne false, routeur non appelé)", async () => {
    const { router, calls } = makeFakeRouter();
    const { res } = makeResponse();
    const handled = await handlePortfolioRoutes(
      makeRequest("POST", "{}"),
      res,
      new URL("http://localhost/api/portfolio/vendables/vend_1/media"),
      { currentUser: CURRENT_USER, tenantId: "tenant_test", isAuthenticated: true, router },
    );
    expect(handled).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("retourne false hors /api/portfolio/", async () => {
    const { router, calls } = makeFakeRouter();
    const { res } = makeResponse();
    const handled = await handlePortfolioRoutes(
      makeRequest("GET"),
      res,
      new URL("http://localhost/api/solara/feed"),
      { currentUser: CURRENT_USER, tenantId: "tenant_test", isAuthenticated: true, router },
    );
    expect(handled).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("refuse les écritures non authentifiées (401, routeur non appelé)", async () => {
    const { router, calls } = makeFakeRouter();
    const { res, state } = makeResponse();
    const handled = await handlePortfolioRoutes(
      makeRequest("POST", "{}"),
      res,
      new URL("http://localhost/api/portfolio/vendables"),
      { currentUser: CURRENT_USER, tenantId: "tenant_test", isAuthenticated: false, router },
    );
    expect(handled).toBe(true);
    expect(state.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("ne construit aucun principal pour un invité en GET (la garde du contrôleur refusera)", async () => {
    const { router, calls } = makeFakeRouter({ statusCode: 401, body: { error: "Unauthorized" } });
    const { res, state } = makeResponse();
    await handlePortfolioRoutes(
      makeRequest("GET"),
      res,
      new URL("http://localhost/api/portfolio/catalog"),
      { currentUser: CURRENT_USER, tenantId: "tenant_test", isAuthenticated: false, router },
    );
    expect(state.status).toBe(401);
    expect(calls[0]!.principal).toBeUndefined();
  });
});
