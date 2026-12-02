/**
 * @mosaix/server — Integration tests: real @mosaix/plugin-engine wired by loadPlugins.
 *
 * No module is mocked here; the workspace loader's in-memory manifest store is
 * used so discovery stays deterministic (it never touches the filesystem).
 */

import { describe, expect, it } from "vitest";
import type { Kernel } from "@mosaix/core";
import { loadPlugins } from "../plugin-loader.js";

const kernel = {} as Kernel;
const BASE_PATH = "E:/virtual/mosaix-integration";

describe("loadPlugins with the real plugin engine", () => {
  it("returns coherent engine, registry and lifecycle references with no plugins", async () => {
    const result = await loadPlugins({ basePath: BASE_PATH, kernel, pluginConfigs: [] });

    expect(result.engine.registry).toBe(result.registry);
    expect(result.engine.lifecycle).toBe(result.lifecycle);
    expect(result.registry.list()).toEqual([]);
    expect(result.loadedPlugins).toEqual([]);
    expect(result.failedPlugins).toEqual([]);
  });

  it("activates a trusted workspace manifest through the real engine", async () => {
    const result = await loadPlugins({ basePath: BASE_PATH, kernel, pluginConfigs: [] });
    result.workspaceLoader.registerVirtualPluginFile(
      `${BASE_PATH}/plugins/custom/plugin.json`,
      JSON.stringify({
        id: "custom",
        name: "custom",
        version: "1.0.0",
        type: "plugin",
        targetAppId: "mosaix-server",
        entrypoint: "./index.ts",
        trustLevel: 5,
        extension: { target: "mosaix-server", point: "navigation" },
      }),
    );

    const discovered = await result.workspaceLoader.scanWorkspace();
    expect(discovered.map((manifest) => manifest.id)).toEqual(["custom"]);
    expect(result.loadedPlugins).toEqual([]); // discovery happened after loadPlugins returned
    expect(result.registry.has("custom")).toBe(true);
    expect(result.registry.get("custom")?.state).toBe("ACTIVE");
  });

  it("activates a built-in plugin (audited core, trustLevel 5) through the real engine", async () => {
    const result = await loadPlugins({
      basePath: BASE_PATH,
      kernel,
      pluginConfigs: [{ name: "config", enabled: true }],
    });

    // Built-in plugins are audited core artifacts: createPluginManifest()
    // declares trustLevel 5 (OFFICIAL_PLATFORM), so they pass the host-context
    // gate and load successfully instead of being refused.
    expect(result.loadedPlugins).toEqual(["config"]);
    expect(result.failedPlugins).toEqual([]);
    expect(result.registry.has("config")).toBe(true);
    expect(result.registry.get("config")?.state).toBe("ACTIVE");
  });

  it("resolves the camelCase factory for a hyphenated built-in plugin (auth-local)", async () => {
    const result = await loadPlugins({
      basePath: BASE_PATH,
      kernel,
      pluginConfigs: [{ name: "auth-local", enabled: true }],
    });

    // The factory key is camelCase (createAuthLocalPlugin); the loader must
    // convert the hyphenated plugin name before lookup, otherwise it falls
    // through to the external loader and fails with "No factory found".
    // (Activation may still fail on capability grants — that is a separate
    // concern; the factory-resolution bug is what this guards against.)
    expect(result.failedPlugins.map((entry) => entry.error)).not.toContain(
      "No factory found for plugin",
    );
  });

  it("records an unknown external plugin as failed without registering it", async () => {
    const result = await loadPlugins({
      basePath: BASE_PATH,
      kernel,
      pluginConfigs: [{ name: "external-plugin-that-does-not-exist" }],
    });

    expect(result.loadedPlugins).toEqual([]);
    expect(result.failedPlugins.map((entry) => entry.name)).toEqual([
      "external-plugin-that-does-not-exist",
    ]);
    expect(result.registry.list()).toEqual([]);
  });
});
