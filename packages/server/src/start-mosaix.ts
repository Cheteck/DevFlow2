/**
 * @mosaix/server — Point d'entrée unique pour démarrer MosaiX
 *
 * Orchestre : config → kernel → api-runtime → bac-runtime → shell → pipeline
 */

import { createServerKernel, type ServerKernel, createFailFastMiddleware, createTimeoutMiddleware } from "@mosaix/http";
import { MiddlewarePipeline, apiRouteRegistry } from "@mosaix/api-runtime";
import { BacRuntime, type BacLoadResult, type BacRuntimeInitContext } from "@mosaix/bac-runtime";
import type { ShellModule, ShellRequestContext, ShellResponse, CompositionContext, ExperienceResolverLike } from "@mosaix/contracts";
import type { MiddlewareResponse } from "@mosaix/contracts/bac";
import { loadAllConfig } from "./config-loader.js";
import { discoverAndLoadBacs, activateBacs, initializeBacs, shutdownBacs } from "./bac-discovery.js";
import { loadShellModule } from "./shell-loader.js";
import { loadJsonFileFromBase } from "./utils.js";
import { loadPlugins } from "./plugin-loader.js";
import { createPluginKernelAdapter } from "./plugin-kernel-adapter.js";
import type { PluginConfigEntry, DevConfig } from "./config-loader.js";
import { KernelContext, InMemoryMetrics, InMemoryTracer, DomainEventBus, EventStore, EventSchemaRegistry, PermissionRegistry, AuthorizationEngine, CapabilityRegistry, ConsoleLogger, type LogLevel } from "@mosaix/core";
import { Container } from "@mosaix/container";
import type { LoggingPort } from "@mosaix/ports-logging";
import type { BacContainer } from "@mosaix/contracts/bac";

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

/** Creates a minimal KernelContext for plugin adapter */
function createMinimalKernelContext(logger: LoggingPort): KernelContext {
  const context = new KernelContext({ logLevel: "info", platformId: "mosaix-server" });

  context.setService("logger", {
    info: (m: string, meta?: Record<string, unknown>) => logger.info(m, meta),
    warn: (m: string, meta?: Record<string, unknown>) => logger.warn(m, meta),
    error: (m: string, meta: Record<string, unknown>) => logger.error(m, undefined, meta),
    debug: (m: string, meta?: Record<string, unknown>) => logger.debug(m, meta),
    child: (fields: Record<string, unknown>) => logger.child?.(fields) ?? logger,
  });
  context.setService("metrics", new InMemoryMetrics());
  context.setService("tracer", new InMemoryTracer());
  const permissionRegistry = new PermissionRegistry();
  // Le conteneur est vide ici : getService("eventStore") lèverait
  // ServiceNotInstalledError avant tout enregistrement (audit C2).
  const eventStore = new EventStore();
  const permissionCheck = (permission: string, tenant: any, app: string) => permissionRegistry.check(permission, tenant, app);
  context.setService("eventSchemas", new EventSchemaRegistry());
  context.setService("events", new DomainEventBus(eventStore, permissionCheck));
  context.setService("eventStore", eventStore);
  context.setService("permissions", permissionRegistry);
  context.setService("authorization", new AuthorizationEngine(context.getService("permissions")));
  context.setService("capabilities", new CapabilityRegistry());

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
  readonly logger?: LoggingPort;
  /** Résolveur injecté par l'hôte ; le moteur n'est jamais importé ici (DIP). */
  readonly experienceResolver?: ExperienceResolverLike;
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

interface InternalContext {
  readonly config: Awaited<ReturnType<typeof loadAllConfig>>;
  readonly kernel: ServerKernel;
  readonly apiRuntime: MiddlewarePipeline;
  readonly bacRuntime: BacRuntime;
  readonly bacResults: BacLoadResult[];
  readonly shell: ShellModule;
  readonly composition: CompositionContext;
  readonly started: boolean;
}

/** Point d'entrée principal — démarre l'application MosaiX complète */
export async function startMosaix(options: StartMosaixOptions = {}): Promise<MosaixServer> {
  const basePath = options.configPath ?? process.cwd();
  const logger = createConsoleLogger();

  logger.info("[Mosaix] Starting...", { basePath });

  // 1. LOAD CONFIG
  logger.info("[Mosaix] Loading configuration...");
  const config = await loadAllConfig(basePath);
  logger.info("[Mosaix] Configuration loaded", {
    platform: (config.platform as any).name,
    shell: (config.shell as any).branding?.platformName,
    bacs: config.bacs.bacs.filter(b => b.enabled).map(b => b.id)
  });

  // 2. INIT KERNEL
  logger.info("[Mosaix] Initializing HTTP kernel...");
  const kernel = createServerKernel(
    {
      port: (config.platform as any).port ?? 3000,
      host: (config.platform as any).host ?? "0.0.0.0",
      requestTimeoutMs: (config.platform as any).requestTimeoutMs ?? 30_000,
      // CSP déclarée par le projet (ses pages chargent des CDN externes).
      csp: (config.platform as any).csp,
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
      maxConcurrentRequests: (config.platform as any).maxConcurrentRequests ?? 1000,
    }),
  );

  // 4. LOAD PLUGINS (now that kernel exists)
    const pluginConfigs = config.plugins ?? [];
  const kernelContext = createMinimalKernelContext(logger);
  const pluginKernelAdapter = createPluginKernelAdapter(kernel, kernelContext);

  const { engine, registry, lifecycle, loadedPlugins, failedPlugins } = await loadPlugins({
    basePath,
    kernel: pluginKernelAdapter,
    pluginConfigs,
    logger,
  });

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

  // 7. ACTIVATE BACS (register routes, middlewares, integration points)
  logger.info("[Mosaix] Activating BACs...");
  const compositionContext = createCompositionContext();
  await activateBacs(bacResults, apiRouteRegistry, apiRuntime, compositionContext);

  // 6. INIT SHELL
  logger.info("[Mosaix] Initializing Shell...");
  const shell = options.shellModule ?? await loadShellModule(basePath);
  await shell.initialize?.();

  // 7. INITIALIZE BACs
  logger.info("[Mosaix] Initializing BACs...");
  const runtimeContainer = new Container();
  if (options.experienceResolver) {
    runtimeContainer.instance("experienceResolver", options.experienceResolver);
  }
  const initContext: BacRuntimeInitContext = {
    config: { ...config.platform, ...config.shell, bacs: config.bacs } as any,
    container: adaptContainerToBacContainer(runtimeContainer),
    logger: createScopedLogger(logger, "bac"),
  };
  await initializeBacs(bacResults, initContext);

  // 8. BRANCHE PIPELINE
  let started = false;
  
  kernel.onRequest(async (req, res, requestId, signal) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;

    // Health check
    if (pathname === "/healthz") {
      writeResponse(res, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ status: "ok" }) });
      return;
    }

    // Shell request context (contrat haut niveau, avec accès HTTP brut optionnel)
    const shellContext: ShellRequestContext = {
      requestId,
      pathname,
      url,
      signal,
      composition: (config as any).composition ?? { tenant: { id: "local" } },
      experience: options.experienceResolver,
      request: req,
      response: res,
    };

    // Unique chemin Shell : handleRequest écrit directement sur la réponse quand
    // le projet possède son pipeline HTTP complet.
    const shellResponse = await shell.handleRequest(shellContext);
    // `writableEnded` reste faux tant qu'un stream (asset statique) n'a pas
    // fini d'être pompé : `headersSent` est la seule preuve fiable que la
    // réponse est déjà engagée par le Shell.
    if (res.writableEnded || res.headersSent) return;
    if (shellResponse) {
      writeResponse(res, shellResponse);
      return;
    }

    // API routes via route registry with middleware pipeline
    if (pathname.startsWith("/api/")) {
      const apiContext = createApiContext(req, res, url, shellContext, initContext);
      
      // Find matching route handler by trying each one
      let matchedHandler: any = null;
      for (const handler of apiRouteRegistry.getHandlers()) {
        // Create a test response to see if handler matches
        const testRes = createMiddlewareResponse(res);
        const handled = await handler(req, testRes, url, apiContext);
        if (handled) {
          matchedHandler = handler;
          break;
        }
      }
      
      if (matchedHandler) {
        // Execute through middleware pipeline - use SAME wrapper for middleware and handler
        const sharedResponse = createMiddlewareResponse(res);
        const mwResponse = await apiRuntime.execute(apiContext, sharedResponse, async () => {
          const handled = await matchedHandler(req, sharedResponse, url, apiContext);
          if (handled) {
            return sharedResponse;
          }
          
          // Fallback: unhandled API route
          const fallbackResponse = { 
            status: 404, 
            headers: { "Content-Type": "application/problem+json; charset=utf-8" }, 
            body: JSON.stringify({
              type: "https://mosaix.dev/problems/endpoint-not-found",
              title: "Endpoint Not Found",
              status: 404,
              detail: `La ressource d'API ${pathname} n'est pas définie.`,
              instance: pathname,
            })
          };
          return fallbackResponse;
        });
        
        // Write middleware response to actual HTTP response
        res.writeHead(mwResponse.status, mwResponse.headers);
        if (mwResponse.body !== undefined) res.end(mwResponse.body);
        else res.end();
        return;
      }
      
      // No route matched
      const fallbackResponse = { 
        status: 404, 
        headers: { "Content-Type": "application/problem+json; charset=utf-8" }, 
        body: JSON.stringify({
          type: "https://mosaix.dev/problems/endpoint-not-found",
          title: "Endpoint Not Found",
          status: 404,
          detail: `La ressource d'API ${pathname} n'est pas définie.`,
          instance: pathname,
        })
      };
      res.writeHead(fallbackResponse.status, fallbackResponse.headers);
      res.end(fallbackResponse.body);
      return;
    }

    // Not found
    writeResponse(res, { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" }, body: "Not Found" });
  });

  // 9. START KERNEL
  await shell.initialize?.();
  await kernel.start();
  started = true;
  logger.info("[Mosaix] Server started", { port: (config.platform as any).port ?? 3000 });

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

function createCompositionContext() {
  const integrationPoints: any[] = [];
  return {
    registerIntegrationPoint(ip: any) { integrationPoints.push(ip); },
    getIntegrationPoints() { return integrationPoints; },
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

function createApiContext(req: any, res: any, url: URL, shellContext: ShellRequestContext, initContext: BacRuntimeInitContext) {
  return {
    requestId: shellContext.requestId,
    method: req.method,
    pathname: url.pathname,
    url,
    headers: req.headers,
    query: Object.fromEntries(url.searchParams),
    params: {},
    body: undefined,
    user: undefined,
    tenant: shellContext.composition.tenant,
    config: initContext.config as Record<string, unknown>,
    services: initContext.container as unknown as Record<string, unknown>,
    state: {},
    signal: shellContext.signal,
  };
}

function createMiddlewareResponse(res: any) {
  // Create a response object that collects response data without writing immediately.
  // The caller is responsible for writing to the real ServerResponse.
  const mwResponse = {
    status: 200,
    headers: {} as Record<string, string>,
    body: undefined as string | Uint8Array | ReadableStream | null | undefined,
    
    setHeader(name: string, value: string) { 
      mwResponse.headers[name] = value; 
    },
    writeHead(status: number, headers?: Record<string, string>) { 
      mwResponse.status = status; 
      if (headers) Object.assign(mwResponse.headers, headers);
      // Note: mwResponse.headers already contains headers set via setHeader
    },
    end(body?: any) { 
      mwResponse.body = body; 
    },
    getHeader(name: string) { return mwResponse.headers[name]; },
    hasHeader(name: string) { return name in mwResponse.headers; },
    removeHeader(name: string) { delete mwResponse.headers[name]; },
  };
  
  return mwResponse;
}

function writeResponse(res: any, response: ShellResponse) {
  // Une réponse déjà engagée (stream d'asset statique, handler natif) ne peut
  // plus recevoir d'en-têtes : écrire ici lèverait ERR_HTTP_HEADERS_SENT.
  if (res.headersSent || res.writableEnded) return;
  if (response.headers) {
    for (const [name, value] of Object.entries(response.headers)) {
      res.setHeader(name, value);
    }
  }
  res.writeHead(response.status);
  res.end(response.body);
}

// Middlewares système par défaut
function corsMiddleware() {
  return async (context: any, response: any, next: any) => {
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

function securityHeadersMiddleware() {
  return async (context: any, response: any, next: any) => {
    response.headers["X-Content-Type-Options"] = "nosniff";
    response.headers["X-Frame-Options"] = "DENY";
    response.headers["X-XSS-Protection"] = "1; mode=block";
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    return next();
  };
}

function bodyParserMiddleware() {
  return async (context: any, response: any, next: any) => {
    // Body parsing délégué au kernel http
    return next();
  };
}