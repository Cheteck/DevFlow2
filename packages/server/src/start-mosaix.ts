/**
 * @mosaix/server — Point d'entrée unique pour démarrer MosaiX
 *
 * Orchestre : config → kernel → api-runtime → bac-runtime → shell → pipeline
 */

import { createServerKernel, type ServerKernel, createFailFastMiddleware, createTimeoutMiddleware } from "@mosaix/http";
import { MiddlewarePipeline, adaptLoadedMiddleware, apiRouteRegistry } from "@mosaix/api-runtime";
import { type BacRuntimeInitContext, type BacLoadResult } from "@mosaix/bac-runtime";
import type { ShellModule, ExperienceResolverLike } from "@mosaix/contracts";
import { loadAllConfig, type BacConfig, type ShellConfiguration } from "./config-loader.js";
import {
  discoverAndLoadBacs,
  activateBacs,
  initializeBacs,
  shutdownBacs,
  type BacMiddlewareRegistry,
} from "./bac-discovery.js";
import { loadShellModule } from "./shell-loader.js";
import { loadPlugins } from "./plugin-loader.js";
import { setSharedPluginEngine, type PluginEngine } from "@mosaix/plugin-engine";
import { createPluginKernelAdapter } from "./plugin-kernel-adapter.js";
import { handleKernelRequest } from "./kernel-request.js";
import { KernelContext, InMemoryMetrics, InMemoryTracer, CapabilitiesModule, ConsoleLogger, EventsModule, PermissionsModule, type LogLevel } from "@mosaix/core";
import { InMemoryGuard } from "@mosaix/support";
import { Container } from "@mosaix/container";
import type { LoggingPort } from "@mosaix/ports-logging";
import type {
  BacContainer,
  BacIntegrationPoint,
  LoadedMiddlewareRegistration,
  MiddlewareHandler,
} from "@mosaix/contracts/bac";

/** Valeurs de repli quand le projet ne déclare ni port ni hôte HTTP. */
export const DEFAULT_HTTP_PORT = 3000;
export const DEFAULT_HTTP_HOST = "0.0.0.0";

/** Adapts @mosaix/container Container to BacContainer interface */
function adaptContainerToBacContainer(container: Container): BacContainer & { set: (token: string | symbol, value: unknown) => void } {
  return {
    get: <T>(token: string | symbol) => {
      try {
        return container.resolve<T>(token);
      } catch {
        return undefined;
      }
    },
    has: (token: string | symbol) => container.has(token),
    set: (token: string | symbol, value: unknown) => container.instance(token, value),
  };
}

/** Creates a minimal KernelContext for plugin adapter (internal export for characterization tests, Lot 2A). */
export function createMinimalKernelContext(logger: LoggingPort): KernelContext {
  const context = new KernelContext({ logLevel: "info", platformId: "mosaix-server" });

  context.setService("logger", {
    info: (m: string, meta?: Record<string, unknown>) => logger.info(m, meta),
    warn: (m: string, meta?: Record<string, unknown>) => logger.warn(m, meta),
    error: (m: string, meta: Record<string, unknown>) => logger.error(m, undefined, meta),
    debug: (m: string, meta?: Record<string, unknown>) => logger.debug(m, meta),
    child: (fields: Record<string, unknown>) => logger.child?.(fields) ?? logger,
  });
  // Lot 2A D1: same production invariant as ObservabilityModule — in-memory
  // telemetry is an explicit choice (ALLOW_IN_MEMORY_IN_PRODUCTION=true),
  // never a silent default. Throws ProductionInvariantViolation in prod.
  InMemoryGuard.reportFallback("Metrics");
  // eslint-disable-next-line no-restricted-syntax -- télémétrie volatile by-design, pas un stockage métier.
  context.setService("metrics", new InMemoryMetrics());
  InMemoryGuard.reportFallback("Tracer");
  // eslint-disable-next-line no-restricted-syntax -- télémétrie volatile by-design, pas un stockage métier.
  context.setService("tracer", new InMemoryTracer());
  // Lot 2A D2: reuse the core modules so this context enforces the same
  // permission checks and envelope/payload validation as RuntimeKernel
  // (defaultModules order: permissions, capabilities, events).
  new PermissionsModule().register(context);
  new CapabilitiesModule().register(context);
  new EventsModule().register(context);

  return context;
}

/** Résout le niveau de log depuis l'environnement (défaut: info). */
function resolveConsoleLevel(): LogLevel {
  const raw = (process.env.MOSAIX_LOG_LEVEL ?? "info").toLowerCase();
  return raw === "debug" || raw === "warn" || raw === "error" ? raw : "info";
}

/**
 * Adapts @mosaix/core's ConsoleLogger to the LoggingPort interface.
 *
 * Dogfooding: level filtering + single-line NDJSON output come from the
 * shared `ConsoleLogger` (no custom level table / serializer here). The only
 * local piece is the `error(message, error?, meta?)` → `error(message, fields)`
 * signature adapter that LoggingPort requires.
 */
function createConsoleLogger(): LoggingPort {
  const core = new ConsoleLogger(resolveConsoleLevel());
  const withError = (
    error: Error | unknown,
    meta?: Record<string, unknown>,
  ): Record<string, unknown> => ({
    ...meta,
    ...(error !== undefined
      ? { error: error instanceof Error ? error.message : String(error) }
      : {}),
  });
  const adapt = (log: ReturnType<ConsoleLogger["child"]>): LoggingPort => ({
    debug: (message, meta) => log.debug(message, meta),
    info: (message, meta) => log.info(message, meta),
    warn: (message, meta) => log.warn(message, meta),
    error: (message, error, meta) => log.error(message, withError(error, meta)),
    child: () => createConsoleLogger(),
  });
  return adapt(core);
}

export interface StartMosaixOptions {
  readonly configPath?: string;           // base path (default: process.cwd())
  readonly shellModule?: ShellModule;     // override pour tests
  /**
   * M-006 Lot 2 (configuration unique) : ShellConfiguration déjà chargée et
   * normalisée par l'hôte (même instance que celle des composants Shell),
   * transmise à loadAllConfig — shell.config.json n'est alors pas relu.
   * Absent = relecture brute historique du fichier (hôtes tiers inchangés).
   */
  readonly shellConfig?: ShellConfiguration;
  /**
   * Lot dédup bacs.json (configuration unique) : BacConfig déjà résolu par
   * l'hôte depuis sa lecture unique de config/bacs.json, transmis à
   * loadAllConfig — bacs.json n'est alors pas relu.
   * Absent = relecture brute historique du fichier (hôtes tiers inchangés).
   */
  readonly bacsConfig?: BacConfig;
  readonly logger?: LoggingPort;
  /**
   * Conteneur parent pour l'initialisation des BACs. Permet aux BACs de
   * résoudre les services déjà enregistrés par l'application (ex.
   * `databasePort`) sans partager le conteneur racine.
   */
  readonly container?: Container;
  /** Résolveur injecté par l'hôte ; le moteur n'est jamais importé ici (DIP). */
  readonly experienceResolver?: ExperienceResolverLike;
  /**
   * Lot P1: the single PluginEngine of the runtime. Injected by the
   * composition root; published as the shared instance for Shell/BACs
   * that cannot yet receive it via DI. Absent = created by the loader
   * under the built-in first-party allowlist.
   */
  readonly pluginEngine?: PluginEngine;
  /**
   * M-006 T2-2 lot B : invoqué juste après `discoverAndLoadBacs` avec les
   * résultats chargés (chacun porte `runtime` = l'unique instance
   * `BacRuntime` créée par la discovery). Permet à l'hôte de capturer
   * cette instance (toggle physique) sans jamais en créer une seconde.
   * Absent = aucun effet (hôtes tiers inchangés).
   */
  readonly onBacsLoaded?: (results: readonly BacLoadResult[]) => void;
  /**
   * M-006 T2-2 lot B : invoqué après `initializeBacs` + `shell.initialize`
   * et AVANT `kernel.start()` — point d'ancrage de la réconciliation
   * d'activation au boot, avant toute ouverture de trafic. Un rejet
   * fait échouer le démarrage (fail-closed : jamais d'ouverture sur
   * état incohérent). Absent = aucun effet.
   */
  readonly onBeforeStart?: () => void | Promise<void>;
}

export interface ServerLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  debug(message: string, meta?: Record<string, unknown>): void;
  child(fields: Record<string, unknown>): ServerLogger;
}

export interface MosaixServer {
  readonly start: () => Promise<void>;
  readonly stop: () => Promise<void>;
  readonly getKernel: () => ServerKernel;
}

/** Point d'entrée principal — démarre l'application MosaiX complète */
export async function startMosaix(options: StartMosaixOptions = {}): Promise<MosaixServer> {
  const basePath = options.configPath ?? process.cwd();
  const logger = createConsoleLogger();

  logger.info("[Mosaix] Starting...", { basePath });

  // 1. LOAD CONFIG
  logger.info("[Mosaix] Loading configuration...");
  // Aucun override (ni shellConfig ni bacsConfig) = second argument absent,
  // chemin historique inchangé ; sinon seul(s) l(es) override(s) fourni(s)
  // est/sont transmis — le(s) fichier(s) correspondant(s) n'est/ne sont pas relu(s).
  const loadAllConfigOptions = {
    ...(options.shellConfig ? { shellConfig: options.shellConfig } : {}),
    ...(options.bacsConfig ? { bacs: options.bacsConfig } : {}),
  };
  const config = await loadAllConfig(
    basePath,
    Object.keys(loadAllConfigOptions).length > 0 ? loadAllConfigOptions : undefined,
  );
  logger.info("[Mosaix] Configuration loaded", {
    platform: config.platform.name,
    shell: config.shell.branding?.platformName,
    bacs: config.bacs.bacs.filter(b => b.enabled).map(b => b.id)
  });

  // 2. INIT KERNEL
  logger.info("[Mosaix] Initializing HTTP kernel...");
  const httpPort = config.platform.port ?? DEFAULT_HTTP_PORT;
  const httpHost = config.platform.host ?? DEFAULT_HTTP_HOST;
  const kernel = createServerKernel(
    {
      port: httpPort,
      host: httpHost,
      requestTimeoutMs: config.platform.requestTimeoutMs ?? 30_000,
      // CSP déclarée par le projet (ses pages chargent des CDN externes).
      csp: config.platform.csp,
    },
    logger
      ? { info: (m, meta) => logger.info(m, meta), error: (m, meta) => logger.error(m, undefined, meta) }
      : undefined,
  );

  // 3. INIT API RUNTIME (middleware pipeline)
  logger.info("[Mosaix] Initializing API runtime...");
  const apiRuntime = new MiddlewarePipeline();

  // Middlewares système par défaut
  apiRuntime.use(
    { phase: "request", handler: "cors", priority: 100 },
    corsMiddleware(),
  );
  apiRuntime.use(
    { phase: "request", handler: "security-headers", priority: 90 },
    securityHeadersMiddleware(),
  );
  apiRuntime.use(
    { phase: "request", handler: "body-parser", priority: 80 },
    bodyParserMiddleware(),
  );

  // Fail-fast middleware: abort requests when health check fails (priority 95)
  apiRuntime.use(
    { phase: "request", handler: "fail-fast", priority: 95, match: { paths: ["/**"] } },
    createFailFastMiddleware({
      excludePaths: ["/healthz", "/health", "/ready", "/live", "/metrics"],
    }),
  );

  // Timeout enforcement middleware: adaptive timeout with 503 on timeout (priority 90)
  apiRuntime.use(
    { phase: "request", handler: "timeout-enforcement", priority: 90, match: { paths: ["/**"] } },
    createTimeoutMiddleware({
      useAdaptive: true,
      excludePaths: ["/healthz", "/health", "/ready", "/live", "/metrics"],
      maxConcurrentRequests: config.platform.maxConcurrentRequests ?? 1000,
    }),
  );

  // 4. LOAD PLUGINS (now that kernel exists)
    const pluginConfigs = config.plugins ?? [];
  const kernelContext = createMinimalKernelContext(logger);
  const pluginKernelAdapter = createPluginKernelAdapter(kernel, kernelContext);

  const { engine, loadedPlugins, failedPlugins } = await loadPlugins({
    basePath,
    kernel: pluginKernelAdapter,
    pluginConfigs,
    // PluginLoaderOptions.logger is a core `Logger` (meta-as-fields), not
    // the LoggingPort above: pass a genuine ConsoleLogger so loader and
    // plugin-context error(meta) is not reinterpreted as an error argument
    // (Q2-B wiring — the loader adapts it to the sandbox SandboxLogger).
    logger: new ConsoleLogger(resolveConsoleLevel()),
    ...(options.pluginEngine ? { engine: options.pluginEngine } : {}),
  });
  // Lot P1: exactly one engine per runtime — publish it for Shell/BACs.
  setSharedPluginEngine(engine);

  if (failedPlugins.length > 0) {
    logger.warn("[Mosaix] Some plugins failed to load", { failed: failedPlugins });
  }
  logger.info("[Mosaix] Plugins loaded", { count: loadedPlugins.length, plugins: loadedPlugins });

  // 5. PLUGINS ARE ALREADY ACTIVATED DURING LOAD (registerAndActivate does full lifecycle)
  // The plugin-engine's registerAndActivate does: validate -> resolve capabilities -> create sandbox -> activate
  // No separate configure/initialize/start phases needed

  // 6. DISCOVER & LOAD BACS
  logger.info("[Mosaix] Discovering and loading BACs...");
  const bacResults = await discoverAndLoadBacs(basePath, config.bacs);
  logger.info("[Mosaix] BACs loaded", { count: bacResults.length, ids: bacResults.map(r => r.manifest.id) });
  // M-006 T2-2 lot B : capture par l'hôte de l'instance BacRuntime unique
  // portée par les résultats (aucune instance créée ici).
  options.onBacsLoaded?.(bacResults);

  // 7. ACTIVATE BACS (register routes, middlewares, integration points)
  logger.info("[Mosaix] Activating BACs...");
  const compositionContext = createCompositionContext();
  await activateBacs(
    bacResults,
    apiRouteRegistry,
    createLoadedMiddlewareRegistryAdapter(apiRuntime),
    compositionContext,
  );

  // 6. INIT SHELL
  logger.info("[Mosaix] Initializing Shell...");
  const shell = options.shellModule ?? await loadShellModule(basePath);

  // 7. INITIALIZE BACs
  logger.info("[Mosaix] Initializing BACs...");
  const runtimeContainer = options.container
    ? new Container(options.container)
    : new Container();
  if (options.experienceResolver) {
    runtimeContainer.instance("experienceResolver", options.experienceResolver);
  }
  const initContext: BacRuntimeInitContext = {
    config: { ...config.platform, ...config.shell, bacs: config.bacs },
    container: adaptContainerToBacContainer(runtimeContainer),
    logger: createScopedLogger(logger, "bac"),
  };
  await initializeBacs(bacResults, initContext);

  // 8. BRANCHE PIPELINE
  let started = false;

  kernel.onRequest((req, res, requestId, signal) =>
    handleKernelRequest(req, res, requestId, signal, {
      shell,
      apiRuntime,
      composition: config.composition ?? {
        tenant: { id: "local" },
      },
      ...(options.experienceResolver
        ? { experienceResolver: options.experienceResolver }
        : {}),
      bacInitContext: initContext,
    }),
  );

  // 9. START KERNEL - contrat ShellModule : BAC init → Shell init → kernel.start
  await shell.initialize?.();
  // M-006 T2-2 lot B : réconciliation d'activation au boot (hôte), après
  // initializeBacs + shell.initialize, AVANT kernel.start — un échec fait
  // échouer le démarrage, aucun trafic n'est ouvert sur un état incohérent.
  await options.onBeforeStart?.();
  await kernel.start();
  started = true;
  logger.info("[Mosaix] Server started", { port: httpPort });

  return {
    async start(): Promise<void> {
      if (started) return;
      await kernel.start();
      started = true;
    },
    async stop(): Promise<void> {
      if (!started) return;
      logger.info("[Mosaix] Stopping...");
      await kernel.stop();
      await shell.shutdown?.();
      await shutdownBacs(bacResults);
      started = false;
      logger.info("[Mosaix] Stopped");
    },
    getKernel(): ServerKernel {
      return kernel;
    },
  };
}

// --- Helpers internes ---

/**
 * Frontière middleware BAC -> pipeline : adaptation sémantique réelle
 * Phase 2 côté api-runtime (`adaptLoadedMiddleware`). Les handlers chargés
 * sont route-shaped ((req, res, parsedUrl, context) => boolean | rejet) ;
 * l'adaptateur les convertit en MiddlewareHandler du pipeline
 * ((context, response, next) => MiddlewareResult) — aucune assertion de
 * forme ici, au composition root.
 */
/** Exporté pour les tests d'intégration discovery (M-006 T2-1) — même patron que `createMinimalKernelContext`. */
export function createLoadedMiddlewareRegistryAdapter(
  pipeline: MiddlewarePipeline,
): BacMiddlewareRegistry {
  return {
    // M-006 T2-1 : l'owner canonique transmis par BacRuntime.activateBacs
    // est propagé à l'adaptateur sémantique puis au pipeline, pour pouvoir
    // retirer les middlewares du BAC par owner (deactivateBac).
    registerMiddleware(mw: LoadedMiddlewareRegistration, owner?: string) {
      pipeline.registerMiddleware(adaptLoadedMiddleware(mw, owner));
    },
    removeByOwner(owner: string): number {
      return pipeline.removeByOwner(owner);
    },
  };
}

/** Forme canonique d'owner (M-006 T2-1) : préfixes `@ijideals/`/`@apps/` retirés. */
function normalizeCompositionOwner(owner: string): string {
  return owner.replace(/^@(?:apps|ijideals)\//, "");
}

/** Exporté pour les tests d'intégration discovery (M-006 T2-1). */
export function createCompositionContext() {
  const entries: Array<{ ip: BacIntegrationPoint; owner?: string }> = [];
  return {
    registerIntegrationPoint(ip: BacIntegrationPoint, owner?: string) {
      entries.push(owner !== undefined ? { ip, owner: normalizeCompositionOwner(owner) } : { ip });
    },
    removeByOwner(owner: string): number {
      const canonical = normalizeCompositionOwner(owner);
      let removed = 0;
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        const entry = entries[i]!;
        if (entry.owner !== undefined && normalizeCompositionOwner(entry.owner) === canonical) {
          entries.splice(i, 1);
          removed += 1;
        }
      }
      return removed;
    },
    getIntegrationPoints() { return entries.map((entry) => entry.ip); },
  };
}

function createScopedLogger(logger: LoggingPort, scope: string) {
  return {
    info: (m: string, meta?: Record<string, unknown>) => logger.info(`[${scope}] ${m}`, meta),
    warn: (m: string, meta?: Record<string, unknown>) => logger.warn(`[${scope}] ${m}`, meta),
    error: (m: string, error?: Error | unknown, meta?: Record<string, unknown>) => logger.error(`[${scope}] ${m}`, error, meta),
    debug: (m: string, meta?: Record<string, unknown>) => logger.debug(`[${scope}] ${m}`, meta),
    child: (bindings: Record<string, unknown>) => createScopedLogger(logger, `${scope}:${JSON.stringify(bindings)}`),
  };
}

// Middlewares système par défaut
function corsMiddleware(): MiddlewareHandler {
  return async (context, response, next) => {
    const origin = context.headers.origin;
    if (origin) {
      response.headers["Access-Control-Allow-Origin"] = origin;
      response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
      response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
      response.headers["Access-Control-Allow-Credentials"] = "true";
    }
    if (context.method === "OPTIONS") {
      return { continue: false, response: { ...response, status: 204, body: null } };
    }
    return next();
  };
}

function securityHeadersMiddleware(): MiddlewareHandler {
  return async (context, response, next) => {
    response.headers["X-Content-Type-Options"] = "nosniff";
    response.headers["X-Frame-Options"] = "DENY";
    response.headers["X-XSS-Protection"] = "1; mode=block";
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    return next();
  };
}

function bodyParserMiddleware(): MiddlewareHandler {
  return async (context, response, next) => {
    // Body parsing délégué au kernel http
    return next();
  };
}