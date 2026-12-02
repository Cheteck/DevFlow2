/**
 * Test BAC Fail — Loader that fails on initialize
 */

export const manifest = {
  id: "test-bac-fail",
  version: "1.0.0",
  displayName: "Test BAC Fail",
  description: "BAC qui échoue à l'initialisation",
  routes: [],
  middlewares: [],
  dependencies: [],
  provides: [],
};

export async function loadRoutes() {
  return [];
}

export async function loadMiddlewares() {
  return [];
}

export async function initialize(context) {
  throw new Error("Intentional initialization failure for test-bac-fail");
}

export async function shutdown() {
  // Should not be called if initialize fails
}