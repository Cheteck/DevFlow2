/**
 * @server/routes/reload-routes - Gating Lot 1B (C2).
 *
 * Les endpoints reload (SSE, trigger POST, script client) sont un outillage
 * de développement : ils doivent être indisponibles hors NODE_ENV=development
 * (fail-closed si NODE_ENV est absent ou autre), même si le dispatcher
 * principal les enregistre. Avant le correctif, le trigger diffusait un
 * rechargement à tous les clients SSE connectés sans authentification.
 */
import { afterEach, describe, expect, it } from "vitest";
import type * as http from "node:http";
import {
  handleReloadClientScript,
  handleReloadSseRoute,
  handleReloadTriggerRoute,
} from "./reload-routes.js";
import { distributedEventBackplane } from "../../shell/event-backplane.js";

class FakeResponse {
  statusCode = 0;
  body = "";
  written = "";
  writeHead(statusCode: number): void {
    this.statusCode = statusCode;
  }
  write(chunk: string): void {
    this.written += chunk;
  }
  end(data?: string): void {
    this.body = data ?? "";
  }
}

class FakeTriggerRequest {
  readonly method = "POST";
  async *[Symbol.asyncIterator]() {
    yield Buffer.from(JSON.stringify({ reason: "test-reload" }));
  }
}

class FakeSseRequest {
  readonly method = "GET";
  private closeHandler: (() => void) | undefined;
  on(event: string, cb: () => void): void {
    if (event === "close") this.closeHandler = cb;
  }
  emitClose(): void {
    this.closeHandler?.();
  }
}

const originalNodeEnv = process.env.NODE_ENV;

afterEach(() => {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

function captureBroadcasts(): { seen: string[]; unsubscribe: () => void } {
  const seen: string[] = [];
  const unsubscribe = distributedEventBackplane.registerSseClient((event) => {
    seen.push(event);
  });
  return { seen, unsubscribe };
}

describe("reload routes gating (Lot 1B C2)", () => {
  it("production: trigger POST is refused and broadcasts nothing", async () => {
    process.env.NODE_ENV = "production";
    const { seen, unsubscribe } = captureBroadcasts();
    try {
      const res = new FakeResponse();
      const handled = await handleReloadTriggerRoute(
        new FakeTriggerRequest() as unknown as http.IncomingMessage,
        res as unknown as http.ServerResponse,
        new URL("http://localhost/api/reload/trigger"),
      );
      expect(handled).toBe(false);
      expect(seen).toEqual([]);
      expect(res.statusCode).toBe(0);
    } finally {
      unsubscribe();
    }
  });

  it("NODE_ENV absent: trigger POST is refused (fail-closed)", async () => {
    delete process.env.NODE_ENV;
    const { seen, unsubscribe } = captureBroadcasts();
    try {
      const res = new FakeResponse();
      const handled = await handleReloadTriggerRoute(
        new FakeTriggerRequest() as unknown as http.IncomingMessage,
        res as unknown as http.ServerResponse,
        new URL("http://localhost/api/reload/trigger"),
      );
      expect(handled).toBe(false);
      expect(seen).toEqual([]);
    } finally {
      unsubscribe();
    }
  });

  it("production: SSE route and client script are refused", () => {
    process.env.NODE_ENV = "production";
    const sseRes = new FakeResponse();
    const sseHandled = handleReloadSseRoute(
      new FakeSseRequest() as unknown as http.IncomingMessage,
      sseRes as unknown as http.ServerResponse,
      new URL("http://localhost/api/reload/sse"),
    );
    expect(sseHandled).toBe(false);
    expect(sseRes.statusCode).toBe(0);

    const scriptRes = new FakeResponse();
    const scriptHandled = handleReloadClientScript(
      { method: "GET" } as unknown as http.IncomingMessage,
      scriptRes as unknown as http.ServerResponse,
      new URL("http://localhost/__dev/reload-client.js"),
    );
    expect(scriptHandled).toBe(false);
    expect(scriptRes.statusCode).toBe(0);
  });

  it("development: trigger POST broadcasts and answers 200", async () => {
    process.env.NODE_ENV = "development";
    const { seen, unsubscribe } = captureBroadcasts();
    try {
      const res = new FakeResponse();
      const handled = await handleReloadTriggerRoute(
        new FakeTriggerRequest() as unknown as http.IncomingMessage,
        res as unknown as http.ServerResponse,
        new URL("http://localhost/api/reload/trigger"),
      );
      expect(handled).toBe(true);
      expect(seen).toEqual(["browser:reload"]);
      expect(res.statusCode).toBe(200);
    } finally {
      unsubscribe();
    }
  });

  it("development: SSE route subscribes and sends the welcome event", () => {
    process.env.NODE_ENV = "development";
    const req = new FakeSseRequest();
    const res = new FakeResponse();
    const handled = handleReloadSseRoute(
      req as unknown as http.IncomingMessage,
      res as unknown as http.ServerResponse,
      new URL("http://localhost/api/reload/sse"),
    );
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(res.written).toContain('"reason":"connected"');
    req.emitClose();
  });
});
