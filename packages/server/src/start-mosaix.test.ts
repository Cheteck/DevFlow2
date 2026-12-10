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
import { MiddlewarePipeline, apiRouteRegistry } from "@mosaix/api-runtime";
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

/**
 * Caractérisation dette Phase 2 (lot a) — reproduction fidèle de l'adaptateur
 * du composition root. `createLoadedMiddlewareRegistryAdapter`
 * (start-mosaix.ts:337-350) n'est pas exporté et transmet les
 * `LoadedMiddlewareRegistration` par identité avec un cast unique
 * (`handler as unknown as MiddlewareHandler`) ; ce helper de test reproduit
 * ce forwarding à l'identique, sans toucher au code de production. À retirer
 * au lot adaptateur (b), quand le vrai adaptateur sera utilisé.
 */
function registerLoadedMiddlewareLikeAdapter(
  pipeline: MiddlewarePipeline,
  registration: LoadedMiddlewareRegistration,
): void {
  pipeline.registerMiddleware({
    phase: registration.phase,
    priority: registration.priority,
    match: registration.match,
    handler: registration.handler as unknown as MiddlewareHandler,
  });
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
 * Caractérisation dette Phase 2 (lot a) — comportement temporaire figé,
 * à inverser au lot adaptateur (b).
 *
 * Depuis start-mosaix.ts, les middlewares BAC chargés sont des handlers
 * route-shaped ((req, res, parsedUrl, context) => boolean) transmis par
 * identité au pipeline (cast unique de l'adaptateur). Le pipeline attend
 * (context, response, next) => MiddlewareResult et ne normalise pas le
 * retour : un booléen produit `.continue === undefined`, donc un
 * court-circuit — le handler de route n'est jamais appelé et la réponse
 * produite est celle, par défaut, du pipeline (200 vide). true/false sont
 * indistinguables : un refus d'auth (false) comme un acquiescement (true)
 * rendent exactement la même issue.
 */
describe("caractérisation dette Phase 2 — middlewares BAC via l'adaptateur (lot a)", () => {
  it("caractérisation dette Phase 2 : un middleware BAC route-shaped retournant true empêche le handler de route et produit la réponse par défaut du pipeline (200 vide)", async () => {
    const apiRuntime = new MiddlewarePipeline();
    registerLoadedMiddlewareLikeAdapter(apiRuntime, {
      phase: "request",
      priority: 50,
      handler: async () => true,
    });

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

    expect(routeCalls).toBe(0);
    // Réponse réelle constatée (pas seulement les spies) : le kernel écrit la
    // réponse partagée par défaut du pipeline — statut 200, aucun body.
    expect(state.status).toBe(200);
    expect(state.body).toBe("");
    expect(state.headers).toEqual({});
    expect(state.ended).toBe(true);
  });

  it("caractérisation dette Phase 2 : un middleware BAC retournant false (auth refusée) rend le même 200 vide — refus rendu invisible", async () => {
    const apiRuntime = new MiddlewarePipeline();
    registerLoadedMiddlewareLikeAdapter(apiRuntime, {
      phase: "request",
      priority: 50,
      // Forme d'un garde d'auth BAC : false = accès refusé. Aujourd'hui ce
      // refus est invisible pour le client (voir assertions ci-dessous).
      handler: async () => false,
    });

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
    // Même issue que `true` : 200 vide constaté — ni 401/403, ni body d'erreur.
    expect(state.status).toBe(200);
    expect(state.body).toBe("");
    expect(state.headers).toEqual({});
    expect(state.ended).toBe(true);
  });

  it("caractérisation dette Phase 2 : la mutation du contexte partagé par le middleware BAC reste visible même quand le handler final n'est pas atteint", async () => {
    type MutatedContext = {
      auth?: { userId: string; roles: string[] };
      state: Record<string, unknown>;
    };
    let capturedContext: MutatedContext | undefined;

    const apiRuntime = new MiddlewarePipeline();
    registerLoadedMiddlewareLikeAdapter(apiRuntime, {
      phase: "request",
      priority: 50,
      // Le pipeline invoque handle(context, response, next) : le 1er argument
      // reçu par ce handler route-shaped EST l'objet contexte partagé
      // (apiContext de kernel-request), bien que sa signature annonce `req`.
      handler: async (reqLike) => {
        const context = reqLike as unknown as MutatedContext;
        context.auth = { userId: "phase2-user", roles: ["reader"] };
        context.state.phase2Auth = "present";
        capturedContext = context;
        return true;
      },
    });

    let routeCalls = 0;
    apiRouteRegistry.registerEntry({
      match: (_method, pathname) => pathname === "/api/phase2-mutation",
      handler: async (_req, res) => {
        routeCalls += 1;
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

    expect(routeCalls).toBe(0);
    expect(state.status).toBe(200);
    expect(state.body).toBe("");
    // Mutation bien appliquée à l'objet contexte partagé, malgré le
    // court-circuit : auth posée et état visible après la requête.
    expect(capturedContext?.auth).toEqual({ userId: "phase2-user", roles: ["reader"] });
    expect(capturedContext?.state.phase2Auth).toBe("present");
  });

  it("caractérisation dette Phase 2 : cas conforme pipeline (fixture type testHeader retournant next()) — exception fonctionnelle, le handler de route est atteint", async () => {
    // Exception fonctionnelle identifiée : la fixture bacs/test-bac-middleware
    // est un vrai MiddlewareHandler (context, response, next) casté en sens
    // inverse dans son loader. C'est le seul cas qui fonctionne via le
    // pipeline aujourd'hui — ce test le fige comme tel.
    const testHeaderLike: MiddlewareHandler = async (context, response, next) => {
      response.headers["X-Test-BAC-Middleware"] = "test-bac-middleware-active";
      response.headers["X-Request-ID"] = context.requestId;
      return next();
    };

    const apiRuntime = new MiddlewarePipeline();
    registerLoadedMiddlewareLikeAdapter(apiRuntime, {
      phase: "request",
      priority: 50,
      handler: testHeaderLike as unknown as LoadedMiddlewareRegistration["handler"],
    });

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
