/**
 * @shell/theme — configureThemeBridgeDatabase contract (lint D2).
 *
 * No ambient container lookup: persistence is configured explicitly at
 * boot. Without configuration the historical InMemory fallback (with
 * guard signal) applies; with a migrated database the Postgres store
 * persists assignments for real and survives runtime resets (same
 * underlying database, never a fresh adapter).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { SQLiteDatabaseAdapter } from "@mosaix/adapter-database-sqlite";
import type { DatabasePort } from "@mosaix/ports-database";
import { runShellMigrations } from "../migrations.js";
import {
  clearThemeCatalogueCache,
  configureThemeBridgeDatabase,
  initThemeBridge,
} from "./theme-bridge.js";
import { DbThemeAssignmentsStore } from "./db-theme-assignments-store.js";

const TARGET = { type: "shell", id: "shell" } as const;

async function migratedDb(): Promise<DatabasePort> {
  const db = new SQLiteDatabaseAdapter(":memory:");
  await runShellMigrations(db);
  return db;
}

beforeEach(async () => {
  clearThemeCatalogueCache();
  await configureThemeBridgeDatabase(undefined);
});

afterEach(async () => {
  clearThemeCatalogueCache();
  await configureThemeBridgeDatabase(undefined);
  vi.restoreAllMocks();
});

describe("configureThemeBridgeDatabase", () => {
  it("without configuration: in-memory fallback, assignments do not survive a reset", async () => {
    const runtime = initThemeBridge();
    await runtime.assignTheme(TARGET, "mosaix-default", { mode: "dark" });
    expect(runtime.getAssignment(TARGET)?.themeId).toBe("mosaix-default");

    clearThemeCatalogueCache();
    const recreated = initThemeBridge();
    expect(recreated.getAssignment(TARGET)).toBeUndefined();
  });

  it("with a migrated database: assignments persist and survive a runtime reset (same DB)", async () => {
    const db = await migratedDb();
    await configureThemeBridgeDatabase(db);

    const runtime = initThemeBridge();
    // store.assign() is fire-and-forget inside the runtime: poll the row.
    await runtime.assignTheme(TARGET, "mosaix-default", { mode: "dark" });
    await vi.waitFor(async () => {
      const rows = await db.query<{ theme_id: string; mode: string }>(
        "SELECT theme_id, mode FROM theme_assignments WHERE target_type = ? AND target_id = ?",
        [TARGET.type, TARGET.id],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]?.theme_id).toBe("mosaix-default");
      expect(rows[0]?.mode).toBe("dark");
    });

    // Reset recreates the runtime over the SAME hydrated store + SAME db:
    // the previously persisted assignment must be visible again.
    clearThemeCatalogueCache();
    const recreated = initThemeBridge();
    expect(recreated.getAssignment(TARGET)?.themeId).toBe("mosaix-default");
    expect(recreated.getAssignment(TARGET)?.mode).toBe("dark");
  });

  it("adapter: hydrates pre-existing rows, unassign deletes for real, failure rolls back", async () => {
    const db = await migratedDb();
    // Pre-existing persisted assignment (inserted before the adapter exists).
    await db.execute(
      "INSERT INTO theme_assignments (id, target_type, target_id, theme_id, mode, source, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ["shell:shell", "shell", "shell", "mosaix-default", "light", "admin", "2026-01-01T00:00:00.000Z"],
    );

    const store = new DbThemeAssignmentsStore(db);
    await store.init();
    expect(store.get(TARGET)?.themeId).toBe("mosaix-default");
    expect(store.get(TARGET)?.mode).toBe("light");

    // Real assignment through the adapter (upsert over the seeded row).
    await store.assign({
      target: TARGET,
      themeId: "mosaix-default",
      mode: "dark",
      source: "admin",
    });
    const rows = await db.query<{ mode: string }>(
      "SELECT mode FROM theme_assignments WHERE target_type = ? AND target_id = ?",
      [TARGET.type, TARGET.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.mode).toBe("dark");

    // Rollback: DB failure restores the previous cache entry.
    const executeSpy = vi
      .spyOn(db, "execute")
      .mockRejectedValueOnce(new Error("db down"));
    await expect(
      store.assign({
        target: TARGET,
        themeId: "mosaix-default",
        mode: "system",
        source: "admin",
      }),
    ).rejects.toThrow("db down");
    executeSpy.mockRestore();
    expect(store.get(TARGET)?.mode).toBe("dark");

    // Unassign deletes the row; a FRESH adapter over the same DB (true
    // rehydration, not cache) must not resurrect it.
    await store.unassign(TARGET);
    expect(store.get(TARGET)).toBeUndefined();
    const fresh = new DbThemeAssignmentsStore(db);
    await fresh.init();
    expect(fresh.get(TARGET)).toBeUndefined();
    const remaining = await db.query(
      "SELECT id FROM theme_assignments WHERE target_type = ? AND target_id = ?",
      [TARGET.type, TARGET.id],
    );
    expect(remaining).toHaveLength(0);
  });

  it("late configuration after runtime initialization fails fast", async () => {
    const db = await migratedDb();
    initThemeBridge();

    await expect(configureThemeBridgeDatabase(db)).rejects.toThrow(
      /before the theme runtime is initialized/,
    );
  });
});
