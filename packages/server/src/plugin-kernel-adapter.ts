/**
 * @mosaix/server — Plugin Kernel Adapter
 *
 * Adapts the @mosaix/http ServerKernel to the Plugin Kernel interface
 * so plugins can access services, register routes, middlewares, etc.
 */

import type { Kernel as PluginKernel } from "@mosaix/core";
import type { ServerKernel } from "@mosaix/http";
import type { KernelContext } from "@mosaix/core";

/**
 * Create a PluginKernel adapter from a ServerKernel.
 * This provides plugins access to the kernel's services and capabilities.
 */
export function createPluginKernelAdapter(
  serverKernel: ServerKernel,
  context: KernelContext,
): PluginKernel {
  return {
    // Core properties
    container: context.container,
    context,
    logger: context.logger,
    metrics: context.metrics,
    tracer: context.tracer,
    // ServerKernel n'expose pas de routeRegistry : undefined explicite,
    // assertion ciblée sur le type du contrat (aucun any).
    routeRegistry: undefined as unknown as PluginKernel["routeRegistry"],
    stateMachineState: "RUNNING", // ServerKernel doesn't expose state machine

    // Service accessors
    get permissions() { return context.permissions; },
    get authorization() { return context.authorization; },
    get capabilities() { return context.capabilities; },
    get events() { return context.events; },
    get eventStore() { return context.eventStore; },
    get eventSchemas() { return context.eventSchemas; },

    // Lifecycle methods
    async initialize(): Promise<void> {
      // ServerKernel doesn't have initialize - it's started directly
    },

    async start(): Promise<void> {
      await serverKernel.start();
    },

    async stop(): Promise<void> {
      await serverKernel.stop();
    },

    async getHealth(): Promise<PluginKernel["getHealth"] extends () => Promise<infer T> ? T : never> {
      return {
        status: "healthy",
        checks: {},
      };
    },

    async getMetrics(): Promise<PluginKernel["getMetrics"] extends () => Promise<infer T> ? T : never> {
      return {
        timestamp: Date.now(),
        counters: {},
        gauges: {},
        histograms: {},
      };
    },
  };
}