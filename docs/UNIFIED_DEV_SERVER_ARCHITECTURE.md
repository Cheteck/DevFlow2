# Unified Dev Server Architecture — MosaiX

**Version**: 1.0  
**Date**: 2026-11-27  
**Status**: Draft for Review  
**Supersedes**: 5 fragmented server implementations documented in `DEV_SERVERS.md`

---

## 1. Executive Summary

This document defines a **unified dev server architecture** that consolidates the 5 existing implementations (Production Server, DevSupervisor, HMR Server, CLI Adapter, Shell HTTP Handler) into a single, coherent system. The architecture preserves the critical framework/project boundary while eliminating duplication, reducing configuration fragmentation, and providing a single entry point for all development and production scenarios.

### Current Pain Points

| Issue | Impact |
|-------|--------|
| 5 separate entry points | Cognitive overhead, inconsistent behavior |
| 10+ configuration files | Fragile setup, difficult onboarding |
| Dual TypeScript versions (5.7.0 / 5.9.3) | Build complexity, version drift |
| DevSupervisor as external wrapper | No parity between `pnpm start` and `pnpm dev` |
| HMR decoupled from main server | Manual integration, fragile event flow |
| CLI adapter as separate package | Duplicate diagnostics logic |

---

## 2. Design Principles

1. **Single Entry Point** — One command (`mosaix dev` / `mosaix start`) handles all modes
2. **Framework Owns Kernel, Project Owns Shell** — Preserved from current architecture (§5.1 of analysis)
3. **Configuration as Code** — Type-safe, validated, single source of truth
4. **Plugin-First Extensibility** — All extension points are plugins, not hardcoded hooks
5. **Dev/Prod Parity** — Same kernel, same pipeline, different configuration profiles
6. **Observability Built-In** — Structured logging, metrics, health checks, TUI as optional view
7. **Graceful Degradation** — HMR, TUI, MCP are optional capabilities, not requirements

---

## 3. Core Components

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         MOSAIX UNIFIED DEV SERVER                           │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐    ┌──────────┐  │
│  │   CLI        │    │  Config      │    │  Kernel      │    │  Shell   │  │
│  │  Interface   │───▶│  Loader      │───▶│  (Core)      │───▶│  Module  │  │
│  └──────────────┘    └──────────────┘    └──────┬───────┘    └──────────┘  │
│         │                   │                   │                           │
│         ▼                   ▼                   ▼                           │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │                     PLUGIN REGISTRY & LIFECYCLE                       │  │
│  │  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────────┐   │  │
│  │  │ Config  │ │  HMR    │ │  MCP    │ │  TUI    │ │  Diagnostics│   │  │
│  │  │ Plugin  │ │ Plugin  │ │ Plugin  │ │ Plugin  │ │  Plugin     │   │  │
│  │  └─────────┘ └─────────┘ └─────────┘ └─────────┘ └─────────────┘   │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
│                                    │                                        │
│         ┌──────────────────────────┼──────────────────────────┐            │
│         ▼                          ▼                          ▼            │
│  ┌─────────────┐            ┌─────────────┐            ┌─────────────┐    │
│  │  HTTP       │            │  Middleware │            │  BAC        │    │
│  │  Pipeline   │            │  Pipeline   │            │  Runtime    │    │
│  └─────────────┘            └─────────────┘            └─────────────┘    │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 3.1 Kernel (`@mosaix/core`)

**Responsibility**: Application lifecycle, dependency injection, registry management, communication backbone.

```typescript
// packages/core/src/kernel.ts
interface Kernel {
  readonly container: Container;
  readonly registries: Registries;
  readonly eventBus: EventBus;
  readonly logger: Logger;
  
  initialize(config: KernelConfig): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  getHealth(): HealthStatus;
}
```

**Key capabilities**:
- DI container (minimal, `@mosaix/container`)
- Service registries (middleware, routes, BACs, auth providers)
- Event bus for cross-plugin communication
- Structured logging with levels + correlation IDs

### 3.2 Configuration Loader (`@mosaix/config`)

**Responsibility**: Single source of truth for all configuration. Loads, validates, merges, and provides typed access.

```typescript
// packages/config/src/config-loader.ts
interface UnifiedConfig {
  readonly server: ServerConfig;       // port, host, timeouts, CSP
  readonly shell: ShellConfig;         // branding, navigation, BAC contributions, theme, UI capabilities
  readonly bacs: BacConfig;            // enabled/disabled BACs
  readonly dev: DevConfig;             // HMR, TUI, MCP, watch paths, diagnostics
  readonly plugins: PluginConfig[];    // plugin-specific config
  readonly env: EnvConfig;             // validated environment variables
}

interface DevConfig {
  hmr: { enabled: boolean; port: number; websocketPath: string; };
  tui: { enabled: boolean; theme: 'dark' | 'light'; refreshRate: number; };
  mcp: { enabled: boolean; stdio: boolean; port?: number; };
  watch: { paths: string[]; debounceMs: number; ignored: string[]; };
  diagnostics: { enabled: boolean; exportPath?: string; conformance: boolean; };
}
```

**Configuration files (consolidated from 10+ to 3)**:
| File | Purpose | Format |
|------|---------|--------|
| `config/app.config.ts` | Server, dev, plugin config | TypeScript (type-safe, validated) |
| `config/shell.config.json` | Shell declarative config | JSON (schema-validated) |
| `config/bacs.json` | BAC enablement | JSON |

**Environment**: `.env` / `.env.local` loaded automatically, validated via Zod schemas.

### 3.3 HTTP Pipeline (`@mosaix/http` + `@mosaix/api-runtime`)

**Responsibility**: Request/response handling, middleware pipeline, routing.

```typescript
// packages/http/src/pipeline.ts
interface HttpPipeline {
  use(middleware: Middleware, priority?: number): this;
  handle(req: HttpRequest, res: HttpResponse): Promise<void>;
}

interface Middleware {
  (req: HttpRequest, res: HttpResponse, next: NextFunction): Promise<void>;
  priority: number; // higher = earlier
}
```

**Default system middlewares** (priority order):
1. `cors` (100) — CORS headers
2. `security-headers` (95) — CSP, X-Frame-Options, etc.
3. `fail-fast` (95) — Health gate (excludes `/health*`, `/ready`, `/live`, `/metrics`)
4. `timeout-enforcement` (90) — Adaptive timeout with 503
5. `body-parser` (80) — JSON, form, multipart
6. `request-id` (70) — Correlation ID injection
7. `compression` (60) — gzip/brotli for responses

**Project extension**: BACs register middlewares via `activateBacs()` → `apiRuntime.use()`.

### 3.4 Shell Module (`@mosaix/contracts` → Project Implementation)

**Responsibility**: Project-owned HTTP request handling. The **only** framework/project boundary.

```typescript
// packages/contracts/src/shell.ts
interface ShellModule {
  // Full native req/res ownership — production & dev
  handleHttp(req: HttpRequest, res: HttpResponse, requestId: string): Promise<boolean>;
  
  // High-level context for tests/embeds — optional
  handleRequest?(context: ShellRequestContext): Promise<ShellResponse | null>;
  
  initialize?(kernel: Kernel): Promise<void>;
  shutdown?(): Promise<void>;
}
```

**Project implementation** (`src/shell/shell.ts`):
- `createProjectShell(kernel: Kernel): ShellModule`
- Delegates `handleHttp` → `src/host.ts:handleHostRequest()`
- Pipeline stages (preserved from current `host.ts`):
  1. Static assets (`public/`, `apps/*/assets/`)
  2. Auth context (session, identity, roles)
  3. Theme resolution (platform → space → cookie)
  4. Maintenance gate
  5. API dispatcher (theme, user, flags, auth, feed, GDPR, SSE)
  6. Public auth pages (`/login`, `/register`)
  7. BAC workspace routing (`descriptor.render` or `renderView`)
  8. Default BAC resolution
  9. Fallback home page

### 3.5 BAC Runtime (`@mosaix/bac-runtime`)

**Responsibility**: Discover, activate, initialize, shutdown Business Application Components.

```typescript
// packages/bac-runtime/src/bac-runtime.ts
interface BacRuntime {
  discoverAndLoadBacs(kernel: Kernel, config: BacConfig): Promise<BacManifest[]>;
  activateBacs(kernel: Kernel, manifests: BacManifest[]): Promise<void>;
  initializeBacs(kernel: Kernel): Promise<void>;
  shutdownBacs(): Promise<void>;
}

interface BacManifest {
  id: string;
  name: string;
  route: string;
  renderView?: (ctx: BacRenderContext) => Promise<Response>;
  loadDescriptor?: () => Promise<BacDescriptor>;
  contributions: BacContribution[]; // from shell.config.json
  middlewares?: Middleware[];
  dependencies?: string[]; // other BAC ids
}
```

**BAC Contribution** (declarative, from `shell.config.json`):
```json
{
  "id": "commerce",
  "name": "Commerce",
  "route": "/commerce",
  "visibleInNavigation": true,
  "requiresAuth": true,
  "adminOnly": false,
  "anonymousViews": ["catalog", "product"],
  "strictViews": ["checkout", "orders"],
  "actions": [{ "id": "create-order", "label": "New Order", "icon": "plus" }],
  "actionGroups": [{ "id": "orders", "label": "Orders", "actions": ["create-order", "list-orders"] }]
}
```

### 3.6 Plugin System (New — Unifies HMR, MCP, TUI, Diagnostics)

**Responsibility**: All optional capabilities are plugins. Core kernel knows nothing about HMR, TUI, MCP.

```typescript
// packages/core/src/plugin.ts
interface Plugin {
  readonly name: string;
  readonly version: string;
  readonly dependencies?: string[]; // other plugin names
  
  // Lifecycle hooks
  configure(config: PluginConfig, kernel: Kernel): Promise<void> | void;
  initialize(kernel: Kernel): Promise<void> | void;
  start(kernel: Kernel): Promise<void> | void;
  stop(kernel: Kernel): Promise<void> | void;
  
  // Extension points
  middlewares?: Middleware[];
  routes?: RouteDefinition[];
  cliCommands?: CliCommand[];
  tuiPanels?: TuiPanel[];
  hmrHandlers?: HmrEventHandler[];
}

interface PluginRegistry {
  register(plugin: Plugin): void;
  get(name: string): Plugin | undefined;
  getAll(): Plugin[];
  resolveLoadOrder(): Plugin[]; // topological sort by dependencies
}
```

**Built-in Plugins** (shipped with `@mosaix/server`):

| Plugin | Package | Purpose | Enabled By Default |
|--------|---------|---------|-------------------|
| `config` | `@mosaix/config` | Configuration loading & validation | Yes (core) |
| `hmr` | `@mosaix/dev-server` | Hot Module Replacement | Dev profile only |
| `mcp` | `@mosaix/mcp` | Model Context Protocol server | Dev profile only |
| `tui` | `@mosaix/command-center` | Terminal UI for dev | Dev profile, `--tui` flag |
| `diagnostics` | `@mosaix/cli` | Pre-flight checks, conformance | Dev profile, CI |
| `auth-local` | `@mosaix/adapter-auth-local` | Email/password auth | Config-driven |
| `theme` | `@mosaix/theme` | Theme system | Yes (core) |

**Plugin Configuration** (in `config/app.config.ts`):
```typescript
export default {
  plugins: [
    { name: 'hmr', enabled: true, config: { port: 3001, path: '/hmr' } },
    { name: 'mcp', enabled: true, config: { stdio: true } },
    { name: 'tui', enabled: true, config: { theme: 'dark' } },
    { name: 'diagnostics', enabled: true, config: { conformance: true } },
  ]
} satisfies UnifiedConfig;
```

---

## 4. API Contracts

### 4.1 Kernel API (Framework → Project)

```typescript
// @mosaix/contracts/kernel.ts
export interface Kernel {
  container: Container;
  registries: {
    middleware: MiddlewareRegistry;
    routes: RouteRegistry;
    bacs: BacRegistry;
    auth: AuthProviderRegistry;
    plugins: PluginRegistry;
  };
  eventBus: EventBus;
  logger: Logger;
  config: UnifiedConfig;
  
  // Lifecycle
  initialize(config: UnifiedConfig): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  
  // Health & Observability
  getHealth(): Promise<HealthStatus>;
  getMetrics(): Promise<MetricsSnapshot>;
}
```

### 4.2 Shell Module Contract (Project → Framework)

```typescript
// @mosaix/contracts/shell.ts
export interface ShellModule {
  handleHttp(req: HttpRequest, res: HttpResponse, requestId: string): Promise<boolean>;
  handleRequest?(ctx: ShellRequestContext): Promise<ShellResponse | null>;
  initialize?(kernel: Kernel): Promise<void>;
  shutdown?(): Promise<void>;
}

export interface ShellRequestContext {
  requestId: string;
  url: URL;
  method: string;
  headers: Headers;
  auth: AuthContext | null;
  theme: ThemeContext;
  bacContext: BacContext | null;
}

export interface ShellResponse {
  status: number;
  headers: Record<string, string>;
  body: string | ReadableStream;
}
```

### 4.3 BAC Contract (Framework ↔ Project)

```typescript
// @mosaix/contracts/bac.ts
export interface BacManifest {
  id: string;
  name: string;
  route: string;
  version: string;
  renderView?: (ctx: BacRenderContext) => Promise<Response>;
  loadDescriptor?: () => Promise<BacDescriptor>;
  contributions: BacContribution[];
  middlewares?: Middleware[];
  dependencies?: string[];
  configSchema?: z.ZodSchema; // for BAC-specific config validation
}

export interface BacRenderContext {
  request: HttpRequest;
  response: HttpResponse;
  auth: AuthContext;
  theme: ThemeContext;
  params: Record<string, string>;
  query: URLSearchParams;
  kernel: Kernel;
}
```

### 4.4 Plugin Contract (Framework ↔ Plugin Authors)

```typescript
// @mosaix/contracts/plugin.ts
export interface Plugin {
  name: string;
  version: string;
  dependencies?: string[];
  
  configure(config: PluginConfig, kernel: Kernel): Promise<void> | void;
  initialize(kernel: Kernel): Promise<void> | void;
  start(kernel: Kernel): Promise<void> | void;
  stop(kernel: Kernel): Promise<void> | void;
  
  // Optional extensions
  middlewares?: Middleware[];
  routes?: RouteDefinition[];
  cliCommands?: CliCommand[];
  tuiPanels?: TuiPanelDefinition[];
  hmrHandlers?: HmrEventHandler[];
}

export interface HmrEventHandler {
  event: HmrEventType;
  handle(event: HmrEvent, kernel: Kernel): Promise<void>;
}

export type HmrEventType = 
  | 'connected' 
  | 'update' 
  | 'full-reload' 
  | 'error' 
  | 'disconnected';

export interface HmrEvent {
  type: HmrEventType;
  sessionId: string;
  timestamp: number;
  payload?: unknown;
}
```

### 4.5 CLI Contract (Framework ↔ CLI Commands)

```typescript
// @mosaix/contracts/cli.ts
export interface CliCommand {
  name: string;
  description: string;
  options: CliOption[];
  handler: (args: ParsedArgs, kernel: Kernel) => Promise<ExitCode>;
}

export interface CliOption {
  name: string;
  alias?: string;
  type: 'boolean' | 'string' | 'number' | 'array';
  description: string;
  default?: unknown;
}
```

---

## 5. Configuration Format

### 5.1 Primary Config: `config/app.config.ts`

**Single TypeScript file** with full type safety, validation, and IDE support.

```typescript
// config/app.config.ts
import { defineConfig } from '@mosaix/config';
import { z } from 'zod';

export default defineConfig({
  // Server configuration
  server: {
    port: 3000,
    host: '0.0.0.0',
    requestTimeoutMs: 30000,
    keepAliveTimeoutMs: 5000,
    headersTimeoutMs: 60000,
    csp: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'", 'ws:', 'wss:'],
    },
  },
  
  // Development configuration (profile-aware)
  dev: {
    hmr: {
      enabled: true,
      port: 3001,
      websocketPath: '/hmr',
      clientReconnect: true,
      reconnectInterval: 2000,
    },
    tui: {
      enabled: true,
      theme: 'dark',
      refreshRate: 100,
      panels: ['processes', 'logs', 'hmr', 'health', 'metrics'],
    },
    mcp: {
      enabled: true,
      stdio: true,
      // port: 3002, // for HTTP MCP
    },
    watch: {
      paths: [
        'src/**/*.ts',
        'config/**/*.{ts,json}',
        'apps/**/*.ts',
        'plugins/**/*.ts',
      ],
      ignored: ['**/node_modules/**', '**/dist/**', '**/*.tsbuildinfo'],
      debounceMs: 300,
      usePolling: false,
    },
    diagnostics: {
      enabled: true,
      conformance: true,
      exportPath: undefined, // set for CI
      preflightChecks: [
        'config-validation',
        'bac-manifests',
        'shell-config',
        'typescript',
        'dependencies',
      ],
    },
  },
  
  // Plugin configuration
  plugins: [
    { name: 'config', enabled: true },
    { name: 'hmr', enabled: true, config: {} },
    { name: 'mcp', enabled: true, config: {} },
    { name: 'tui', enabled: true, config: {} },
    { name: 'diagnostics', enabled: true, config: {} },
    { name: 'auth-local', enabled: true, config: {} },
    { name: 'theme', enabled: true, config: {} },
  ],
  
  // Environment validation schema
  env: {
    required: ['DATABASE_URL', 'SESSION_SECRET'],
    optional: {
      NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
      LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
      REDIS_URL: z.string().url().optional(),
    },
  },
}) satisfies UnifiedConfig;
```

### 5.2 Shell Config: `config/shell.config.json` (Unchanged)

Declarative, JSON Schema validated. Source of truth for navigation, BAC contributions, theming, UI capabilities.

### 5.3 BAC Config: `config/bacs.json` (Unchanged)

Simple enabled/disabled list.

### 5.4 Environment Files

| File | Purpose | Committed |
|------|---------|-----------|
| `.env` | Defaults, non-secret config | Yes |
| `.env.local` | Local overrides, secrets | No (gitignored) |
| `.env.example` | Template for onboarding | Yes |

---

## 6. Unified CLI Interface

**Single binary**: `mosaix` (from `@mosaix/cli`)

```bash
# Development
mosaix dev                    # Start dev server with HMR, TUI, MCP
mosaix dev --no-tui           # Headless dev server
mosaix dev --no-hmr           # Dev without HMR
mosaix dev --profile ci       # CI profile (diagnostics only, no TUI)

# Production
mosaix start                  # Production server
mosaix serve                  # Alias for start

# Diagnostics
mosaix doctor                 # Full pre-flight checks
mosaix doctor --conformance   # Conformance validation only
mosaix doctor --export ./out  # Export diagnostics for CI

# Plugin management
mosaix plugin list            # List registered plugins
mosaix plugin enable hmr      # Enable plugin
mosaix plugin disable tui     # Disable plugin

# Configuration
mosaix config validate        # Validate all config
mosaix config show            # Show resolved config
mosaix config schema          # Output JSON Schema for app.config.ts
```

### Profile System

```typescript
// config/app.config.ts - profile overrides
export const profiles = {
  development: {
    dev: { hmr: { enabled: true }, tui: { enabled: true }, mcp: { enabled: true } },
    plugins: [{ name: 'diagnostics', enabled: true }],
  },
  ci: {
    dev: { hmr: { enabled: false }, tui: { enabled: false }, mcp: { enabled: false } },
    plugins: [{ name: 'diagnostics', enabled: true, config: { conformance: true } }],
  },
  production: {
    dev: { hmr: { enabled: false }, tui: { enabled: false }, mcp: { enabled: false } },
    plugins: [{ name: 'diagnostics', enabled: false }],
    server: { requestTimeoutMs: 60000 },
  },
};
```

**Usage**: `MOSAIX_PROFILE=ci mosaix dev` or `mosaix dev --profile ci`

---

## 7. Startup Sequence

```
mosaix dev (profile=development)
       │
       ▼
┌──────────────────────────────────────┐
│ 1. CLI Entry (@mosaix/cli)           │
│    - Parse args, detect profile      │
│    - Load config/app.config.ts       │
│    - Validate env (.env, .env.local) │
└──────────────┬───────────────────────┘
               │
               ▼
┌──────────────────────────────────────┐
│ 2. Diagnostics Plugin (pre-flight)   │
│    - TypeScript check (tsc --noEmit) │
│    - Config validation (Zod)         │
│    - BAC manifest discovery          │
│    - Shell config validation         │
│    - Dependency verification         │
│    - Exit on failure (CI mode)       │
└──────────────┬───────────────────────┘
               │
               ▼
┌──────────────────────────────────────┐
│ 3. Kernel Initialization (@mosaix/core)│
│    - Create DI container             │
│    - Initialize registries           │
│    - Load plugins in dependency order│
│    - Call plugin.configure()         │
└──────────────┬───────────────────────┘
               │
               ▼
┌──────────────────────────────────────┐
│ 4. Plugin Initialize Phase           │
│    - Config plugin: load all config  │
│    - Auth plugin: register providers │
│    - Theme plugin: initialize CSS    │
│    - BAC Runtime: discover manifests │
│    - Shell: createProjectShell()     │
└──────────────┬───────────────────────┘
               │
               ▼
┌──────────────────────────────────────┐
│ 5. Plugin Start Phase                │
│    - HTTP Pipeline: build middleware │
│    - BAC Runtime: activate + init    │
│    - HMR Plugin: start WS server     │
│    - MCP Plugin: start stdio server  │
│    - TUI Plugin: render dashboard    │
│    - Shell: initialize(kernel)       │
└──────────────┬───────────────────────┘
               │
               ▼
┌──────────────────────────────────────┐
│ 6. Server Listen                     │
│    - HTTP server on config.server.port│
│    - Health endpoints: /health, /ready│
│    - Metrics: /metrics (Prometheus)  │
└──────────────┬───────────────────────┘
               │
               ▼
         RUNNING
```

**Shutdown Sequence** (reverse order, graceful):
1. Stop accepting new connections
2. Wait for in-flight requests (configurable timeout)
3. `plugin.stop()` in reverse dependency order
4. `kernel.stop()` — close DB pools, connections
5. Exit process

---

## 8. Technology Choices

| Layer | Choice | Rationale |
|-------|--------|-----------|
| **Language** | TypeScript 5.7.x (unified) | Single version across monorepo; 5.9.3 was CLI-only anomaly |
| **Runtime** | Node.js ≥22 (ESM) | Native ESM, modern APIs, LTS |
| **Package Manager** | pnpm 9.x | Workspace support, fast installs, disk efficiency |
| **Build** | `tsc --build` (project references) | Incremental, type-safe, standard |
| **Dev Runner** | `tsx` (for CLI only) | Fast TS execution, no build step for CLI |
| **Config Validation** | Zod 3.x | Schema-first, TypeScript inference, excellent errors |
| **HTTP Primitives** | `@mosaix/http` (custom, minimal) | Zero-dep, framework-controlled, testable |
| **Middleware Pipeline** | `@mosaix/api-runtime` (custom) | Priority-based, async, composable |
| **DI Container** | `@mosaix/container` (minimal) | No reflection, explicit registration, fast |
| **Event Bus** | `@mosaix/core` (built-in) | Lightweight, typed events, sync + async |
| **File Watching** | `chokidar` (via HMR plugin) | Cross-platform, reliable, debounced |
| **WebSocket** | `ws` (via HMR plugin) | Standard, fast, RFC 6455 compliant |
| **TUI** | `ink` + `react` (via `@mosaix/command-center`) | Declarative, testable, component-based |
| **CLI Framework** | `@mosaix/cli` (custom, commander-like) | Tailored to Mosaix, plugin-aware |
| **Testing** | Vitest 3.x | Fast, ESM-native, TypeScript support |
| **Logging** | `pino` (structured JSON) | Fast, child loggers, redaction, pretty dev |
| **Metrics** | `prom-client` (Prometheus) | Standard exposition, histograms, labels |

### Dependency Policy

- **Zero external deps in `@mosaix/core`, `@mosaix/contracts`, `@mosaix/http`, `@mosaix/container`**
- **External deps only in adapter/integration packages** (`@mosaix/adapter-*`, `@mosaix/dev-server`, `@mosaix/command-center`, `@mosaix/cli`)
- **All `@mosaix/*` packages at `workspace:*` except published ones**
- **`@ijideals/*` BACs consume only `@mosaix/contracts` + approved runtime packages**

---

## 9. Migration Strategy

### Phase 1: Foundation (Week 1-2)
- [ ] Create `@mosaix/config` with `defineConfig`, Zod schemas, profile support
- [ ] Create `@mosaix/core` plugin registry + lifecycle
- [ ] Refactor `@mosaix/server` to use plugin architecture
- [ ] Unified `config/app.config.ts` replacing 5+ config files

### Phase 2: Plugin Extraction (Week 2-3)
- [ ] Extract HMR logic into `@mosaix/dev-server` plugin
- [ ] Extract MCP into `@mosaix/mcp` plugin
- [ ] Extract TUI into `@mosaix/command-center` plugin
- [ ] Extract Diagnostics into `@mosaix/cli` plugin

### Phase 3: CLI Unification (Week 3)
- [ ] Single `mosaix` binary with subcommands
- [ ] Profile system (`development`, `ci`, `production`)
- [ ] `mosaix doctor` for pre-flight checks

### Phase 4: Dev/Prod Parity (Week 4)
- [ ] Same kernel, same pipeline for both modes
- [ ] Profile-driven feature flags (HMR, TUI, MCP)
- [ ] Health/readiness endpoints in all modes

### Phase 5: Cleanup (Week 4-5)
- [ ] Remove `scripts/dev.ts`, `src/start.ts` (replaced by CLI)
- [ ] Remove DevSupervisor class (replaced by plugin orchestration)
- [ ] Consolidate TypeScript to single version (5.7.x)
- [ ] Update documentation, onboarding guides

---

## 10. Architecture Diagram

```mermaid
%%{init: {'theme': 'dark', 'themeVariables': { 'primaryColor': '#1a1a2e', 'edgeLabelBackground': '#16213e', 'tertiaryColor': '#0f3460' }}}%%
graph TB
    subgraph CLI["🖥️ CLI Interface (@mosaix/cli)"]
        CMD[mosaix dev/start/doctor]
        ARGS[Args + Profile]
        CONFIG_LOAD[Config Loader]
    end

    subgraph KERNEL["⚙️ Kernel (@mosaix/core)"]
        DI[DI Container]
        REG[Registries]
        EB[Event Bus]
        LOG[Structured Logger]
        PLUGIN_REG[Plugin Registry]
    end

    subgraph PLUGINS["🔌 Plugin System"]
        direction TB
        P_CONFIG[Config Plugin<br/>@mosaix/config]
        P_HMR[HMR Plugin<br/>@mosaix/dev-server]
        P_MCP[MCP Plugin<br/>@mosaix/mcp]
        P_TUI[TUI Plugin<br/>@mosaix/command-center]
        P_DIAG[Diagnostics Plugin<br/>@mosaix/cli]
        P_AUTH[Auth Plugin<br/>@mosaix/adapter-auth-local]
        P_THEME[Theme Plugin<br/>@mosaix/theme]
        P_BAC[BAC Runtime<br/>@mosaix/bac-runtime]
    end

    subgraph HTTP["🌐 HTTP Layer"]
        PIPE[Middleware Pipeline<br/>@mosaix/api-runtime]
        ROUTER[Router<br/>@mosaix/http]
        SHELL[Shell Module<br/>Project: src/shell/shell.ts]
        HOST[Host Handler<br/>Project: src/host.ts]
    end

    subgraph BACS["📦 BACs (@ijideals/*)"]
        BAC_COMM[commerce]
        BAC_SOL[solara]
        BAC_OTHERS[...12 more]
    end

    subgraph INFRA["🗄️ Infrastructure"]
        DB[(Database<br/>SQLite/Postgres)]
        CACHE[(Cache<br/>Redis)]
        FS[File System<br/>Watch + Assets]
    end

    CMD --> ARGS
    ARGS --> CONFIG_LOAD
    CONFIG_LOAD --> KERNEL
    
    KERNEL --> PLUGIN_REG
    PLUGIN_REG --> P_CONFIG
    PLUGIN_REG --> P_HMR
    PLUGIN_REG --> P_MCP
    PLUGIN_REG --> P_TUI
    PLUGIN_REG --> P_DIAG
    PLUGIN_REG --> P_AUTH
    PLUGIN_REG --> P_THEME
    PLUGIN_REG --> P_BAC

    P_CONFIG -->|UnifiedConfig| KERNEL
    P_BAC -->|BAC Manifests| KERNEL
    P_BAC -->|activate| PIPE
    P_BAC -->|register| ROUTER
    
    KERNEL --> PIPE
    PIPE --> ROUTER
    ROUTER --> SHELL
    SHELL --> HOST
    
    HOST -->|Static Assets| FS
    HOST -->|Auth| DB
    HOST -->|Session| CACHE
    HOST -->|BAC Routes| BACS
    
    P_HMR -.->|WS Events| EB
    P_TUI -.->|Dashboard| EB
    P_MCP -.->|stdio/HTTP| EB
    
    BACS -.->|Middlewares| PIPE
    BACS -.->|Routes| ROUTER
    
    style CLI fill:#0f3460,stroke:#e94560
    style KERNEL fill:#1a1a2e,stroke:#e94560
    style PLUGINS fill:#16213e,stroke:#0f3460
    style HTTP fill:#1a1a2e,stroke:#e94560
    style BACS fill:#16213e,stroke:#0f3460
    style INFRA fill:#0f3460,stroke:#16213e
```

---

## 11. Acceptance Criteria

| Criterion | Verification |
|-----------|--------------|
| Single entry point for dev and prod | `mosaix dev` and `mosaix start` only |
| Configuration reduced to 3 files | `config/app.config.ts`, `config/shell.config.json`, `config/bacs.json` |
| TypeScript version unified | Single `typescript` in root `package.json` |
| HMR works without DevSupervisor | `mosaix dev --no-tui` → HMR functional |
| TUI is optional plugin | `mosaix dev --no-tui` → no TUI, server runs |
| MCP is optional plugin | `mosaix dev --no-mcp` → no MCP, server runs |
| Diagnostics run pre-flight | `mosaix doctor` exits non-zero on failure |
| Profiles work | `MOSAIX_PROFILE=ci mosaix dev` → no HMR/TUI/MCP |
| Plugin load order respects deps | HMR starts after Config, before TUI |
| Graceful shutdown on SIGTERM | All plugins `stop()` called, connections drained |
| Health endpoints always work | `/health`, `/ready`, `/live` return 200 when healthy |
| BAC activation unchanged | Existing 14 BACs load without modification |
| Shell config unchanged | `shell.config.json` works without migration |

---

## 12. Open Questions

1. **WebSocket transport for HMR** — Keep `ws` or migrate to `uWebSockets.js` for performance?
2. **TUI framework** — Stay with `ink`/`react` or evaluate `blessed`/`terminal-kit` for lighter weight?
3. **Config file format** — TypeScript (`app.config.ts`) vs JSON with JSON Schema? Current: TS for type safety.
4. **Plugin discovery** — Auto-discover from `node_modules/@mosaix/*-plugin` or explicit registration only?
5. **Hot reload for config** — Watch `app.config.ts` and hot-reload non-structural changes?

---

## 13. Appendix: Current → Unified Mapping

| Current Component | Unified Equivalent | Notes |
|-------------------|-------------------|-------|
| `src/start.ts` | `mosaix start` (CLI) | Entry point moved to CLI |
| `scripts/dev.ts` | `mosaix dev` (CLI) | DevSupervisor replaced by plugin orchestration |
| `DevSupervisor` class | TUI Plugin + Process Management in Kernel | No separate process supervisor needed |
| `@mosaix/dev-server` (DevServer class) | HMR Plugin | Same event bus, plugin lifecycle |
| `@mosaix/command-center` | TUI Plugin | Same rendering, plugin lifecycle |
| `@mosaix/cli` (DevServerCliAdapter) | Diagnostics Plugin + CLI Commands | Unified pre-flight checks |
| `src/host.ts` | Project Shell Implementation | Unchanged — project owns this |
| `src/shell/shell.ts` | ShellModule Factory | Unchanged — framework/project boundary |
| `config/app.config.ts` | Unified `config/app.config.ts` | Extended with dev, plugins, env sections |
| `config/shell.config.json` | Same | No change |
| `config/bacs.json` | Same | No change |
| `.env` / `.env.local` | Same | Loaded by Config Plugin |

---

*End of Specification*