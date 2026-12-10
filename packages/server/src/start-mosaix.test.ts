/**
 * ADR-0040 U2 — le pipeline du moteur est effectivement atteignable.
 *
 * Ces tests exercent le routage extrait (`handleKernelRequest`) avec un Shell
 * « passe-through » : quand le Shell déclare ne pas gérer la requête
 * (`handleHttp` → false), le registre de routes du framework et le middleware
 * pipeline traitent la requête. Sans cette preuve, la suppression du pipeline
 * concurrent (U4) serait non fondée.
 */

import { describe, expect, it } from "vitest";
import type * as http from "node:http";
import { MiddlewarePipeline, adaptLoadedMiddleware, apiRouteRegistry } from "@mosaix/api-runtime";
import type { MiddlewareHandler } from "@mosaix/api-runtime";
import type { ShellModule } from "@mosaix/contracts";
import type { LoadedMiddlewareRegistration } from "@mosaix/contracts/bac";
import { handleKernelRequest, type KernelRequestDeps } from "./kernel-request.js";

interface FakeResponseState {
  status: number;
  headers: Record<string, string>;
  body: string;
  ended: boolean;
  headersSent: boolean;
}

function createFakeResponse(): {
  res: http.ServerResponse;
  state: FakeResponseState;
} {
  const state: FakeResponseState = {
    status: 0,
    headers: {},
    body: "",
    ended: false,
    headersSent: false,
  };
  const res = {
    get headersSent() {
      return state.headersSent;
    },
    get writableEnded() {
      return state.ended;
    },
    setHeader(name: string, value: unknown) {
      state.headers[name] = String(value);
    },
    writeHead(status: number, headers?: Record<string, string>) {
      state.status = status;
      state.headersSent = true;
      if (headers) Object.assign(state.headers, headers);
    },
    end(body?: unknown) {
      if (body !== undefined) state.body = String(body);
      state.ended = true;
    },
  } as unknown as http.ServerResponse;
  return { res, state };
}

function deps(shell: ShellModule): KernelRequestDeps {
  return {
    shell,
    apiRuntime: new MiddlewarePipeline(),
    composition: { tenant: { id: "local" } },
    bacInitContext: { config: {}, container: {} } as never,
  };
}

function request(url: string, method = "GET"): http.IncomingMessage {
  return {
    url,
    method,
    headers: { host: "localhost" },
  } as unknown as http.IncomingMessage;
}

function passThroughShell(): ShellModule {
  return {
    async handleHttp() {
      return false;
    },
    async handleRequest() {
      return null;
    },
  };
}

describe("handleKernelRequest (ADR-0040 U2)", () => {
  it("reaches the framework API pipeline when the Shell declines", async () => {
    let calls = 0;
    apiRouteRegistry.register(async (req, res, parsedUrl) => {
      if (parsedUrl.pathname !== "/api/u2-pipeline-probe") return false;
      calls += 1;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return true;
    });

    const { res, state } = createFakeResponse();
    await handleKernelRequest(
      request("/api/u2-pipeline-probe"),
      res,
      "req-u2-1",
      new AbortController().signal,
      deps(passThroughShell()),
    );

    expect(calls).toBe(1);
    expect(state.status).toBe(200);
    expect(state.body).toContain('"ok":true');
  });

  it("lets the Shell own the response when handleHttp returns true", async () => {
    let apiCalls = 0;
    apiRouteRegistry.register(async (req, res, parsedUrl) => {
      if (parsedUrl.pathname !== "/api/u2-shell-owned") return false;
      apiCalls += 1;
      return true;
    });

    const shell: ShellModule = {
      async handleHttp(_request, response) {
        response.writeHead(204);
        response.end();
        return true;
      },
      async handleRequest() {
        return null;
      },
    };

    const { res, state } = createFakeResponse();
    await handleKernelRequest(
      request("/api/u2-shell-owned"),
      res,
      "req-u2-2",
      new AbortController().signal,
      deps(shell),
    );

    expect(apiCalls).toBe(0);
    expect(state.status).toBe(204);
  });

  it("answers /healthz from the engine without invoking the Shell", async () => {
    let shellCalls = 0;
    const shell: ShellModule = {
      async handleHttp() {
        shellCalls += 1;
        return false;
      },
      async handleRequest() {
        shellCalls += 1;
        return null;
      },
    };

    const { res, state } = createFakeResponse();
    await handleKernelRequest(
      request("/healthz"),
      res,
      "req-u2-3",
      new AbortController().signal,
      deps(shell),
    );

    expect(shellCalls).toBe(0);
    expect(state.status).toBe(200);
    expect(state.body).toContain("ok");
  });

  it("returns RFC 7807 when no API route matches", async () => {
    const { res, state } = createFakeResponse();
    await handleKernelRequest(
      request("/api/u2-no-such-route"),
      res,
      "req-u2-4",
      new AbortController().signal,
      deps(passThroughShell()),
    );

    expect(state.status).toBe(404);
    expect(state.headers["Content-Type"]).toContain("application/problem+json");
    expect(state.body).toContain("endpoint-not-found");
  });

  it("invokes each handler at most once, including handlers returning false", async () => {
    const calls = { matchingButDeclining: 0, legacy: 0, selected: 0 };
    apiRouteRegistry.registerEntry({
      match: (_method, pathname) => pathname === "/api/u2-once",
      handler: async () => {
        calls.matchingButDeclining += 1;
        return false;
      },
    });
    apiRouteRegistry.register(async () => {
      calls.legacy += 1;
      return false;
    });
    apiRouteRegistry.registerEntry({
      match: (_method, pathname) => pathname === "/api/u2-once",
      handler: async (_req, res) => {
        calls.selected += 1;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return true;
      },
    });

    const { res, state } = createFakeResponse();
    await handleKernelRequest(
      request("/api/u2-once"),
      res,
      "req-u2-once",
      new AbortController().signal,
      deps(passThroughShell()),
    );

    expect(calls).toEqual({ matchingButDeclining: 1, legacy: 1, selected: 1 });
    expect(state.status).toBe(200);
  });

  it("never invokes a handler whose match predicate rejects the request", async () => {
    let calls = 0;
    apiRouteRegistry.registerEntry({
      match: () => false,
      handler: async () => {
        calls += 1;
        return true;
      },
    });

    const { res, state } = createFakeResponse();
    await handleKernelRequest(
      request("/api/u2-never-matched"),
      res,
      "req-u2-never-matched",
      new AbortController().signal,
      deps(passThroughShell()),
    );

    expect(calls).toBe(0);
    expect(state.status).toBe(404);
  });

  it("propagates handler exceptions without re-invoking the handler", async () => {
    let calls = 0;
    apiRouteRegistry.registerEntry({
      match: (_method, pathname) => pathname === "/api/u2-throws",
      handler: async () => {
        calls += 1;
        throw new Error("boom");
      },
    });

    const { res } = createFakeResponse();
    await expect(
      handleKernelRequest(
        request("/api/u2-throws"),
        res,
        "req-u2-throws",
        new AbortController().signal,
        deps(passThroughShell()),
      ),
    ).rejects.toThrow("boom");

    expect(calls).toBe(1);
  });

  it("runs the middleware pipeline once around the selected handler", async () => {
    let middlewareCalls = 0;
    const apiRuntime = new MiddlewarePipeline();
    apiRuntime.use(
      { phase: "request", handler: "counter", priority: 1 },
      async (_context, _response, next) => {
        middlewareCalls += 1;
        return next();
      },
    );
    apiRouteRegistry.registerEntry({
      match: (_method, pathname) => pathname === "/api/u2-middleware",
      handler: async (_req, res) => {
        res.writeHead(204);
        res.end();
        return true;
      },
    });

    const { res } = createFakeResponse();
    await handleKernelRequest(
      request("/api/u2-middleware"),
      res,
      "req-u2-middleware",
      new AbortController().signal,
      { ...deps(passThroughShell()), apiRuntime },
    );

    expect(middlewareCalls).toBe(1);
  });
  it("transmet l'expérience résolue au Shell via le contexte handleHttp (M-007)", async () => {
    let captured: unknown;
    const shell: ShellModule = {
      async handleHttp(_request, response, _requestId, context) {
        captured = context;
        response.writeHead(204);
        response.end();
        return true;
      },
      async handleRequest() {
        return null;
      },
    };
    const resolved = { profileId: "sentinel" } as never;
    const { res } = createFakeResponse();
    await handleKernelRequest(
      request("/sentinel"),
      res,
      "req-exp-1",
      new AbortController().signal,
      {
        ...deps(shell),
        experienceResolver: { resolve: async () => resolved },
      },
    );

    expect(captured).toMatchObject({
      experience: { state: "resolved", experience: resolved },
    });
  });

  it("résolveur en échec → état failed transmis, la requête est toujours servie", async () => {
    let captured: unknown;
    const shell: ShellModule = {
      async handleHttp(_request, response, _requestId, context) {
        captured = context;
        response.writeHead(204);
        response.end();
        return true;
      },
      async handleRequest() {
        return null;
      },
    };
    const { res, state } = createFakeResponse();
    await handleKernelRequest(
      request("/sentinel-fail"),
      res,
      "req-exp-2",
      new AbortController().signal,
      {
        ...deps(shell),
        experienceResolver: {
          resolve: async () => {
            throw new Error("resolver down");
          },
        },
      },
    );

    expect(state.status).toBe(204);
    expect(captured).toMatchObject({ experience: { state: "failed" } });
  });

  it("sans résolveur injecté → contexte sans experience (repli historique du Shell)", async () => {
    let captured: unknown;
    const shell: ShellModule = {
      async handleHttp(_request, response, _requestId, context) {
        captured = context;
        response.writeHead(204);
        response.end();
        return true;
      },
      async handleRequest() {
        return null;
      },
    };
    const { res } = createFakeResponse();
    await handleKernelRequest(
      request("/sentinel-none"),
      res,
      "req-exp-3",
      new AbortController().signal,
      deps(shell),
    );

    expect(captured).toMatchObject({ composition: { tenant: { id: "local" } } });
    expect((captured as { experience?: unknown }).experience).toBeUndefined();
  });
});

/**
 * Lot (b) Phase 2 — adaptateur sémantique réel (`adaptLoadedMiddleware`
 * côté api-runtime, utilisé par le composition root). Inverse les goldens
 * du lot (a) : les handlers BAC route-shaped ((req, res, parsedUrl, context)
 * => boolean) sont désormais convertis — true atteint le handler de route,
 * false nu produit un refus terminal 403 problem+json réel sur la réponse.
 */
describe("middlewares BAC via l'adaptateur réel Phase 2 (lot b)", () => {
  it("adaptateur réel : un middleware BAC route-shaped retournant true laisse atteindre le handler de route", async () => {
    const apiRuntime = new MiddlewarePipeline();
    apiRuntime.registerMiddleware(adaptLoadedMiddleware({
      phase: "request",
      priority: 50,
      handler: async () => true,
    }));

    let routeCalls = 0;
    apiRouteRegistry.registerEntry({
      match: (_method, pathname) => pathname === "/api/phase2-true",
      handler: async (_req, res) => {
        routeCalls += 1;
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ reached: true }));
        return true;
      },
    });

    const { res, state } = createFakeResponse();
    await handleKernelRequest(
      request("/api/phase2-true"),
      res,
      "req-phase2-true",
      new AbortController().signal,
      { ...deps(passThroughShell()), apiRuntime },
    );

    expect(routeCalls).toBe(1);
    // Réponse réelle constatée (pas seulement les spies) : la réponse du
    // handler de route est écrite telle quelle.
    expect(state.status).toBe(201);
    expect(state.body).toContain('"reached":true');
    expect(state.ended).toBe(true);
  });

  it("adaptateur réel : un middleware BAC retournant false nu (auth refusée) produit un 403 problem+json réel", async () => {
    const apiRuntime = new MiddlewarePipeline();
    apiRuntime.registerMiddleware(adaptLoadedMiddleware({
      phase: "request",
      priority: 50,
      // Forme historique d'un garde d'auth BAC : false = accès refusé.
      // L'adaptateur Phase 2 le convertit en refus terminal 403.
      handler: async () => false,
    }));

    let routeCalls = 0;
    apiRouteRegistry.registerEntry({
      match: (_method, pathname) => pathname === "/api/phase2-false",
      handler: async (_req, res) => {
        routeCalls += 1;
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ reached: true }));
        return true;
      },
    });

    const { res, state } = createFakeResponse();
    await handleKernelRequest(
      request("/api/phase2-false"),
      res,
      "req-phase2-false",
      new AbortController().signal,
      { ...deps(passThroughShell()), apiRuntime },
    );

    expect(routeCalls).toBe(0);
    // Refus réel constaté sur la réponse : statut 403, problem+json.
    expect(state.status).toBe(403);
    expect(state.headers["Content-Type"]).toContain("application/problem+json");
    const problem = JSON.parse(state.body) as { type: string; title: string; status: number };
    expect(problem).toEqual({ type: "about:blank", title: "Forbidden", status: 403 });
    expect(state.ended).toBe(true);
  });

  it("adaptateur réel : la mutation auth du contexte partagé par le middleware BAC est visible par le handler de route", async () => {
    type MutatedContext = {
      auth?: { userId: string; roles: string[] };
      state: Record<string, unknown>;
    };
    let authSeenByRoute: MutatedContext["auth"];
    let stateSeenByRoute: string | undefined;

    const apiRuntime = new MiddlewarePipeline();
    apiRuntime.registerMiddleware(adaptLoadedMiddleware({
      phase: "request",
      priority: 50,
      // Handler route-shaped : le 4e paramètre EST le même objet contexte
      // partagé (apiContext de kernel-request) que voit le handler de route.
      handler: async (_req, _res, _parsedUrl, contextLike) => {
        const context = contextLike as MutatedContext;
        context.auth = { userId: "phase2-user", roles: ["reader"] };
        context.state.phase2Auth = "present";
        return true;
      },
    }));

    let routeCalls = 0;
    apiRouteRegistry.registerEntry({
      match: (_method, pathname) => pathname === "/api/phase2-mutation",
      handler: async (_req, res, _parsedUrl, contextLike) => {
        routeCalls += 1;
        const context = contextLike as MutatedContext;
        authSeenByRoute = context.auth;
        stateSeenByRoute = context.state.phase2Auth as string | undefined;
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ reached: true }));
        return true;
      },
    });

    const { res, state } = createFakeResponse();
    await handleKernelRequest(
      request("/api/phase2-mutation"),
      res,
      "req-phase2-mutation",
      new AbortController().signal,
      { ...deps(passThroughShell()), apiRuntime },
    );

    expect(routeCalls).toBe(1);
    expect(state.status).toBe(201);
    expect(state.body).toContain('"reached":true');
    // Mutation visible par le handler de route via le même objet contexte.
    expect(authSeenByRoute).toEqual({ userId: "phase2-user", roles: ["reader"] });
    expect(stateSeenByRoute).toBe("present");
  });

  it("adaptateur réel : cas conforme pipeline inchangé (fixture type testHeader retournant next()) — passthrough, le handler de route est atteint", async () => {
    // La fixture bacs/test-bac-middleware est un vrai MiddlewareHandler
    // (context, response, next) déclaré en mode pipeline EXPLICITE
    // (invocation: "pipeline", correctif 2b) ; l'adaptateur l'invoque tel
    // quel et transmet son résultat en passthrough. Aucune détection d'arité.
    const testHeaderLike: MiddlewareHandler = async (context, response, next) => {
      response.headers["X-Test-BAC-Middleware"] = "test-bac-middleware-active";
      response.headers["X-Request-ID"] = context.requestId;
      return next();
    };

    const apiRuntime = new MiddlewarePipeline();
    apiRuntime.registerMiddleware(adaptLoadedMiddleware({
      phase: "request",
      priority: 50,
      invocation: "pipeline",
      handler: testHeaderLike as unknown as LoadedMiddlewareRegistration["handler"],
    }));

    let routeCalls = 0;
    apiRouteRegistry.registerEntry({
      match: (_method, pathname) => pathname === "/api/phase2-conforme",
      handler: async (_req, res) => {
        routeCalls += 1;
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ reached: true }));
        return true;
      },
    });

    const { res, state } = createFakeResponse();
    await handleKernelRequest(
      request("/api/phase2-conforme"),
      res,
      "req-phase2-conforme",
      new AbortController().signal,
      { ...deps(passThroughShell()), apiRuntime },
    );

    expect(routeCalls).toBe(1);
    expect(state.status).toBe(201);
    expect(state.body).toContain('"reached":true');
    expect(state.headers["X-Test-BAC-Middleware"]).toBe("test-bac-middleware-active");
    expect(state.headers["X-Request-ID"]).toBe("req-phase2-conforme");
  });
});
