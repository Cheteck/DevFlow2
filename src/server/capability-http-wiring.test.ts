import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  PORTFOLIO_CAPABILITY_ROUTES,
  wirePortfolioCapabilityHttpSurface,
} from "./capability-http-wiring.js";

// The package is consumed through its public API; mocking it keeps this test
// focused on the composition (load -> kernel -> handler -> registry) without
// requiring a built `dist` or a real database.
vi.mock("@mosaix/server", () => ({
  createCapabilityHttpHandler: vi.fn(() => async () => true),
  loadCapabilityGrants: vi.fn(async () => [
    {
      permission: "portfolio:vendable:read:platform",
      tenantId: "default",
      subject: "role:admin",
    },
    {
      permission: "portfolio:vendable:search:platform",
      tenantId: "default",
      subject: "role:admin",
    },
  ]),
  applyCapabilityGrants: vi.fn(),
}));

vi.mock("@ijideals/portfolio", () => ({
  createPortfolioApp: vi.fn(async () => ({})),
}));

const fakeDb = { capabilities: { dialect: "sqlite" } };

function route(method: string, path: string) {
  return PORTFOLIO_CAPABILITY_ROUTES.find((candidate) => {
    if (candidate.method !== method) return false;
    if (typeof candidate.path === "string") return candidate.path === path;
    return candidate.path.test(path);
  });
}

describe("capability HTTP wiring (ADR-0043 G3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maps the pilot read route to portfolio.vendable.read", () => {
    const path = "/api/portfolio/vendables/vnd_42";
    const entry = route("GET", path);
    expect(entry?.capabilityId).toBe("portfolio.vendable.read");

    const input = entry?.buildInput({
      body: undefined,
      params: { "0": "vnd_42" },
      query: {},
      url: new URL(`http://localhost${path}`),
    });
    expect(input).toEqual({ id: "vnd_42" });
  });

  it("does not treat the collection as a read-by-id route", () => {
    expect(PORTFOLIO_CAPABILITY_ROUTES.some((candidate) => {
      if (typeof candidate.path !== "object") return false;
      return candidate.path.test("/api/portfolio/vendables/");
    })).toBe(false);
  });

  it("maps the pilot search route and forwards explicit criteria", () => {
    const entry = route("POST", "/api/portfolio/vendables/search");
    expect(entry?.capabilityId).toBe("portfolio.vendable.search");

    const input = entry?.buildInput({
      body: { criteria: { q: "xiaomi" } },
      params: {},
      query: {},
      url: new URL("http://localhost/api/portfolio/vendables/search"),
    });
    expect(input).toEqual({ criteria: { q: "xiaomi" } });
  });

  it("declares exactly the pilot capabilities and permissions in the BAC manifest", async () => {
    const manifest = JSON.parse(
      await readFile(join(process.cwd(), "apps", "portfolio", "mosaix.json"), "utf8"),
    ) as {
      capabilities: Array<{ id: string; permissions: string[] }>;
    };

    for (const entry of PORTFOLIO_CAPABILITY_ROUTES) {
      const capability = manifest.capabilities.find(
        (candidate) => candidate.id === entry.capabilityId,
      );
      expect(capability, `manifest declares ${entry.capabilityId}`).toBeDefined();
      expect(capability?.permissions).toEqual([
        expect.stringMatching(/^portfolio:vendable:(read|search):platform$/u),
      ]);
    }
  });

  it("never mounts without a governance grants file (fail-closed, 404 unchanged)", async () => {
    await expect(
      wirePortfolioCapabilityHttpSurface(fakeDb as never, {
        grantsPath: join(tmpdir(), "mosaix-no-grants-file.json"),
      }),
    ).resolves.toBe(false);
  });

  it("mounts the pilot routes once the live admin-only grants file exists", async () => {
    const mount = vi.fn();

    await expect(
      wirePortfolioCapabilityHttpSurface(fakeDb as never, { mount }),
    ).resolves.toBe(true);

    expect(mount).toHaveBeenCalledTimes(1);
    expect(typeof mount.mock.calls[0]?.[0]).toBe("function");
  });
});
