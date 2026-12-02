/**
 * test-bac-api — BacRuntimeDescriptor loader
 */

import type { BacRuntimeDescriptor } from "@mosaix/contracts/bac";

export const manifest = {
  id: "test-bac-api",
  version: "1.0.0",
  displayName: "Test BAC API",
  description: "BAC de test avec routes API",
  routes: [
    { method: "GET", path: "/api/test/hello", handler: "routes/hello.get", metadata: { summary: "Test hello endpoint" } },
    { method: "POST", path: "/api/test/echo", handler: "routes/echo.post", metadata: { summary: "Echo request body" } },
  ],
  middlewares: [],
  dependencies: [],
  provides: ["test-api"],
};

async function loadRoutes() {
  const [{ helloGet }, { echoPost }] = await Promise.all([
    import("./routes/hello.get.js"),
    import("./routes/echo.post.js"),
  ]);
  return [
    { method: "GET", path: "/api/test/hello", handler: helloGet },
    { method: "POST", path: "/api/test/echo", handler: echoPost },
  ];
}

async function loadMiddlewares() {
  return [];
}

async function initialize(context) {
  // Register capability in container
  context.container.set("test-api", { available: true });
}

export const BacRuntimeDescriptor: BacRuntimeDescriptor = {
  manifest,
  loadRoutes,
  loadMiddlewares,
  initialize,
  async shutdown() {},
};