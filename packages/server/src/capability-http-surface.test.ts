/**
 * ADR-0043 G3 — HTTP routes delegate to the kernel, with no local Guard.
 */

import { describe, expect, it, vi } from "vitest";
import type { IncomingMessage } from "node:http";
import type { ApplicationManifest, TenantIdentity } from "@mosaix/contracts";
import { RuntimeKernel } from "@mosaix/core";
import {
  createCapabilityHttpHandler,
  type CapabilityHttpRoute,
} from "./capability-http-surface.js";

const TENANT: TenantIdentity = { organizationId: "org-1" };
const SEARCH = "portfolio:vendable:search:platform";
const READ = "portfolio:vendable:read:platform";

interface Context {
  readonly userId: string;
  readonly roles: readonly string[];
  readonly tenant: TenantIdentity;
}

const ROUTES: readonly CapabilityHttpRoute[] = [
  {
    method: "POST",
    path: "/api/portfolio/vendables/search",
    capabilityId: "portfolio.vendable.search",
    callerApp: "mosaix-http",
    buildInput: ({ body }) => ({ criteria: (body as { criteria?: unknown })?.criteria }),
  },
  {
    method: "GET",
    path: /^\/api\/portfolio\/vendables\/([^/]+)$/u,
    capabilityId: "portfolio.vendable.read",
    callerApp: "mosaix-http",
    buildInput: ({ params }) => ({ id: params["0"] }),
  },
];

function boot(): { kernel: RuntimeKernel; search: ReturnType<typeof vi.fn> } {
  const manifest = {
    type: "application",
    id: "@ijideals/portfolio",
    name: "Portfolio",
    version: "1.0.0",
    domain: { name: "portfolio" },
    runtime: { entrypoint: "./src/index.ts", isolation: "trusted" },
    capabilities: [
      { id: "portfolio.vendable.search", version: "1.0.0", permissions: [SEARCH] },
      { id: "portfolio.vendable.read", version: "1.0.0", permissions: [READ] },
    ],
    permissions: [],
  } as unknown as ApplicationManifest;

  const kernel = new RuntimeKernel();
  kernel.register(manifest);
  const search = vi.fn(() => ({ results: [{ id: "v1" }] }));
  kernel.registerCapabilityExecutor("portfolio.vendable.search", search);
  kernel.registerCapabilityExecutor("portfolio.vendable.read", (input) => ({
    vendable: { id: (input as { id: string }).id },
  }));
  return { kernel, search };
}

function handlerFor(kernel: RuntimeKernel) {
  return createCapabilityHttpHandler<Context>({
    executeCapability: kernel.executeCapability.bind(kernel),
    routes: ROUTES,
    resolveTenant: (context) => context.tenant,
    resolvePrincipal: (context) => ({
      userId: context.userId,
      roles: context.roles,
    }),
  });
}

function makeReq(method: string, url: string, body?: string): IncomingMessage {
  const req = {
    method,
    url,
    headers: {},
    on(event: string, listener: (chunk?: Buffer) => void) {
      if (event === "data" && body !== undefined) listener(Buffer.from(body));
      if (event === "end") listener();
      return req;
    },
  };
  return req as unknown as IncomingMessage;
}

function makeRes() {
  const res = {
    status: 0,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    setHeader(name: string, value: string) {
      res.headers[name] = value;
    },
    writeHead(status: number, headers?: Record<string, string>) {
      res.status = status;
      if (headers) Object.assign(res.headers, headers);
    },
    end(body?: unknown) {
      res.body = body;
    },
  };
  return res;
}

describe("createCapabilityHttpHandler (ADR-0043 G3)", () => {
  it("delegates POST search to executeCapability and serializes the value", async () => {
    const { kernel, search } = boot();
    kernel.permissions.grant(SEARCH, TENANT, "user:u1");

    const res = makeRes();
    const handled = await handlerFor(kernel)(
      makeReq("POST", "/api/portfolio/vendables/search", '{"criteria":{"limit":5}}'),
      res,
      new URL("http://localhost/api/portfolio/vendables/search"),
      { userId: "u1", roles: ["member"], tenant: TENANT },
    );

    expect(handled).toBe(true);
    expect(res.status).toBe(200);
    expect(res.headers["Content-Type"]).toBe("application/json; charset=utf-8");
    expect(JSON.parse(String(res.body))).toEqual({ results: [{ id: "v1" }] });
    expect(search).toHaveBeenCalledWith(
      { criteria: { limit: 5 } },
      {
        callerApp: "mosaix-http",
        principal: { userId: "u1", roles: ["member"] },
        tenant: TENANT,
      },
    );
  });

  it("maps a GET path param to the capability input", async () => {
    const { kernel } = boot();
    kernel.permissions.grant(READ, TENANT, "user:u1");

    const res = makeRes();
    const url = new URL("http://localhost/api/portfolio/vendables/v42");
    await handlerFor(kernel)(
      makeReq("GET", url.pathname),
      res,
      url,
      { userId: "u1", roles: ["member"], tenant: TENANT },
    );

    expect(res.status).toBe(200);
    expect(JSON.parse(String(res.body))).toEqual({ vendable: { id: "v42" } });
  });

  it("returns false for a non-matching route so the next handler can run", async () => {
    const { kernel } = boot();
    const res = makeRes();

    const handled = await handlerFor(kernel)(
      makeReq("GET", "/api/other"),
      res,
      new URL("http://localhost/api/other"),
      { userId: "u1", roles: ["member"], tenant: TENANT },
    );

    expect(handled).toBe(false);
    expect(res.status).toBe(0);
    expect(res.body).toBeUndefined();
  });

  it("writes an RFC 7807 403 when the kernel denies the capability", async () => {
    const { kernel, search } = boot();

    const res = makeRes();
    await handlerFor(kernel)(
      makeReq("POST", "/api/portfolio/vendables/search", "{}"),
      res,
      new URL("http://localhost/api/portfolio/vendables/search"),
      { userId: "u2", roles: ["member"], tenant: TENANT },
    );

    expect(res.status).toBe(403);
    expect(res.headers["Content-Type"]).toBe(
      "application/problem+json; charset=utf-8",
    );
    expect(JSON.parse(String(res.body))).toMatchObject({
      title: "DENIED",
      status: 403,
    });
    expect(search).not.toHaveBeenCalled();
  });

  it("never authorizes from roles: the binding has no Guard", async () => {
    const { kernel } = boot();

    const res = makeRes();
    await handlerFor(kernel)(
      makeReq("POST", "/api/portfolio/vendables/search", "{}"),
      res,
      new URL("http://localhost/api/portfolio/vendables/search"),
      { userId: "u3", roles: ["admin"], tenant: TENANT },
    );

    expect(res.status).toBe(403);
  });
});
