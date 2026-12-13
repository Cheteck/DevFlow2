/**
 * @mosaix/server — Plugin Loader
 *
 * Discovers, loads, and registers plugins at server startup based on
 * configuration in config/app.config.ts using the existing @mosaix/plugin-engine.
 */

import { PluginEngine, PluginRegistry, PluginLifecycleManager, WorkspacePluginLoader, StaticPluginLoader, AllowlistTrustPolicy } from "@mosaix/plugin-engine";
import type { PluginManifest, PluginCapabilityGrant, PluginTrustPolicy, SandboxLogger } from "@mosaix/plugin-engine";
import type { Kernel } from "@mosaix/core";
import type { Logger } from "@mosaix/core";
import type { PluginConfigEntry } from "./config-loader.js";

/** Built-in server plugins (Lot P0): first-party, approved by the host composition root. */
export const BUILTIN_PLUGIN_IDS = [
  "config",
  "hmr",
  "mcp",
  "tui",
  "diagnostics",
  "auth-local",
  "theme",
] as const;

export function createBuiltinTrustPolicy(): PluginTrustPolicy {
  return new AllowlistTrustPolicy(
    Object.fromEntries(BUILTIN_PLUGIN_IDS.map((id) => [id, "first-party" as const])),
  );
}

export interface PluginLoaderOptions {
  /** Base path for resolving plugin entry points */
  basePath: string;
  /** Kernel instance */
  kernel: Kernel;
  /** Plugin configurations from config/app.config.ts */
  pluginConfigs: readonly PluginConfigEntry[];
  /** Logger for plugin loading events */
  logger?: Logger;
  /**
   * Lot P1: the single PluginEngine of the runtime, injected by the
   * composition root. When absent, one is created governed by the
   * built-in first-party allowlist (Lot P0).
   */
  engine?: PluginEngine;
}

/** Result of plugin loading */
export interface PluginLoadResult {
  /** Plugin engine with registry, lifecycle, hooks, events, capabilities */
  engine: PluginEngine;
  /** Plugin registry with all registered plugins */
  registry: PluginRegistry;
  /** Lifecycle manager for controlling plugin lifecycle */
  lifecycle: PluginLifecycleManager;
  /** Workspace plugin loader for dynamic plugin discovery */
  workspaceLoader: WorkspacePluginLoader;
  /** Names of successfully loaded plugins */
  loadedPlugins: string[];
  /** Names of failed plugins with error details */
  failedPlugins: Array<{ name: string; error: string }>;
}

/**
 * Built-in plugin factory functions.
 * These are the core plugins shipped with @mosaix/server.
 */
export interface BuiltinPluginFactories {
  /** Configuration plugin - loads and validates all configuration */
  createConfigPlugin: (kernel: Kernel, config: Record<string, unknown>) => PluginManifest;
  /** HMR plugin - hot module replacement */
  createHmrPlugin: (kernel: Kernel, config: Record<string, unknown>) => PluginManifest;
  /** MCP plugin - Model Context Protocol server */
  createMcpPlugin: (kernel: Kernel, config: Record<string, unknown>) => PluginManifest;
  /** TUI plugin - Terminal UI for development */
  createTuiPlugin: (kernel: Kernel, config: Record<string, unknown>) => PluginManifest;
  /** Diagnostics plugin - Pre-flight checks, conformance */
  createDiagnosticsPlugin: (kernel: Kernel, config: Record<string, unknown>) => PluginManifest;
  /** Auth-local plugin - Email/password authentication */
  createAuthLocalPlugin: (kernel: Kernel, config: Record<string, unknown>) => PluginManifest;
  /** Theme plugin - Theme system */
  createThemePlugin: (kernel: Kernel, config: Record<string, unknown>) => PluginManifest;
}

/**
 * Default built-in plugin factories.
 * Real implementations will be provided by their respective packages.
 */
export function createBuiltinPluginFactories(): BuiltinPluginFactories {
  return {
    createConfigPlugin: (kernel, config) => createPluginManifest("config", "1.0.0", config),
    createHmrPlugin: (kernel, config) => createPluginManifest("hmr", "1.0.0", config, ["config"]),
    createMcpPlugin: (kernel, config) => createPluginManifest("mcp", "1.0.0", config, ["config"]),
    createTuiPlugin: (kernel, config) => createPluginManifest("tui", "1.0.0", config, ["config"]),
    createDiagnosticsPlugin: (kernel, config) => createPluginManifest("diagnostics", "1.0.0", config, ["config"]),
    createAuthLocalPlugin: (kernel, config) => createPluginManifest("auth-local", "1.0.0", config, ["config"]),
    createThemePlugin: (kernel, config) => createPluginManifest("theme", "1.0.0", config, ["config"]),
  };
}

function createPluginManifest(
  name: string,
  version: string,
  config: Record<string, unknown>,
  dependencies: string[] = []
): PluginManifest {
  return {
    id: name,
    name,
    version,
    type: "plugin",
    targetAppId: "mosaix-server",
    // Lot P0: no manifest trustLevel — built-ins are approved by the
    // host trust policy (createBuiltinTrustPolicy), never self-declared.
    extension: {
      target: "mosaix-server",
      point: "navigation",
      hooks: [],
    },
    requiresCapabilities: dependencies,
    entrypoint: `./plugins/${name}/index.ts`,
    metadata: {
      name,
      description: `Built-in ${name} plugin`,
      author: "Mosaix Team",
      license: "MIT",
    },
  };
}

/**
 * Load and register all plugins based on configuration.
 * Returns a PluginLoadResult with the engine, registry, and lifecycle manager.
 */
export async function loadPlugins(
  options: PluginLoaderOptions,
): Promise<PluginLoadResult> {
  const { basePath, kernel, pluginConfigs, logger } = options;
  const log = logger ?? createNoopLogger();

  log.info("[PluginLoader] Starting plugin discovery", { basePath });

  // Q2-B: plugin-context logs route to the host logger (adapted below);
  // absent injection the sandbox default is a documented no-op.
  const pluginLogger = options.logger ? toSandboxLogger(options.logger) : undefined;

  // Lot P1: ONE engine per runtime — injected by the composition root
  // when provided, otherwise created here under the built-in allowlist.
  const engine = options.engine ?? new PluginEngine({
    trustPolicy: createBuiltinTrustPolicy(),
    ...(pluginLogger ? { logger: pluginLogger } : {}),
  });

  // Workspace scan is discovery-only on the server path (Lot P1/P2):
  // activation happens exclusively through pluginConfigs above, under
  // the host trust policy. autoActivate would bypass that governance.
  const workspaceLoader = new WorkspacePluginLoader(engine, {
    pluginsDir: `${basePath}/plugins`,
    autoActivate: false,
    ...(pluginLogger ? { logger: pluginLogger } : {}),
  });

  // Create a static loader for built-in plugins
  const staticLoader = new StaticPluginLoader();

  // Track loaded and failed plugins
  const loadedPlugins: string[] = [];
  const failedPlugins: Array<{ name: string; error: string }> = [];

  // Get built-in plugin factories
  const factories = createBuiltinPluginFactories();

  // Create instance factory with logger
  const createInstanceFactory = (pluginName: string, kernel: Kernel, config: Record<string, unknown>) => {
    return async (context: unknown) => {
      log.debug("[PluginLoader] Creating plugin instance", { plugin: pluginName });
      
      // Return a minimal plugin instance that can be extended
      return {
        name: pluginName,
        config,
        kernel,
        context,
        
        // Lifecycle methods that can be called by the engine
        async initialize() {
          log.debug("[PluginLoader] Plugin initializing", { plugin: pluginName });
        },
        
        async start() {
          log.debug("[PluginLoader] Plugin starting", { plugin: pluginName });
        },
        
        async stop() {
          log.debug("[PluginLoader] Plugin stopping", { plugin: pluginName });
        },
        
        async dispose() {
          log.debug("[PluginLoader] Plugin disposing", { plugin: pluginName });
        },
      };
    };
  };

  // Register built-in plugins that are enabled in config
  for (const pluginConfig of pluginConfigs) {
    if (pluginConfig.enabled === false) {
      log.info("[PluginLoader] Plugin disabled in config, skipping", {
        plugin: pluginConfig.name,
      });
      continue;
    }

    try {
      const resolved = await createPluginManifestFromConfig(
        pluginConfig,
        factories,
        kernel,
        log,
      );
      const manifest = resolved?.manifest;
      const isBuiltin = resolved?.builtin ?? false;

      if (manifest) {
        // Register manifest with static loader
        staticLoader.registerManifest(manifest);

        // The "config" plugin is the root capability provider: once active,
        // publish a "config" capability so dependents (hmr, mcp, tui,
        // diagnostics, auth-local, theme) can resolve their dependency.
        if (manifest.id === "config" && !engine.capabilities.has("config")) {
          engine.capabilities.register({
            id: "config",
            name: "config",
            tier: "application",
            version: manifest.version,
            instance: pluginConfig.config ?? {},
            description: "Configuration capability provided by the config plugin",
          });
          log.info("[PluginLoader] Registered config capability", {
            plugin: "config",
            version: manifest.version,
          });
        }

        // Built-in plugins are audited core artifacts: grant them the
        // application tier so they can resolve the "config" capability.
        const grants: PluginCapabilityGrant[] = [
          { tier: "application", capabilityId: "config" },
        ];

        // Register and activate with the engine.
        // Built-ins: host-supplied stub factory (in-repo code).
        // External: NO factory — the engine really loads manifest.entrypoint
        // from disk and the host trust policy decides (fail-closed, Lot P0/P2).
        await engine.registerAndActivate(manifest, isBuiltin
          ? {
              rawSettings: pluginConfig.config ?? {},
              grants,
              instanceFactory: createInstanceFactory(pluginConfig.name, kernel, pluginConfig.config ?? {}),
              // Per-call override: also covers an externally injected engine.
              ...(pluginLogger ? { logger: pluginLogger } : {}),
            }
          : {
              rawSettings: pluginConfig.config ?? {},
              grants,
              basePath: `${pluginConfig.basePath ?? basePath}/plugins/${pluginConfig.name}`,
              ...(pluginLogger ? { logger: pluginLogger } : {}),
            });

        loadedPlugins.push(pluginConfig.name);
        log.info("[PluginLoader] Registered and activated plugin", {
          plugin: pluginConfig.name,
          version: manifest.version,
          dependencies: manifest.requiresCapabilities,
        });
      } else {
        log.warn("[PluginLoader] No factory found for plugin", {
          plugin: pluginConfig.name,
        });
        failedPlugins.push({
          name: pluginConfig.name,
          error: "No factory found for plugin",
        });
      }
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      log.error("[PluginLoader] Failed to load plugin", {
        plugin: pluginConfig.name,
        error: errorMessage,
      });
      failedPlugins.push({ name: pluginConfig.name, error: errorMessage });
    }
  }

  // Scan workspace for additional plugins
  try {
    const workspacePlugins = await workspaceLoader.scanWorkspace();
    for (const manifest of workspacePlugins) {
      // Discovery ≠ loaded (Lot P1 truthfulness): only ACTIVE plugins count.
      const observed = engine.registry.get?.(manifest.id)?.state;
      if (!loadedPlugins.includes(manifest.id) && observed === "ACTIVE") {
        loadedPlugins.push(manifest.id);
      }
      log.info("[PluginLoader] Discovered workspace plugin", {
        plugin: manifest.id,
        observedState: observed ?? "DISCOVERED",
      });
    }
  } catch (error) {
    log.warn("[PluginLoader] Workspace scan failed", {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  log.info("[PluginLoader] Plugin discovery complete", {
    loaded: loadedPlugins.length,
    failed: failedPlugins.length,
    plugins: loadedPlugins,
  });

  return {
    engine,
    registry: engine.registry,
    lifecycle: engine.lifecycle,
    workspaceLoader,
    loadedPlugins,
    failedPlugins,
  };
}

/**
 * Create a plugin manifest from configuration.
 * First tries built-in factories, then attempts dynamic import for external plugins.
 */
async function createPluginManifestFromConfig(
  config: PluginConfigEntry,
  factories: BuiltinPluginFactories,
  kernel: Kernel,
  log: Logger,
): Promise<{ manifest: PluginManifest; builtin: boolean } | null> {
  const name = config.name;

  // Check built-in factories first.
  // Plugin names may be hyphenated (e.g. "auth-local"); factory keys are
  // camelCase ("createAuthLocalPlugin"), so convert kebab-case to PascalCase
  // before building the key — otherwise hyphenated plugins never match and
  // fall through to the (failing) external loader.
  const pascal = name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  const factoryKey = `create${pascal}Plugin`;
  if (factoryKey in factories) {
    const factory = factories[factoryKey as keyof BuiltinPluginFactories];
    if (factory) {
      log.debug("[PluginLoader] Using built-in factory", { plugin: name });
      return { manifest: factory(kernel, config.config ?? {}), builtin: true };
    }
  }

  // Try to load external plugin manifest from plugins/ directory
  try {
    const manifestPath = `${config.basePath ?? ""}/plugins/${name}/plugin.json`;
    log.debug("[PluginLoader] Attempting to load external plugin manifest", {
      plugin: name,
      path: manifestPath,
    });

    // Dynamic import - plugin must export a manifest
    const module = await import(manifestPath);
    if (module.default && module.default.id) {
      return { manifest: module.default as PluginManifest, builtin: false };
    }

    log.warn("[PluginLoader] External plugin missing manifest export", {
      plugin: name,
    });
    return null;
  } catch (error) {
    // External plugin not found or failed to load - not an error for built-ins
    if (!(error instanceof Error && error.message.includes("Cannot find module"))) {
      log.debug("[PluginLoader] External plugin load error", {
        plugin: name,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return null;
  }
}

/**
 * Adapt the loader's core `Logger` (`error(message, fields?)`) to the
 * `SandboxLogger` seam the plugin sandbox consumes
 * (`error(message, error?, meta?)`, Q2-B — structurally the used subset
 * of `LoggingPort`). Host-side adapter: plugin-engine never imports a
 * concrete logger implementation.
 */
function toSandboxLogger(log: Logger): SandboxLogger {
  return {
    info: (message, meta) => log.info(message, meta),
    warn: (message, meta) => log.warn(message, meta),
    error: (message, error, meta) =>
      log.error(message, {
        ...meta,
        ...(error !== undefined
          ? { error: error instanceof Error ? error.message : String(error) }
          : {}),
      }),
  };
}

function createNoopLogger(): Logger {
  const noop = () => {};
  return {
    info: noop,
    warn: noop,
    error: noop,
    debug: noop,
    child: () => createNoopLogger(),
  };
}