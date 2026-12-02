/**
 * @mosaix/server — HTTP integration tests for the control endpoints.
 *
 * A real Node HTTP server is used for request routing, headers, status codes
 * and body handling; lightweight req/res doubles cover the loopback guard and
 * the ShellModule decorator.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServerControl } from "../server-control.js";
import { handleControlRequest, isLoopbackAddress, withServerControl } from "../index.js";
import type { ServerControl, ServerLifecycle } from "../index.js";
import type { ShellModule } from "@mosaix/contracts";

class FakeLifecycle implements ServerLifecycle {
  running = false;
  startCalls = 0;
  stopCalls = 0;

  async start(): Promise<void> {
    this.startCalls++;
    this.running = true;
  }

  async stop(): Promise<void> {
    this.stopCalls++;
    this.running = false;
  }

  isRunning(): boolean {
    return this.running;
  }
}

function fakeRequest(
  method: string,
  path: string,
  remoteAddress: string | undefined,
  body = "",
): IncomingMessage {
  const request = Readable.from(body ? [Buffer.from(body)] : []) as unknown as IncomingMessage;
  Object.assign(request, { method, url: path, socket: { remoteAddress } });
  return request;
}

function fakeResponse() {
  const result = {
    statusCode: 0,
    headers: {} as Record<string, string | undefined>,
    body: "",
  };
  const res = {
    writeHead(code: number, headers?: Record<string, string>) {
      result.statusCode = code;
      Object.assign(result.headers, headers);
      return res;
    },
    setHeader(name: string, value: string) {
      result.headers[name.toLowerCase()] = value;
      return res;
    },
    end(chunk?: string) {
      result.body = chunk ?? "";
      return res;
    },
  } as unknown as ServerResponse;
  return { res, result };
}

describe("isLoopbackAddress", () => {
  it.each(["127.0.0.1", "::1", "localhost", "::ffff:127.0.0.1"])(
    "accepts the local address %s",
    (address) => {
      expect(isLoopbackAddress(address)).toBe(true);
    },
  );

  it.each([undefined, "", "192.168.1.20", "::ffff:192.168.1.20", "127.0.0.2"])(
    "rejects the remote address %s",
    (address) => {
      expect(isLoopbackAddress(address)).toBe(false);
    },
  );
});

describe("control endpoints over a real HTTP server", () => {
  let server: Server;
  let baseUrl: string;
  let lifecycle: FakeLifecycle;
  let control: ServerControl;

  beforeEach(async () => {
    lifecycle = new FakeLifecycle();
    control = createServerControl();
    control.bind(lifecycle);

    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      void handleControlRequest(req, res, url, control)
        .then((handled) => {
          if (!handled) {
            res.writeHead(404, { "Content-Type": "text/plain" });
            res.end("fallthrough");
          }
        })
        .catch((cause: unknown) => {
          res.writeHead(500);
          res.end(String(cause));
        });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it("POST /api/server/start starts the server and returns a JSON success body", async () => {
    const response = await fetch(`${baseUrl}/api/server/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ profile: "dev", port: 4_100 }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toMatchObject({
      success: true,
      action: "start",
      status: "running",
      config: { port: 4_100, profile: "dev" },
      restartRequired: false,
    });
    expect(lifecycle.startCalls).toBe(1);
  });

  it("accepts POST /api/server/start with no body", async () => {
    const response = await fetch(`${baseUrl}/api/server/start`, { method: "POST" });
    expect(response.status).toBe(200);
    expect((await response.json()).status).toBe("running");
  });

  it("returns 405 and an Allow header for a mismatched method", async () => {
    const start = await fetch(`${baseUrl}/api/server/start`);
    expect(start.status).toBe(405);
    expect(start.headers.get("allow")).toBe("POST");
    expect((await start.json()).error.code).toBe("method-not-allowed");

    const config = await fetch(`${baseUrl}/api/server/config`, { method: "POST" });
    expect(config.status).toBe(405);
    expect(config.headers.get("allow")).toBe("PUT");
    expect(lifecycle.startCalls).toBe(0);
  });

  it("PUT /api/server/config applies a valid patch and rejects an invalid one", async () => {
    const valid = await fetch(`${baseUrl}/api/server/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ host: "localhost" }),
    });
    expect(valid.status).toBe(200);
    expect((await valid.json()).config.host).toBe("localhost");

    const invalid = await fetch(`${baseUrl}/api/server/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ port: 0 }),
    });
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error.code).toBe("invalid-params");
  });

  it("returns 400 for malformed JSON and for an oversized body", async () => {
    const malformed = await fetch(`${baseUrl}/api/server/stop`, {
      method: "POST",
      body: "{not json",
    });
    expect(malformed.status).toBe(400);
    expect((await malformed.json()).error.code).toBe("invalid-body");

    const oversized = await fetch(`${baseUrl}/api/server/stop`, {
      method: "POST",
      body: JSON.stringify({ padding: "x".repeat(9_000) }),
    });
    expect(oversized.status).toBe(400);
    expect((await oversized.json()).error.message).toContain("8 Ko");
    expect(lifecycle.stopCalls).toBe(0);
  });

  it("leaves unknown paths to the Shell (handled === false)", async () => {
    const response = await fetch(`${baseUrl}/not-a-control-path`);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("fallthrough");
  });

  it("runs the deferred stop only after the response is finished", async () => {
    lifecycle.running = true;
    const response = await fetch(`${baseUrl}/api/server/stop`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ graceful: true }),
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("stopping");
    expect(body.details).toEqual({ graceful: true, timeoutMs: null });

    await vi.waitFor(() => expect(lifecycle.stopCalls).toBe(1));
    expect(lifecycle.running).toBe(false);
  });
});

describe("handleControlRequest — loopback guard", () => {
  it("answers 403 for a remote address and does not call the controller", async () => {
    const control = createServerControl();
    const start = vi.spyOn(control, "start");
    const { res, result } = fakeResponse();

    const handled = await handleControlRequest(
      fakeRequest("POST", "/api/server/start", "203.0.113.10"),
      res,
      new URL("http://localhost/api/server/start"),
      control,
    );

    expect(handled).toBe(true);
    expect(result.statusCode).toBe(403);
    expect(JSON.parse(result.body).error.code).toBe("forbidden");
    expect(start).not.toHaveBeenCalled();
  });

  it("answers 405 before reading the body for a loopback caller", async () => {
    const { res, result } = fakeResponse();
    const handled = await handleControlRequest(
      fakeRequest("GET", "/api/server/stop", "127.0.0.1"),
      res,
      new URL("http://localhost/api/server/stop"),
      createServerControl(),
    );

    expect(handled).toBe(true);
    expect(result.statusCode).toBe(405);
    expect(result.headers.allow).toBe("POST");
  });
});

describe("withServerControl decorator", () => {
  it("intercepts /api/server/* and delegates every other path to the Shell", async () => {
    const control = createServerControl();
    const lifecycle = new FakeLifecycle();
    control.bind(lifecycle);
    const shellMock = {
      initialize: vi.fn(async () => {}),
      handleHttp: vi.fn(async () => false),
      handleRequest: vi.fn(async () => null),
      shutdown: vi.fn(async () => {}),
    };
    const shell = shellMock as unknown as ShellModule;
    const decorated = withServerControl(shell, control);

    const controlReq = fakeRequest("POST", "/api/server/start", "127.0.0.1");
    const controlRes = fakeResponse();
    expect(await decorated.handleHttp(controlReq, controlRes.res, "req-1")).toBe(true);
    expect(controlRes.result.statusCode).toBe(200);
    expect(lifecycle.startCalls).toBe(1);
    expect(shellMock.handleHttp).not.toHaveBeenCalled();

    const otherReq = fakeRequest("GET", "/dashboard", "127.0.0.1");
    const otherRes = fakeResponse();
    expect(await decorated.handleHttp(otherReq, otherRes.res, "req-2")).toBe(false);
    expect(shellMock.handleHttp).toHaveBeenCalledWith(otherReq, otherRes.res, "req-2");
  });

  it("delegates initialize, handleRequest and shutdown", async () => {
    const shellMock = {
      initialize: vi.fn(async () => {}),
      handleRequest: vi.fn(async () => ({ status: 200, body: "ok" })),
      shutdown: vi.fn(async () => {}),
    };
    const shell = shellMock as unknown as ShellModule;
    const decorated = withServerControl(shell, createServerControl());

    await decorated.initialize();
    const context = { requestId: "req-3" } as never;
    await expect(decorated.handleRequest(context)).resolves.toEqual({ status: 200, body: "ok" });
    await decorated.shutdown();

    expect(shellMock.initialize).toHaveBeenCalledOnce();
    expect(shellMock.handleRequest).toHaveBeenCalledWith(context);
    expect(shellMock.shutdown).toHaveBeenCalledOnce();
  });
});
