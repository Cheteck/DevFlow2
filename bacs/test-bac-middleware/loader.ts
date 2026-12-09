/**
 * test-bac-middleware — BacRuntimeDescriptor loader
 */

import type {
  BacManifest,
  BacRouteMiddlewareHandler,
  BacRuntimeDescriptor as BacRuntimeDescriptorType,
  LoadedMiddlewareRegistration,
} from "@mosaix/contracts/bac";

export const manifest: BacManifest = {
  id: "test-bac-middleware",
  version: "1.0.0",
  displayName: "Test BAC Middleware",
  description: "BAC de test avec middlewares personnalisés",
  routes: [],
  middlewares: [
    { phase: "request", handler: "middlewares/test-header", priority: 50, match: { paths: ["/api/test/**"] } },
  ],
  dependencies: [],
  provides: ["test-middleware"],
};

async function loadRoutes() {
  return [];
}

async function loadMiddlewares(): Promise<readonly LoadedMiddlewareRegistration[]> {
  const { testHeader } = await import("./middlewares/test-header.js");
  // Fixture désactivée : testHeader est un vrai MiddlewareHandler (conforme pipeline),
  // pas un handler route-shaped — assertion localisée, alignement Phase 2.
  return [{ phase: "request", handler: testHeader as unknown as BacRouteMiddlewareHandler, priority: 50, match: { paths: ["/api/test/**"] } }];
}

export const BacRuntimeDescriptor: BacRuntimeDescriptorType = {
  manifest,
  loadRoutes,
  loadMiddlewares,
};