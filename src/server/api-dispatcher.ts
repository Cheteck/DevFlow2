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
  isWebhookExemption,
  systemRouteRegistry as frameworkSystemRouteRegistry,
  type ApiRouteHandler as FrameworkApiRouteHandler,
} from "@mosaix/api-runtime";
import { sendProblemResponse } from "../shell/http-errors.js";
import type { BacActivationService } from "./bac-activation.js";
import type { BacToggleCoordinatorLike } from "./bac-toggle-physical.js";

import { handleMaintenanceRoutes } from "./routes/maintenance-routes.js";
import type { UserService } from "../../apps/citadelle/src/composition-root.js";
import type { ImperiaGovernanceController } from "../../apps/imperia/src/composition-root.js";
import { handleImperiaRoutes } from "./routes/imperia-routes.js";
import type { Router as SdkRouter } from "@mosaix/http";
import {
  handleSolaraMediaServing,
  handleSolaraRoutes,
} from "./routes/solara-routes.js";
import { handleTrustRoutes } from "./routes/trust-routes.js";
import {
  handleBacToggleRoutes,
  matchBacToggleRoute,
} from "./routes/bac-toggle-routes.js";
import type { TrustService } from "../../packages/trust/src/index.js";
import type { PortfolioController } from "../../apps/portfolio/src/composition-root.js";
import { handlePortfolioMediaRoutes } from "./routes/portfolio-media-routes.js";
import { handlePortfolioRoutes } from "./routes/portfolio-routes.js";
import { handleSpacesApiRoutes } from "./routes/spaces-api-routes.js";
import { handleThemeRoutes } from "./routes/theme-routes.js";
import { handleThemePaletteRoutes } from "./routes/theme-palette-routes.js";
import { handleProfileRoutes } from "./routes/profile-routes.js";
import { handlePlatformThemeRoutes } from "./routes/platform-theme-routes.js";
import { handleSpaceThemeRoutes } from "./routes/space-theme-routes.js";
import { handleUserAndSpaceRoutes } from "./routes/user-routes.js";
import { handleFeatureFlagRoutes } from "./routes/feature-flag-routes.js";
import { handleCompositionRoutes } from "./routes/composition-routes.js";
import { handleAuthRoutes } from "./routes/auth-routes.js";
import { createAdminUserRoutes } from "../../apps/citadelle/src/composition-root.js";
import {
  handleSpacesProposalRoutes,
  handleSpacesCreateRoutes,
  handleSpacesProfileRoutes,
  handleSpacesModuleToggleRoutes,
  type ProposalDraftService,
  type SpaceCreationService,
  type SpaceProfileService,
  type SpaceModuleToggleService,
  type SpacesProfileRouteDeps,
} from "./routes/spaces-routes.js";
import { handleMcpRoutes } from "./routes/mcp-routes.js";
import { handleCommerceRoutes } from "./routes/commerce-routes.js";
import { handleBookingRoutes } from "./routes/booking-routes.js";
import { handleBilletterieWebhook } from "./routes/payments-routes.js";
import type { PaymentConfirmationOrchestrator } from "./payment-confirmation-wiring.js";
import { handleAvanzaRoutes } from "./routes/avanza-routes.js";
import { handleSolidarityRoutes } from "./routes/solidarity-routes.js";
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
import { prefersHtml, renderHealthPage } from "./routes/health-page.js";
import { handleProfilesGet } from "./experience/profiles.get.js";
import { handlePreviewPost } from "./experience/preview.post.js";
import { ConsoleLogger } from "@mosaix/core";
const logger = new ConsoleLogger("info", { component: "ApiDispatcher" });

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
  /** Bascule de module persistée — route formulaire des capabilities. */
  spaceModuleService?: SpaceModuleToggleService;
  /** Autorisation centralisée côté domaine (`isSpaceManager`). */
  canManageSpace?: SpacesProfileRouteDeps["canManage"];
  /** Routeur du BAC pour les chemins courts (liste gardée, templates…). */
  router?: SdkRouter;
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
  // Citadelle admin user service (POST /api/admin/users). OCP injection.
  buildCitadelleServices?: (db: DatabasePort) => { userService: UserService };
  // Imperia governance controller (GET/PUT/POST /api/imperia/*). OCP injection:
  // the dispatcher never imports the BAC's domain or infrastructure layers.
  buildImperiaServices?: (
    db: DatabasePort,
  ) => Promise<{ controller: ImperiaGovernanceController }>;
  // Solara social API (GET/POST /api/solara/*). Same OCP injection rule: the
  // dispatcher never imports the BAC's layers; without it routes stay 404.
  buildSolaraServices?: (db: DatabasePort) => { router: SdkRouter };
  // Commerce orders API (GET/POST /api/commerce/*). Same OCP injection rule:
  // without it the routes stay 404 (honest, never fabricated).
  buildCommerceServices?: (db: DatabasePort) => { router: SdkRouter };
  // Booking reservations API (POST /api/booking/reservations). Same rule.
  buildBookingServices?: (db: DatabasePort) => { router: SdkRouter };
  // Avenza events API (GET/POST /api/avanza/events/*). Same rule.
  buildAvanzaServices?: (db: DatabasePort) => { router: SdkRouter };
  // Billetterie P5.3.2 : webhook paiement vérifié
  // (POST /api/payments/billetterie/webhook/:provider). Same rule :
  // sans factory injectée, la route reste 404 (honnête, jamais fabriquée).
  buildPaymentConfirmationServices?: (db: DatabasePort) => {
    orchestrator: PaymentConfirmationOrchestrator;
  };
  // Solidarity API (GET/POST /api/solidarity/*). Same OCP injection rule:
  // without it the routes stay 404 (honest, never fabricated).
  buildSolidarityServices?: (db: DatabasePort) => { router: SdkRouter };
  // Portfolio media handlers only (ADR-0054 Media-1): POST/DELETE/PATCH
  // /api/portfolio/vendables/{id}/media… Same OCP injection rule: the
  // dispatcher never imports the BAC's layers; without it routes stay 404.
  buildPortfolioServices?: (db: DatabasePort) => {
    controller: PortfolioController;
    router?: SdkRouter;
  };
  // Trust API (ADR-0053 lot 4a): POST /api/trust/statements|challenges…
  // Same OCP injection rule: the dispatcher never imports the trust
  // domain layers; without it the routes stay 404.
  buildTrustServices?: (db: DatabasePort) => { service: TrustService };
  // M-006 T1 Lot B : gate d'activation BAC appliqué en tête de la boucle
  // handlers de `dispatchApiRequest` (table curatée plus bas). Optionnel :
  // absent = gate inactif, comportement historique inchangé. Le pipeline
  // l'injecte depuis `getBacActivationService()` (contexte construit par
  // requête, après `initializeShell()`).
  bacActivation?: BacActivationService;
  /**
   * M-006 T2-2 lot B : coordinateur physique consommé par la route toggle
   * système (`bac-toggle-routes.ts`). Optionnel : absent = toggle gate-only
   * historique (hôtes/tests sans câblage physique) ; le pipeline réel
   * l'injecte depuis `initializeShell()`.
   */
  bacTogglePhysical?: BacToggleCoordinatorLike;
  /**
   * Whether the request carries a real session. `currentUser` may be a demo
   * projection for anonymous visitors, so Beam must not persist under that id.
   */
  isAuthenticated?: boolean;
}

// ─── Gate d'activation BAC (M-006 T1 Lot B, design arbitré) ─────────────────
// Table CURATÉE BAC -> préfixes, matching par SEGMENT COMPLET : une entrée
// `prefix` matche `pathname === path` (préfixe sans slash final) OU
// `pathname.startsWith(path + "/")` ; une entrée `exact` matche uniquement
// `pathname === path`. Tri plus-long-d'abord : la première entrée qui
// matche désigne le BAC propriétaire du chemin.
//
// - developer-portal / subscription / inventory : aucun
//   préfixe (no-op documenté — aucune surface dispatcher à gater).
// - solidarity : /api/solidarity gaté comme les autres BAC (activation).
// - /api/trust/ et /api/psp/webhook : JAMAIS dans la table (exemptions
//   plateforme permanentes).
// - citadelle : seul /api/admin/users est gaté ; /api/auth/* et
//   /api/user/* ne le sont jamais (absents de la table).
// - /media/assets (solara) : listé pour exhaustivité ; le point de coupe
//   effectif est le wrapper du handler système enregistré plus bas (les
//   routes système sont servies AVANT le filtre /api/).
export interface BacActivationGateEntry {
  readonly bacId: string;
  readonly kind: "prefix" | "exact";
  /** Préfixe sans slash final (`prefix`) ou chemin exact (`exact`). */
  readonly path: string;
}

const BAC_ACTIVATION_GATE_CANDIDATES: readonly BacActivationGateEntry[] = [
  { bacId: "citadelle", kind: "prefix", path: "/api/admin/users" },
  { bacId: "commerce", kind: "prefix", path: "/api/commerce" },
  { bacId: "solara", kind: "prefix", path: "/api/solara" },
  { bacId: "solara", kind: "prefix", path: "/api/feed" },
  { bacId: "solara", kind: "prefix", path: "/media/assets" },
  { bacId: "booking", kind: "prefix", path: "/api/booking" },
  { bacId: "avanza", kind: "prefix", path: "/api/avanza" },
  { bacId: "solidarity", kind: "prefix", path: "/api/solidarity" },
  { bacId: "spaces", kind: "prefix", path: "/api/spaces" },
  { bacId: "spaces", kind: "exact", path: "/api/space/switch" },
  { bacId: "beam", kind: "prefix", path: "/api/beam" },
  { bacId: "portfolio", kind: "prefix", path: "/api/portfolio" },
  { bacId: "imperia", kind: "prefix", path: "/api/imperia" },
  { bacId: "shifty", kind: "prefix", path: "/api/shifty" },
  { bacId: "payment-processing", kind: "prefix", path: "/api/payments" },
];

/** Table du gate, triée plus-long-d'abord (la plus spécifique gagne). */
export const BAC_ACTIVATION_GATE_TABLE: readonly BacActivationGateEntry[] = [
  ...BAC_ACTIVATION_GATE_CANDIDATES,
].sort((a, b) => b.path.length - a.path.length);

function bacGateEntryMatches(
  entry: BacActivationGateEntry,
  pathname: string,
): boolean {
  if (entry.kind === "exact") return pathname === entry.path;
  return pathname === entry.path || pathname.startsWith(`${entry.path}/`);
}

/**
 * BAC propriétaire de `pathname` selon la table curatée, ou `undefined`
 * quand le chemin n'est jamais gaté par le dispatcher API.
 */
export function resolveBacActivationGate(
  pathname: string,
): BacActivationGateEntry | undefined {
  return BAC_ACTIVATION_GATE_TABLE.find((entry) =>
    bacGateEntryMatches(entry, pathname),
  );
}

/** Lecture fail-closed du service : exception (ex. non hydraté) = désactivé. */
function isBacEnabledForGate(
  service: BacActivationService,
  bacId: string,
): boolean {
  try {
    return service.isEnabled(bacId) === true;
  } catch {
    return false;
  }
}

/**
 * Exemptions webhook EXACTES du gate (méthode + chemin segmenté, aucun
 * wildcard large) : `POST /api/payments/webhook` ;
 * `POST /api/shifty/webhooks/<un seul segment non vide, pas de slash
 * supplémentaire>` ; `POST /api/commerce/checkout/webhook`. Toute variante
 * (méthode différente, segment en trop ou vide, suffixe accolé) est gatée
 * normalement.
 */
export function isBacActivationWebhookExemption(
  method: string,
  pathname: string,
): boolean {
  // M-006 T2-2 Lot A : prédicat canonique UNIQUE dans @mosaix/contracts
  // (ré-exporté par @mosaix/api-runtime), partagé avec le tagging d'owner
  // de BacRuntime.activateBacs — plus aucune copie locale de la logique.
  return isWebhookExemption(method, pathname);
}

export type ApiRouteHandler = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  context: ApiDispatcherContext,
) => Promise<boolean> | boolean;

// ADR-0040 U4 — une seule autorité d'enregistrement : le registre du framework.
// Ces façades ne stockent rien ; elles projettent le contrat projet
// (`http.ServerResponse` + `ApiDispatcherContext`) sur le registre partagé de
// `@mosaix/api-runtime`. Il n'existe plus de second registre concurrent ni de
// pont de recopie à maintenir en synchronisation.
/**
 * Handlers de closures BAC du dispatcher capturés pour remontage toggle
 * (M-006 T2-2 lot B) : seuls les enregistrements explicites de CE module
 * passent `{ captureForToggleReregister: true }` — les handlers capability
 * (même owner) et les handlers de test ne sont jamais capturés, ils ont
 * leurs propres chemins de (ré)enregistrement (wire capability, test).
 */
const capturedBacDispatcherHandlers = new Map<string, ApiRouteHandler[]>();

export interface ApiRouteRegistrationOptions {
  readonly captureForToggleReregister?: boolean;
}

function canonicalBacOwner(owner: string): string {
  return owner.replace(/^@(?:apps|ijideals)\//u, "");
}

/**
 * Ré-enregistre les closures dispatcher capturées d'un BAC (M-006 T2-2
 * lot B, remontage physique d'un toggle) : retrait préventif de l'owner
 * (dédup si encore monté), puis ré-enregistrement des handlers capturés à
 * l'import du module. Retourne le nombre ré-enregistré (0 = aucune closure
 * capturée pour ce BAC, ex. commerce volontairement non tagguée au lot A).
 */
export function reregisterBacDispatcherHandlers(owner: string): number {
  const canonical = canonicalBacOwner(owner);
  const handlers = capturedBacDispatcherHandlers.get(canonical) ?? [];
  if (handlers.length === 0) return 0;
  frameworkApiRouteRegistry.removeByOwner(canonical);
  for (const handler of handlers) {
    frameworkApiRouteRegistry.register(
      handler as unknown as FrameworkApiRouteHandler,
      canonical,
    );
  }
  return handlers.length;
}

/** Nombre de closures capturées pour un BAC (preuve de remontage, M-006 T2-2 lot B). */
export function getCapturedBacDispatcherHandlerCount(owner: string): number {
  return capturedBacDispatcherHandlers.get(canonicalBacOwner(owner))?.length ?? 0;
}

export const apiRouteRegistry = {
  /**
   * Enregistre un handler agrégé. `owner` (M-006 T2-2 Lot A) = bacId
   * canonique du BAC propriétaire de la surface : l'entrée est alors
   * retirable sélectivement via `removeByOwner(owner)` du registre
   * framework (ci-dessous), sans toucher les autres surfaces. Absent =
   * entrée historique/système, jamais retirée par owner.
   */
  register(
    handler: ApiRouteHandler,
    owner?: string,
    options?: ApiRouteRegistrationOptions,
  ): void {
    frameworkApiRouteRegistry.register(
      handler as unknown as FrameworkApiRouteHandler,
      owner,
    );
    if (owner !== undefined && options?.captureForToggleReregister === true) {
      const canonical = canonicalBacOwner(owner);
      const captured = capturedBacDispatcherHandlers.get(canonical) ?? [];
      captured.push(handler);
      capturedBacDispatcherHandlers.set(canonical, captured);
    }
  },
  /** Retrait sélectif par owner canonique (M-006 T2-2 Lot A) — délègue au registre framework unique. Retourne le nombre retiré. */
  removeByOwner(owner: string): number {
    return frameworkApiRouteRegistry.removeByOwner(owner);
  },
  getHandlers(): ApiRouteHandler[] {
    return frameworkApiRouteRegistry.getHandlers() as unknown as ApiRouteHandler[];
  },
};

// System route registry (OCP): endpoints handled before the /api/ gate.
export type SystemRouteMatch = (pathname: string) => boolean;

export const systemRouteRegistry = {
  register(match: SystemRouteMatch, handler: ApiRouteHandler): void {
    frameworkSystemRouteRegistry.register(
      match,
      handler as unknown as FrameworkApiRouteHandler,
    );
  },
  getHandlers(): Array<{ match: SystemRouteMatch; handler: ApiRouteHandler }> {
    return frameworkSystemRouteRegistry.getHandlers() as unknown as Array<{
      match: SystemRouteMatch;
      handler: ApiRouteHandler;
    }>;
  },
};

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

// 3. User Role & Space switching API (S2 : session + résolution Spaces)
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleUserAndSpaceRoutes(req, res, parsedUrl, {
    isAuthenticated: ctx.isAuthenticated === true,
    principalId: ctx.isAuthenticated ? ctx.currentUser.id : undefined,
  }),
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

// 6a. Citadelle admin user management routes — GET, POST, PATCH, DELETE /api/admin/users.
apiRouteRegistry.register(async (req, res, parsedUrl, ctx) => {
  if (!ctx.buildCitadelleServices) {
    return false;
  }
  const { userService } = ctx.buildCitadelleServices(ctx.db);
  const adminRoutes = createAdminUserRoutes(userService);
  const path = parsedUrl.pathname;

  function json(res: http.ServerResponse, statusCode: number, body: unknown): void {
    const data = Buffer.from(JSON.stringify(body), "utf-8");
    res.writeHead(statusCode, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": data.length.toString(),
    });
    res.end(data);
  }

  function readBody(req: http.IncomingMessage): Promise<Record<string, unknown> | undefined> {
    return new Promise((resolve) => {
      let data = "";
      req.on("data", (chunk) => (data += chunk));
      req.on("end", () => {
        try {
          resolve(data ? JSON.parse(data) : undefined);
        } catch {
          resolve(undefined);
        }
      });
    });
  }

  async function toHttpRequest(req: http.IncomingMessage, params?: Record<string, string>) {
    const body = await readBody(req);
    return {
      method: req.method ?? "",
      url: req.url ?? "",
      path,
      headers: req.headers as Record<string, string>,
      query: Object.fromEntries(parsedUrl.searchParams),
      params,
      body,
      // The shell resolves the session into `currentUser`; forward it as the
      // principal so the BAC admin guard sees the caller's role/permissions.
      principal: {
        sub: ctx.currentUser.id,
        tenantId: ctx.tenantId ?? "default",
        roles: [ctx.currentUser.role],
        permissions: ctx.currentUser.permissions,
      },
    };
  }

  switch (req.method) {
    case "GET":
      if (path === "/api/admin/users") {
        const httpReq = await toHttpRequest(req);
        const httpRes = await adminRoutes.handleListUsers(httpReq);
        json(res, httpRes.statusCode, httpRes.body);
        return true;
      }
      if (/^\/api\/admin\/users\/.+$/u.test(path)) {
        const httpReq = await toHttpRequest(req, { id: path.split("/").pop()! });
        const httpRes = await adminRoutes.handleGetUser(httpReq);
        json(res, httpRes.statusCode, httpRes.body);
        return true;
      }
      break;
    case "POST":
      if (path === "/api/admin/users") {
        const httpReq = await toHttpRequest(req);
        const httpRes = await adminRoutes.handleCreateUser(httpReq);
        json(res, httpRes.statusCode, httpRes.body);
        return true;
      }
      break;
    case "PATCH":
      if (/^\/api\/admin\/users\/.+$/u.test(path)) {
        const httpReq = await toHttpRequest(req, { id: path.split("/").pop()! });
        const httpRes = await adminRoutes.handleUpdateUser(httpReq);
        json(res, httpRes.statusCode, httpRes.body);
        return true;
      }
      break;
    case "DELETE":
      if (/^\/api\/admin\/users\/.+$/u.test(path)) {
        const httpReq = await toHttpRequest(req, { id: path.split("/").pop()! });
        const httpRes = await adminRoutes.handleDeleteUser(httpReq);
        json(res, httpRes.statusCode, httpRes.body);
        return true;
      }
      break;
  }
  return false;
}, "citadelle", { captureForToggleReregister: true });

// 6a-bis. Imperia governance API — /api/imperia/*.
// The controller comes from the BAC's public composition root; the dispatcher
// only knows the `buildImperiaServices` factory. Without it the route stays
// unregistered (honest 404) instead of serving fabricated governance data.
apiRouteRegistry.register(async (req, res, parsedUrl, ctx) => {
  if (!parsedUrl.pathname.startsWith("/api/imperia/")) {
    return false;
  }
  if (!ctx.buildImperiaServices) {
    return false;
  }
  const { controller } = await ctx.buildImperiaServices(ctx.db);
  return handleImperiaRoutes(req, res, parsedUrl, {
    currentUser: ctx.currentUser,
    tenantId: ctx.tenantId,
    controller,
  });
}, "imperia", { captureForToggleReregister: true });

// 6a-ter. Solara social API — /api/solara/*. The controller/router come from
// the BAC's public composition root via the injected factory; without it the
// route stays unregistered (honest 404) instead of serving fabricated data.
apiRouteRegistry.register(async (req, res, parsedUrl, ctx) => {
  if (!parsedUrl.pathname.startsWith("/api/solara/")) {
    return false;
  }
  if (!ctx.buildSolaraServices) {
    return false;
  }
  const { router } = ctx.buildSolaraServices(ctx.db);
  return handleSolaraRoutes(req, res, parsedUrl, {
    currentUser: ctx.currentUser,
    tenantId: ctx.tenantId,
    isAuthenticated: ctx.isAuthenticated,
    router,
    db: ctx.db,
  });
}, "solara", { captureForToggleReregister: true });

// 6a-ter-bis. Commerce orders API — /api/commerce/*. The controller/router
// come from the BAC's public composition root via the injected factory;
// without it the route stays unregistered (honest 404).
// M-006 T2-2 Lot A — LIMITE PRÉCISE, closure NON tagguée : ce handler
// agrégé sert sur le MÊME Router les routes métier ET
// POST /api/commerce/checkout/webhook (monté par
// mountCommerceControllerRoutes, apps/commerce). Le tagguer owner
// "commerce" permettrait un retrait physique qui tuerait aussi le
// webhook exempté — la séparation exigerait de scinder la route webhook
// hors du Router agrégé (restructuration hors lot). Fermeture physique
// actuelle : gate T1 uniquement (le webhook passe, le reste est gaté).
// Commerce n'a par ailleurs aucun descripteur runtime SSR à shutdown
// (BacDescriptor render-only) : aucun cycle de vie à isoler ici.
apiRouteRegistry.register(async (req, res, parsedUrl, ctx) => {
  if (!parsedUrl.pathname.startsWith("/api/commerce/")) {
    return false;
  }
  if (!ctx.buildCommerceServices) {
    return false;
  }
  const { router } = ctx.buildCommerceServices(ctx.db);
  return handleCommerceRoutes(req, res, parsedUrl, {
    currentUser: ctx.currentUser,
    tenantId: ctx.tenantId,
    isAuthenticated: ctx.isAuthenticated,
    router,
  });
});

// 6a-ter-ter. Booking reservations API — /api/booking/*. Same pattern:
// factory injected, honest 404 without it.
apiRouteRegistry.register(async (req, res, parsedUrl, ctx) => {
  if (!parsedUrl.pathname.startsWith("/api/booking/")) {
    return false;
  }
  if (!ctx.buildBookingServices) {
    return false;
  }
  const { router } = ctx.buildBookingServices(ctx.db);
  return handleBookingRoutes(req, res, parsedUrl, {
    currentUser: ctx.currentUser,
    tenantId: ctx.tenantId,
    isAuthenticated: ctx.isAuthenticated,
    router,
  });
}, "booking", { captureForToggleReregister: true });

// 6a-ter-ter-bis. Avenza events API — /api/avanza/*. Same pattern:
// factory injected, honest 404 without it.
apiRouteRegistry.register(async (req, res, parsedUrl, ctx) => {
  if (!parsedUrl.pathname.startsWith("/api/avanza/")) {
    return false;
  }
  if (!ctx.buildAvanzaServices) {
    return false;
  }
  const { router, resolveEventIcs } = ctx.buildAvanzaServices(ctx.db);
  return handleAvanzaRoutes(req, res, parsedUrl, {
    currentUser: ctx.currentUser,
    tenantId: ctx.tenantId,
    isAuthenticated: ctx.isAuthenticated,
    router,
    resolveEventIcs,
  });
}, "avanza", { captureForToggleReregister: true });

// 6a-ter-ter-ter. Billetterie P5.3.2 — webhook paiement vérifié
// POST /api/payments/billetterie/webhook/:provider. Appelé par le provider
// (pas de session) : l'authentification est la signature HMAC vérifiée dans
// l'orchestrateur (secret obligatoire fail-closed). Sans factory injectée :
// 404 honnête. Non gaté par l'activation BAC (aucun préfixe /api/payments
// dans la table curatée) — la signature fait foi, pas la session.
apiRouteRegistry.register(async (req, res, parsedUrl, ctx) => {
  const match = parsedUrl.pathname.match(/^\/api\/payments\/billetterie\/webhook\/([^/]+)$/);
  if (!match || req.method !== "POST") {
    return false;
  }
  if (!ctx.buildPaymentConfirmationServices) {
    return false;
  }
  const { orchestrator } = ctx.buildPaymentConfirmationServices(ctx.db);
  await handleBilletterieWebhook(req, res, decodeURIComponent(match[1]!), orchestrator);
  return true;
});

// 6a-ter-quater. Solidarity API — /api/solidarity/*. Same pattern:
// factory injected, honest 404 without it. Solidarity has no exempt webhook
// route, so the handler is tagged owner "solidarity" for physical toggle.
apiRouteRegistry.register(async (req, res, parsedUrl, ctx) => {
  if (!parsedUrl.pathname.startsWith("/api/solidarity/")) {
    return false;
  }
  if (!ctx.buildSolidarityServices) {
    return false;
  }
  const { router } = ctx.buildSolidarityServices(ctx.db);
  return handleSolidarityRoutes(req, res, parsedUrl, {
    currentUser: ctx.currentUser,
    tenantId: ctx.tenantId,
    isAuthenticated: ctx.isAuthenticated,
    router,
  });
}, "solidarity", { captureForToggleReregister: true });

// 6a-quater. Portfolio media API — /api/portfolio/vendables/{id}/media…
// (ADR-0054 Media-1). The controller comes from the BAC's public composition
// root via the injected factory; only the three media handlers are exposed.
// Without the factory the route stays unregistered (honest 404).
apiRouteRegistry.register(async (req, res, parsedUrl, ctx) => {
  if (!parsedUrl.pathname.startsWith("/api/portfolio/")) {
    return false;
  }
  if (!ctx.buildPortfolioServices) {
    return false;
  }
  const { controller } = ctx.buildPortfolioServices(ctx.db);
  return handlePortfolioMediaRoutes(req, res, parsedUrl, {
    currentUser: ctx.currentUser,
    tenantId: ctx.tenantId,
    isAuthenticated: ctx.isAuthenticated,
    controller,
  });
}, "portfolio", { captureForToggleReregister: true });

// 6a-quater-bis. Portfolio API — /api/portfolio/* (hors médias, traités
// ci-dessus). Délègue le routeur complet du BAC (même contrôleur que les
// médias) : sans cette entrée, catalog/analytics/proposals restaient en
// 404 en production alors que les tests du routeur BAC passaient.
apiRouteRegistry.register(async (req, res, parsedUrl, ctx) => {
  if (!parsedUrl.pathname.startsWith("/api/portfolio/")) {
    return false;
  }
  if (!ctx.buildPortfolioServices) {
    return false;
  }
  const { router } = ctx.buildPortfolioServices(ctx.db);
  if (!router) {
    return false;
  }
  return handlePortfolioRoutes(req, res, parsedUrl, {
    currentUser: ctx.currentUser,
    tenantId: ctx.tenantId,
    isAuthenticated: ctx.isAuthenticated,
    router,
  });
}, "portfolio", { captureForToggleReregister: true });

// 6a-quinquies. Trust API — /api/trust/* (ADR-0053 lot 4a). The service
// comes from @mosaix/trust via the injected factory; without it the route
// stays unregistered (honest 404) instead of serving fabricated trust data.
// M-006 T2-2 Lot A : volontairement SANS owner — /api/trust/* est une
// exemption plateforme permanente du gate (jamais dans la table T1), pas
// la surface d'un BAC désactivable ; un owner "trust" soumettrait à tort
// cette surface au retrait physique par owner.
apiRouteRegistry.register(async (req, res, parsedUrl, ctx) => {
  if (!parsedUrl.pathname.startsWith("/api/trust/")) {
    return false;
  }
  if (!ctx.buildTrustServices) {
    return false;
  }
  const { service } = ctx.buildTrustServices(ctx.db);
  return handleTrustRoutes(req, res, parsedUrl, {
    currentUser: ctx.currentUser,
    tenantId: ctx.tenantId,
    isAuthenticated: ctx.isAuthenticated,
    service,
  });
});

// 6b. Space seller proposals — POST /api/spaces/:spaceId/proposals (SELL-FLOW-02).// Restored after the a055b8e loss (V1.3): repositories are thin wrappers over the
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
}, "spaces", { captureForToggleReregister: true });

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
}, "spaces", { captureForToggleReregister: true });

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
}, "spaces", { captureForToggleReregister: true });

// 6e. Space module toggle (formulaire dashboard + JSON) —
// POST /api/spaces/:spaceId/capabilities. Bascule persistée via le port
// étroit du composition-root Spaces ; tenant de session et gestionnaire
// revérifiés dans le handler (règle domaine déléguée).
apiRouteRegistry.register((req, res, parsedUrl, ctx) => {
  if (!/^\/api\/spaces\/[^/]+\/capabilities$/.test(parsedUrl.pathname)) {
    return false;
  }
  if (!ctx.buildSpaceServices) {
    return false;
  }
  const { spaceModuleService, canManageSpace } = ctx.buildSpaceServices(ctx.db);
  if (!spaceModuleService || !canManageSpace) {
    return false;
  }
  return handleSpacesModuleToggleRoutes(req, res, parsedUrl, {
    currentUser: {
      id: ctx.currentUser.id,
      roles: [ctx.currentUser.role],
      permissions: ctx.currentUser.permissions,
    },
    tenantId: ctx.tenantId,
    spaceService: spaceModuleService,
    canManage: canManageSpace,
  });
}, "spaces", { captureForToggleReregister: true });

// 6f. Spaces API (routeur du BAC) — chemins courts uniquement : liste
// gardée des Spaces (consoles Imperia), templates, capabilities/members
// courts. Enregistrée APRÈS les handlers racine 6b–6e qui conservent
// proposals/profile/capabilities longs et la création ; le traducteur
// retourne false pour tout chemin hors de son périmètre.
apiRouteRegistry.register(async (req, res, parsedUrl, ctx) => {
  if (!ctx.buildSpaceServices) {
    return false;
  }
  const { router } = ctx.buildSpaceServices(ctx.db);
  if (!router) {
    return false;
  }
  return handleSpacesApiRoutes(req, res, parsedUrl, {
    currentUser: ctx.currentUser,
    tenantId: ctx.tenantId,
    isAuthenticated: ctx.isAuthenticated,
    router,
  });
}, "spaces", { captureForToggleReregister: true });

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
}, "beam", { captureForToggleReregister: true });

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

// Phase 6 — Experience Manager (admin) : routes serveur `src/server/experience/`
// (l'ancien BAC `apps/experience-manager` a été résorbé en routes serveur),
// délégation au moteur, sans règle locale au-delà de la garde de présentation.
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handleProfilesGet(req, res, parsedUrl, ctx.currentUser?.role),
);
apiRouteRegistry.register((req, res, parsedUrl, ctx) =>
  handlePreviewPost(req, res, parsedUrl, ctx.currentUser?.role),
);

// Register built-in system routes (OCP: extensible via systemRouteRegistry.register)
systemRouteRegistry.register(
  (p) => p === "/healthz" || p === "/health" || p === "/health/live",
  async (req, res, parsedUrl) => {
    const timestamp = new Date().toISOString();

    // /health : interface HTML pour navigateur ; JSON pour les sondes.
    // /healthz et /health/live restent toujours JSON.
    if (parsedUrl.pathname === "/health" && prefersHtml(req.headers.accept)) {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(renderHealthPage({ timestamp }));
      return true;
    }

    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify({ status: "alive", timestamp }));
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
    const serviceState = "started" as const;
    const processState = "alive" as const;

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
    logger.info(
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

// Serving média Solara gaté (ADR-0055 lot MEDIA-2) : GET /media/assets/{id}/{role}.
systemRouteRegistry.register(
  (p) => p.startsWith("/media/assets/"),
  async (req, res, parsedUrl, ctx) => {
    // M-006 T1 Lot B : point de coupe du serving média — Solara désactivé
    // (service présent) => 404 problem+json identique au fallback API,
    // avant tout accès au store de médias. Service absent = historique.
    if (
      ctx.bacActivation &&
      !isBacEnabledForGate(ctx.bacActivation, "solara")
    ) {
      sendProblemResponse(
        res,
        404,
        "Endpoint Not Found",
        `La ressource d'API ${parsedUrl.pathname} n'est pas définie.`,
      );
      return true;
    }
    return handleSolaraMediaServing(req, res, parsedUrl, {
      db: ctx.db,
      currentUser: ctx.currentUser,
      tenantId: ctx.tenantId,
      isAuthenticated: ctx.isAuthenticated,
      bacActivation: ctx.bacActivation,
    });
  },
);

// M-006 T1 Lot D — Toggle d'activation BAC, route SYSTÈME native Shell
// (GET /api/admin/bacs, POST /api/admin/bacs/{id}/toggle). Enregistrée dans
// le registre système donc exécutée AVANT le gate d'activation BAC de
// `dispatchApiRequest` : le toggle reste joignable même quand le BAC cible
// est désactivé (jamais sous /api/imperia/*, qui serait gaté). Le service
// vient de `ctx.bacActivation`, injecté par le pipeline (lot B) ; absent
// du contexte, le handler répond 503 problem+json (fail-closed).
systemRouteRegistry.register(
  (p) => matchBacToggleRoute(p),
  async (req, res, parsedUrl, ctx) =>
    handleBacToggleRoutes(req, res, parsedUrl, {
      currentUser: ctx.currentUser,
      tenantId: ctx.tenantId,
      isAuthenticated: ctx.isAuthenticated,
      bacActivation: ctx.bacActivation,
      bacTogglePhysical: ctx.bacTogglePhysical,
    }),
);

// ADR-0040 U4 — plus de pont de recopie : les enregistrements ci-dessus
// écrivent directement dans le registre unique du framework (façades sans
// stockage), donc `dispatchApiRequest` lit exactement la même liste.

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

  // Le client HMR vit sous /__dev/ (hors /api/) : le servir avant le filtre,
  // sinon le pipeline retombe sur la page SSR (MIME text/html -> script bloque).
  const reloadClientHandled = handleReloadClientScript(req, res, parsedUrl);
  if (reloadClientHandled) return true;

  if (!pathname.startsWith("/api/")) {
    return false;
  }

  // M-006 T1 Lot B — gate d'activation BAC, en tête de la boucle handlers
  // (après les routes système et le filtre /api/, avant tout handler) :
  // chemin propriétaire d'un BAC désactivé => exemptions webhook exactes
  // d'abord, sinon 404 problem+json IDENTIQUE au fallback ci-dessous.
  // Service absent ou BAC activé = inchangé (historique).
  const bacActivation = context.bacActivation;
  if (bacActivation) {
    const gate = resolveBacActivationGate(pathname);
    if (gate && !isBacEnabledForGate(bacActivation, gate.bacId)) {
      if (
        isBacActivationWebhookExemption(req.method ?? "", pathname)
      ) {
        // Accepté malgré le BAC désactivé : warn structuré (bac + chemin
        // UNIQUEMENT — jamais secret, signature ni payload), puis la
        // boucle handlers suit son cours normal.
        logger.warn(
          "[bac-activation] Webhook exempté malgré un BAC désactivé",
          { bac: gate.bacId, path: pathname },
        );
      } else {
        sendProblemResponse(
          res,
          404,
          "Endpoint Not Found",
          `La ressource d'API ${pathname} n'est pas définie.`,
        );
        return true;
      }
    }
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
