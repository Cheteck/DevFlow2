/**
 * @mosaix/server — Unit tests for the ServerKernel -> Plugin Kernel adapter.
 *
 * Verifies that the adapter delegates lifecycle calls to the HTTP kernel and
 * exposes the shared KernelContext services by reference.
 */

import { describe, expect, it, vi } from "vitest";
import { createPluginKernelAdapter } from "../plugin-kernel-adapter.js";
import type { Kernel, KernelContext } from "@mosaix/core";
import type { ServerKernel } from "@mosaix/http";

function buildContext() {
  return {
    container: { name: "container" },
    logger: { name: "logger" },
    metrics: { name: "metrics" },
    tracer: { name: "tracer" },
    permissions: { name: "permissions" },
    authorization: { name: "authorization" },
    capabilities: { name: "capabilities" },
    events: { name: "events" },
    eventStore: { name: "eventStore" },
    eventSchemas: { name: "eventSchemas" },
  } as unknown as KernelContext;
}

describe("createPluginKernelAdapter", () => {
  it("exposes the context services by reference", () => {
    const context = buildContext();
    const serverKernel = { start: vi.fn(), stop: vi.fn() } as unknown as ServerKernel;
    const adapter = createPluginKernelAdapter(serverKernel, context) as unknown as Record<string, unknown>;

    for (const key of [
      "container",
      "logger",
      "metrics",
      "tracer",
      "permissions",
      "authorization",
      "capabilities",
      "events",
      "eventStore",
      "eventSchemas",
    ]) {
      expect(adapter[key]).toBe((context as unknown as Record<string, unknown>)[key]);
    }
    expect(adapter.context).toBe(context);
    expect(adapter.routeRegistry).toBeUndefined();
    expect(adapter.stateMachineState).toBe("RUNNING");
  });

  it("delegates initialize/start/stop to the HTTP kernel", async () => {
    const start = vi.fn(async () => {});
    const stop = vi.fn(async () => {});
    const serverKernel = { start, stop } as unknown as ServerKernel;
    const adapter: Kernel = createPluginKernelAdapter(serverKernel, buildContext());

    await adapter.initialize();
    await adapter.start();
    await adapter.stop();

    expect(start).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledOnce();
  });

  it("propagates a kernel lifecycle failure", async () => {
    const serverKernel = {
      start: vi.fn(async () => {
        throw new Error("bind failed");
      }),
      stop: vi.fn(async () => {}),
    } as unknown as ServerKernel;
    const adapter: Kernel = createPluginKernelAdapter(serverKernel, buildContext());

    await expect(adapter.start()).rejects.toThrow("bind failed");
  });

  it("returns healthy status and empty metric aggregates", async () => {
    const serverKernel = { start: vi.fn(), stop: vi.fn() } as unknown as ServerKernel;
    const adapter: Kernel = createPluginKernelAdapter(serverKernel, buildContext());

    await expect(adapter.getHealth()).resolves.toEqual({ status: "healthy", checks: {} });
    await expect(adapter.getMetrics()).resolves.toEqual({
      timestamp: expect.any(Number),
      counters: {},
      gauges: {},
      histograms: {},
    });
  });
});
