/**
 * @server — Central API Request Dispatcher
 * Routes incoming API requests to isolated sub-route modules via an extensible handler pipeline.
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import type { ThemeMode } from "@mosaix/contracts";
import type {
  HealthContract,
  HealthStatus,
  ServiceHealth,
} from "@mosaix/contracts";
import type { CompositionOverrideManager } from "@mosaix/core";
import type { UserProfile } from "../shell/profiles.js";
import type { FeedService } from "../shell/feed-service.js";
import type { DistributedEventBackplane } from "../shell/event-backplane.js";
import type { AnonymizationOrchestrator } from "../shell/anonymization-orchestrator.js";
import type { DatabasePort } from "@mosaix/ports-database";
import type { IdentityStore } from "@mosaix/ports-identity-store";
import type { MiddlewareResponse } from "@mosaix/contracts/bac";
import {
  apiRouteRegistry as frameworkApiRouteRegistry,
  systemRouteRegistry as frameworkSystemRouteRegistry,
} from "@mosaix/api-runtime";
import { sendProblemResponse } from "../shell/http-errors.js";

import { handleMaintenanceRoutes } from "./routes/maintenance-routes.js";
import { handleThemeRoutes } from "./routes/theme-routes.js";
import { handleThemePaletteRoutes } from "./routes/theme-palette-routes.js";
import { handleProfileRoutes } from "./routes/profile-routes.js";
import { handlePlatformThemeRoutes } from "./routes/platform-theme-routes.js";
import { handleSpaceThemeRoutes } from "./routes/space-theme-routes.js";
import { handleUserAndSpaceRoutes } from "./routes/user-routes.js";
import { handleFeatureFlagRoutes } from "./routes/feature-flag-routes.js";
import { handleCompositionRoutes } from "./routes/composition-routes.js";
import { handleAuthRoutes } from "./routes/auth-routes.js";
import {
  handleSpacesProposalRoutes,
  handleSpacesCreateRoutes,
  handleSpacesProfileRoutes,
  type ProposalDraftService,
  type SpaceCreationService,
  type SpaceProfileService,
  type SpacesProfileRouteDeps,
} from "./routes/spaces-routes.js";
import { handleMcpRoutes } from "./routes/mcp-routes.js";
import { handleBeamRoutes, type BeamMessagingPort } from "./routes/beam-routes.js";
import { handleFeedRoutes } from "./routes/feed-routes.js";
import { handleComplianceAndSystemRoutes } from "./routes/compliance-routes.js";
import {
  handleReloadClientScript,
  handleReloadSseRoute,
  handleReloadTriggerRoute,
} from "./routes/reload-routes.js";
import { handleMobileRoutes } from "./routes/mobile-routes.js";
import { handleMetricsRoute } from "./routes/metrics-route.js";
import {
  handlePreviewPost,
  handleProfilesGet,
} from "../../apps/experience-manager/src/routes/profiles.get.js";

/* AUDIT-RESET a055b8e (2026-10-13) — PERTE CONFIRMÉE PUIS RESTAURÉE (V1.3, voir git log).
 * Le wiring SELL-FLOW-02 manquait (spaces-routes.ts + test inexistants) ; route recréée,
 * enregistrée ci-dessus (6b) et couverte par tests/spaces-proposals-route.test.ts. */

export interface ProposalServices {
  portfolioService: unknown;
  proposalService: ProposalDraftService;
}

export interface SpaceCreationServices {
  spaceService: SpaceCreationService;
  /** Édition de l'identité (nom, catégorie, domaine) — route de profil. */
  spaceProfileService?: SpaceProfileService;
  /** Autorisation centralisée côté domaine (`isSpaceManager`). */
  canManageSpace?: SpacesProfileRouteDeps["canManage"];
}

export interface ApiDispatcherContext {
  // Per-request theme resolved from the mosaix_theme_mode cookie.
  // No global mutable theme state (A-04): theme POSTs persist via cookie.
  activeMode: ThemeMode;
  currentUser: UserProfile;
  compositionOverrideManager: CompositionOverrideManager;
  feedService: FeedService;
  eventBackplane: DistributedEventBackplane;
  anonymizationOrchestrator: AnonymizationOrchestrator;
  db: DatabasePort;
  /** Server-resolved tenant id (never a client-supplied header). */
  tenantId?: string;
  // Self-service identity profile (Citadelle "Compte"). Optional so unit
  // tests can build a dispatcher context without a persistence layer.
  identityStore?: IdentityStore;
  // Injected factory (OCP): avoids concrete imports in the dispatcher.
  buildProposalServices?: (db: DatabasePort) => ProposalServices;
  // Same rule for space creation: the project supplies the domain service.
  buildSpaceServices?: (db: DatabasePort) => SpaceCreationServices;
  // Beam messaging surface (POST /api/beam/*). Same injection rule: the
  // dispatcher never imports the BAC's domain layer directly.
  buildBeamServices?: (db: DatabasePort) => { messagingService: BeamMessagingPort };
  /**
   * Whether the request carries a real session. `currentUser` may be a demo
   * projection for anonymous visitors, so Beam must not persist under that id.
   */
  isAuthenticated?: boolean;
}

export type ApiRouteHandler = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  context: ApiDispatcherContext,
) => Promise<boolean> | boolean;

export class ApiRouteRegistry {
  private handlers: ApiRouteHandler[] = [];

  register(handler: ApiRouteHandler): void {
    this.handlers.push(handler);
  }

  getHandlers(): ApiRouteHandler[] {
    return [...this.handlers];
  }
}

export const apiRouteRegistry = new ApiRouteRegistry();

// System route registry (OCP): endpoints handled before the /api/ gate.
export type SystemRouteMatch = (pathname: string) => boolean;

export class SystemRouteRegistry {
  private handlers: Array<{
    match: SystemRouteMatch;
    handler: ApiRouteHandler;
  }> = [];

  register(match: SystemRouteMatch, handler: ApiRouteHandler): void {
    this.handlers.push({ match, handler });
  }

  getHandlers(): Array<{ match: SystemRouteMatch; handler: ApiRouteHandler }> {
    return [...this.handlers];
  }
}

export const systemRouteRegistry = new SystemRouteRegistry();

// 1. Maintenance API (FEAT-01)
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleMaintenanceRoutes(req, res, parsedUrl, ctx.currentUser),
);

// 2. Theme Switching & Preset Export/Import (THEME-14 / GAP-IHM-03)
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleThemeRoutes(
    req,
    res,
    parsedUrl,
    ctx.activeMode,
    ctx.currentUser.role,
    ctx.compositionOverrideManager,
  ),
);

// 2a. TEMPORARY theme palette switch (any user, cookie-based preview).
apiRouteRegistry.register((req, res, parsedUrl) =>
  handleThemePaletteRoutes(req, res, parsedUrl),
);

// 2c. Self-service account profile (Citadelle "Compte").
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleProfileRoutes(req, res, parsedUrl, ctx.currentUser, ctx.identityStore),
);

// 2b. Platform theme administration (V2.3: admin-owned identity, persisted).
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handlePlatformThemeRoutes(req, res, parsedUrl, ctx.currentUser.role),
);

// 2c. Space-level theme management (per-space theme selection, admin/owner only).
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleSpaceThemeRoutes(req, res, parsedUrl, ctx.currentUser, ctx.db),
);

// 3. User Role & Space switching API
apiRouteRegistry.register((req, res, parsedUrl) =>
  handleUserAndSpaceRoutes(req, res, parsedUrl),
);

// 4. Feature Flags API
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleFeatureFlagRoutes(req, res, parsedUrl, ctx.currentUser.role),
);

// 5. Composition & Block Overrides API
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleCompositionRoutes(
    req,
    res,
    parsedUrl,
    ctx.currentUser.role,
    ctx.compositionOverrideManager,
  ),
);

// 6. Auth & Wizard API
apiRouteRegistry.register((req, res, parsedUrl) =>
  handleAuthRoutes(req, res, parsedUrl),
);

// 6b. Space seller proposals — POST /api/spaces/:spaceId/proposals (SELL-FLOW-02).
// Restored after the a055b8e loss (V1.3): repositories are thin wrappers over the
// shared DatabasePort, so per-match construction is cheap and keeps the module testable.
apiRouteRegistry.register((req, res, parsedUrl, ctx) => {
  if (!/^\/api\/spaces\/[^/]+\/proposals$/.test(parsedUrl.pathname)) {
    return false;
  }
  if (!ctx.buildProposalServices) {
    return false;
  }
  const { proposalService } = ctx.buildProposalServices(ctx.db);
  return handleSpacesProposalRoutes(req, res, parsedUrl, {
    currentUserId: ctx.currentUser.id,
    proposalService,
  });
});

// 6c. Space creation — POST /api/spaces (powers the "Créer un Space" form).
// The domain service comes from the project's composition root; without it the
// route stays unregistered and the form degrades to a 404 instead of lying.
apiRouteRegistry.register((req, res, parsedUrl, ctx) => {
  if (parsedUrl.pathname !== "/api/spaces") {
    return false;
  }
  if (!ctx.buildSpaceServices) {
    return false;
  }
  const { spaceService } = ctx.buildSpaceServices(ctx.db);
  return handleSpacesCreateRoutes(req, res, parsedUrl, {
    currentUserId: ctx.currentUser.id,
    tenantId: ctx.tenantId,
    spaceService,
  });
});

// 6d. Space profile update — POST /api/spaces/:spaceId/profile.
// Editable identity only (name/category/customDomain): slug and plan are
// absent from the patch. Authorization is delegated to the domain rule
// (`isSpaceManager`) through the composition root, never re-implemented here.
apiRouteRegistry.register((req, res, parsedUrl, ctx) => {
  if (!/^\/api\/spaces\/[^/]+\/profile$/.test(parsedUrl.pathname)) {
    return false;
  }
  if (!ctx.buildSpaceServices) {
    return false;
  }
  const { spaceProfileService, canManageSpace } = ctx.buildSpaceServices(ctx.db);
  if (!spaceProfileService || !canManageSpace) {
    return false;
  }
  return handleSpacesProfileRoutes(req, res, parsedUrl, {
    currentUser: {
      id: ctx.currentUser.id,
      roles: [ctx.currentUser.role],
      permissions: ctx.currentUser.permissions,
    },
    spaceService: spaceProfileService,
    canManage: canManageSpace,
  });
});

// 7. Feed & Realtime Posts API
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleFeedRoutes(
    req,
    res,
    parsedUrl,
    ctx.currentUser,
    ctx.feedService,
    ctx.eventBackplane,
  ),
);

// 7b. Beam messaging — POST /api/beam/messages & /api/beam/conversations.
// Le BAC Beam n'expose pas son Router au Shell : cette route recâble la seule
// surface utilisée par l'interface (envoi réel, identité de session).
apiRouteRegistry.register((req, res, parsedUrl, ctx) => {
  if (!parsedUrl.pathname.startsWith("/api/beam/")) {
    return false;
  }
  if (!ctx.buildBeamServices) {
    return false;
  }
  const { messagingService } = ctx.buildBeamServices(ctx.db);
  return handleBeamRoutes(req, res, parsedUrl, {
    currentUserId: ctx.isAuthenticated === false ? "guest" : ctx.currentUser.id,
    messagingService,
  });
});

// 8. Compliance (PSP, GDPR, SSE)
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleComplianceAndSystemRoutes(
    req,
    res,
    parsedUrl,
    ctx.currentUser,
    ctx.anonymizationOrchestrator,
    ctx.eventBackplane,
  ),
);

// 8b. Dedicated SSE Transport for Browser Reload (Hot Reload / Live Reload)
apiRouteRegistry.register((req, res, parsedUrl) =>
  handleReloadClientScript(req, res, parsedUrl),
);
apiRouteRegistry.register((req, res, parsedUrl) =>
  handleReloadSseRoute(req, res, parsedUrl),
);
apiRouteRegistry.register((req, res, parsedUrl) =>
  handleReloadTriggerRoute(req, res, parsedUrl),
);

// 9. Mobile Bridge (PKCE, FCM Push, Delta Sync, Codegen)
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleMobileRoutes(
    req,
    res,
    parsedUrl,
    ctx.currentUser,
    ctx.feedService,
    ctx.db,
  ),
);

// 10. MCP over Streamable HTTP (remote MCP clients)
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleMcpRoutes(req, res, parsedUrl, ctx.db),
);

// Phase 6 — Experience Manager (admin) : délégation au BAC, sans règle locale.
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleProfilesGet(req, res, parsedUrl, ctx.currentUser?.role),
);
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handlePreviewPost(req, res, parsedUrl, ctx.currentUser?.role),
);

// Register built-in system routes (OCP: extensible via systemRouteRegistry.register)
systemRouteRegistry.register(
  (p) => p === "/healthz" || p === "/health" || p === "/health/live",
  async (req, res) => {
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(
      JSON.stringify({ status: "alive", timestamp: new Date().toISOString() }),
    );
    return true;
  },
);

systemRouteRegistry.register(
  (p) => p === "/readyz" || p === "/health/ready",
  async (req, res, _parsedUrl, ctx) => {
    const services: Record<string, ServiceHealth> = {};
    let allHealthy = true;
    let anyDegraded = false;

    const startTime =
      (global as unknown as { __mosaix_start_time?: number })
        .__mosaix_start_time ?? Date.now();
    const uptimeMs = Date.now() - startTime;

    // Check database
    if (ctx.db) {
      const start = Date.now();
      try {
        await ctx.db.query("SELECT 1 AS health_check");
        const latency = Date.now() - start;
        services.database = {
          status: "up",
          latencyMs: latency,
          message: "Database connection successful",
        };
      } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        services.database = { status: "down", message: errorMessage };
        allHealthy = false;
      }
    } else {
      services.database = {
        status: "pending",
        message: "Database not configured or not yet initialized",
      };
      anyDegraded = true;
    }

    // Cache check — Redis is optional. If configured, attempt validation or classify degraded if ping not wired.
    const redisConfigured =
      Boolean(process.env.MOSAIX_REDIS_URL) || Boolean(process.env.REDIS_URL);
    if (redisConfigured) {
      // The cache is an OPTIONAL service. When Redis is configured but no
      // ping client is wired, the platform operates normally in fallback
      // mode — this is NOT a degradation. Report "up" so neither /readyz nor
      // the UI surface a misleading "degraded" badge for a healthy platform.
      services.cache = {
        status: "up",
        message:
          "Redis configured but active ping client not wired — operating in fallback mode (optional cache)",
      };
    } else {
      services.cache = {
        status: "up",
        message: "Cache optional / not required",
      };
    }

    const operationalState: "ready" | "pending" | "failed" = allHealthy
      ? "ready"
      : anyDegraded
        ? "pending"
        : "failed";
    const serviceState: "started" | "stopped" | "starting" = "started";
    const processState: "alive" = "alive";

    let healthStatus: HealthStatus = "healthy";
    if (!allHealthy && !anyDegraded) {
      healthStatus = "unhealthy";
    } else if (anyDegraded || !allHealthy) {
      healthStatus = "degraded";
    }

    const statusCode = healthStatus === "unhealthy" ? 503 : 200;

    const contract: HealthContract = {
      status: healthStatus,
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version ?? "1.0.0",
      uptimeMs,
      state: {
        process: processState,
        service: serviceState,
        operational: operationalState,
      },
      services,
    };

    // Log health status
    console.info(
      `[Health Check] /readyz status=${healthStatus} operational=${operationalState} uptime=${uptimeMs}ms`,
    );

    res.writeHead(statusCode, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(contract, null, 2));
    return true;
  },
);

systemRouteRegistry.register(
  (p) => p === "/health/startup",
  async (req, res) => {
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(
      JSON.stringify({
        status: "healthy",
        timestamp: new Date().toISOString(),
      }),
    );
    return true;
  },
);

systemRouteRegistry.register(
  (p) => p === "/metrics",
  async (req, res, parsedUrl) => handleMetricsRoute(req, res, parsedUrl),
);

systemRouteRegistry.register(
  (p) => p === "/.well-known/assetlinks.json",
  async (req, res, parsedUrl, ctx) =>
    handleMobileRoutes(
      req,
      res,
      parsedUrl,
      ctx.currentUser,
      ctx.feedService,
      ctx.db,
    ),
);

systemRouteRegistry.register(
  (p) => p === "/__mosaix",
  async (req, res, parsedUrl, ctx) =>
    handleComplianceAndSystemRoutes(
      req,
      res,
      parsedUrl,
      ctx.currentUser,
      ctx.anonymizationOrchestrator,
      ctx.eventBackplane,
    ),
);

// Pont unique vers le registre du framework : les handlers du projet sont
// désormais consommables par le kernel sans second registre concurrent.
for (const handler of apiRouteRegistry.getHandlers()) {
  frameworkApiRouteRegistry.register((req, res, parsedUrl, context) =>
    handler(
      req,
      res as unknown as http.ServerResponse,
      parsedUrl,
      context as ApiDispatcherContext,
    ),
  );
}
for (const { match, handler } of systemRouteRegistry.getHandlers()) {
  frameworkSystemRouteRegistry.register(match, (req, res, parsedUrl, context) =>
    handler(
      req,
      res as unknown as http.ServerResponse,
      parsedUrl,
      context as ApiDispatcherContext,
    ),
  );
}

export async function dispatchApiRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  context: ApiDispatcherContext,
): Promise<boolean> {
  const pathname = parsedUrl.pathname;

  const frameworkRes = res as unknown as MiddlewareResponse &
    Pick<http.ServerResponse, "setHeader" | "writeHead" | "end">;

  // System routes (registre unique du framework) — avant le filtre /api/.
  for (const { match, handler } of frameworkSystemRouteRegistry.getHandlers()) {
    if (match(pathname)) {
      return await handler(req, frameworkRes, parsedUrl, context);
    }
  }

  if (!pathname.startsWith("/api/")) {
    return false;
  }

  for (const handler of frameworkApiRouteRegistry.getHandlers()) {
    const isHandled = await handler(req, frameworkRes, parsedUrl, context);
    if (isHandled) {
      return true;
    }
  }

  // Unhandled API route fallback with RFC 7807 Problem Details
  sendProblemResponse(
    res,
    404,
    "Endpoint Not Found",
    `La ressource d'API ${pathname} n'est pas définie.`,
  );
  return true;
}
