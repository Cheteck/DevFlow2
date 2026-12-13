/**
 * @mosaix/shell — Server Bootstrapper & Main HTTP Host
 * Modular server with maintenance gate, decoupled route dispatching, and SSR page handlers.
 */

import * as http from "node:http";
import { URL } from "node:url";
import * as fs from "node:fs";
import * as path from "node:path";

import type {
  ThemeMode,
  BacExecutionContext,
  ShellExperienceContext,
  SearchHit,
  SearchProviderPort,
} from "@mosaix/contracts";
import { QueryBuilder } from "@mosaix/orm";
import { escapeHtml } from "@mosaix/support";
import { hasCookie } from "@mosaix/support";
import {
  evaluateCookieMutationOrigin,
  isSafeMethod,
  resolveExpectedOrigin,
  SESSION_COOKIE_NAME,
} from "@mosaix/http";
import { sendProblemResponse } from "./http-errors.js";
import {
  PostgresPlatformSettingsStore,
  createPlatformSettingsService,
  ConsoleLogger,
  FileLogger,
  type Logger,
} from "@mosaix/core";
import { createApplication } from "../../bootstrap/index.js";

import { LocalPasswordProvider } from "@mosaix/adapter-auth-local";
import { ScryptPasswordHasher } from "@mosaix/auth";
import { EnvSecretsAdapter } from "@mosaix/adapter-secrets-env";
import type { IdentityStore } from "@mosaix/ports-identity-store";
import type { SessionStore } from "@mosaix/ports-session-store";
import type { CredentialStore } from "@mosaix/ports-credential-store";
import type { TokenStore } from "@mosaix/ports-token-store";
import {
  getSharedAuthComposition,
  type MfaLoginPort,
} from "../../bootstrap/auth-composition.js";
import { SQLiteSessionStoreAdapter } from "@mosaix/adapter-session-store-sqlite";
import { SQLiteTokenStoreAdapter } from "@mosaix/adapter-token-store-sqlite";
import { SQLiteCredentialStoreAdapter } from "@mosaix/adapter-credential-store-sqlite";
import { SQLiteIdentityStoreAdapter } from "@mosaix/adapter-identity-store-sqlite";

// Shell services & state
import { apps } from "./discovery.js";
import { DynamicBacRegistry } from "./dynamic-bac-registry.js";
import {
  getActiveUserProfile,
  resolveActiveSpaceContext,
  type SpaceProfile,
  type UserProfile,
} from "./profiles.js";
import {
  clearActiveSpaceCookie,
  hasSpaceContextPort,
  parseActiveSpaceCookie,
  resolveSpaceContextForViewer,
} from "./space-context.js";
import {
  buildSsrAuthContext,
  type SsrAuthContext,
} from "./ssr-auth-context.js";
import {
  resolveBacAccess,
  parseBacAccessKey,
  buildNavProfile,
  resolveSafeNext,
  registerBacAccessRule,
  setBacActivationService,
  isBacActivationEnabled,
} from "./bac-access.js";
import {
  renderForgotPasswordPage,
  renderLoginPage,
  renderRegisterPage,
  renderResetPasswordPage,
} from "./pages/auth-pages.js";
import {
  buildSearchEntries,
  normalizeSearchTab,
  renderSearchView,
} from "./pages/search-page.js";
import {
  normalizeAgendaView,
  renderAgendaView,
  resolveGridAnchor,
} from "./pages/agenda-page.js";
import {
  standardRateLimiter,
  strictRateLimiter,
} from "./rate-limiter.js";
import { getFeedService } from "./feed-service.js";
import { distributedEventBackplane } from "./event-backplane.js";
import { getAnonymizationOrchestrator } from "./anonymization-orchestrator.js";
import { bacOrchestrator } from "./orchestrator/bac-orchestrator-instance.js";
import {
  renderThemeStyleTag,
  getUnifiedThemeCssVariables,
  ShellThemeProvider,
  applyThemeMode,
  runWithThemeContext,
  configureThemeBridgeDatabase,
} from "./theme/theme-bridge.js";
import { renderContext } from "../server/context/render-context.js";
import { resolveTheme } from "../server/services/theme-resolution.service.js";
import { getPlatformThemeId } from "./theme/theme-persistence.js";
import { GLASS_CARD_CSS } from "./theme/glass-styles.js";
import { renderBacAdminSafely } from "./renderer.js";
import { PRIMARY_RAIL_SHARED_CSS } from "./renderer.js";
import { getPlatformFeatureFlags } from "./feature-flags.js";

// ─── Configuration déclarative du Shell (autonomie projet) ──────────────────
// Le Shell ne contient aucune donnée spécifique à un projet. Toute
// personnalisation (branding, navigation, BAC, thèmes, capacités UI) est
// lue depuis un fichier de configuration déclarative via FileShellConfigLoader.
// Aucun profil, rôle ou BAC n'est codé en dur dans le Shell.
import { FileShellConfigLoader } from "./config/config-loader.js";
import type { ShellConfiguration } from "./config/shell-config.js";
import { buildBacAccessRules } from "./config/bac-access-rules.js";
import type {
  ShellPrimaryNavViewModel,
  ShellSecondaryNavViewModel,
} from "./config/view-models.js";
import {
  buildPrimaryNavViewModelFromConfig,
  buildSecondaryNavViewModelFromConfig,
} from "./navigation/view-model.js";
import { buildExperienceSecondaryNav } from "./navigation/experience-secondary-nav.js";
import {
  createContributionRegistry,
  experienceContributionRegistry,
  experienceSurfaceRegistry,
} from "@mosaix/experience-engine";
import {
  appendImperiaBacNavGroups,
  buildBacLabels,
  buildImperiaBacNavGroups,
  isImperiaBacId,
} from "./navigation/imperia-bac-nav.js";
import { resolveEffectivePermissions } from "../server/effective-permissions.js";
import { resolveSurfaceContext } from "./navigation/surface-context.js";

// Chargeur de configuration : lit config/shell.config.json à la racine du projet.
// Instancié par initializeShell() (M-006 Lot 1, ADR-0056 §Décision 1-2) :
// l'import de ce module n'exécute aucun bootstrap. L'état de module ci-dessous
// est assigné par l'initialisation explicite puis lu au moment de la requête.
let shellConfigLoader!: FileShellConfigLoader;
let shellConfiguration: ShellConfiguration | null = null;

/**
 * Providers de recherche modulaire assemblés au boot (registre explicite
 * bac-wiring, BAC activés uniquement). Vide tant que l'init n'a pas tourné
 * ou si aucun BAC n'est intégré : la recherche dégrade aux seules entrées
 * de configuration (applications/outils), jamais en erreur.
 */
let searchProviders: SearchProviderPort[] = [];

// Ids BAC activés + BacConfig complète (lot dédup bacs.json, correction
// HOLD) : état de module issu de la lecture unique
// `readActivatedBacsConfig()` (config/bacs.json) effectuée par
// initializeShell() pour wireBacDescriptors — la config complète (champs
// `config` par BAC, entrées désactivées, extensions) est conservée telle
// quelle, jamais reconstruite depuis les ids. Publiées UNIQUEMENT en fin
// d'initialisation réussie : avant ce point, les accessors ci-dessous
// échouent explicitement au lieu de retourner un état vide ambigu.
let activatedBacIds: readonly string[] | null = null;
let bacsConfig: ReadActivatedBacsConfigResult["config"] | null = null;

/**
 * Ids des BAC activés résolus par initializeShell() (lecture unique de
 * config/bacs.json, même source que la discovery @mosaix/server).
 *
 * Avant la complétion de initializeShell() : throw explicite nommé —
 * jamais une liste vide silencieuse.
 * Après : COPIE DÉFENSIVE à chaque appel (`[...ids]`) — l'état de module
 * n'est jamais exposé en référence mutable partagée.
 */
export function getActivatedBacIds(): readonly string[] {
  if (activatedBacIds === null) {
    throw new Error(
      "[http-pipeline] getActivatedBacIds() appelé avant la fin de initializeShell() : aucun id BAC activé résolu (appeler initializeShell() d'abord)",
    );
  }
  return [...activatedBacIds];
}

/**
 * BacConfig COMPLÈTE résolue par initializeShell() (lecture unique de
 * config/bacs.json, même source que la discovery @mosaix/server) : entrées
 * activées ET désactivées, champs `config` par BAC et extensions conservés
 * tels que lus — transmise telle quelle à startMosaix par start.ts.
 *
 * Avant la complétion de initializeShell() : throw explicite nommé —
 * jamais une config vide silencieuse.
 * Après : COPIE DÉFENSIVE PROFONDE à chaque appel (`structuredClone` —
 * contenu JSON pur issu du parse, donc clonable tel quel) — l'état de
 * module n'est jamais exposé en référence mutable partagée.
 */
export function getBacsConfig(): ReadActivatedBacsConfigResult["config"] {
  if (bacsConfig === null) {
    throw new Error(
      "[http-pipeline] getBacsConfig() appelé avant la fin de initializeShell() : aucune configuration BAC résolue (appeler initializeShell() d'abord)",
    );
  }
  return structuredClone(bacsConfig);
}

// Service d'activation BAC persistant (M-006 T1 Lot A) : état de module
// assemblé par initializeShell() sur platformSettingsService (metadata
// .activatedBacs), semé au premier boot depuis la BacConfig COMPLÈTE déjà
// lue (entrées activées ET désactivées). Publié uniquement en fin
// d'initialisation réussie, même discipline que les accessors ci-dessus.
// Lot A = câblage d'état seul : aucun dispatch/garde ne le consomme encore.
let bacActivationService: BacActivationService | null = null;

/**
 * Service d'activation BAC résolu par initializeShell() (état persisté +
 * seed premier boot depuis config/bacs.json).
 *
 * Avant la complétion de initializeShell() : throw explicite nommé —
 * jamais un service non hydraté ambigu.
 */
export function getBacActivationService(): BacActivationService {
  if (bacActivationService === null) {
    throw new Error(
      "[http-pipeline] getBacActivationService() appelé avant la fin de initializeShell() : aucun service d'activation BAC résolu (appeler initializeShell() d'abord)",
    );
  }
  return bacActivationService;
}

// Coordinateur du toggle physique (M-006 T2-2 lot B) : même instance
// assemblée par initializeShell() sur le service d'activation hydraté
// (db + ShellConfiguration pour les étapes par défaut), publiée aussi
// comme coordinateur actif du module `bac-toggle-physical.ts` pour la
// capture de l'instance BacRuntime (hook `onBacsLoaded` de startMosaix)
// et la réconciliation au boot (hook `onBeforeStart`). Aucun second
// BacRuntime n'est créé par ce câblage.
let bacTogglePhysicalCoordinator: BacTogglePhysicalCoordinator | null = null;

/** Coordinateur physique résolu par initializeShell(), ou `null` avant son terme. */
export function getBacTogglePhysicalCoordinator(): BacTogglePhysicalCoordinator | null {
  return bacTogglePhysicalCoordinator;
}

// ─── Configuration centralisée (Lot 1 — socle) ─────────────────────
// Chargement et validation de l'environnement au point de composition.
// Aucun consommateur métier ne lit process.env directement : la configuration
// est injectée explicitement ici, puis distribuée aux composants concernés.
// ─── Fichier de log du dev server (dogfooding: FileLogger réutilise
// l'interface Logger existante, zéro dépendance externe) ──────────────────
// Instanciés par initializeShell() : le constructeur de FileLogger crée le
// répertoire de logs (effet de bord disque), donc aucun à l'import. Le logger
// combiné ci-dessous les lit au moment de chaque appel.
let fileLogger!: FileLogger;
let consoleLogger!: ConsoleLogger;

// Logger combiné : écrit sur la console ET dans le fichier de log.
// Permet de garder les diagnostics visibles tout en les persistant sur disque.
const logger: Logger = {
  debug(message: string, fields?: Record<string, unknown>): void {
    consoleLogger.debug(message, fields);
    fileLogger.debug(message, fields);
  },
  info(message: string, fields?: Record<string, unknown>): void {
    consoleLogger.info(message, fields);
    fileLogger.info(message, fields);
  },
  warn(message: string, fields?: Record<string, unknown>): void {
    consoleLogger.warn(message, fields);
    fileLogger.warn(message, fields);
  },
  error(message: string, fields?: Record<string, unknown>): void {
    consoleLogger.error(message, fields);
    fileLogger.error(message, fields);
  },
  child(fields: Record<string, unknown>): Logger {
    return {
      debug: (m, f) => { consoleLogger.debug(m, { ...fields, ...f }); fileLogger.debug(m, { ...fields, ...f }); },
      info: (m, f) => { consoleLogger.info(m, { ...fields, ...f }); fileLogger.info(m, { ...fields, ...f }); },
      warn: (m, f) => { consoleLogger.warn(m, { ...fields, ...f }); fileLogger.warn(m, { ...fields, ...f }); },
      error: (m, f) => { consoleLogger.error(m, { ...fields, ...f }); fileLogger.error(m, { ...fields, ...f }); },
      child: (f2) => logger.child({ ...fields, ...f2 }),
    };
  },
};

// La validation de l'environnement est portée par createApplication()
// (bootstrap/app.ts : dotenv → validateEnv → loadConfig, fail-fast explicite
// à l'initialisation, jamais à l'import — M-006 Lots 1-2). L'ancien appel
// loadConfig jeté d'initializeShell était redondant avec cette validation :
// supprimé au Lot 2, aucun autre usage dans ce fichier.
// Immuable après validation : pas de reload, pas de cache, pas de résolution DB dans ces lots.

// Server decoupling modules
import { handleMaintenanceGate } from "../server/middleware/maintenance-gate.js";
import { dispatchApiRequest } from "../server/api-dispatcher.js";
import { injectReloadClient } from "../server/routes/reload-routes.js";
import {
  buildSearchProviders,
  readActivatedBacsConfig,
  wireBacDescriptors,
  type ReadActivatedBacsConfigResult,
} from "../server/bac-wiring.js";
import {
  PersistentBacActivationService,
  buildBacActivationSeed,
  type BacActivationService,
} from "../server/bac-activation.js";
import {
  createBacTogglePhysicalCoordinator,
  setActiveBacToggleCoordinator,
  type BacTogglePhysicalCoordinator,
} from "../server/bac-toggle-physical.js";
import { buildSpaceServices } from "../server/space-api-wiring.js";
import { buildBeamServices } from "../server/beam-api-wiring.js";
import { buildCitadelleServices } from "../server/citadelle-api-wiring.js";
import { buildImperiaServices } from "../server/imperia-api-wiring.js";
import { buildSolaraServices } from "../server/solara-api-wiring.js";
import { buildCommerceServices } from "../server/commerce-api-wiring.js";
import { buildBookingServices } from "../server/booking-api-wiring.js";
import { buildAvanzaServices } from "../server/avanza-api-wiring.js";
import { createPaymentConfirmationOrchestratorFromDb } from "../server/payment-confirmation-wiring.js";
import {
  AgendaValidationError,
  buildViewerAgenda,
  resolveAgendaWindow,
} from "../server/agenda-composition.js";
import { createAgendaPorts } from "../server/agenda-wiring.js";
import { generateAgendaIcs } from "../server/ics-export.js";
import { buildSolidarityServices } from "../server/solidarity-api-wiring.js";
import { buildPortfolioServices } from "../server/portfolio-api-wiring.js";
import { buildTrustServices } from "../server/trust-api-wiring.js";
import { resolveTenantId } from "./tenant-context.js";

/** Dev-only: inject the HMR reload client into SSR HTML responses. */
function sendHtml(res: http.ServerResponse, html: string): void {
  // Le client /__dev/reload-client.js n'est servi que si NODE_ENV=development
  // (isReloadEnabled) : ne l'injecter que dans ce cas, sinon le navigateur
  // exécute la page HTML de fallback et bloque le script (MIME text/html).
  const reloadEnabled =
    process.env.MOSAIX_DEV_RELOAD === "1" && process.env.NODE_ENV === "development";
  const body = reloadEnabled ? injectReloadClient(html) : html;
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(body);
}

// ─── Services métier BAC (hors périmètre du Shell) ─────────────────────────
// Le Shell n'importe AUCUN service métier concret (DIP). Chaque projet
// fournit ses propres services via la configuration déclarative et les
// contrats de l'API dispatcher. `buildProposalServices` est optionnel dans
// ApiDispatcherContext : s'il est absent, la route /api/spaces/*/proposals
// n'est tout simplement pas gérée par le Shell.
// Exemple pour un projet ERP :
//   import { InvoiceService } from "../../apps/invoice/src/domain/invoice-service.js";
//   buildProposalServices: (db) => ({ proposalService: new InvoiceService(db) }),
import { renderBacPage } from "./pages/bac-page.js";
import { renderHomePage } from "./pages/home-page.js";

// Single composition root (Laravel `bootstrap/app.php`): env → security →
// database (connect only, PRAGMAs awaited) → migrations fail-fast →
// composition overrides → persisted theme. Schema comes from versioned
// migrations applied via the CLI — the boot path never runs DDL or seeds.
// Fresh checkout or pending migrations? Run: pnpm mosaix migrate
// (add --seed for baseline demo data).
//
// M-006 Lot 1 (ADR-0056 §Décision 1-2) : toute cette initialisation sort du
// top-level du module vers initializeShell(), appelée explicitement par
// src/start.ts AVANT startMosaix({ shellModule }). L'import de ce module
// n'exécute plus aucun bootstrap (ni await, ni registration, ni connexion DB).
// L'état de module est assigné par initializeShell() puis lu au moment de la
// requête par les fonctions de ce fichier (inchangé).
let initializationPromise: Promise<ShellConfiguration> | null = null;

let app!: Awaited<ReturnType<typeof createApplication>>;
let compositionOverrideManager!: Awaited<
  ReturnType<typeof createApplication>
>["compositionOverrideManager"];
let identityStore!: IdentityStore;
let platformSettingsService!: ReturnType<typeof createPlatformSettingsService>;
/** Worker de rappels Booking (tranche rappels) : démarré au boot si Booking activé, arrêté par shutdownHost. */
let reminderWorker: { start(): void; stop(): Promise<void> } | undefined;
let persistedPlatformThemeId: string | null = null;

/**
 * Initialise le Shell : loggers → createApplication (dotenv + validation
 * fail-fast de l'environnement, DB, garde migrations) → thème →
 * configuration déclarative → règles d'accès BAC → composition auth
 * partagée → feature flags → réglages plateforme → descriptors BAC →
 * thème plateforme persisté.
 *
 * @returns la ShellConfiguration normalisée : même instance que l'état de
 * module lu par les composants Shell (M-006 Lot 2 — jamais une copie),
 * transmise par start.ts à startMosaix pour la configuration unique.
 *
 * Idempotente et sûre concurrente : deux appels simultanés partagent la même
 * promesse d'initialisation ; un appel après complétion est un no-op résolu.
 * Si l'initialisation échoue, la promesse est libérée pour permettre un
 * nouvel essai.
 */
export function initializeShell(): Promise<ShellConfiguration> {
  initializationPromise ??= (async (): Promise<ShellConfiguration> => {
    shellConfigLoader = new FileShellConfigLoader(
      FileShellConfigLoader.defaultConfigPath(process.cwd()),
    );
    const logDir = path.join(process.cwd(), ".mosaix", "logs");
    fileLogger = new FileLogger(
      "info",
      { component: "ShellServer" },
      { logDir, fileName: "server.log" },
    );
    consoleLogger = new ConsoleLogger("info", { component: "ShellServer" });

    // Validation fail-fast de l'environnement : portée par createApplication()
    // ci-dessous (bootstrap/app.ts charge dotenv puis validateEnv + loadConfig).
    // Aucun second loadConfig ici : son résultat était jeté (M-006 Lot 2).

    logger.info("Boot: createApplication starting");
    app = await createApplication();
    logger.info("Boot: createApplication done");

    // Theme assignments persistence: explicit boot configuration (before any
    // request can initialize the theme runtime) — replaces the former ambient
    // container lookup, whose tokens were never registered in production.
    await configureThemeBridgeDatabase(app.dbAdapter);

    // Chargement de la configuration déclarative du Shell (autonomie projet).
    // En cas d'absence de fichier, la configuration minimale est utilisée.
    const configResult = await shellConfigLoader.load();
    shellConfiguration = configResult.config;
    logger.info(
      `Boot: Shell configuration loaded from ${shellConfiguration?.version ?? "minimal"}`,
    );

    loadAccessRulesFromConfig(shellConfiguration);
    compositionOverrideManager = app.compositionOverrideManager;

    // -----------------------------------------------------------------------
    // Shared Auth Composition (Shell) — public registration + login
    // Wires persistent SQLite stores + LocalPasswordProvider into the singleton
    // used by `src/server/routes/auth-routes.ts` and `src/shell/ssr-auth-context.ts`.
    // -----------------------------------------------------------------------
    identityStore = new SQLiteIdentityStoreAdapter(app.dbAdapter);
    const sessionStore: SessionStore = new SQLiteSessionStoreAdapter(app.dbAdapter);
    const credentialStore: CredentialStore = new SQLiteCredentialStoreAdapter(app.dbAdapter);
    const tokenStore: TokenStore = new SQLiteTokenStoreAdapter(app.dbAdapter);

    // Port MFA du challenge login (groupe B) : assemblé depuis le
    // DatabasePort du Shell avec les mêmes constructions que le provider
    // Citadelle ; secrets = EnvSecretsAdapter déjà utilisé ci-dessous pour
    // LocalPasswordProvider (même variable citadelle.mfa.encryption.key que
    // le défaut provider, qui retombe sur process.env). Import dynamique
    // (patron bac-wiring) : aucun bootstrap à l'import de ce module, et un
    // échec d'assemblage est journalisé sans bloquer le boot — les routes
    // login restent alors fail-closed (503) pour les comptes enrôlés MFA.
    let mfaLogin: MfaLoginPort | undefined;
    try {
      const { createCitadelleMfaLoginPort } = await import(
        "../../apps/citadelle/src/composition-root.js"
      );
      const { OtpDatabaseAdapter } = await import(
        "../../packages/adapters/otp-database/src/index.js"
      );
      mfaLogin = createCitadelleMfaLoginPort(app.dbAdapter, {
        secrets: new EnvSecretsAdapter(),
        // Anti-rejeu TOTP durable cross-instance (tables otp/otp_totp_steps
        // migrées par le provider Citadelle) au lieu du repository mémoire
        // par défaut du port MFA — supprime le warn mono-instance au boot.
        otpRepository: new OtpDatabaseAdapter(app.dbAdapter),
      });
    } catch (err) {
      logger.warn(
        "[auth] port MFA Citadelle indisponible au boot — comptes enrôlés MFA en 503 fail-closed au login :",
        { message: err instanceof Error ? err.message : String(err) },
      );
    }

    const authContainer = getSharedAuthComposition({
      sessionStore,
      identityStore,
      credentialStore,
      tokenStore,
      providers: new Map(),
      ...(mfaLogin ? { mfaLogin } : {}),
    });

    // Register the local password provider. The Shell routes call
    // `authManager.authenticate({ provider: "credentials", ... })`, so the
    // provider is registered under the key "credentials".
    if (authContainer.authManager) {
      const localProvider = new LocalPasswordProvider({
        credentialStore,
        identityStore,
        secrets: new EnvSecretsAdapter(),
        sessionCreation: authContainer.authManager,
        passwordHasher: new ScryptPasswordHasher(),
      });
      authContainer.authManager.registerProvider(localProvider);
      // Also register under "credentials" for backward compatibility with Shell routes
      authContainer.authManager.registerProvider({
        id: "credentials",
        capabilities: localProvider.capabilities,
        authenticate: (req) => localProvider.authenticate(req),
      });
    }

    // Initialize platform feature flags with database adapter for persistent storage
    await getPlatformFeatureFlags(app.dbAdapter);

    // Initialize platform settings service with persistent Postgres store (platform_settings table created by migration)
    const platformSettingsStore = new PostgresPlatformSettingsStore(app.dbAdapter);
    platformSettingsService = createPlatformSettingsService(platformSettingsStore);
    logger.info("Boot: platformSettingsService initialized with PostgresPlatformSettingsStore");

    // Orchestrateur BAC du Shell : instance unique partagée (module feuille
    // bac-orchestrator-instance) — `wireBacDescriptors()` (composition root)
    // l'alimente. Le Shell ne code aucun BAC en dur — chaque app enregistre
    // son loader via ce point.

    // Connect BAC descriptors to their domain services (Postgres-backed).
    // M-006 Lot 3 (ADR-0056 option 1): generation is fail-closed from the
    // activated ids — `config/bacs.json` (same source as the discovery),
    // read once here because initializeShell runs before startMosaix loads
    // it. A missing/broken standard factory on an activated BAC (outside
    // the {inventory, payment-processing} allowlist) fails the boot with a
    // named error; trust/readers degradations stay logged `undefined`.
    // Lot dédup bacs.json : cette lecture unique fournit les ids activés
    // (wireBacDescriptors) ET la BacConfig complète exposée par
    // getBacsConfig() — start.ts la transmet telle quelle à startMosaix,
    // qui ne relit plus bacs.json. Publication de l'état de module
    // uniquement en fin d'initialisation réussie (ci-dessous, avant le
    // return).
    const readResult = await readActivatedBacsConfig(process.cwd());
    // Libellés humains des BAC (configuration du Shell déjà chargée, même
    // instance) transmis au descripteur Imperia pour sa grille/détail —
    // le sidebar les résout de la même source à chaque requête.
    await wireBacDescriptors(app.dbAdapter, readResult.activatedIds, undefined, {
      bacLabels: buildBacLabels(configResult.config.bacContributions),
    });
    // Providers de recherche modulaire (même lecture d'activation) :
    // assemblage fail-closed par factory, jamais bloquant pour le boot.
    try {
      searchProviders = await buildSearchProviders(
        app.dbAdapter,
        readResult.activatedIds,
        logger,
      );
    } catch (err) {
      searchProviders = [];
      logger.error(
        "[search] assemblage des providers échoué — recherche dégradée aux applications/outils:",
        { error: err instanceof Error ? err.message : String(err) },
      );
    }

    // Worker de rappels Booking (ADR-0048 réouvert sur besoin réel) :
    // claim atomique existant consommé par une boucle bornée démarrée au
    // boot, arrêtée par shutdownHost. Uniquement si Booking est activé ;
    // échec d'assemblage journalisé sans bloquer le boot (les rappels
    // restent simplement non délivrés, jamais simulés).
    if (readResult.activatedIds.includes("booking")) {
      try {
        const { createReminderWorkerFromDatabase } = await import(
          "../server/reminder-worker.js"
        );
        reminderWorker = createReminderWorkerFromDatabase(app.dbAdapter);
        reminderWorker.start();
        logger.info("Boot: reminder worker démarré (Booking activé)");
      } catch (err) {
        reminderWorker = undefined;
        logger.warn(
          "[reminders] worker indisponible au boot — rappels non délivrés :",
          { message: err instanceof Error ? err.message : String(err) },
        );
      }
    }

    // M-006 T1 Lot A : service d'activation BAC persistant, construit sur le
    // platformSettingsService déjà assemblé ci-dessus et semé depuis la
    // BacConfig COMPLÈTE de cette même lecture unique (entrées activées ET
    // désactivées — jamais reconstruites depuis les ids activés). L'état
    // persisté existant (metadata.activatedBacs) fait autorité sur le seed.
    // Publication de l'état de module en fin d'init seulement (ci-dessous) ;
    // aucun dispatch/garde ne le consomme dans ce lot.
    const activationService = new PersistentBacActivationService(
      platformSettingsService,
      buildBacActivationSeed(readResult.config.bacs),
    );
    await activationService.initialize();
    logger.info("Boot: bac activation service initialized (persisted state loaded/seeded)");

    // M-006 T2-2 lot B : coordinateur du toggle physique sur CE service
    // hydraté (même instance, aucun second assemblage) + db +
    // ShellConfiguration déjà chargée. L'instance BacRuntime unique et
    // les manifests de la discovery lui seront posés plus tard par le
    // hook `onBacsLoaded` de startMosaix (src/start.ts) ; la
    // réconciliation au boot tournera via `onBeforeStart`, avant trafic.
    const toggleCoordinator = createBacTogglePhysicalCoordinator({
      activation: activationService,
      db: app.dbAdapter,
      shellConfiguration: configResult.config,
    });

    // Resolve and apply persisted platform theme at boot (admin choice in platform_settings)
    // This establishes the platform-level theme before per-request resolution.
    try {
      persistedPlatformThemeId = await getPlatformThemeId(app.dbAdapter);
      logger.info(`Boot: persisted platform theme resolved to "${persistedPlatformThemeId}"`);
    } catch (err) {
      logger.warn(
        "[theme] cannot read persisted platform theme at boot:",
        { message: err instanceof Error ? err.message : String(err) },
      );
    }

    // M-006 Lot 2 : l'instance unique de module, retournée telle quelle —
    // start.ts la transmet à startMosaix (configuration unique, pas de copie,
    // pas de seconde lecture de shell.config.json côté serveur).
    // Lot dédup bacs.json : publier ids activés + BacConfig complète lus
    // pour wireBacDescriptors — seulement maintenant que l'init a réussi
    // (un échec plus haut laisse les accessors en throw nommé). Les
    // accessors retournent des copies défensives à chaque appel.
    activatedBacIds = [...readResult.activatedIds];
    bacsConfig = readResult.config;
    bacActivationService = activationService;
    // M-006 T1 Lot C : point de pose unique du service Lot A dans le
    // garde Shell — même instance hydratée ci-dessus (initialize() déjà
    // résolu), publiée dans l'état de bac-access.ts lu par
    // resolveBacAccess (SSR + visibleBacIds), le registre de navigation
    // résolu et resolveDefaultBac. Aucun second assemblage.
    setBacActivationService(activationService);
    // Même discipline de publication en fin d'initialisation réussie.
    bacTogglePhysicalCoordinator = toggleCoordinator;
    setActiveBacToggleCoordinator(toggleCoordinator);
    return configResult.config;
  })();
  // Échec : libérer la promesse pour autoriser un nouvel essai (les appelants
  // concurrents partagent la promesse rejetée d'origine).
  initializationPromise.catch(() => {
    initializationPromise = null;
  });
  return initializationPromise;
}

/**
 * Enregistre les règles d'accès BAC depuis la configuration déclarative.
 * Cette fonction fait le pont entre la configuration projet (BacContribution)
 * et le registre d'autorisation du Shell (BacAccessRule).
 *
 * SECURITE : ce n'est qu'une projection d'affichage. L'autorisation réelle
 * doit être validée côté serveur par le Runtime (PermissionRegistry.check).
 * Le Shell ne doit JAMAIS accorder une autorisation lui-même.
 *
 * Mapping BacContribution → BacAccessRule :
 * - anonymousViews : [""] si le BAC n'exige pas l'authentification, sinon []
 * - strictViews : [""] (toutes les vues accessibles aux authentifiés — le
 *   détail de la politique d'accès vient du Runtime)
 * - adminOnly : bac.adminOnly
 */
function loadAccessRulesFromConfig(config: ShellConfiguration): void {
  for (const rule of buildBacAccessRules(config)) {
    registerBacAccessRule(rule);
  }
}

// Identity facts (roles/display name) for the SSR display profile. The
// IdentityStore port exposes no `roles` field, so the same `identities` row
// is read through the ORM QueryBuilder (dialect-correct placeholders from
// the port). A failure resolves to null → neutral profile, never an upgrade.
async function resolveSsrIdentity(
  identityId: string,
): Promise<{ displayName?: string; email?: string; roles: string[] } | null> {
  try {
    const compiled = QueryBuilder.table("identities", app.dbAdapter.capabilities.dialect)
      .select("email", "display_name AS displayName", "roles")
      .where("id", "=", identityId)
      .limit(1)
      .toSQL();
    const rows = await app.dbAdapter.query<{
      email: string | null;
      displayName: string | null;
      roles: string | null;
    }>(compiled.sql, compiled.params);
    const row = rows[0];
    if (!row) return null;

    let roles: string[] = [];
    if (typeof row.roles === "string") {
      try {
        const parsed: unknown = JSON.parse(row.roles);
        if (Array.isArray(parsed)) roles = parsed.map((role) => String(role));
      } catch (_err) {
        roles = [];
      }
    }

    return {
      roles,
      ...(row.displayName ? { displayName: row.displayName } : {}),
      ...(row.email ? { email: row.email } : {}),
    };
  } catch (err) {
    logger.warn("[ssr-auth] identity roles lookup failed", {
      message: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

// Static MIME types (module-level: never rebuilt per request).
// Extended set for PWA assets and common static files.
const STATIC_MIME_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

// API routes with sensitive side effects get the strict bucket.
const STRICT_RATE_LIMIT_PREFIXES = [
  "/api/user/switch",
  "/api/user/gdpr",
  "/api/auth",
  "/api/psp",
  "/api/login",
];

// Global CSS styles generator function
function getSharedStyles(mode: ThemeMode): string {
  return `
    :root {
      ${getUnifiedThemeCssVariables(mode)}
      --font-sans: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
      --font-mono: 'JetBrains Mono', monospace;
    }
    body {
      font-family: var(--font-sans);
      /* Les variables compilées du thème sont --mx-color-* / --color-* :
         --background/--on-surface n'ont jamais été émises, le fond retombait
         sur le canvas blanc avant génération des classes Tailwind. */
      background-color: var(--color-background, var(--mx-color-background, #f8fafc));
      color: var(--color-on-surface, var(--mx-color-on-surface, #0f172a));
    }
    /* Glass Card — composant signature MosaiX (cf. DESIGN_SYSTEM_SPECS.md).
       Définition UNIQUE et token-based dans src/shell/theme/glass-styles.ts.
       Les éléments qui déclarent déjà une classe bg-* gardent la priorité
       (Tailwind est injecté après ce <style> dans le <head>). */
    ${GLASS_CARD_CSS}
    /* Mode sombre : les cartes .glass-card sont volontairement SANS bordure.
       L'opacité des couleurs de thème est désormais correcte (cf.
       src/shell/theme/tailwind-config.ts) ; ceci reste une décision de design
       unique pour les cartes, sans toucher aux bordures sémantiques
       (success / warning / error / primary / rose…). */
    .dark .glass-card[class*="border-outline-variant"],
    html.dark .glass-card[class*="border-outline-variant"],
    [data-theme-mode="dark"] .glass-card[class*="border-outline-variant"] {
      border-color: transparent;
    }
    /* ── Composants BAC partagés — style CENTRAL, tous les projets ───────────
       Restaurés depuis l'ancien src/shell/styles.css (fichier jamais chargé).
       Source unique : solara / portfolio / solidarity / booking / citadelle.
       Couleurs issues exclusivement des tokens de thème (var(--color-*)) :
       le rendu suit automatiquement le thème et le mode clair/sombre. */
    .bac-page-header {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 1rem;
      padding-bottom: 1rem;
      border-bottom: 1px solid var(--color-outline-variant);
    }
    .bac-page-header h1 {
      font-size: 1.5rem;
      font-weight: 700;
      color: var(--color-on-surface);
      line-height: 1.2;
      letter-spacing: -0.02em;
    }
    .bac-page-header .bac-page-subtitle {
      font-size: 0.75rem;
      color: var(--color-on-surface-variant);
      margin-top: 0.25rem;
    }
    /* Badges standard */
    .bac-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      padding: 0.125rem 0.625rem;
      border-radius: 9999px;
      font-size: 0.6875rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.02em;
      line-height: 1;
      white-space: nowrap;
    }
    .bac-badge-success { background-color: var(--color-success-container); color: var(--color-on-success); }
    .bac-badge-warning { background-color: var(--color-warning-container); color: var(--color-on-warning); }
    .bac-badge-error   { background-color: var(--color-error-container);   color: var(--color-on-error);   }
    .bac-badge-info    { background-color: var(--color-info-container);    color: var(--color-on-info);    }
    .bac-badge-neutral { background-color: var(--color-surface-container); color: var(--color-on-surface-variant); border: 1px solid var(--color-outline-variant); }
    /* Cartes standard */
    .bac-card { padding: 1.25rem; border-radius: 1rem; }
    .bac-card-compact { padding: 0.875rem; border-radius: 1rem; }
    /* KPI card */
    .bac-kpi-card {
      display: flex;
      flex-direction: column;
      gap: 0.375rem;
      padding: 1rem;
      border-radius: 1rem;
      background-color: var(--color-surface-container);
      border: 1px solid var(--color-outline-variant);
    }
    .bac-kpi-label {
      font-size: 0.6875rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--color-on-surface-variant);
    }
    .bac-kpi-value {
      font-size: 1.5rem;
      font-weight: 700;
      color: var(--color-on-surface);
      font-variant-numeric: tabular-nums;
    }
    /* Empty state */
    .bac-empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 3rem 1.5rem;
      border-radius: 1rem;
      background-color: var(--color-surface-container);
      border: 1px solid var(--color-outline-variant);
      gap: 0.75rem;
    }
    .bac-empty-state h3 {
      font-size: 0.875rem;
      font-weight: 600;
      color: var(--color-on-surface);
    }
    .bac-empty-state p {
      font-size: 0.75rem;
      color: var(--color-on-surface-variant);
      max-width: 24rem;
    }
    /* Onglet admin actif (sidebar admin) — état piloté par switchAdminTab(). */
    .admin-tab-btn.active {
      background-color: color-mix(in srgb, var(--color-primary) 14%, transparent) !important;
      color: var(--color-primary) !important;
      border-color: color-mix(in srgb, var(--color-primary) 30%, transparent) !important;
      font-weight: 600 !important;
      box-shadow: 0 1px 3px color-mix(in srgb, #000 10%, transparent),
        inset 0 0 12px color-mix(in srgb, var(--color-primary) 8%, transparent);
    }
    .admin-tab-btn.active .material-symbols-outlined {
      color: var(--color-primary) !important;
      transform: scale(1.08);
    }
    /* ── Onglets BAC (chips segmentés) — style CENTRAL, tous les projets ─────
       Utilisé par solara / portfolio / solidarity / citadelle via .bac-tab-btn.
       Couleurs issues exclusivement des tokens de thème (var(--color-*)) via
       color-mix : le rendu suit automatiquement le thème et le mode clair/sombre.
       Ne pas redéfinir .bac-tab-btn dans un app : modifier ICI uniquement. */
    .bac-tab-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      padding: 0.4rem 0.75rem;
      border-radius: 0.75rem;
      font-size: 0.75rem;
      font-weight: 600;
      line-height: 1;
      white-space: nowrap;
      text-decoration: none;
      cursor: pointer;
      color: var(--color-on-surface-variant);
      background-color: color-mix(in srgb, var(--color-surface-container) 65%, transparent);
      border: 1px solid color-mix(in srgb, var(--color-outline-variant) 28%, transparent);
      transition: background-color 0.15s ease, color 0.15s ease,
        border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
    }
    .bac-tab-btn:hover {
      color: var(--color-on-surface);
      background-color: color-mix(in srgb, var(--color-surface-container-high) 75%, transparent);
      border-color: color-mix(in srgb, var(--color-outline-variant) 50%, transparent);
    }
    .bac-tab-btn:active {
      transform: translateY(1px);
    }
    .bac-tab-btn.active,
    .bac-tab-btn[aria-selected="true"] {
      color: var(--color-on-primary);
      background-color: var(--color-primary);
      border-color: transparent;
      font-weight: 700;
      box-shadow: 0 2px 8px -2px color-mix(in srgb, var(--color-primary) 55%, transparent);
    }
    .bac-tab-btn:focus-visible {
      outline: 2px solid var(--color-primary);
      outline-offset: 2px;
    }
    .sidebar-collapsed .secondary-sidebar {
      display: none !important;
    }
    .sidebar-collapsed .main-workspace {
      margin-left: 72px !important;
    }
    /* Rail primaire minimisé (bug pré-existant) : .no-scrollbar manquait sur
       les pages BAC + tooltips flottants. Source unique : renderer.ts. */
    ${PRIMARY_RAIL_SHARED_CSS}
  `;
  /* NOTE: les couleurs de thème viennent EXCLUSIVEMENT de theme-bridge
     (generateUnifiedThemeCssVariables). Ne pas ajouter d'override RGBA codé en
     dur ici : cela contournerait le Theme Manager. */
}

function headersToRecord(
  headers: http.IncomingHttpHeaders,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === "string") out[key] = value;
    else if (Array.isArray(value)) out[key] = value.join(", ");
  }
  return out;
}

/**
 * Construit le ViewModel de navigation primaire depuis la configuration
 * déclarative du Shell. Aucune autorisation n'est calculée ici : c'est une
 * projection d'affichage. Le filtrage par auth est purement visuel (guest
 * voit les BAC non protégés, authentifié voit tous les BAC déclarés).
 *
 * Conforme au principe ISP : le renderer reçoit uniquement les données
 * dont il a besoin pour l'affichage.
 */
function buildPrimaryNavViewModel(
  config: ShellConfiguration,
  ssrAuth: SsrAuthContext,
  activeRoute: string,
): ShellPrimaryNavViewModel {
  // Délégation au registre unique : aucune définition de route ni d'état
  // actif n'est recalculée ici (D01/D04).
  return buildPrimaryNavViewModelFromConfig(config, ssrAuth, activeRoute);
}

/**
 * Borne d'attente par provider de recherche : race côté Shell (borne
 * l'attente de la page, n'annule pas la requête kernel sous-jacente —
 * aucune infrastructure de cancellation n'existe dans le kernel).
 */
function withSearchTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error(`search provider timeout ${ms}ms`)), ms);
    }),
  ]);
}

/**
 * Agrégation des hits des providers modulaires pour une requête : tous les
 * providers en parallèle borné, échec d'un provider = section absente
 * (journalisé), jamais d'erreur page. Requête < 2 caractères : aucun appel
 * métier (les entrées locales apps/outils restent cherchables par le
 * matcher pur). Le viewer est exclu de ses propres résultats personnes
 * (défense en profondeur — les handlers filtrent déjà quand un principal
 * est présent dans leur contexte kernel).
 */
async function loadSearchProviderHits(
  query: string,
  principalId: string | undefined,
): Promise<SearchHit[]> {
  if (query.length < 2 || searchProviders.length === 0) return [];
  const tenantId = resolveTenantId();
  const settled = await Promise.allSettled(
    searchProviders.map(async (provider) => ({
      bacId: provider.bacId,
      hits: await withSearchTimeout(
        provider.search(
          { query, limit: 10 },
          { tenantId, principalId },
        ),
        2000,
      ),
    })),
  );
  const hits: SearchHit[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled") {
      hits.push(...result.value.hits);
    } else {
      logger.error("[search] provider en échec (section absente):", {
        error: result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
    }
  }
  return principalId
    ? hits.filter((hit) => !(hit.kind === "solara.profile" && hit.id === principalId))
    : hits;
}

/**
 * Permissions effectives du viewer pour les descripteurs BAC et la
 * navigation secondaire (tous BAC) : profil SSR UNION grants gouvernés
 * (`config/capability-grants.json`), via le helper partagé des routes API
 * (`resolveEffectivePermissions`) — le profil de session seul porte
 * toujours `permissions: []`. FAIL-CLOSED déclaratif : toute erreur de
 * résolution journalisée en erreur nommée retombe sur une liste vide
 * (aucune page BAC déclarée n'est alors visible), jamais sur un défaut
 * visible. Anonyme : pas d'enrichissement, profil seul.
 */
async function resolveViewerEffectivePermissions(
  currentUser: UserProfile,
  ssrAuth: SsrAuthContext,
): Promise<readonly string[]> {
  if (ssrAuth.kind === "anonymous") return currentUser.permissions;
  try {
    return await resolveEffectivePermissions({
      currentUser,
      tenantId: resolveTenantId(),
      isAuthenticated: true,
    });
  } catch (err) {
    logger.error(
      "[viewer-permissions] résolution des permissions effectives du viewer en échec — pages BAC masquées (fail-closed) :",
      { message: err instanceof Error ? err.message : String(err) },
    );
    return [];
  }
}

/**
 * Navigation secondaire d'une requête.
 *
 * 1. Si l'URL correspond à une surface déclarée (`experienceSurfaceRegistry`),
 *    le moteur projette son slot `navigation` — c'est la voie normale.
 * 2. Sinon, repli sur la navigation déclarative de configuration : aucun BAC
 *    existant ne perd sa sidebar.
 *
 * Les capacités du Space viennent du port `SurfaceContextPort` (le Shell
 * n'importe jamais le domaine Spaces) ; les permissions sont une donnée
 * d'affichage reçue, jamais une autorisation (INV-EXP-007).
 */
async function resolveSecondaryNavViewModel(
  config: ShellConfiguration | null,
  bac: { id: string; name: string; route: string },
  url: string,
  spaceId: string | null,
  visiblePermissions: readonly string[],
  principalId?: string,
  experienceState?: ShellExperienceContext,
  spacesContext?: {
    availableSpaces: readonly SpaceProfile[];
    activeSpaceId?: string;
  },
): Promise<ShellSecondaryNavViewModel | undefined> {
  const fallback = config
    ? buildSecondaryNavViewModelFromConfig(config, bac.id, url)
    : undefined;
  const context = await resolveSurfaceContext(spaceId);

  // S2 : avec une autorité de résolution installée, un Space ciblé mais non
  // accessible au principal ne doit filtrer ni révéler ses features.
  // Filtre strict ([]) plutôt que l'absence de filtre historique.
  // Exception — surface publique du profil (`spaces.profile`, declarée par
  // le BAC Spaces) : les modules activés d'un Space public sont une donnée
  // d'affichage (le profil affiche leur nombre à tout visiteur, et le port
  // de contexte les fournit déjà aux requêtes anonymes, sans principal).
  // On conserve donc les capacités du port de contexte pour cette surface,
  // sans affaiblir le filtre strict des surfaces de gestion (dashboard).
  const matchedSurfaceId =
    experienceSurfaceRegistry.matchRoute(url)?.surface.id;
  const isPublicProfileSurface = matchedSurfaceId === "spaces.profile";
  let enabledCapabilities: readonly string[] | undefined =
    context?.enabledCapabilities;
  if (spaceId && principalId && hasSpaceContextPort() && !isPublicProfileSurface) {
    const accessible = await resolveSpaceContextForViewer(spaceId, principalId);
    enabledCapabilities =
      accessible === undefined ? [] : (accessible.enabledCapabilities ?? []);
  }

  // M-007 : état discriminé du kernel — résolu = contributions filtrées du
  // moteur exclusivement ; échec = aucune contribution (jamais le singleton) ;
  // absent = comportement historique (registre global + repli config).
  const activeContributions =
    experienceState === undefined
      ? undefined
      : experienceState.state === "failed"
        ? []
        : experienceState.experience.composition.activeContributions;

  const viewModel = buildExperienceSecondaryNav({
    url,
    bacId: bac.id,
    bacName: bac.name,
    bacRoute: bac.route,
    visiblePermissions,
    ...(enabledCapabilities !== undefined ? { enabledCapabilities } : {}),
    ...(activeContributions !== undefined ? { activeContributions } : {}),
    ...(fallback !== undefined ? { fallback } : {}),
  });

  // Sidebar Imperia — sections par BAC dérivées du registre d'expérience.
  //
  // Chemin PROUVÉ en production Shell pour `/imperia` : le kernel résout
  // l'expérience une fois et la transmet en mode résolu (M-007) ; or
  // `experienceSurfaceRegistry` ne contient aucune surface Imperia (seules
  // les surfaces Spaces sont enregistrées), donc
  // `buildExperienceSecondaryNav` retourne `undefined` et, sans ce
  // branchement, le renderer retombait sur sa branche historique codée en
  // dur à sections vides. Adaptateur minimal (migration-vers-moteur, voir
  // `imperia-bac-nav.ts`) : base = le ViewModel moteur s'il existe, sinon
  // le repli configuration (groupes natifs Gouvernance / Gestion
  // Plateforme inchangés) ; sections BAC ajoutées APRÈS, toujours
  // dérivées du registre à chaque résolution — aucun registre parallèle.
  if (isImperiaBacId(bac.id)) {
    const base = viewModel ?? fallback;
    if (base === undefined) return undefined;
    let registry: ReturnType<typeof createContributionRegistry>;
    if (activeContributions !== undefined) {
      try {
        registry = createContributionRegistry();
        for (const contribution of activeContributions) {
          registry.register(contribution);
        }
      } catch (err) {
        // Doublon/invalidité dans les contributions résolues : erreur
        // nommée (le message du registre porte l'id), sections BAC
        // masquées, groupes natifs conservés — jamais de second registre.
        logger.error(
          "[imperia-nav] contributions résolues inexploitables — sections BAC masquées (fail-closed) :",
          { message: err instanceof Error ? err.message : String(err) },
        );
        return base;
      }
    } else {
      registry = experienceContributionRegistry;
    }
    const bacGroups = buildImperiaBacNavGroups({
      registry,
      bacContributions: config?.bacContributions ?? [],
      url,
      visiblePermissions,
      logger,
    });
    return appendImperiaBacNavGroups(base, bacGroups);
  }

  // Switcher d'espace (acting-as) : uniquement sur le cadre du dashboard
  // Spaces, pendant la navigation dans le dashboard. Les espaces listés sont
  // ceux déjà filtrés pour le principal (`availableSpaces` du port Spaces) ;
  // aucun autre Space n'est révélé. Sans surface dashboard ou sans espace
  // accessible, la sidebar reste inchangée.
  if (viewModel === undefined || matchedSurfaceId !== "spaces.dashboard") {
    return viewModel;
  }
  const availableSpaces = spacesContext?.availableSpaces ?? [];
  if (availableSpaces.length === 0) return viewModel;
  const targetedSpace = spaceId
    ? availableSpaces.find(
        (space) => space.id === spaceId || space.handle === `@${spaceId}`,
      )
    : undefined;
  const activeSpaceId = targetedSpace?.id ?? spacesContext?.activeSpaceId;
  return {
    ...viewModel,
    spaces: availableSpaces.map((space) => ({
      id: space.id,
      name: space.name,
      active: space.id === activeSpaceId,
    })),
  };
}

async function handleRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  requestId: string,
  experienceState?: ShellExperienceContext,
): Promise<void> {
  try {
    // Inject standard OWASP security headers
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-XSS-Protection", "1; mode=block");
    // Per-request tracing header (OBS-TRC-01)
    res.setHeader("X-Request-Id", requestId);

    const parsedUrl = new URL(
      req.url || "/",
      `http://${req.headers.host || "localhost"}`,
    );
    const pathname = parsedUrl.pathname;

    // 1b. Rate limiting on API routes (S-04). Static assets are exempt.
    // Sensitive endpoints get the strict bucket (15 burst, 2/s refill).
    if (pathname.startsWith("/api/")) {
      const strict = STRICT_RATE_LIMIT_PREFIXES.some((prefix) =>
        pathname.startsWith(prefix),
      );
      const allow = (
        strict ? strictRateLimiter : standardRateLimiter
      ).middleware(pathname);
      if (!allow(req, res)) return;
    }

    // 1. Static Assets Delivery (public/ root serves both /public/* and root assets like /site.webmanifest)
    const publicDir = path.resolve(process.cwd(), "public");
    const appsDir = path.resolve(process.cwd(), "apps");
    // ADR-0054 Media-1 : lecture seule des médias Portfolio écrits par le
    // MediaManagementService (`storage/portfolio/vendables/…`), exposés sous
    // /media/portfolio/. GET uniquement — les autres méthodes ne tombent pas
    // dans le statique.
    const mediaPortfolioDir = path.resolve(process.cwd(), "storage", "portfolio");
    let staticPath: string | null = null;

    if (pathname.startsWith("/public/")) {
      // Explicit /public/* path
      staticPath = path.resolve(process.cwd(), "." + pathname);
    } else if (pathname.startsWith("/apps/")) {
      // BAC assets path (e.g. /apps/commerce/assets/icon.svg)
      staticPath = path.resolve(process.cwd(), "." + pathname);
    } else if (req.method === "GET" && pathname.startsWith("/media/portfolio/")) {
      // M-006 T1 Lot B : serving statique Portfolio gaté par le service
      // d'activation (même garde que le dispatcher API) — Portfolio
      // désactivé => 404 avant tout service de fichier. Service non
      // encore résolu (avant initializeShell) = historique inchangé ;
      // exception de lecture = fail-closed (désactivé).
      let portfolioEnabled = true;
      if (bacActivationService !== null) {
        try {
          portfolioEnabled =
            bacActivationService.isEnabled("portfolio") === true;
        } catch {
          portfolioEnabled = false;
        }
      }
      if (!portfolioEnabled) {
        sendProblemResponse(
          res,
          404,
          "Endpoint Not Found",
          `La ressource d'API ${pathname} n'est pas définie.`,
        );
        return;
      }
      staticPath = path.resolve(
        mediaPortfolioDir,
        "." + pathname.substring("/media/portfolio".length),
      );
    } else if (
      // Root-level static assets (favicon, manifest, etc.)
      pathname === "/site.webmanifest" ||
      pathname === "/favicon.ico" ||
      pathname === "/favicon.svg" ||
      pathname === "/robots.txt"
    ) {
      staticPath = path.resolve(publicDir, "." + pathname);
    }
    
    if (staticPath) {
      const isInsideDir = (root: string): boolean =>
        staticPath === root || staticPath!.startsWith(root + path.sep);
      if (
        !isInsideDir(publicDir) &&
        !isInsideDir(appsDir) &&
        !isInsideDir(mediaPortfolioDir)
      ) {
        res.writeHead(403, { "Content-Type": "text/plain" });
        res.end("Forbidden");
        return;
      }
      if (fs.existsSync(staticPath) && fs.statSync(staticPath).isFile()) {
        const ext = path.extname(staticPath).toLowerCase();
        res.writeHead(200, {
          "Content-Type":
            STATIC_MIME_TYPES[ext] ||
            (ext === ".webp" ? "image/webp" : "application/octet-stream"),
        });
        fs.createReadStream(staticPath).pipe(res);
        return;
      }
    }

    // 2. Resolve User, Active Space & Theme Mode context (VULN-01: default unauthenticated role is member)
    // Single source of truth: profiles.ts (S-01/A-01). The role cookie is a
    // demo credential — never a trust boundary; production gates live in
    // SecurityGuard + isDemoMode().
    // AUTH-07: request identity for the navbar boundary. Real sessions win;
    // demo personas only when demo mode is on; otherwise explicit anonymous
    // (auth buttons, never the user menu). Identity roles are read from the
    // session's identity row so admin/superadmin BACs (e.g. Imperia) are
    // reachable by real accounts.
    const ssrAuth: SsrAuthContext = await buildSsrAuthContext(req, parsedUrl, {
      resolveIdentity: resolveSsrIdentity,
    });
    // `currentUser` stays the rendering/execution projection: the resolved
    // session profile when authenticated/demo, the neutral profile otherwise.
    const currentUser: UserProfile =
      ssrAuth.kind === "anonymous"
        ? getActiveUserProfile(req, parsedUrl)
        : ssrAuth.profile;
    // Navigation profile derived from the SAME access policy as the route
    // guard below (never `allowedBacs` as a competing authority). Display
    // only — enforcement happens in the guard.
    const navProfile: UserProfile = buildNavProfile(ssrAuth, apps);
    // S2 : le cookie n'est qu'une sélection ; Spaces revalide l'appartenance du
    // principal à chaque requête. Aucun repli sur un autre Space.
    const activePrincipalId =
      ssrAuth.kind === "authenticated" ? currentUser.id : undefined;
    const activeSpaceResolution = await resolveActiveSpaceContext(
      req,
      parsedUrl,
      activePrincipalId,
    );
    if (activeSpaceResolution.shouldClearSelectionCookie) {
      res.setHeader("Set-Cookie", clearActiveSpaceCookie());
    }
    const activeSpaceProfile = activeSpaceResolution.profile;
    const availableSpaces = activeSpaceResolution.availableSpaces;
    const currentSpace = activeSpaceProfile ? activeSpaceProfile.id : null;
    // Space ciblé par la surface courante : `?space=` / `?spaceId=` priment sur
    // la sélection cookie, car une page BAC peut afficher un Space différent
    // de l'actif. Le candidat cookie (même sélection que celle lue par les
    // descripteurs) prime ensuite sur le profil actif résolu : la sidebar
    // filtre alors sur le Space réellement rendu. Ce candidat n'est qu'un
    // contexte d'affichage — la résolution viewer stricte (S2) s'applique
    // toujours ensuite pour les surfaces de gestion.
    const surfaceSpaceId =
      parsedUrl.searchParams.get("space") ??
      parsedUrl.searchParams.get("spaceId") ??
      parseActiveSpaceCookie(req) ??
      currentSpace;
    // TEMPORARY theme palette override (dev switch): a `mosaix_theme_id` cookie
    // previews any theme from themes/ at the HIGHEST priority. Invalid values
    // simply fall through the normal hierarchy inside resolveTheme().
    // Remove together with `theme-palette-routes.ts` and the header selector.
    const themeIdCookie = (req.headers.cookie || "").match(
      /mosaix_theme_id=([a-z0-9-]+)/i,
    );
    const themeOverride = themeIdCookie ? themeIdCookie[1] : undefined;
    // Resolve the theme for the resolved space (or fallback to platform default)
    const resolvedTheme = await resolveTheme(
      themeOverride ?? activeSpaceProfile?.themeId,
      persistedPlatformThemeId ?? undefined,
      app.appConfig.platform,
    );
    // Store in AsyncLocalStorage so downstream rendering can access it without globals
    renderContext.enterWith({ space: activeSpaceProfile, theme: resolvedTheme });

    // Declare theme variables at outer scope so they remain accessible after the closure
    // Initialize with defaults; they will be assigned inside runWithThemeContext
    let currentThemeMode: ThemeMode = "dark" as ThemeMode;
    let sharedStyles: string = "";
    let primaryNav: ShellPrimaryNavViewModel | undefined;

    // P0-1 : `handled` indique si la requête a déjà été répondue DANS le
    // contexte de thème. Sans ce booléen, le pipeline reprenait au routage BAC
    // après la fermeture du contexte et écrivait des en-têtes déjà envoyés
    // (ERR_HTTP_HEADERS_SENT sur chaque requête API/login).
    const handled = await runWithThemeContext(async (): Promise<boolean> => {
      // Tell the theme bridge the active theme id
      ShellThemeProvider.setActiveThemeId(resolvedTheme.themeId);
      const themeCookie = (req.headers.cookie || "").match(
        /mosaix_theme_mode=([a-z-]+)/,
      );
      const requestedTheme = themeCookie ? themeCookie[1] : "";
      currentThemeMode =
        requestedTheme === "light" ||
        requestedTheme === "system"
          ? requestedTheme
          : "dark";

      await applyThemeMode(currentThemeMode);

      sharedStyles = getSharedStyles(currentThemeMode);

      // Navigation primaire depuis la configuration déclarative (projection d'affichage).
      // Aucune autorisation calculée ici : le route guard reste le point d'application.
      primaryNav = shellConfiguration
        ? buildPrimaryNavViewModel(shellConfiguration, ssrAuth, pathname)
        : undefined;

      // 3. Platform Maintenance Gate Middleware (FEAT-01)
      if (
        handleMaintenanceGate(
          req,
          res,
          pathname,
          currentUser.role,
          currentThemeMode,
          sharedStyles,
        )
      ) {
        return true;
      }

      // 3b. Cookie-mutation origin proof (Lot 1C): fail-closed same-origin
      // check for mutative requests carrying the session cookie, plus the
      // session-establishing login/register POSTs (login CSRF). Bearer-only
      // and public requests without the session cookie are untouched.
      if (
        !isSafeMethod(req.method ?? "GET") &&
        (hasCookie(req.headers.cookie, SESSION_COOKIE_NAME) ||
          pathname === "/api/auth/login" ||
          pathname === "/api/auth/register" ||
          pathname === "/api/auth/password-reset/request" ||
          pathname === "/api/auth/password-reset/reset")
      ) {
        const forwardedProto = req.headers["x-forwarded-proto"];
        const expectedOrigin = resolveExpectedOrigin({
          host: req.headers.host,
          secureTransport:
            (req.socket as { encrypted?: boolean } | undefined)?.encrypted === true,
          forwardedProto: Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto,
          trustProxy: process.env.MOSAIX_TRUST_PROXY === "1",
        });
        const evaluation = evaluateCookieMutationOrigin(
          { method: req.method ?? "GET", headers: req.headers },
          expectedOrigin,
        );
        if (!evaluation.allow) {
          sendProblemResponse(res, 403, "Forbidden", "Cross-origin cookie mutation refused.", {
            reason: evaluation.reason,
          });
          return true;
        }
      }

      // 4. API Request Dispatcher (Theme, User, Flags, Compositions, Auth, Feed, GDPR, SSE)
      const isApiHandled = await dispatchApiRequest(req, res, parsedUrl, {
        activeMode: currentThemeMode,
        currentUser,
        tenantId: resolveTenantId(),
        compositionOverrideManager,
        feedService: getFeedService(app.dbAdapter),
        eventBackplane: distributedEventBackplane,
        anonymizationOrchestrator: getAnonymizationOrchestrator(app.dbAdapter),
        db: app.dbAdapter,
        identityStore,
        // buildProposalServices non fourni par le Shell : le projet doit
        // injecter ses propres services métier via la configuration.
        // Voir commentaire aux imports (suppression des imports Portfolio concrets).
        // Espaces : service fourni par son composition root public (création).
        buildSpaceServices,
        // Beam : envoi de messages depuis l'interface (POST /api/beam/*).
        buildBeamServices,
        // Citadelle : admin user management (GET/POST/PATCH/DELETE /api/admin/users).
        buildCitadelleServices,
        // Imperia : gouvernance plateforme (GET/PUT/POST /api/imperia/*).
        buildImperiaServices,
        // Solara : réseau social (GET/POST /api/solara/*).
        buildSolaraServices,
        // Commerce : commandes (GET/POST /api/commerce/*).
        buildCommerceServices,
        // Booking : réservations (POST /api/booking/reservations).
        buildBookingServices,
        // Avenza : événements (GET/POST /api/avanza/events/*).
        buildAvanzaServices,
        // Billetterie P5.3.2 : webhook paiement vérifié (orchestrateur Shell).
        buildPaymentConfirmationServices: (db) => ({
          orchestrator: createPaymentConfirmationOrchestratorFromDb(db),
        }),
        // Solidarity : coordination de crise (GET/POST /api/solidarity/*).
        buildSolidarityServices,
        // Portfolio media (ADR-0054 Media-1) : handlers média uniquement.
        buildPortfolioServices,
        buildTrustServices,
        // M-006 T1 Lot B : service d'activation BAC injecté au dispatcher
        // (contexte construit par requête, après initializeShell()) —
        // getBacActivationService() ci-dessus lève avant son hydratation.
        bacActivation: getBacActivationService(),
        // M-006 T2-2 lot B : coordinateur physique injecté au dispatcher
        // (consommé par la route système toggle ; absent avant la fin de
        // initializeShell() = toggle gate-only historique).
        bacTogglePhysical: bacTogglePhysicalCoordinator ?? undefined,
        isAuthenticated: ssrAuth.kind !== "anonymous",
      });
      if (isApiHandled) {
        return true;
      }

      // 4b. Public auth pages (login + public registration + Lot 4 password
      // recovery, all functional). Authenticated/demo sessions have no
      // business here → back to `next` (same 302 as login/register).
      if (
        pathname === "/login" ||
        pathname === "/register" ||
        pathname === "/forgot-password" ||
        pathname === "/reset-password"
      ) {
        if (req.method !== "GET") {
          res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Method not allowed");
          return true;
        }
        const safeNext = resolveSafeNext(parsedUrl.searchParams.get("next"));
        if (ssrAuth.kind !== "anonymous") {
          res.writeHead(302, { Location: safeNext });
          res.end();
          return true;
        }
        const html =
          pathname === "/login"
            ? renderLoginPage({
                activeMode: currentThemeMode,
                sharedStyles,
                safeNext,
                requestUrl: req.url,
                recoveryHref: "/forgot-password",
              })
            : pathname === "/register"
              ? renderRegisterPage({
                  activeMode: currentThemeMode,
                  sharedStyles,
                  safeNext,
                  requestUrl: req.url,
                })
              : pathname === "/forgot-password"
                ? renderForgotPasswordPage({
                    activeMode: currentThemeMode,
                    sharedStyles,
                    safeNext,
                    requestUrl: req.url,
                  })
                : renderResetPasswordPage({
                    activeMode: currentThemeMode,
                    sharedStyles,
                    safeNext,
                    requestUrl: req.url,
                    token: parsedUrl.searchParams.get("token") ?? "",
                  });
        sendHtml(res, html);
        return true;
      }

      // 4c. Page de recherche globale dédiée (aucune donnée inventée : le
      // catalogue cherchable est la projection de navigation réelle).
      if (pathname === "/search") {
        if (req.method !== "GET") {
          res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Method not allowed");
          return true;
        }
        const query = (parsedUrl.searchParams.get("q") ?? "").trim().slice(0, 120);
        const tab = normalizeSearchTab(parsedUrl.searchParams.get("tab"));
        const providerHits = await loadSearchProviderHits(query, activePrincipalId);
        const entries = buildSearchEntries({
          config: shellConfiguration,
          apps,
          primaryNav,
          providerHits,
        });
        const searchSecondaryNav = await resolveSecondaryNavViewModel(
          shellConfiguration,
          { id: "shell_search", name: "Recherche", route: "/search" },
          req.url || pathname,
          surfaceSpaceId,
          currentUser.permissions,
          activePrincipalId,
          experienceState,
          { availableSpaces, activeSpaceId: activeSpaceProfile?.id },
        );
        const html = renderBacPage({
          activeMode: currentThemeMode,
          sharedStyles,
          themeStyle: renderThemeStyleTag(currentThemeMode),
          matchedApp: {
            id: "shell_search",
            name: "Recherche",
            route: "/search",
            category: "Découverte",
          },
          currentUser,
          currentSpace: activeSpaceProfile,
          availableSpaces,
          renderedContent: renderSearchView({ query, tab, entries }),
          requestUrl: req.url,
          auth: ssrAuth,
          navProfile,
          primaryNav,
          secondaryNav: searchSecondaryNav,
        });
        sendHtml(res, html);
        return true;
      }

      // 4d-bis. Export iCalendar de l'agenda fusionné (grille/ICS) : mêmes
      // lectures viewer que /agenda, projetées en VEVENT par le générateur
      // corrigé de Booking. Anonyme ⇒ 401 explicite (pas de redirection).
      if (pathname === "/agenda.ics") {
        if (req.method !== "GET") {
          res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Method not allowed");
          return true;
        }
        if (ssrAuth.kind === "anonymous") {
          res.writeHead(401, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Authentication required");
          return true;
        }
        let icsWindow: ReturnType<typeof resolveAgendaWindow>;
        try {
          icsWindow = resolveAgendaWindow(
            parsedUrl.searchParams.get("from"),
            parsedUrl.searchParams.get("to"),
          );
        } catch (err) {
          if (err instanceof AgendaValidationError) {
            res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
            res.end(err.message);
            return true;
          }
          throw err;
        }
        const allIcsPorts = createAgendaPorts(app.dbAdapter);
        const icsAgenda = await buildViewerAgenda(
          {
            ...(isBacActivationEnabled("avanza") && allIcsPorts.avanza
              ? { avanza: allIcsPorts.avanza }
              : {}),
            ...(isBacActivationEnabled("booking") && allIcsPorts.booking
              ? { booking: allIcsPorts.booking }
              : {}),
          },
          currentUser.id,
          icsWindow,
        );
        const headers: Record<string, string> = {
          "Content-Type": "text/calendar; charset=utf-8",
          "Content-Disposition": 'attachment; filename="mon-agenda.ics"',
        };
        if (icsAgenda.degradedSources.length > 0) {
          headers["X-Mosaix-Degraded-Sources"] = icsAgenda.degradedSources.join(",");
        }
        res.writeHead(200, headers);
        res.end(generateAgendaIcs(icsAgenda.entries));
        return true;
      }

      // 4d. « Mon agenda » : composition Shell lecture seule des engagements
      // du viewer (événements Avenza + réservations Booking), fusionnés en
      // mémoire par `buildViewerAgenda` — aucune copie, aucun droit élargi :
      // chaque source évalue le viewer chez son propriétaire. Les BAC
      // désactivés sont exclus et reportés « Données indisponibles ».
      // Vues liste/semaine/mois (grille) : la fenêtre se résout depuis
      // l'ancrage quand une vue grille est demandée.
      if (pathname === "/agenda") {
        if (req.method !== "GET") {
          res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Method not allowed");
          return true;
        }
        if (ssrAuth.kind === "anonymous") {
          res.writeHead(302, { Location: "/login?next=%2Fagenda" });
          res.end();
          return true;
        }
        const agendaView = normalizeAgendaView(parsedUrl.searchParams.get("view"));
        const gridAnchor =
          agendaView === "list"
            ? undefined
            : resolveGridAnchor(agendaView, parsedUrl.searchParams.get("anchor"));
        let agendaWindow: ReturnType<typeof resolveAgendaWindow>;
        try {
          agendaWindow =
            gridAnchor && agendaView !== "list"
              ? resolveAgendaWindow(gridAnchor.from, gridAnchor.to)
              : resolveAgendaWindow(
                  parsedUrl.searchParams.get("from"),
                  parsedUrl.searchParams.get("to"),
                );
        } catch (err) {
          if (err instanceof AgendaValidationError) {
            res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
            res.end(err.message);
            return true;
          }
          throw err;
        }
        const allAgendaPorts = createAgendaPorts(app.dbAdapter);
        const agenda = await buildViewerAgenda(
          {
            ...(isBacActivationEnabled("avanza") && allAgendaPorts.avanza
              ? { avanza: allAgendaPorts.avanza }
              : {}),
            ...(isBacActivationEnabled("booking") && allAgendaPorts.booking
              ? { booking: allAgendaPorts.booking }
              : {}),
          },
          currentUser.id,
          agendaWindow,
        );
        const agendaSecondaryNav = await resolveSecondaryNavViewModel(
          shellConfiguration,
          { id: "shell_agenda", name: "Mon agenda", route: "/agenda" },
          req.url || pathname,
          surfaceSpaceId,
          currentUser.permissions,
          activePrincipalId,
          experienceState,
          { availableSpaces, activeSpaceId: activeSpaceProfile?.id },
        );
        const html = renderBacPage({
          activeMode: currentThemeMode,
          sharedStyles,
          themeStyle: renderThemeStyleTag(currentThemeMode),
          matchedApp: {
            id: "shell_agenda",
            name: "Mon agenda",
            route: "/agenda",
            category: "Personnel",
          },
          currentUser,
          currentSpace: activeSpaceProfile,
          availableSpaces,
          renderedContent: renderAgendaView({
            entries: agenda.entries,
            from: agenda.from,
            to: agenda.to,
            degradedSources: agenda.degradedSources,
            view: agendaView,
            anchor: gridAnchor?.anchor,
          }),
          requestUrl: req.url,
          auth: ssrAuth,
          navProfile,
          primaryNav,
          secondaryNav: agendaSecondaryNav,
        });
        sendHtml(res, html);
        return true;
      }

      // Aucun handler du contexte n'a répondu : le pipeline parent poursuit
      // (routage BAC, BAC par défaut, home).
      return false;
    });

    if (handled) {
      return;
    }


    // Legacy route: the former "identity" module is now Citadelle.
    // Old bookmarks must not silently fall through to the default BAC.
    if (pathname === "/identity" || pathname.startsWith("/identity/")) {
      res.writeHead(302, { Location: "/citadelle?tab=account" });
      res.end();
      return;
    }

    // Console admin Avenza : rendue dans Imperia (contribution
    // AdminPageContribution) — l'URL déclarée /avanza/admin/events
    // intercepte sinon le descripteur public Avenza (préfixe /avanza).
    if (pathname === "/avanza/admin/events") {
      res.writeHead(302, {
        Location: "/imperia?tab=apps&page=avanza-admin-events",
      });
      res.end();
      return;
    }

    // 5. BAC Workspace Views Routing
    const matchedApp = apps.find(
      (app) => pathname === app.route || pathname.startsWith(app.route + "/"),
    );

    if (matchedApp) {
      const cleanAppId = matchedApp.id.replace(/^@(?:apps|ijideals)\//, "");
      // Global BAC access policy (guest boundary): same resolver as nav
      // filtering. `?view=` AND `?page=` normalization is shared so a request
      // can never be authorized under one interpretation and rendered under
      // another. Public auth pages (Citadelle) are mounted on `?page=`, while
      // legacy BAC sub-views use `?view=` — both must go through the same key.
      const parsedView = parseBacAccessKey(parsedUrl.searchParams, cleanAppId);
      // M-006 T1 Lot C, corrigé HOLD T1 (arbitrage ChatGPT) : la coupure
      // d'activation vit dans `resolveBacAccess` (test avant les règles →
      // kind explicite `disabled`, même réponse anonyme/authentifié) —
      // elle précède le rendu descripteur, le fallback `renderView`
      // (carte discoverApps) et `renderBacAdminSafely` ci-dessous : aucun
      // chemin ne contourne le garde. La branche ambiguë manuelle teste
      // l'activation d'abord (`isBacActivationEnabled`) pour produire le
      // même kind `disabled` sur un BAC coupé.
      // Ambiguous key (repeated param, or `?view=` conflicting with `?page=`)
      // is refused outright — never authorized under one interpretation and
      // rendered under another.
      const decision = parsedView.ambiguous
        ? !isBacActivationEnabled(cleanAppId)
          ? { kind: "disabled" as const }
          : ssrAuth.kind === "anonymous"
            ? { kind: "login" as const }
            : { kind: "forbidden" as const }
        : resolveBacAccess(ssrAuth, cleanAppId, parsedView.key);

      if (decision.kind !== "allowed") {
        if (decision.kind === "disabled") {
          // 404 explicite « BAC désactivé » (design arbitré) : même patron
          // visuel que la page 403 ci-dessous, aucun rendu du descripteur,
          // aucun fallback discoverApps, pas de 302 login. Seul le nom
          // public du BAC matché est affiché (échappé, aucune donnée
          // sensible).
          res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
          res.end(`
        <div style="font-family:sans-serif; text-align:center; padding:50px;">
          <h2 style="color:#ef4444;">BAC désactivé</h2>
          <p>Le module <strong>${escapeHtml(matchedApp.name)}</strong> est désactivé.</p>
          <a href="/" style="color:#6366f1;">&larr; Retour à l'accueil</a>
        </div>
      `);
          return;
        }
        if (decision.kind === "login") {
          const here = pathname + (parsedUrl.search || "");
          res.writeHead(302, {
            Location: `/login?next=${encodeURIComponent(resolveSafeNext(here))}`,
          });
          res.end();
          return;
        }
        res.writeHead(403, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`
        <div style="font-family:sans-serif; text-align:center; padding:50px;">
          <h2 style="color:#ef4444;">Accès non autorisé</h2>
          <p>Votre profil (${escapeHtml(navProfile.roleLabel)}) n'a pas accès au module <strong>${escapeHtml(matchedApp.name)}</strong>.</p>
          <a href="/" style="color:#6366f1;">&larr; Retour à l'accueil</a>
        </div>
      `);
        return;
      }

      // Live read (D-01): never cache the plugin registry across requests.
      const bacEntry = DynamicBacRegistry.getAll().find(
        (b) => b.id === matchedApp.id,
      );
      const appContributions = bacEntry ? bacEntry.contributions : [];

      let renderedContent: string;
      // loadDescriptor lazy-loads + caches; getDescriptor is the sync
      // re-read fallback (T-05: same contract, no I/O).
      const descriptor =
        (await bacOrchestrator.loadDescriptor(matchedApp.id)) ||
        bacOrchestrator.getDescriptor(matchedApp.id);

      // Permissions EFFECTIVES du viewer (profil UNION grants gouvernés)
      // pour le descripteur ET la navigation secondaire, tous BAC — le
      // profil de session seul porte toujours `permissions: []` (voir
      // `resolveViewerEffectivePermissions`, fail-closed sur erreur).
      const viewerPermissions = await resolveViewerEffectivePermissions(
        currentUser,
        ssrAuth,
      );

      if (descriptor) {
        // Least privilege for anonymous renders: BAC views must never see
        // member roles/permissions through the execution context.
        // isAuthenticated comes from the resolved session (ssrAuth), never
        // from roles (VUES-AUTHFLAG-01).
        const execUser =
          ssrAuth.kind === "anonymous"
            ? { id: "guest", roles: [] as string[], permissions: [] as string[], isAuthenticated: false as const }
            : {
                id: currentUser.id,
                displayName: currentUser.name,
                ...(currentUser.email ? { email: currentUser.email } : {}),
                roles: [currentUser.role],
                permissions: viewerPermissions
                  ? [...viewerPermissions]
                  : currentUser.permissions,
                isAuthenticated: true as const,
              };
        const executionContext: BacExecutionContext = {
          // Lot 7 P1 : provenance unique du tenant — résolu par requête
          // via resolveTenantId() (même source que le dispatcher API),
          // jamais codé en dur ni pris au démarrage.
          tenantId: resolveTenantId(),
          spaceId: currentSpace,
          user: execUser,
          theme: {
            // "system" has no runtime rendering — resolve to light (matches SSR default branch).
            mode: currentThemeMode === "system" ? "light" : currentThemeMode,
          },
          request: {
            path: pathname,
            query: Object.fromEntries(parsedUrl.searchParams.entries()),
            headers: headersToRecord(req.headers),
          },
        };
        try {
          const renderResult = await descriptor.render(executionContext);
          renderedContent = renderResult.contentHtml;
        } catch (err) {
          renderedContent = `<div class="p-6 text-rose-400">Erreur d'exécution du descripteur: ${escapeHtml(String(err))}</div>`;
        }
      } else if (typeof matchedApp.renderView === "function") {
        try {
          renderedContent = matchedApp.renderView(pathname);
        } catch (err) {
          renderedContent = `<div class="p-6 text-rose-400">Erreur d'exécution: ${escapeHtml(String(err))}</div>`;
        }
      } else {
        renderedContent = renderBacAdminSafely(matchedApp.id, appContributions);
      }

      const secondaryNav = await resolveSecondaryNavViewModel(
        shellConfiguration,
        matchedApp,
        req.url || pathname,
        surfaceSpaceId,
        viewerPermissions ?? currentUser.permissions,
        activePrincipalId,
        experienceState,
        { availableSpaces, activeSpaceId: activeSpaceProfile?.id },
      );

      const html = renderBacPage({
        activeMode: currentThemeMode,
        sharedStyles,
        themeStyle: renderThemeStyleTag(currentThemeMode),
        matchedApp,
        currentUser,
        currentSpace: activeSpaceProfile,
        availableSpaces,
        renderedContent,
        requestUrl: req.url,
        auth: ssrAuth,
        navProfile,
        primaryNav,
        secondaryNav,
      });

      sendHtml(res, html);
      return;
    }

    // 5bis. URL inconnue (B-10) : aucun handler ci-dessus (statique existant,
    // dispatcher API et ses routes système, pages auth/recherche/agenda,
    // redirects legacy, routes BAC explicites) n'a répondu. Le BAC par
    // défaut et la home ne servent que la racine « / » (cf. contrat de
    // `resolveDefaultBac` : « mount for the root '/' route ») — tout autre
    // chemin non matché reçoit un 404 explicite au lieu d'un rendu 200
    // du défaut/home sous une URL inchangée. « / » suit inchangé ci-dessous
    // (anonyme ⇒ 302 /commerce ; authentifié ⇒ BAC par défaut ou home).
    if (pathname !== "/") {
      res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`
        <div style="font-family:sans-serif; text-align:center; padding:50px;">
          <h2 style="color:#ef4444;">Page introuvable</h2>
          <p>La page <strong>${escapeHtml(pathname)}</strong> n'existe pas.</p>
          <a href="/" style="color:#6366f1;">&larr; Retour à l'accueil</a>
        </div>
      `);
      return;
    }

    // 6. Dynamic Default BAC Resolution & Workspace Root Routing
    // Anonymous visitors get the public marketplace vitrine instead of the
    // personalized hub (tranche decision: `/` → `/commerce`).
    if (ssrAuth.kind === "anonymous" && pathname === "/") {
      res.writeHead(302, { Location: "/commerce" });
      res.end();
      return;
    }
    const platformSettings = await platformSettingsService.getSettings();
    const defaultBacResolution = await bacOrchestrator.resolveDefaultBac(
      platformSettings,
      currentUser.allowedBacs,
    );

    if (defaultBacResolution) {
      const { descriptor } = defaultBacResolution;
      const cleanAppId = descriptor.id.replace(/^@(?:apps|ijideals)\//, "");
      // Same global policy as explicit BAC routes: the default BAC is not
      // a backdoor for anonymous visitors (e.g. unknown path rendering the
      // solara feed).
      const defaultDecision = resolveBacAccess(ssrAuth, cleanAppId, "");
      if (defaultDecision.kind === "disabled") {
        // Même 404 explicite que la route BAC matchée (HOLD T1) : le
        // descripteur du BAC par défaut n'est jamais rendu quand il est
        // coupé. `resolveDefaultBac` filtre déjà l'activation en amont —
        // cette branche est le garde-fou explicite du pipeline.
        res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<div style="font-family:sans-serif; text-align:center; padding:50px;"><h2 style="color:#ef4444;">BAC désactivé</h2><p>Le module <strong>${escapeHtml(descriptor.name)}</strong> est désactivé.</p><a href="/" style="color:#6366f1;">&larr; Retour à l'accueil</a></div>`);
        return;
      }
      if (defaultDecision.kind === "login") {
        const here = pathname + (parsedUrl.search || "");
        res.writeHead(302, {
          Location: `/login?next=${encodeURIComponent(resolveSafeNext(here))}`,
        });
        res.end();
        return;
      }
      if (defaultDecision.kind === "forbidden") {
        res.writeHead(403, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<div style="font-family:sans-serif; text-align:center; padding:50px;"><h2 style="color:#ef4444;">Accès non autorisé</h2><a href="/" style="color:#6366f1;">&larr; Retour à l'accueil</a></div>`);
        return;
      }
      // Même résolution des permissions effectives que la route BAC
      // explicite (cf. ci-dessus).
      const viewerPermissions = await resolveViewerEffectivePermissions(
        currentUser,
        ssrAuth,
      );
      const executionContext: BacExecutionContext = {
        // Lot 7 P1 : tenant résolu par requête (source unique, cf. ci-dessus).
        tenantId: resolveTenantId(),
        spaceId: currentSpace,
        user:
          ssrAuth.kind === "anonymous"
            ? { id: "guest", roles: [] as string[], permissions: [] as string[], isAuthenticated: false as const }
            : {
                id: currentUser.id,
                displayName: currentUser.name,
                ...(currentUser.email ? { email: currentUser.email } : {}),
                roles: [currentUser.role],
                permissions: viewerPermissions
                  ? [...viewerPermissions]
                  : currentUser.permissions,
                isAuthenticated: true as const,
              },
        theme: {
          // "system" has no runtime rendering — resolve to light (matches SSR default branch).
          mode: currentThemeMode === "system" ? "light" : currentThemeMode,
        },
        request: {
          path: "/",
          query: Object.fromEntries(parsedUrl.searchParams.entries()),
          headers: (req.headers as Record<string, string>) || {},
        },
      };

      const renderResult = await descriptor.render(executionContext);

      const matchedApp = {
        id: descriptor.id,
        name: descriptor.name,
        route: descriptor.routePrefix,
        category: "Application Principale",
      };

      const secondaryNav = await resolveSecondaryNavViewModel(
        shellConfiguration,
        matchedApp,
        req.url || "/",
        surfaceSpaceId,
        viewerPermissions ?? currentUser.permissions,
        activePrincipalId,
        experienceState,
        { availableSpaces, activeSpaceId: activeSpaceProfile?.id },
      );

      const html = renderBacPage({
        activeMode: currentThemeMode,
        sharedStyles,
        themeStyle: renderThemeStyleTag(currentThemeMode),
        matchedApp,
        currentUser,
        currentSpace: activeSpaceProfile,
        availableSpaces,
        renderedContent: renderResult.contentHtml,
        requestUrl: req.url,
        auth: ssrAuth,
        navProfile,
        primaryNav,
        secondaryNav,
      });

      sendHtml(res, html);
      return;
    }

    // Fallback: If no default or fallback BAC is available, render Platform Hub
    const widgetsHtml = `
    <div class="glass-card p-4 rounded-xl space-y-2 border border-outline-variant/20">
      <div class="flex items-center justify-between">
        <span class="text-xs font-bold text-secondary">Plateforme MosaiX</span>
        <span class="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
      </div>
      <p class="text-[11px] text-on-surface-variant">Hub décentralisé d'applications et d'espaces de travail.</p>
    </div>
  `;

    // Fallback: personalized hub is never served to anonymous visitors.
    if (ssrAuth.kind === "anonymous") {
      res.writeHead(302, { Location: "/commerce" });
      res.end();
      return;
    }
    const homeHtml = renderHomePage({
      activeMode: currentThemeMode,
      sharedStyles,
      currentUser,
      currentSpace: activeSpaceProfile,
      availableSpaces,
      feedPosts: [],
      widgetsHtml,
      requestUrl: req.url,
      auth: ssrAuth,
      navProfile,
      primaryNav,
    });

    sendHtml(res, homeHtml);
  } catch (err: unknown) {
    const isTimeout =
      err instanceof Error && err.name === "TimeoutError";
    logger.error("[ServerError]", {
      requestId,
      err: String(err),
      timeout: isTimeout,
    });
    if (!res.headersSent) {
      res.writeHead(isTimeout ? 503 : 500, {
        "Content-Type": "text/plain; charset=utf-8",
      });
      const message = isTimeout
        ? "Service Unavailable: request timed out"
        : err instanceof Error
          ? err.message
          : "Unknown error";
      res.end(isTimeout ? message : `Internal Server Error: ${message}`);
    }
  }
}


// ─── Entrée HTTP du Shell (pilotée par le kernel @mosaix/server) ───────────
// Le kernel possède le serveur HTTP, les timeouts et l'arrêt ; le Shell ne
// fait que traiter la requête brute (statique, auth, API, SSR, vues BAC).
// C'est le point de jonction entre le nouveau runtime et le Shell du projet.
export async function handleHostRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  requestId: string,
  experienceState?: ShellExperienceContext,
): Promise<void> {
  await handleRequest(req, res, requestId, experienceState);
}

/** Libère les ressources du Shell (arrêt demandé par le superviseur). */
export async function shutdownHost(reason = "shutdown"): Promise<void> {
  if (reminderWorker) {
    try {
      await reminderWorker.stop();
    } catch (err) {
      logger.warn("[reminders] arrêt du worker en erreur:", {
        message: err instanceof Error ? err.message : String(err),
      });
    }
    reminderWorker = undefined;
  }
  logger.info(`[API] Arrêt demandé : ${reason}`);
}
