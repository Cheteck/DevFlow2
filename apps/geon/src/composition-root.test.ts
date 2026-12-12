/**
 * G5 — contrat de composition racine : descripteur câblé ORM et montage
 * des routes câblé ORM. Base factice stateless (même patron que
 * geon-service-provider.test.ts) : lectures → aucune ligne.
 */
import { describe, expect, it } from "vitest";
import { Router } from "@mosaix/sdk";
import type { DatabaseConnection, DatabasePort } from "@mosaix/ports-database";
import {
  createGeonWiredDescriptor,
  createWiredDescriptor,
  mountGeonWiredRoutes,
} from "./composition-root.js";

function fakeDatabasePort(): DatabasePort {
  const connection: DatabaseConnection = {
    execute: async () => 1,
    query: async (): Promise<never[]> => [],
  };
  return {
    capabilities: {
      dialect: "postgres",
      transactions: true,
      lock: { distributed: false, processSafe: true, runtimeSafe: true },
    },
    execute: connection.execute,
    query: connection.query,
    transaction: async (fn) => fn(connection),
    acquireMigrationLock: async () => ({ release: async () => {} }),
  };
}

describe("geon composition-root (G5)", () => {
  it("createWiredDescriptor retourne un descripteur d'id @ijideals/geon", async () => {
    const descriptor = createWiredDescriptor(fakeDatabasePort());
    expect(descriptor.id).toBe("@ijideals/geon");
    expect(descriptor.routePrefix).toBe("/geon");
    expect(descriptor.isEnabled).toBe(true);
    await expect(descriptor.isAvailable()).resolves.toBe(true);
  });

  it("createGeonWiredDescriptor (alias) retourne le meme id", () => {
    expect(createGeonWiredDescriptor(fakeDatabasePort()).id).toBe("@ijideals/geon");
  });

  it("mountGeonWiredRoutes monte les routes HTTP cablees ORM, dont by-entity (G2)", () => {
    const router = new Router();
    mountGeonWiredRoutes(router, fakeDatabasePort());
    const paths = router.getRoutes().map((r) => `${r.method} ${r.path}`);
    expect(paths).toContain("GET /places/by-entity/:entityType/:entityId");
    expect(paths).toContain("GET /areas/by-entity/:entityType/:entityId");
    expect(paths).toContain("GET /health");
  });
});
