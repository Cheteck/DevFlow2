import { describe, it, expect, vi, beforeEach } from "vitest";

// Le test vérifie uniquement le contrat du Shell, pas le pipeline HTTP réel.
vi.mock("./http-pipeline.js", () => ({ handleHostRequest: vi.fn(), shutdownHost: vi.fn() }));

import { createProjectShell } from "./shell.js";
import { handleHostRequest } from "./http-pipeline.js";

const hostRequest = vi.mocked(handleHostRequest);

beforeEach(() => {
  hostRequest.mockClear();
  hostRequest.mockResolvedValue(undefined);
});

function fakeResponse() {
  return { headersSent: false, writableEnded: false } as never;
}

describe("ShellModule — chemin HTTP unique + expérience résolue (M-007)", () => {
  it("expose handleHttp (primaire) et handleRequest (repli)", () => {
    const shell = createProjectShell();

    expect(typeof shell.handleHttp).toBe("function");
    expect(typeof shell.handleRequest).toBe("function");
  });

  it("handleHttp transmet l'état d'expérience discriminé au pipeline", async () => {
    const shell = createProjectShell();
    const req = {} as never;
    const res = fakeResponse();
    const experience = { state: "failed" } as const;

    await shell.handleHttp?.(req, res, "req-1", {
      composition: { tenant: { id: "local" } } as never,
      experience,
    });

    expect(hostRequest).toHaveBeenCalledWith(req, res, "req-1", experience);
  });

  it("handleRequest résout via le résolveur du contexte puis transmet le résolu", async () => {
    const shell = createProjectShell();
    const resolved = { profileId: "sentinel" } as never;
    const req = {} as never;
    const res = fakeResponse();

    await shell.handleRequest({
      requestId: "req-2",
      pathname: "/test",
      url: new URL("http://localhost/test"),
      signal: new AbortController().signal,
      composition: { tenant: { id: "local" } } as never,
      experience: { resolve: async () => resolved },
      request: req,
      response: res,
    });

    expect(hostRequest).toHaveBeenCalledWith(req, res, "req-2", {
      state: "resolved",
      experience: resolved,
    });
  });

  it("handleRequest avec résolveur en échec → état failed transmis (jamais de repli silencieux)", async () => {
    const shell = createProjectShell();
    const req = {} as never;
    const res = fakeResponse();

    await shell.handleRequest({
      requestId: "req-3",
      pathname: "/test",
      url: new URL("http://localhost/test"),
      signal: new AbortController().signal,
      composition: { tenant: { id: "local" } } as never,
      experience: {
        resolve: async () => {
          throw new Error("resolver down");
        },
      },
      request: req,
      response: res,
    });

    expect(hostRequest).toHaveBeenCalledWith(req, res, "req-3", { state: "failed" });
  });

  it("handleRequest sans résolveur → aucun état transmis (repli historique du pipeline)", async () => {
    const shell = createProjectShell();
    const req = {} as never;
    const res = fakeResponse();

    await shell.handleRequest({
      requestId: "req-4",
      pathname: "/test",
      url: new URL("http://localhost/test"),
      signal: new AbortController().signal,
      composition: { tenant: { id: "local" } } as never,
      request: req,
      response: res,
    });

    expect(hostRequest).toHaveBeenCalledWith(req, res, "req-4", undefined);
  });
});
