import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PermissionRegistry } from "@mosaix/core";
import { createPortfolioApp } from "../../apps/portfolio/src/index.js";
import {
  createPortfolioCapabilityKernel,
  PORTFOLIO_CAPABILITY_ROUTES,
  resolveCapabilityPrincipal,
  resolveCapabilityTenant,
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

vi.mock("../../apps/portfolio/src/index.js", () => ({
  createPortfolioApp: vi.fn(async () => ({})),
  OrmVendableRepository: vi.fn(function () {
    return { kind: "orm-vendable" };
  }),
  PostgresVendableRepository: vi.fn(function () {
    return { kind: "pg-vendable" };
  }),
  OrmProposalRepository: vi.fn(function () {
    return { kind: "orm-proposal" };
  }),
  PostgresProposalRepository: vi.fn(function () {
    return { kind: "pg-proposal" };
  }),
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

  it("does not treat reserved collection sub-paths as an id", () => {
    for (const reserved of ["search", "export", "import"]) {
      expect(
        route("GET", `/api/portfolio/vendables/${reserved}`),
        `GET ${reserved} must not be read-by-id`,
      ).toBeUndefined();
    }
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

describe("capability kernel adapters (dialect parity with the BAC)", () => {
  function adaptersPassedToPortfolioApp() {
    const call = vi.mocked(createPortfolioApp).mock.calls.at(-1);
    return call?.[2];
  }

  it("selects the ORM repositories when the port is PostgreSQL (single implementation)", async () => {
    await createPortfolioCapabilityKernel(
      { capabilities: { dialect: "postgres" } } as never,
      [],
    );

    const adapters = adaptersPassedToPortfolioApp();
    // The ORM adapters are the single persistence implementation behind
    // DatabasePort and absorb dialect differences, so the pilot reads the
    // same rows as the rest of the platform on PostgreSQL too.
    expect(adapters?.vendableRepository?.()).toEqual({ kind: "orm-vendable" });
    expect(adapters?.proposalRepository?.()).toEqual({ kind: "orm-proposal" });
  });

  it("keeps the ORM repositories on SQLite", async () => {
    await createPortfolioCapabilityKernel(
      { capabilities: { dialect: "sqlite" } } as never,
      [],
    );

    const adapters = adaptersPassedToPortfolioApp();
    expect(adapters?.vendableRepository?.()).toEqual({ kind: "orm-vendable" });
    expect(adapters?.proposalRepository?.()).toEqual({ kind: "orm-proposal" });
  });
});

describe("capability kernel observability", () => {
  it("constructs under NODE_ENV=production without tripping the in-memory guard", async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      // Without explicit observability, ObservabilityModule raises
      // ProductionInvariantViolation; the shell catches it and leaves the
      // governance pilot unmounted, silently disabling it in production.
      await expect(
        createPortfolioCapabilityKernel(
          { capabilities: { dialect: "sqlite" } } as never,
          [],
        ),
      ).resolves.toBeDefined();
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  });
});

describe("capability identity resolution (single-source, fail-closed tenant)", () => {
  const admin = {
    isAuthenticated: true,
    currentUser: { id: "u-admin", role: "admin" },
  };

  it("uses the host tenant verbatim, without a second 'default' fallback", () => {
    expect(resolveCapabilityTenant({ tenantId: "acme" } as never)).toEqual({
      organizationId: "acme",
    });
  });

  it("turns a missing tenant into an empty identity, never 'default'", () => {
    // The only `"default"` fallback lives in `resolveTenantId()`.
    expect(resolveCapabilityTenant({} as never)).toEqual({ organizationId: "" });
    expect(resolveCapabilityTenant({ tenantId: "" } as never)).toEqual({
      organizationId: "",
    });
  });

  it("denies the empty identity even for an admin holding the default grants", () => {
    const registry = new PermissionRegistry();
    registry.grant(
      "portfolio:vendable:read:platform",
      { organizationId: "default" },
      "role:admin",
    );

    expect(
      registry.check(
        "portfolio:vendable:read:platform",
        { organizationId: "default" },
        { roles: ["admin"] },
      ),
    ).toBe(true);
    // A request without a tenant must not inherit the `default` grants.
    expect(
      registry.check(
        "portfolio:vendable:read:platform",
        { organizationId: "" },
        { roles: ["admin"] },
      ),
    ).toBe(false);
  });

  it("forms a principal only for an authenticated session carrying an id", () => {
    expect(resolveCapabilityPrincipal({ isAuthenticated: false } as never)).toBeUndefined();
    expect(resolveCapabilityPrincipal({ isAuthenticated: true } as never)).toBeUndefined();
    expect(resolveCapabilityPrincipal(admin as never)).toEqual({
      userId: "u-admin",
      roles: ["admin"],
    });
  });
});
