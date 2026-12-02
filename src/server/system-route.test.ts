import { describe, it, expect, vi } from "vitest";
import type * as http from "node:http";
import {
  apiRouteRegistry as frameworkApiRouteRegistry,
  systemRouteRegistry as frameworkSystemRouteRegistry,
} from "@mosaix/api-runtime";
import {
  apiRouteRegistry,
  systemRouteRegistry,
  dispatchApiRequest,
} from "./api-dispatcher.js";

describe("systemRouteRegistry (OCP)", () => {
  it("enregistre les handlers du dispatcher dans le registre du framework", () => {
    expect(frameworkApiRouteRegistry.getHandlers()).toHaveLength(
      apiRouteRegistry.getHandlers().length,
    );
    expect(frameworkApiRouteRegistry.getHandlers().length).toBeGreaterThanOrEqual(17);
    expect(frameworkSystemRouteRegistry.getHandlers().length).toBeGreaterThanOrEqual(
      systemRouteRegistry.getHandlers().length,
    );
  });

  it("dispatches a registered system handler", async () => {
    const handler = vi.fn(async () => true);
    frameworkSystemRouteRegistry.register((p: string) => p === "/__test_system", handler);
    const req = {} as http.IncomingMessage;
    const res = {
      writeHead: () => {},
      end: () => {},
    } as unknown as http.ServerResponse;
    const parsedUrl = new URL("http://localhost/__test_system");
    const ctx = {} as unknown;
    const result = await dispatchApiRequest(req, res, parsedUrl, ctx);
    expect(result).toBe(true);
    expect(handler).toHaveBeenCalled();
  });
});
