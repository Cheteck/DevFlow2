/**
 * Capability Contract — runtime conformance (ADR-0043 §2.9).
 *
 * C-02b / C-03 / C-04 need registry state, which the dev-tooling boundary
 * forbids inside @mosaix/conformance. C-08b and C-12 are behavioural.
 */

import { describe, expect, it } from "vitest";
import { ApplicationManifestSchema } from "@mosaix/schemas";
import {
  assertWildcardGrantAllowed,
  runRuntimeConformance,
  WildcardGrantRejected,
  type AppSnapshot,
  type ContractSnapshot,
  type RuntimeSnapshot,
} from "@mosaix/conformance";

function app(overrides: Partial<AppSnapshot> = {}): AppSnapshot {
  return {
    id: "@ijideals/commerce",
    dir: "apps/commerce",
    domain: "commerce",
    declared: [
      {
        id: "commerce.order.create",
        version: "1.0.0",
        ownerApp: "@ijideals/commerce",
        permissions: ["commerce:order:create:tenant"],
        permissionMode: "all",
      },
    ],
    catalogue: ["commerce:order:create:tenant"],
    ...overrides,
  };
}

function runtime(overrides: Partial<RuntimeSnapshot> = {}): RuntimeSnapshot {
  const base: ContractSnapshot = { apps: [app()], tools: [] };
  return {
    ...base,
    registered: new Set(["commerce.order.create"]),
    registeredPermissions: new Set(["commerce:order:create:tenant"]),
    executors: new Map([["commerce.order.create", "@ijideals/commerce"]]),
    fixtures: new Set<string>(),
    ...overrides,
  };
}

describe("C-02b catalogue permissions are registered", () => {
  it("accepts a registered catalogue", () => {
    expect(runRuntimeConformance(runtime())).toEqual([]);
  });

  it("rejects an unregistered catalogue permission", () => {
    const findings = runRuntimeConformance(
      runtime({ registeredPermissions: new Set() }),
    );
    expect(findings.some((finding) => finding.rule === "C-02b")).toBe(true);
  });
});

describe("C-03 declared capability is executable", () => {
  it("accepts a declared capability with an executor", () => {
    const findings = runRuntimeConformance(runtime());
    expect(findings.some((finding) => finding.rule === "C-03")).toBe(false);
  });

  it("rejects a declared capability without an executor", () => {
    const findings = runRuntimeConformance(runtime({ executors: new Map() }));
    expect(findings.some((finding) => finding.rule === "C-03")).toBe(true);
  });

  it("ignores fixtures", () => {
    const findings = runRuntimeConformance(
      runtime({
        executors: new Map(),
        fixtures: new Set(["commerce.order.create"]),
      }),
    );
    expect(findings).toEqual([]);
  });
});

describe("C-04 registered executor is declared", () => {
  it("rejects an orphan executor", () => {
    const findings = runRuntimeConformance(
      runtime({
        executors: new Map([
          ["commerce.order.create", "@ijideals/commerce"],
          ["citadelle.user.lookup", "citadelle"],
        ]),
      }),
    );
    expect(findings.some((finding) => finding.rule === "C-04")).toBe(true);
  });
});

describe("C-08b wildcard grant is rejected at runtime", () => {
  it("rejects a wildcard without opt-in", () => {
    expect(() => assertWildcardGrantAllowed("*:*:*:tenant")).toThrow(
      WildcardGrantRejected,
    );
  });

  it("rejects an opt-in without justification", () => {
    expect(() =>
      assertWildcardGrantAllowed("identity:*:read:tenant", {
        allowWildcard: {
          justification: "  ",
          approvedBy: "ADR-0043",
          scope: "test-only",
        },
      }),
    ).toThrow(WildcardGrantRejected);
  });

  it("accepts a justified test-only opt-in", () => {
    expect(() =>
      assertWildcardGrantAllowed("*:*:*:tenant", {
        allowWildcard: {
          justification: "legacy golden path",
          approvedBy: "ADR-0043",
          scope: "test-only",
        },
      }),
    ).not.toThrow();
  });

  it("accepts an explicit 4-segment permission", () => {
    expect(() =>
      assertWildcardGrantAllowed("commerce:order:create:tenant"),
    ).not.toThrow();
  });
});

describe("C-12 discovery manifest is schema-validated", () => {
  const valid = {
    id: "@ijideals/commerce",
    name: "Commerce",
    version: "1.0.0",
    domain: { name: "commerce" },
    runtime: { entrypoint: "./src/index.ts" },
    capabilities: [{ id: "commerce.order.create", version: "1.0.0" }],
    permissions: ["commerce:order:create:tenant"],
    events: ["commerce.order.created"],
  };

  it("accepts a canonical manifest", () => {
    expect(ApplicationManifestSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects a 3-segment permission", () => {
    const result = ApplicationManifestSchema.safeParse({
      ...valid,
      permissions: ["commerce:order:create"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects an empty permission segment", () => {
    const result = ApplicationManifestSchema.safeParse({
      ...valid,
      permissions: ["commerce::create:tenant"],
    });
    expect(result.success).toBe(false);
  });
});
