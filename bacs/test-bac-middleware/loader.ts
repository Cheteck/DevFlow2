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
  // Fixture : testHeader est un vrai MiddlewareHandler (conforme pipeline),
  // déclaré en mode pipeline explicite — l'adaptateur Phase 2 l'invoque tel
  // quel (ctx, res, next) en passthrough, sans traduction route-shaped.
  // Cast minimal conservé : le champ handler du contrat chargé ne déclare
  // toujours pas le retour MiddlewareResult (vérifié par tsc — TS2322 sans
  // assertion) ; invocation: "pipeline" porte le mode au runtime, et
  // l'assertion de forme vit côté adaptateur (api-runtime), pas au-delà
  // de cette fixture.
  return [{ phase: "request", invocation: "pipeline", handler: testHeader as unknown as BacRouteMiddlewareHandler, priority: 50, match: { paths: ["/api/test/**"] } }];
}

export const BacRuntimeDescriptor: BacRuntimeDescriptorType = {
  manifest,
  loadRoutes,
  loadMiddlewares,
};