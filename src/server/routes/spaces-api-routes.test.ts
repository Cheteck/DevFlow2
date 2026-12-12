/**
 * @server/routes — Spaces API surface (routeur du BAC).
 * Périmètre strict (chemins courts du BAC), retrait du préfixe /api,
 * principal effectif, 401 invité sur les écritures.
 */

import { describe, expect, it } from "vitest";
import { Readable } from "node:stream";
import type * as http from "node:http";
import type { HttpRequest, HttpResponse, Router } from "@mosaix/http";
import type { UserProfile } from "../../shell/profiles.js";
import { handleSpacesApiRoutes } from "./spaces-api-routes.js";

const CURRENT_USER = {
  id: "usr_admin",
  role: "admin",
  permissions: ["spaces:space:manage:tenant"],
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

function makeFakeRouter(response: HttpResponse = { statusCode: 200, body: { spaces: [] } }) {
  const calls: HttpRequest[] = [];
  const router = {
    handle: async (req: HttpRequest): Promise<HttpResponse> => {
      calls.push(req);
      return response;
    },
  } as unknown as Router;
  return { router, calls };
}

describe("handleSpacesApiRoutes", () => {
  it("délègue GET /api/spaces au routeur BAC (préfixe retiré, principal effectif)", async () => {
    const { router, calls } = makeFakeRouter();
    const { res, state } = makeResponse();
    const handled = await handleSpacesApiRoutes(
      makeRequest("GET"),
      res,
      new URL("http://localhost/api/spaces"),
      { currentUser: CURRENT_USER, tenantId: "tenant_test", isAuthenticated: true, router },
    );
    expect(handled).toBe(true);
    expect(state.status).toBe(200);
    expect(calls[0]!.path).toBe("/spaces");
    expect(calls[0]!.principal?.sub).toBe("usr_admin");
    expect(calls[0]!.principal?.permissions).toContain("spaces:space:manage:tenant");
  });

  it("laisse les chemins longs aux handlers racine (false, routeur non appelé)", async () => {
    const { router, calls } = makeFakeRouter();
    for (const path of [
      "/api/spaces/space-1/proposals",
      "/api/spaces/space-1/profile",
      "/api/spaces/space-1/capabilities",
      "/api/spaceship",
    ]) {
      const { res } = makeResponse();
      const handled = await handleSpacesApiRoutes(
        makeRequest("POST", "{}"),
        res,
        new URL(`http://localhost${path}`),
        { currentUser: CURRENT_USER, tenantId: "tenant_test", isAuthenticated: true, router },
      );
      expect(handled, path).toBe(false);
    }
    expect(calls).toHaveLength(0);
  });

  it("refuse les écritures non authentifiées (401, routeur non appelé)", async () => {
    const { router, calls } = makeFakeRouter();
    const { res, state } = makeResponse();
    const handled = await handleSpacesApiRoutes(
      makeRequest("POST", "{}"),
      res,
      new URL("http://localhost/api/spaces/capabilities"),
      { currentUser: CURRENT_USER, tenantId: "tenant_test", isAuthenticated: false, router },
    );
    expect(handled).toBe(true);
    expect(state.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("ne construit aucun principal pour un invité en GET (la garde du contrôleur refusera)", async () => {
    const { router, calls } = makeFakeRouter({ statusCode: 401, body: { error: "Authentication required" } });
    const { res, state } = makeResponse();
    await handleSpacesApiRoutes(
      makeRequest("GET"),
      res,
      new URL("http://localhost/api/spaces"),
      { currentUser: CURRENT_USER, tenantId: "tenant_test", isAuthenticated: false, router },
    );
    expect(state.status).toBe(401);
    expect(calls[0]!.principal).toBeUndefined();
  });
});
