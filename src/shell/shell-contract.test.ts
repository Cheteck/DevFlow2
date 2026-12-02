import { describe, it, expect, vi } from "vitest";

// Le test vérifie uniquement le contrat du Shell, pas le pipeline HTTP réel.
vi.mock("./http-pipeline.js", () => ({ handleHostRequest: vi.fn(), shutdownHost: vi.fn() }));

import { createProjectShell } from "./shell.js";

describe("ShellModule — chemin HTTP unique", () => {
  it("n'expose que handleRequest, pas de délégation handleHttp", () => {
    const shell = createProjectShell();

    expect(shell.handleHttp).toBeUndefined();
    expect(typeof shell.handleRequest).toBe("function");
  });
});
