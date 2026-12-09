/**
 * test-bac-fail — BacRuntimeDescriptor loader that fails on initialize
 */

import type {
  BacInitContext,
  BacManifest,
  BacRuntimeDescriptor as BacRuntimeDescriptorType,
} from "@mosaix/contracts/bac";

export const manifest: BacManifest = {
  id: "test-bac-fail",
  version: "1.0.0",
  displayName: "Test BAC Fail",
  description: "BAC qui échoue à l'initialisation",
  routes: [],
  middlewares: [],
  dependencies: [],
  provides: [],
};

async function loadRoutes() {
  return [];
}

async function loadMiddlewares() {
  return [];
}

async function initialize(_context: BacInitContext) {
  throw new Error("Intentional initialization failure for test-bac-fail");
}

async function shutdown() {
  // Should not be called if initialize fails
}

export const BacRuntimeDescriptor: BacRuntimeDescriptorType = {
  manifest,
  loadRoutes,
  loadMiddlewares,
  initialize,
  shutdown,
};