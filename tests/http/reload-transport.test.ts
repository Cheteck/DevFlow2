import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as http from "node:http";
import { URL } from "node:url";
import {
  RELOAD_CLIENT_PATH,
  handleReloadClientScript,
  handleReloadSseRoute,
  handleReloadTriggerRoute,
  injectReloadClient,
} from "../../src/server/routes/reload-routes.js";

describe("reload transport", () => {
  // Les endpoints reload sont fail-closed hors NODE_ENV=development (Lot 1B C2) :
  // ce fichier teste précisément le transport dev, il stubbe donc l'environnement.
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("injects the dev reload client once into an HTML document", () => {
    const html = "<html><body>hi</body></html>";
    const once = injectReloadClient(html);

    expect(once).toContain(RELOAD_CLIENT_PATH);
    expect(once.indexOf(RELOAD_CLIENT_PATH)).toBe(once.lastIndexOf(RELOAD_CLIENT_PATH));
    expect(injectReloadClient(once)).toBe(once);
  });

  it("serves an EventSource client script", async () => {
    const server = http.createServer((req, res) => {
      const handled = handleReloadClientScript(
        req,
        res,
        new URL(req.url ?? "/", "http://localhost"),
      );
      if (!handled) {
        res.writeHead(404);
        res.end();
      }
    });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, () => resolve((server.address() as { port: number }).port));
    });
    try {
      const response = await fetch(`http://localhost:${port}${RELOAD_CLIENT_PATH}`);
      const text = await response.text();
      expect(response.status).toBe(200);
      expect(text).toContain("EventSource");
      expect(text).toContain("/api/reload/sse");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("transmet un signal du trigger au flux SSE connecté", async () => {
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (handleReloadSseRoute(req, res, url)) return;
      if (await handleReloadTriggerRoute(req, res, url)) return;
      res.writeHead(404);
      res.end();
    });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, () => resolve((server.address() as { port: number }).port));
    });
    try {
      const base = `http://localhost:${port}`;
      const sse = await fetch(`${base}/api/reload/sse`);
      const reader = sse.body?.getReader();
      expect(reader).toBeDefined();
      await reader!.read(); // welcome event

      const trigger = await fetch(`${base}/api/reload/trigger`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "i4-test-change", source: "watcher:src/foo.ts" }),
      });
      expect(trigger.status).toBe(200);

      const chunk = await Promise.race([
        reader!.read(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
      ]);
      const text = chunk ? Buffer.from(chunk.value ?? []).toString("utf8") : "";
      expect(text).toContain("browser:reload");
      expect(text).toContain("i4-test-change");
      await reader!.cancel();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
