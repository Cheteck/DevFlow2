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
  it("expose le registre du framework comme stockage unique (U3/U4)", () => {
    const facadeHandlers = apiRouteRegistry.getHandlers();
    const frameworkHandlers = frameworkApiRouteRegistry.getHandlers();

    expect(facadeHandlers).toHaveLength(frameworkHandlers.length);
    expect(frameworkHandlers.length).toBeGreaterThanOrEqual(17);
    // Mêmes objets, pas de copie : la façade ne stocke rien.
    expect(facadeHandlers[0]).toBe(frameworkHandlers[0]);

    // Un enregistrement direct dans le framework est visible par la façade.
    const marker = (async () => false) as unknown as Parameters<
      typeof frameworkApiRouteRegistry.register
    >[0];
    frameworkApiRouteRegistry.register(marker);
    expect(apiRouteRegistry.getHandlers()).toContain(marker);

    // Et inversement pour le registre système.
    const match = (p: string) => p === "/__test_facade";
    const systemHandler = async () => false;
    systemRouteRegistry.register(match, systemHandler);
    expect(
      frameworkSystemRouteRegistry
        .getHandlers()
        .some((entry) => entry.match === match),
    ).toBe(true);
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
