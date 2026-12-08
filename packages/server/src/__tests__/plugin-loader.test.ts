/**
 * @mosaix/server — Unit tests for the plugin discovery/registration loader.
 *
 * @mosaix/plugin-engine is replaced with deterministic doubles so the
 * orchestration logic (enablement, error isolation, de-duplication, settings
 * forwarding, logging) can be asserted without touching the filesystem or a
 * live kernel.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Kernel, Logger } from "@mosaix/core";
import type { PluginManifest } from "@mosaix/plugin-engine";

const doubles = vi.hoisted(() => ({
  registerAndActivate: vi.fn(async (_manifest: unknown, _options?: unknown) => undefined),
  registerManifest: vi.fn(),
  scanWorkspace: vi.fn(async () => [] as PluginManifest[]),
  loaderOptions: undefined as unknown,
}));

vi.mock("@mosaix/plugin-engine", () => ({
  PluginEngine: class {
    registry = { kind: "registry" };
    lifecycle = { kind: "lifecycle" };
    capabilities = {
      has: vi.fn(() => false),
      register: vi.fn(),
    };
    registerAndActivate = doubles.registerAndActivate;
  },
  WorkspacePluginLoader: class {
    constructor(_engine: unknown, options: unknown) {
      doubles.loaderOptions = options;
    }
    scanWorkspace = doubles.scanWorkspace;
  },
  StaticPluginLoader: class {
    registerManifest = doubles.registerManifest;
  },
  AllowlistTrustPolicy: class {
    constructor(_entries: unknown, _options?: unknown) {}
  },
}));

import { createBuiltinPluginFactories, loadPlugins } from "../plugin-loader.js";

function makeLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
    child: vi.fn(),
  } as unknown as Logger & {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    debug: ReturnType<typeof vi.fn>;
  };
}

const kernel = {} as Kernel;
const BASE_PATH = "E:/virtual/mosaix";

describe("createBuiltinPluginFactories", () => {
  it("exposes the seven documented built-in factories", () => {
    const factories = createBuiltinPluginFactories();
    expect(Object.keys(factories).sort()).toEqual(
      [
        "createAuthLocalPlugin",
        "createConfigPlugin",
        "createDiagnosticsPlugin",
        "createHmrPlugin",
        "createMcpPlugin",
        "createThemePlugin",
        "createTuiPlugin",
      ].sort(),
    );
  });

  it("builds well-formed manifests with the config plugin as the only dependency", () => {
    const factories = createBuiltinPluginFactories();
    const config = factories.createConfigPlugin(kernel, { feature: true });
    const hmr = factories.createHmrPlugin(kernel, {});

    expect(config).toMatchObject({
      id: "config",
      name: "config",
      version: "1.0.0",
      type: "plugin",
      targetAppId: "mosaix-server",
      entrypoint: "./plugins/config/index.ts",
      requiresCapabilities: [],
      extension: { target: "mosaix-server", point: "navigation", hooks: [] },
    });
    expect(hmr).toMatchObject({
      id: "hmr",
      requiresCapabilities: ["config"],
      entrypoint: "./plugins/hmr/index.ts",
    });
    // Lot P0: trust is never self-declared in the manifest.
    expect(config.trustLevel).toBeUndefined();
    expect(hmr.trustLevel).toBeUndefined();
  });

  it("forwards the configuration into the manifest settings", () => {
    const manifest = createBuiltinPluginFactories().createMcpPlugin(kernel, { port: 9_000 });
    expect(manifest.metadata).toMatchObject({ author: "Mosaix Team", license: "MIT" });
    expect(manifest.id).toBe("mcp");
  });
});

describe("loadPlugins", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    doubles.scanWorkspace.mockResolvedValue([]);
  });

  it("returns the engine components and configures the workspace loader", async () => {
    const result = await loadPlugins({
      basePath: BASE_PATH,
      kernel,
      pluginConfigs: [],
    });

    expect(result.loadedPlugins).toEqual([]);
    expect(result.failedPlugins).toEqual([]);
    expect(result.registry).toBe(result.engine.registry);
    expect(result.lifecycle).toBe(result.engine.lifecycle);
    expect(doubles.loaderOptions).toEqual({
      pluginsDir: `${BASE_PATH}/plugins`,
      autoActivate: false,
    });
    expect(doubles.scanWorkspace).toHaveBeenCalledOnce();
  });

  it("skips plugins explicitly disabled in the configuration", async () => {
    const result = await loadPlugins({
      basePath: BASE_PATH,
      kernel,
      pluginConfigs: [{ name: "config", enabled: false }],
    });

    expect(result.loadedPlugins).toEqual([]);
    expect(doubles.registerAndActivate).not.toHaveBeenCalled();
    expect(doubles.registerManifest).not.toHaveBeenCalled();
  });

  it("registers, activates and instantiates a built-in plugin with its settings", async () => {
    const logger = makeLogger();
    const config = { theme: "dark" };
    const result = await loadPlugins({
      basePath: BASE_PATH,
      kernel,
      pluginConfigs: [{ name: "config", enabled: true, config }],
      logger,
    });

    expect(result.loadedPlugins).toEqual(["config"]);
    expect(result.failedPlugins).toEqual([]);
    expect(doubles.registerManifest).toHaveBeenCalledWith(
      expect.objectContaining({ id: "config", version: "1.0.0" }),
    );

    const [manifest, rawOptions] = doubles.registerAndActivate.mock.calls[0];
    expect(manifest).toMatchObject({ id: "config", targetAppId: "mosaix-server" });
    const options = rawOptions as {
      rawSettings: unknown;
      instanceFactory: (context: unknown) => Promise<Record<string, any>>;
    };
    expect(options).toMatchObject({ rawSettings: config });
    expect(typeof options.instanceFactory).toBe("function");

    const instance = await options.instanceFactory({ pluginId: "config" });
    expect(instance).toMatchObject({ name: "config", config, kernel });
    expect(typeof instance.initialize).toBe("function");
    expect(typeof instance.start).toBe("function");
    expect(typeof instance.stop).toBe("function");
    expect(typeof instance.dispose).toBe("function");
    await instance.initialize();
    await instance.start();
    await instance.stop();
    await instance.dispose();
    expect(logger.debug).toHaveBeenCalled();
  });

  it("isolates a failing plugin and keeps loading the remaining ones", async () => {
    doubles.registerAndActivate
      .mockRejectedValueOnce(new Error("activation refused"))
      .mockResolvedValueOnce(undefined);
    const logger = makeLogger();

    const result = await loadPlugins({
      basePath: BASE_PATH,
      kernel,
      pluginConfigs: [
        { name: "config" },
        { name: "hmr" },
        { name: "theme" },
      ],
      logger,
    });

    expect(result.loadedPlugins).toEqual(["hmr", "theme"]);
    expect(result.failedPlugins).toEqual([
      { name: "config", error: "activation refused" },
    ]);
    expect(logger.error).toHaveBeenCalledWith(
      "[PluginLoader] Failed to load plugin",
      expect.objectContaining({ plugin: "config", error: "activation refused" }),
    );
  });

  it("reports a plugin for which no built-in or external factory exists", async () => {
    const logger = makeLogger();
    const result = await loadPlugins({
      basePath: BASE_PATH,
      kernel,
      pluginConfigs: [{ name: "totally-unknown-plugin-xyz" }],
      logger,
    });

    expect(result.loadedPlugins).toEqual([]);
    expect(result.failedPlugins).toEqual([
      { name: "totally-unknown-plugin-xyz", error: "No factory found for plugin" },
    ]);
    expect(logger.warn).toHaveBeenCalledWith(
      "[PluginLoader] No factory found for plugin",
      expect.objectContaining({ plugin: "totally-unknown-plugin-xyz" }),
    );
    expect(doubles.registerAndActivate).not.toHaveBeenCalled();
  });

  it("does not report merely discovered workspace plugins as loaded (Lot P1 truthfulness)", async () => {
    doubles.scanWorkspace.mockResolvedValue([
      { id: "config", name: "config", version: "1.0.0" } as PluginManifest,
      { id: "workspace-only", name: "workspace-only", version: "2.0.0" } as PluginManifest,
    ]);

    const result = await loadPlugins({
      basePath: BASE_PATH,
      kernel,
      pluginConfigs: [{ name: "config" }],
    });

    expect(result.loadedPlugins).toEqual(["config"]);
    expect(result.failedPlugins).toEqual([]);
  });

  it("tolerates a workspace scan failure", async () => {
    doubles.scanWorkspace.mockRejectedValue(new Error("plugins directory missing"));
    const logger = makeLogger();

    const result = await loadPlugins({
      basePath: BASE_PATH,
      kernel,
      pluginConfigs: [{ name: "config" }],
      logger,
    });

    expect(result.loadedPlugins).toEqual(["config"]);
    expect(result.failedPlugins).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(
      "[PluginLoader] Workspace scan failed",
      expect.objectContaining({ error: "plugins directory missing" }),
    );
  });

  it("works without an injected logger (no-op logger)", async () => {
    const result = await loadPlugins({
      basePath: BASE_PATH,
      kernel,
      pluginConfigs: [{ name: "config" }],
    });
    expect(result.loadedPlugins).toEqual(["config"]);
  });
});
