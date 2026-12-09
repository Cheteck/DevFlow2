/**
 * @shell — createShellMigrationRegistry registration callback contract.
 *
 * The Shell layer never imports applications: BAC providers are injected
 * by the composition root (src/server) through an optional callback,
 * invoked only on the PostgreSQL branch, after shell-owned providers.
 */
import { describe, expect, it, vi } from "vitest";
import { ManifestMigrationProvider, computeChecksum } from "@mosaix/migrations";
import type { MigrationRegistry as MigrationRegistryType } from "@mosaix/migrations";
import { createShellMigrationRegistry } from "./migration-registry.js";

function fakeExtraProvider() {
  return new ManifestMigrationProvider("fake", [
    {
      id: "fake.module.v1.001_init",
      name: "Init fake",
      checksum: computeChecksum("fake-init"),
      resources: ["table:fake"],
      up: () => {},
    } as never,
  ]);
}

describe("createShellMigrationRegistry", () => {
  it("sqlite: shell-only registry, callback never invoked", () => {
    const registerAdditional = vi.fn((registry: MigrationRegistryType) => {
      void registry;
    });

    const registry = createShellMigrationRegistry("sqlite", registerAdditional);

    expect(registerAdditional).not.toHaveBeenCalled();
    const ids = registry.all().map((m) => m.id);
    expect(ids).toContain("shell.core.v1.001_create_core_tables");
    expect(ids).not.toContain("fake.module.v1.001_init");
  });

  it("postgres without callback: shell-only registry (minimal core)", () => {
    const registry = createShellMigrationRegistry("postgres");

    const ids = registry.all().map((m) => m.id);
    expect(ids).toContain("shell.core.v1.003_minimal_core_tables");
    expect(ids).not.toContain("beam.messaging.v1.001_create_messaging_tables");
  });

  it("postgres with callback: invoked after shell providers, additional migrations appended", () => {
    let idsAtCallback: string[] = [];
    const registerAdditional = vi.fn((registry: MigrationRegistryType) => {
      idsAtCallback = registry.all().map((m) => m.id);
      registry.register(fakeExtraProvider(), 1);
    });

    const registry = createShellMigrationRegistry("postgres", registerAdditional);

    expect(registerAdditional).toHaveBeenCalledTimes(1);
    expect(idsAtCallback).toContain("shell.core.v1.003_minimal_core_tables");
    expect(idsAtCallback).not.toContain("fake.module.v1.001_init");

    const ids = registry.all().map((m) => m.id);
    expect(ids).toContain("fake.module.v1.001_init");
    expect(ids.indexOf("shell.core.v1.003_minimal_core_tables")).toBeLessThan(
      ids.indexOf("fake.module.v1.001_init"),
    );
  });
});
