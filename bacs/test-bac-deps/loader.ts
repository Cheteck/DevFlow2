/**
 * test-bac-deps — BacRuntimeDescriptor loader
 */

import type {
  BacInitContext,
  BacManifest,
  BacRuntimeDescriptor as BacRuntimeDescriptorType,
  LoadedMiddlewareRegistration,
  LoadedRouteRegistration,
} from "@mosaix/contracts/bac";

export const manifest: BacManifest = {
  id: "test-bac-deps",
  version: "1.0.0",
  displayName: "Test BAC Dependencies",
  description: "BAC de test avec dépendances",
  routes: [
    { method: "GET", path: "/api/test/deps-check", handler: "routes/deps-check.get", metadata: { summary: "Verify dependencies loaded" } },
  ],
  middlewares: [],
  dependencies: ["test-bac-api"],
  provides: ["test-deps"],
};

async function loadRoutes(): Promise<readonly LoadedRouteRegistration[]> {
  const { depsCheckGet } = await import("./routes/deps-check.get.js");
  return [{ method: "GET", path: "/api/test/deps-check", handler: depsCheckGet }];
}

async function loadMiddlewares(): Promise<readonly LoadedMiddlewareRegistration[]> {
  return [];
}

async function initialize(context: BacInitContext) {
  // Check if test-bac-api capability is available
  const hasTestApi = context.container.has("test-api");
  context.container.set("test-deps", { hasTestApi });
}

export const BacRuntimeDescriptor: BacRuntimeDescriptorType = {
  manifest,
  loadRoutes,
  loadMiddlewares,
  initialize,
  async shutdown() {},
};