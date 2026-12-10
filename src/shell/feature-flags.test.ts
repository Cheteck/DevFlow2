/**
 * Contract tests for the platform feature-flags manager fail-fast behavior:
 * no silent in-memory fallback — a DatabasePort is required at boot.
 */
import { describe, expect, it } from "vitest";
import type { DatabasePort } from "@mosaix/ports-database";
import {
  PersistentFeatureFlagsManager,
  getPlatformFeatureFlags,
  platformFeatureFlags,
} from "./feature-flags.js";

function createFakeDatabasePort(): DatabasePort {
  return {
    capabilities: {
      dialect: "postgres",
      transactions: true,
      lock: { distributed: false, processSafe: true, runtimeSafe: true },
    },
    execute: async () => 0,
    query: async <T = Record<string, unknown>>() => [] as T[],
    transaction: async <T>(fn: (tx: DatabasePort) => Promise<T>): Promise<T> =>
      fn(createFakeDatabasePort()),
    acquireMigrationLock: async () => ({ release: async () => {} }),
  };
}

describe("PersistentFeatureFlagsManager fail-fast", () => {
  it("throws when constructed without a DatabasePort", () => {
    expect(() => new PersistentFeatureFlagsManager()).toThrow(
      /requires a DatabasePort/,
    );
  });

  it("getPlatformFeatureFlags() before boot initialization throws", () => {
    expect(() => getPlatformFeatureFlags()).toThrow(/not initialized/);
  });

  it("proxy sync read degrades to the caller default only while uninitialized", () => {
    // Standalone SSR renders legitimately reach the proxy before boot; the
    // sync read must answer the caller's default instead of crashing.
    expect(platformFeatureFlags.isEnabledSync("apps.commerce.enabled", true)).toBe(true);
    expect(platformFeatureFlags.isEnabledSync("apps.commerce.enabled", false)).toBe(false);
    // Async reads and mutations stay fail-fast before boot.
    expect(() => platformFeatureFlags.isEnabled).toThrow(/not initialized/);
    expect(() => platformFeatureFlags.setFlag).toThrow(/not initialized/);
  });

  it("initializes with a DatabasePort and returns the same instance afterwards", () => {
    const first = getPlatformFeatureFlags(createFakeDatabasePort());
    expect(first).toBeInstanceOf(PersistentFeatureFlagsManager);
    expect(getPlatformFeatureFlags()).toBe(first);
  });

  it("isEnabledSync falls back to the default on the Postgres path", () => {
    const manager = new PersistentFeatureFlagsManager(createFakeDatabasePort());
    expect(manager.isEnabledSync("platform.mcp.gateway_enabled", false)).toBe(false);
    expect(manager.isEnabledSync("platform.mcp.gateway_enabled", true)).toBe(true);
  });

  it("proxy sync read delegates to the initialized instance", () => {
    expect(platformFeatureFlags.isEnabledSync("platform.mcp.gateway_enabled", true)).toBe(true);
    expect(platformFeatureFlags.isEnabledSync("platform.mcp.gateway_enabled", false)).toBe(false);
  });
});
