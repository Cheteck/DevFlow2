/**
 * @server/routes — Portfolio media surface (ADR-0054 Media-1).
 * Translation /api/portfolio/vendables/{id}/media… -> controller handlers,
 * authenticated principal rule (guest => no principal), non-media paths
 * untouched, and dispatcher behaviour (404 without factory, dispatch with).
 */

import { describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import type * as http from "node:http";
import type { HttpRequest, HttpResponse } from "@mosaix/http";
import type { PortfolioController } from "../../../apps/portfolio/src/composition-root.js";
import type { UserProfile } from "../../shell/profiles.js";
import { handlePortfolioMediaRoutes } from "./portfolio-media-routes.js";
import { dispatchApiRequest, type ApiDispatcherContext } from "../api-dispatcher.js";

const CURRENT_USER = {
  id: "usr_admin",
  role: "admin",
  permissions: ["portfolio:vendable:write:platform"],
} as unknown as UserProfile;

function makeRequest(method: string, rawBody = "") {
  const req = Readable.from([Buffer.from(rawBody, "utf-8")]) as unknown as {
    method: string;
    headers: Record<string, string>;
  };
  req.method = method;
  req.headers = {
    "content-type": method === "POST" ? "multipart/form-data; boundary=b" : "application/json",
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

function makeFakeController(response: HttpResponse = { statusCode: 201, body: { media: [] } }) {
  const calls: Array<{ handler: string; req: HttpRequest }> = [];
  const record =
    (handler: string) =>
    async (req: HttpRequest): Promise<HttpResponse> => {
      calls.push({ handler, req });
      return response;
    };
  const controller = {
    uploadMedia: record("uploadMedia"),
    deleteMedia: record("deleteMedia"),
    reorderMedia: record("reorderMedia"),
  } as unknown as PortfolioController;
  return { controller, calls };
}

describe("handlePortfolioMediaRoutes", () => {
  it("translates POST upload with raw multipart body and authenticated principal", async () => {
    const { controller, calls } = makeFakeController();
    const { res, state } = makeResponse();
    const raw = "------b\r\nraw-multipart\r\n------b--";
    const handled = await handlePortfolioMediaRoutes(
      makeRequest("POST", raw),
      res,
      new URL("http://localhost/api/portfolio/vendables/vend_1/media"),
      {
        currentUser: CURRENT_USER,
        tenantId: "tenant_test",
        isAuthenticated: true,
        controller,
      },
    );
    expect(handled).toBe(true);
    expect(state.status).toBe(201);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.handler).toBe("uploadMedia");
    expect(calls[0]!.req.path).toBe("/portfolio/vendables/vend_1/media");
    expect(calls[0]!.req.method).toBe("POST");
    expect(calls[0]!.req.body).toBe(raw);
    expect(calls[0]!.req.principal).toMatchObject({
      sub: "usr_admin",
      tenantId: "tenant_test",
      permissions: ["portfolio:vendable:write:platform"],
    });
  });

  it("guest receives no principal (controller guard will refuse)", async () => {
    const { controller, calls } = makeFakeController();
    const { res } = makeResponse();
    await handlePortfolioMediaRoutes(
      makeRequest("PATCH", JSON.stringify({ mediaIds: ["m1"] })),
      res,
      new URL("http://localhost/api/portfolio/vendables/vend_1/media/reorder"),
      {
        currentUser: CURRENT_USER,
        tenantId: "tenant_test",
        isAuthenticated: false,
        controller,
      },
    );
    expect(calls[0]!.handler).toBe("reorderMedia");
    expect(calls[0]!.req.path).toBe("/portfolio/vendables/vend_1/media/reorder");
    expect(calls[0]!.req.principal).toBeUndefined();
    expect(calls[0]!.req.body).toEqual({ mediaIds: ["m1"] });
  });

  it("translates DELETE with mediaId from the path", async () => {
    const { controller, calls } = makeFakeController({ statusCode: 204 });
    const { res, state } = makeResponse();
    const handled = await handlePortfolioMediaRoutes(
      makeRequest("DELETE"),
      res,
      new URL("http://localhost/api/portfolio/vendables/vend_1/media/media_42"),
      {
        currentUser: CURRENT_USER,
        tenantId: "tenant_test",
        isAuthenticated: true,
        controller,
      },
    );
    expect(handled).toBe(true);
    expect(state.status).toBe(204);
    expect(calls[0]!.handler).toBe("deleteMedia");
    expect(calls[0]!.req.path).toBe("/portfolio/vendables/vend_1/media/media_42");
  });

  it("returns false outside the three media routes (no full Portfolio router mounted)", async () => {
    const { controller, calls } = makeFakeController();
    const deps = {
      currentUser: CURRENT_USER,
      tenantId: "tenant_test",
      isAuthenticated: true,
      controller,
    };
    for (const [method, url] of [
      ["GET", "http://localhost/api/portfolio/vendables/vend_1"],
      ["GET", "http://localhost/api/portfolio/vendables/vend_1/media"],
      ["POST", "http://localhost/api/portfolio/vendables/vend_1/media/reorder"],
      ["POST", "http://localhost/api/portfolio/catalog"],
      ["GET", "http://localhost/api/solara/feed"],
    ] as const) {
      const { res } = makeResponse();
      const handled = await handlePortfolioMediaRoutes(
        makeRequest(method, method === "POST" ? "{}" : ""),
        res,
        new URL(url),
        deps,
      );
      expect(handled).toBe(false);
    }
    expect(calls).toHaveLength(0);
  });
});

describe("dispatchApiRequest Portfolio media registration", () => {
  function makeContext(overrides: Partial<ApiDispatcherContext> = {}): ApiDispatcherContext {
    return {
      activeMode: "light",
      currentUser: CURRENT_USER,
      compositionOverrideManager: {},
      feedService: {},
      eventBackplane: {},
      anonymizationOrchestrator: {},
      db: { capabilities: { dialect: "postgres" } },
      tenantId: "tenant_test",
      isAuthenticated: true,
      ...overrides,
    } as unknown as ApiDispatcherContext;
  }

  it("answers honest 404 without buildPortfolioServices factory", async () => {
    const { res, state } = makeResponse();
    const handled = await dispatchApiRequest(
      makeRequest("POST", "raw"),
      res,
      new URL("http://localhost/api/portfolio/vendables/vend_1/media"),
      makeContext(),
    );
    expect(handled).toBe(true);
    expect(state.status).toBe(404);
  });

  it("dispatches to the controller with the injected factory", async () => {
    const { controller, calls } = makeFakeController();
    const builder = vi.fn(() => ({ controller }));
    const { res, state } = makeResponse();
    const handled = await dispatchApiRequest(
      makeRequest("POST", "raw-multipart"),
      res,
      new URL("http://localhost/api/portfolio/vendables/vend_9/media"),
      makeContext({ buildPortfolioServices: builder }),
    );
    expect(handled).toBe(true);
    expect(builder).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.req.path).toBe("/portfolio/vendables/vend_9/media");
    expect(state.status).toBe(201);
  });
});
