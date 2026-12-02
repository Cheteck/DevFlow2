/**
 * test-bac-middleware — BacRuntimeDescriptor loader
 */

import type { BacRuntimeDescriptor } from "@mosaix/contracts/bac";

export const manifest = {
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

async function loadMiddlewares() {
  const { testHeader } = await import("./middlewares/test-header.js");
  return [{ phase: "request", handler: testHeader, priority: 50, match: { paths: ["/api/test/**"] } }];
}

export const BacRuntimeDescriptor: BacRuntimeDescriptor = {
  manifest,
  loadRoutes,
  loadMiddlewares,
};