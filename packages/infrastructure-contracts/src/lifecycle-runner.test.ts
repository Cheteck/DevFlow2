/**
 * @mosaix/infrastructure-contracts — lifecycle runner contract.
 *
 * Pins the executable behaviour carried by this contracts package:
 * ordered start, reverse-order rollback on failure (stop errors are
 * reported, never masking the startup error), and health collection.
 */
import { describe, expect, it, vi } from "vitest";
import {
  LifecycleError,
  collectHealth,
  startWithRollback,
  stopAll,
  type NamedLifecycle,
} from "./lifecycle-runner.js";

function component(
  name: string,
  overrides: Partial<NamedLifecycle> = {},
): NamedLifecycle & { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> } {
  return {
    name,
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    ...overrides,
  } as NamedLifecycle & { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> };
}

describe("startWithRollback", () => {
  it("starts in declaration order by default and returns started components", async () => {
    const a = component("a");
    const b = component("b");

    const started = await startWithRollback([a, b]);

    expect(started.map((c) => c.name)).toEqual(["a", "b"]);
    expect(a.start).toHaveBeenCalledTimes(1);
    expect(b.start).toHaveBeenCalledTimes(1);
  });

  it("honours startOrder and appends unlisted components in declaration order", async () => {
    const a = component("a");
    const b = component("b");
    const c = component("c");

    const started = await startWithRollback([a, b, c], { startOrder: ["c", "a"] });

    expect(started.map((x) => x.name)).toEqual(["c", "a", "b"]);
  });

  it("rolls back already-started components in reverse order and throws LifecycleError", async () => {
    const boom = new Error("b failed");
    const a = component("a");
    const b = component("b", {
      start: vi.fn(async () => {
        throw boom;
      }),
    });
    const c = component("c");

    const error = await startWithRollback([a, b, c]).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(LifecycleError);
    const lifecycleError = error as LifecycleError;
    expect(lifecycleError.component).toBe("b");
    expect(lifecycleError.cause).toBe(boom);
    expect(lifecycleError.startedComponents).toEqual(["a"]);
    expect(a.stop).toHaveBeenCalledTimes(1);
    expect(c.start).not.toHaveBeenCalled();
  });

  it("reports stop failures during rollback without masking the startup error", async () => {
    const boom = new Error("b failed");
    const stopBoom = new Error("a stop failed");
    const onStopError = vi.fn();
    const a = component("a", {
      stop: vi.fn(async () => {
        throw stopBoom;
      }),
    });
    const b = component("b", {
      start: vi.fn(async () => {
        throw boom;
      }),
    });

    const error = await startWithRollback([a, b], { onStopError }).catch(
      (err: unknown) => err,
    );

    expect(error).toBeInstanceOf(LifecycleError);
    expect((error as LifecycleError).cause).toBe(boom);
    expect(onStopError).toHaveBeenCalledWith("a", stopBoom);
  });
});

describe("stopAll", () => {
  it("stops in reverse order and never throws", async () => {
    const onStopError = vi.fn();
    const a = component("a");
    const b = component("b", {
      stop: vi.fn(async () => {
        throw new Error("stop failed");
      }),
    });

    await expect(stopAll([a, b], onStopError)).resolves.toBeUndefined();
    expect(onStopError).toHaveBeenCalledTimes(1);
    expect(a.stop).toHaveBeenCalledTimes(1);
  });
});

describe("collectHealth", () => {
  it("collects healthy components, reports failures, and skips components without health()", async () => {
    const ok = component("ok", {
      health: async () => ({ healthy: true, details: { latencyMs: 3 } }),
    });
    const sick = component("sick", {
      health: async () => {
        throw new Error("down");
      },
    });
    const silent = component("silent");

    const health = await collectHealth([ok, sick, silent]);

    expect(health["ok"]).toEqual({ healthy: true, details: { latencyMs: 3 } });
    expect(health["sick"]).toEqual({ healthy: false, details: { error: "down" } });
    expect(health).not.toHaveProperty("silent");
  });
});
