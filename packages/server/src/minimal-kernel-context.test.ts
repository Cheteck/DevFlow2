/**
 * @mosaix/server — createMinimalKernelContext invariants (Lot 2A).
 *
 * The server's minimal kernel context must enforce the same production
 * invariants and event validations as the core RuntimeKernel modules:
 * in-memory telemetry is refused in production (InMemoryGuard), and the
 * event bus validates envelopes/payloads before persisting.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { MosaixEventEnvelope } from "@mosaix/contracts";
import type { LoggingPort } from "@mosaix/ports-logging";
import { createMinimalKernelContext } from "./start-mosaix.js";

const fakeLogger: LoggingPort = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => fakeLogger,
};

const ENV_KEYS = ["NODE_ENV", "MOSAIX_ENV", "ALLOW_IN_MEMORY_IN_PRODUCTION"] as const;
const snapshot: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((k) => [k, process.env[k]]),
);

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (snapshot[k] === undefined) delete process.env[k];
    else process.env[k] = snapshot[k];
  }
});

describe("createMinimalKernelContext — production in-memory guard (D1)", () => {
  it("throws ProductionInvariantViolation in production without the explicit opt-in", () => {
    process.env.NODE_ENV = "production";
    process.env.MOSAIX_ENV = "development";
    delete process.env.ALLOW_IN_MEMORY_IN_PRODUCTION;
    expect(() => createMinimalKernelContext(fakeLogger)).toThrow(/ProductionInvariantViolation/);
  });

  it("allows in-memory telemetry in production with ALLOW_IN_MEMORY_IN_PRODUCTION=true", () => {
    process.env.NODE_ENV = "production";
    process.env.MOSAIX_ENV = "development";
    process.env.ALLOW_IN_MEMORY_IN_PRODUCTION = "true";
    expect(() => createMinimalKernelContext(fakeLogger)).not.toThrow();
  });

  it("allows in-memory telemetry outside production", () => {
    process.env.NODE_ENV = "development";
    process.env.MOSAIX_ENV = "development";
    delete process.env.ALLOW_IN_MEMORY_IN_PRODUCTION;
    expect(() => createMinimalKernelContext(fakeLogger)).not.toThrow();
  });
});

describe("createMinimalKernelContext — event validation (D2)", () => {
  it("rejects an envelope missing a required field and persists nothing", async () => {
    process.env.NODE_ENV = "development";
    process.env.MOSAIX_ENV = "development";
    const ctx = createMinimalKernelContext(fakeLogger);
    ctx.permissions.grant(
      "*:test.event:publish:tenant" as never,
      { organizationId: "default" },
      "app:test-app",
      {
        allowWildcard: {
          justification: "lot2a characterization test",
          approvedBy: "lot-2a",
          scope: "event-bus",
        },
      },
    );
    // Control: the publish permission itself is granted, so any rejection
    // below can only come from envelope validation.
    expect(
      ctx.permissions.check(
        "*:test.event:publish:tenant",
        { organizationId: "default" },
        "test-app",
      ),
    ).toBe(true);

    const envelope = {
      id: "lot2a-invalid-1",
      type: "test.event",
      // version intentionally missing: required by MosaixEventEnvelopeSchema
      source: { application: "test-app" },
      timestamp: "2026-12-09T00:00:00.000Z",
      payload: {},
      tenant: { organizationId: "default" },
    } as unknown as MosaixEventEnvelope;

    await expect(ctx.events.publish(envelope, "test-app")).rejects.toThrow();
    expect(ctx.eventStore.has("lot2a-invalid-1")).toBe(false);
  });
});
