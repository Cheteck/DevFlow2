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
import { registerBacMigrations } from "../server/bac-migrations.js";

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

  // Regression (boot crash 2026-12-09): the boot verifier
  // (getPendingMigrationIds via bootstrap/app.ts) built a shell-only
  // registry, so BAC migrations already recorded by `mosaix migrate`
  // were rejected as missing from the registry. The real composition
  // callback must register every BAC provider set.
  it("postgres with the real registerBacMigrations: every BAC provider set present", () => {
    const registry = createShellMigrationRegistry(
      "postgres",
      registerBacMigrations,
    );

    const ids = registry.all().map((m) => m.id);
    // Exact id from the production boot crash.
    expect(ids).toContain("beam.messaging.v1.002_move_to_schema");
    // Representative ids of the other BAC provider sets.
    expect(ids).toContain("beam.messaging.v1.001_create_messaging_tables");
    expect(ids).toContain("citadelle.auth.v1.001_create_auth_tables");
    expect(ids).toContain("commerce.shop.v1.001_create_commerce_tables");
    expect(ids).toContain("portfolio.catalog.v1.001_create_portfolio_tables");
    expect(ids).toContain("booking.scheduling.v1.001_create_booking_tables");
    // Trust (ADR-0053, lot 3 phase 2): shared capability provider registered
    // alongside the BACs at the same rank.
    expect(ids).toContain("trust.statements.v1.001_create_trust_tables");
    // Media (Media-2 lot 3B, ADR-0055): shared capability provider registered
    // alongside the BACs at the same rank.
    expect(ids).toContain("media.assets.v1.001_create_media_tables");
  });
});
