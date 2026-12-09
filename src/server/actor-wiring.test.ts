/**
 * @server — Câblage Lot 1 : dispatcher par namespace, fail-closed.
 * Base factice vide → aucune résolution ne fabrique de contexte.
 */
import { describe, expect, it } from "vitest";
import { createActorResolverPort, createActorResolversByNamespace } from "./actor-wiring.js";

function fakeDb() {
  return {
    capabilities: { dialect: "postgres", transactions: true, lock: {} },
    query: async () => [],
    execute: async () => 0,
    transaction: async (fn: (tx: never) => Promise<never>) => fn({} as never),
    acquireMigrationLock: async () => ({ release: async () => {} }),
  };
}

describe("createActorResolverPort", () => {
  it("enregistre les resolvers citadelle et spaces", () => {
    const resolvers = createActorResolversByNamespace(fakeDb() as never);
    expect([...resolvers.keys()].sort()).toEqual(["citadelle", "spaces"]);
  });

  it("namespace inconnu → undefined sans appel base", async () => {
    const port = createActorResolverPort(fakeDb() as never, "tenant-a");
    await expect(
      port.resolve({ namespace: "inconnu", type: "x", id: "1" }, "user-1"),
    ).resolves.toBeUndefined();
  });

  it("Lot 6 : le namespace factice de test n'est jamais enregistré en production", async () => {
    const port = createActorResolverPort(fakeDb() as never, "default");
    await expect(
      port.resolve({ namespace: "acme-test", type: "entity", id: "acme-1" }, "user-1"),
    ).resolves.toBeUndefined();
  });

  it("acteur absent en base → undefined (fail-closed, pas d'exception)", async () => {
    const port = createActorResolverPort(fakeDb() as never, "tenant-a");
    await expect(
      port.resolve({ namespace: "citadelle", type: "user", id: "user-1" }, "user-1"),
    ).resolves.toBeUndefined();
    await expect(
      port.resolve({ namespace: "spaces", type: "space", id: "space-1" }, "user-1"),
    ).resolves.toBeUndefined();
  });
});
