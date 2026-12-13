/**
 * @server — BAC descriptor wiring (composition root helper).
 *
 * Connects every activated BAC presentation descriptor to the shell
 * orchestrator so a BAC route renders its real interface instead of the
 * discovery fallback card. Called once at boot from `initializeShell()`
 * (`src/shell/http-pipeline.ts`), i.e. before `startMosaix()`.
 *
 * M-006 Lot 3 (ADR-0056, option 1 — découverte génératrice): the manual
 * factory list is replaced by generation from the activated BAC ids. Every
 * activated BAC outside the explicit no-descriptor allowlist
 * `{inventory, payment-processing}` must expose the standard factory
 * `createWiredDescriptor(db, wiringContext)` from its public composition
 * root (`apps/<id>/src/composition-root.ts`):
 * - factory absent/not a function, import failure or execution failure =
 *   named boot error (fail-closed), plus a strict cross-check
 *   `activated == generated ∪ allowlist`;
 * - the optional trust/readers assemblies degrade to logged `undefined`
 *   exactly as before (they are not descriptor factories).
 *
 * Source of the activated ids: `config/bacs.json` — the same source the
 * discovery consumes later (`loadAllConfig` → `discoverAndLoadBacs` in
 * `@mosaix/server`). `initializeShell()` runs BEFORE `startMosaix()`, so at
 * this stage `bacs.json` is not loaded anywhere yet: it is read ONCE by
 * `readActivatedBacsConfig()`, which returns BOTH the full `BacConfig`
 * (per-BAC `config` fields, disabled entries and any extension field
 * preserved) and the derived activated ids; the full config is transmitted
 * by the caller to `startMosaix()`. The already-loaded
 * `shellConfiguration.bacContributions` (`shell.config.json`) is NOT the
 * activation authority: it is navigation/display configuration (it lists
 * `shell_search`, which has no app, and lists neither `inventory`,
 * `payment-processing` nor `shifty`).
 *
 * Encapsulation: the server only imports each BAC's public composition
 * contract (`apps/<bac>/src/composition-root.ts`) — never its internal
 * `domain/`, `infrastructure/` or `presentation/` layers (enforced by
 * `eslint.config.mjs`, `server` boundary).
 */

import type { DatabasePort } from "@mosaix/ports-database";
import type {
  BacDescriptor,
  BacDescriptorWiringContext,
  SearchProviderPort,
} from "@mosaix/contracts";
import type { BacConfig } from "@mosaix/server";
import { ConsoleLogger, type Logger } from "@mosaix/core";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { bacOrchestrator } from "../shell/orchestrator/bac-orchestrator-instance.js";
import type { BacOrchestrator } from "../shell/orchestrator/bac-orchestrator.js";
import type { CatalogSyncSource } from "../../apps/developer-portal/src/composition-root.js";
import {
  registerExperienceContributions,
  registerExperienceSurfaces,
} from "./experience-contributions.js";
import { registerSurfaceContextPort } from "./surface-context.js";
import { registerSpaceContextPort } from "./space-context.js";
import { registerAnonymizationContributors } from "./anonymization-wiring.js";
import { wirePortfolioCapabilityHttpSurface } from "./capability-http-wiring.js";
import { wireSolaraCapabilityHttpSurface } from "./solara-capability-wiring.js";
import { wireSpacesCapabilityHttpSurface } from "./spaces-capability-wiring.js";
import { createSpacesPublicationsReader } from "./spaces-publications-wiring.js";
import { createSpacesBookingsReader } from "./spaces-bookings-wiring.js";
import { createSolaraSuggestionsReader } from "./solara-suggestions-wiring.js";
import { buildTrustServices } from "./trust-api-wiring.js";
import { createActorResolverPort } from "./actor-wiring.js";
import { createSolaraPublicationReader } from "./solara-announcement-wiring.js";
import { createBeamParticipantNamesReader } from "./beam-participant-names-wiring.js";
import {
  createSolaraSearchProvider,
  createSpacesSearchProvider,
} from "./search-providers-wiring.js";

const defaultLogger = new ConsoleLogger("info", { component: "bac-wiring" });

/** Standard factory name every wired BAC composition root must expose (ADR-0056). */
export const BAC_DESCRIPTOR_FACTORY_NAME = "createWiredDescriptor" as const;

/**
 * Activated BACs with no SSR descriptor to date: explicit, closed allowlist.
 * Any other activated BAC without a valid standard factory fails the boot.
 */
export const BAC_NO_DESCRIPTOR_ALLOWLIST: ReadonlySet<string> = new Set([
  "inventory",
  "payment-processing",
]);

interface BacDescriptorWiring {
  /** Clean BAC id, without `@ijideals/` prefix. */
  id: string;
  load: () => Promise<BacDescriptor>;
}

/** Seam for tests: resolves a BAC public composition-root module by clean id. */
export type BacCompositionRootImporter = (
  bacId: string,
) => Promise<Record<string, unknown>>;

export interface BacWiringGenerationDeps {
  /** Test seam replacing the real dynamic import of composition roots. */
  readonly importCompositionRoot?: BacCompositionRootImporter;
  /** Pre-assembled wiring context (tests); built once when absent. */
  readonly wiringContext?: BacDescriptorWiringContext;
  /** Logger de composition injecté par l'appelant ; défaut : logger module. */
  readonly logger?: Logger;
  /**
   * Libellés humains des BAC (id nettoyé → nom), fusionnés dans le contexte
   * de wiring transmis aux factories (projection d'affichage Imperia).
   */
  readonly bacLabels?: Readonly<Record<string, string>>;
}

function cleanBacId(id: string): string {
  return id.replace(/^@(?:apps|ijideals)\//, "").trim();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Result of the SINGLE read of the activation authority
 * (`config/bacs.json`): the full `BacConfig` exactly as parsed (per-BAC
 * `config` fields, disabled entries and any extension field preserved —
 * the very object transmitted to `startMosaix()`/`loadAllConfig`) plus the
 * activated ids DERIVED from that same parse (enabled only, clean,
 * deduplicated, declaration order).
 */
export interface ReadActivatedBacsConfigResult {
  readonly config: BacConfig;
  readonly activatedIds: readonly string[];
}

/**
 * Reads the single activation authority (`config/bacs.json`, same source as
 * the discovery) ONCE and returns both the full `BacConfig` and the derived
 * activated ids. Read once by the caller at `initializeShell()` stage,
 * where `startMosaix()` has not loaded it yet. Fail-closed unchanged:
 * unreadable file / invalid JSON / invalid format / enabled entry without
 * a valid id = named throw (see below).
 */
export async function readActivatedBacsConfig(
  rootDir: string = process.cwd(),
): Promise<ReadActivatedBacsConfigResult> {
  const configPath = join(rootDir, "config", "bacs.json");
  let raw: string;
  try {
    raw = await readFile(configPath, "utf8");
  } catch (error) {
    throw new Error(
      `[bac-wiring] Impossible de lire la configuration d'activation des BACs (${configPath}): ${errorMessage(error)}`,
      { cause: error },
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new Error(
      `[bac-wiring] ${configPath}: JSON invalide: ${errorMessage(error)}`,
      { cause: error },
    );
  }
  const entries = (parsed as { bacs?: unknown } | null)?.bacs;
  if (!Array.isArray(entries)) {
    throw new Error(
      `[bac-wiring] ${configPath}: format invalide (attendu { bacs: [{ id, enabled }] })`,
    );
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const record = entry as { id?: unknown; enabled?: unknown } | null;
    if (!record || typeof record !== "object" || !record.enabled) continue;
    if (typeof record.id !== "string" || cleanBacId(record.id) === "") {
      throw new Error(
        `[bac-wiring] ${configPath}: entrée activée sans id valide: ${JSON.stringify(entry)}`,
      );
    }
    const cleanId = cleanBacId(record.id);
    if (seen.has(cleanId)) continue;
    seen.add(cleanId);
    ids.push(cleanId);
  }
  // Full config EXACTLY as parsed (same shape `loadBacsConfig` would return
  // for this file): `{ bacs: [...] }` validated as an array above — entries
  // (enabled AND disabled, `config` and extension fields included) are
  // transmitted untouched, never reconstructed from the derived ids.
  return { config: parsed as BacConfig, activatedIds: ids };
}

/**
 * Enabled BAC ids (clean, deduplicated, declaration order) derived from the
 * single `readActivatedBacsConfig()` read — kept for callers that only need
 * the ids. Same fail-closed throws as the underlying read.
 */
export async function readActivatedBacIds(
  rootDir: string = process.cwd(),
): Promise<string[]> {
  const { activatedIds } = await readActivatedBacsConfig(rootDir);
  return [...activatedIds];
}

/**
 * Default importer: real dynamic import of the BAC public composition root.
 * The `.js` specifier mirrors the historical static imports of this module
 * (resolved to `.ts` by the tsx/vitest loaders in source mode).
 */
async function importBacCompositionRoot(
  bacId: string,
): Promise<Record<string, unknown>> {
  const url = new URL(
    `../../apps/${bacId}/src/composition-root.js`,
    import.meta.url,
  );
  const mod = (await import(url.href)) as Record<string, unknown>;
  return mod;
}

/**
 * Assembles the standard wiring context ONCE (ADR-0056):
 * - `trustService`: shared memoized `buildTrustServices(db).service`
 *   (assembly failure = logged `undefined`, descriptors render without
 *   badges — preserved as-is, never blocks boot);
 * - `actorResolver`: `createActorResolverPort(db)`;
 * - `publicationsReader` / `suggestionsReader`: assembled only when their
 *   consumer BAC is activated (preserved laziness; each assembly already
 *   degrades to logged `undefined` on failure).
 * - `beamParticipantNames`: assembled only when Beam is activated
 *   (projection `displayName` Citadelle pour les participants des
 *   conversations du visiteur ; échec = `undefined` journalisé, le
 *   descripteur Beam rend alors des libellés neutres).
 */
export async function buildBacDescriptorWiringContext(
  db: DatabasePort,
  activatedIds: readonly string[],
  logger: Logger = defaultLogger,
): Promise<BacDescriptorWiringContext> {
  // Service Trust partagé (ADR-0053 lot 4b) : même instance pour les
  // badges Solara et Spaces (buildTrustServices est mémoïsé par base).
  // Échec d'assemblage → undefined journalisé : les descripteurs
  // fonctionnent sans badges, jamais de blocage du boot.
  const trustService = ((): BacDescriptorWiringContext["trustService"] | undefined => {
    try {
      return buildTrustServices(db).service;
    } catch (error) {
      logger.error(
        "[trust] shared service assembly failed; descriptors render without badges:",
        { error: errorMessage(error) },
      );
      return undefined;
    }
  })();
  const wanted = new Set(activatedIds.map(cleanBacId));
  // Dogfooding Solara : port consommateur des publications ciblant le
  // Space, assemblé sur la capability `solara.feed.read` (échec =
  // section omise, jamais de blocage du boot).
  const publicationsReader = wanted.has("spaces")
    ? await createSpacesPublicationsReader(db, logger)
    : undefined;
  // Reader réservations Booking du dashboard Spaces (tranche 4) : même
  // patron fail-closed — échec d'assemblage = widget « Données indisponibles ».
  const bookingsReader = wanted.has("spaces")
    ? await createSpacesBookingsReader(db, logger)
    : undefined;
  // Dogfooding Spaces : port consommateur des Spaces suggérables,
  // assemblé sur la capability `spaces.space.read` (échec =
  // repli sur les acteurs Space du feed, jamais de blocage du boot).
  const suggestionsReader = wanted.has("solara")
    ? await createSolaraSuggestionsReader(db, logger)
    : undefined;
  // Noms des participants Beam : projection displayName uniquement,
  // assemblée seulement si Beam est activé (échec = undefined journalisé).
  const beamParticipantNames = wanted.has("beam")
    ? createBeamParticipantNamesReader(db, logger)
    : undefined;
  // Page publications Avenza dans le layout Shell (P5.5+) : service Avenza
  // câblé avec le lecteur Solara réel — échec = section dégradée côté
  // descripteur, jamais de blocage du boot.
  let avanzaPublicationsService: unknown;
  if (wanted.has("avanza")) {
    try {
      const avanzaMod = (await import(
        "../../apps/avanza/src/composition-root.js"
      )) as {
        createAvenzaWiredService?: (
          db: DatabasePort,
          b?: unknown,
          g?: unknown,
          s?: unknown,
          a?: unknown,
          reader?: unknown,
        ) => unknown;
      };
      avanzaPublicationsService = avanzaMod.createAvenzaWiredService?.(
        db,
        undefined,
        undefined,
        undefined,
        undefined,
        createSolaraPublicationReader(db),
      );
    } catch (error) {
      logger.error(
        "[avanza] publications service assembly failed; publications page renders degraded:",
        { error: errorMessage(error) },
      );
      avanzaPublicationsService = undefined;
    }
  }
  return {
    // Lot 7 E1 étape 1 : le descriptor SSR consomme le chemin de
    // gate partagé de solara.profile.read via le port Lot 1.
    actorResolver: createActorResolverPort(db),
    ...(trustService ? { trustService } : {}),
    ...(publicationsReader ? { publicationsReader } : {}),
    ...(bookingsReader ? { bookingsReader } : {}),
    ...(suggestionsReader ? { suggestionsReader } : {}),
    ...(avanzaPublicationsService ? { avanzaPublicationsService } : {}),
    ...(beamParticipantNames ? { beamParticipantNames } : {}),
  };
}

/**
 * Generates the descriptor wirings from the activated ids (ADR-0056 option 1).
 *
 * For every activated id outside the allowlist: dynamically import
 * `apps/<id>/src/composition-root.ts`, require the standard factory
 * `createWiredDescriptor(db, wiringContext)`, and execute it. Factory
 * absent, import failure or execution failure = named failure; after the
 * pass, the strict cross-check `activated == generated ∪ allowlist` throws
 * a named error listing every offending id. Non-activated ids are never
 * imported (orphan wirings are impossible by construction).
 *
 * Each factory is executed exactly once here; the returned wiring loader
 * replays the already-validated descriptor.
 *
 * Descriptor identity revalidation (lot dédup bacs.json): after execution,
 * the produced descriptor's own `id` is normalized with the canonical
 * `cleanBacId()` (`@ijideals/`/`@apps/` prefix stripped) and must equal the
 * requested activated id — an empty/malformed/different id is a named
 * per-BAC failure (fail-closed, same aggregation as the other failures),
 * so a factory can never register another BAC's descriptor under this id.
 */
export async function generateBacDescriptorWirings(
  db: DatabasePort,
  activatedIds: readonly string[],
  deps: BacWiringGenerationDeps = {},
): Promise<BacDescriptorWiring[]> {
  const cleanIds = [
    ...new Set(activatedIds.map(cleanBacId).filter((id) => id !== "")),
  ];
  const baseWiringContext =
    deps.wiringContext ??
    (await buildBacDescriptorWiringContext(
      db,
      cleanIds,
      deps.logger ?? defaultLogger,
    ));
  // Copie uniquement quand des libellés sont fusionnés : sans eux, la
  // référence du contexte pré-assemblé est transmise telle quelle.
  const wiringContext: BacDescriptorWiringContext =
    deps.bacLabels !== undefined
      ? { ...baseWiringContext, bacLabels: deps.bacLabels }
      : baseWiringContext;
  const importer = deps.importCompositionRoot ?? importBacCompositionRoot;
  const targets = cleanIds.filter((id) => !BAC_NO_DESCRIPTOR_ALLOWLIST.has(id));

  const settled = await Promise.allSettled(
    targets.map(async (bacId) => {
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(bacId)) {
        throw new Error(
          `[bac-wiring] BAC "${bacId}": id activé invalide (aucun dossier apps/<id> résoluble)`,
        );
      }
      let mod: Record<string, unknown>;
      try {
        mod = await importer(bacId);
      } catch (error) {
        throw new Error(
          `[bac-wiring] BAC "${bacId}": import de apps/${bacId}/src/composition-root.ts en échec: ${errorMessage(error)}`,
          { cause: error },
        );
      }
      const factory = mod?.[BAC_DESCRIPTOR_FACTORY_NAME];
      if (typeof factory !== "function") {
        throw new Error(
          `[bac-wiring] BAC "${bacId}": factory standard "${BAC_DESCRIPTOR_FACTORY_NAME}" absente (ou non-fonction) dans apps/${bacId}/src/composition-root.ts`,
        );
      }
      let descriptor: unknown;
      try {
        descriptor = await (
          factory as (
            factoryDb: DatabasePort,
            factoryContext: BacDescriptorWiringContext,
          ) => unknown
        )(db, wiringContext);
      } catch (error) {
        throw new Error(
          `[bac-wiring] BAC "${bacId}": factory "${BAC_DESCRIPTOR_FACTORY_NAME}" en échec: ${errorMessage(error)}`,
          { cause: error },
        );
      }
      if (!descriptor || typeof descriptor !== "object") {
        throw new Error(
          `[bac-wiring] BAC "${bacId}": factory "${BAC_DESCRIPTOR_FACTORY_NAME}" n'a produit aucun descripteur`,
        );
      }
      // Revalidation d'identité : l'id propre du descripteur produit,
      // normalisé par la règle canonique cleanBacId (préfixes @ijideals/
      // et @apps/ retirés), doit égaler l'id activé demandé. Vide,
      // non-string (malformé) ou différent = échec nommé fail-closed.
      const receivedId = (descriptor as { id?: unknown }).id;
      const cleanReceivedId =
        typeof receivedId === "string" ? cleanBacId(receivedId) : "";
      if (cleanReceivedId === "" || cleanReceivedId !== bacId) {
        throw new Error(
          `[bac-wiring] BAC "${bacId}": descriptor.id invalide après exécution de la factory "${BAC_DESCRIPTOR_FACTORY_NAME}": attendu "${bacId}", reçu ${JSON.stringify(receivedId) ?? String(receivedId)}`,
        );
      }
      return descriptor as BacDescriptor;
    }),
  );

  const failures: string[] = [];
  let firstCause: unknown;
  const generated = new Map<string, BacDescriptor>();
  settled.forEach((result, index) => {
    const bacId = targets[index] as string;
    if (result.status === "fulfilled") {
      generated.set(bacId, result.value);
    } else {
      if (firstCause === undefined) firstCause = result.reason;
      failures.push(errorMessage(result.reason));
    }
  });

  // Recoupement strict : activés == générés ∪ allowlist.
  const missing = cleanIds.filter(
    (id) => !generated.has(id) && !BAC_NO_DESCRIPTOR_ALLOWLIST.has(id),
  );
  if (failures.length > 0 || missing.length > 0) {
    throw new Error(
      `[bac-wiring] Recoupement fail-closed (ADR-0056): BAC(s) activé(s) sans descripteur câblé hors allowlist {${[...BAC_NO_DESCRIPTOR_ALLOWLIST].join(", ")}}: ${missing.map((id) => `"${id}"`).join(", ")}` +
        (failures.length > 0 ? ` — détails: ${failures.join(" ; ")}` : ""),
      firstCause !== undefined ? { cause: firstCause } : undefined,
    );
  }

  return targets.map((bacId) => {
    const descriptor = generated.get(bacId) as BacDescriptor;
    return { id: bacId, load: async () => descriptor };
  });
}

async function wireOne(wiring: BacDescriptorWiring, orchestrator: BacOrchestrator): Promise<void> {
  orchestrator.registerDynamicLoader(wiring.id, wiring.load);
  // Generation already executed the factory fail-closed BEFORE registration:
  // the loader above replays the validated descriptor, and `loadDescriptor`
  // (which swallows loader errors into `undefined`) can therefore only
  // return `undefined` on an anomaly — surfaced here as a named boot error,
  // never as a silent fallback.
  const descriptor = await orchestrator.loadDescriptor(wiring.id);
  if (!descriptor) {
    throw new Error(
      `[bac-wiring] BAC "${wiring.id}": descripteur indisponible après génération fail-closed (loadDescriptor a retourné undefined)`,
    );
  }
}

export async function wireBacDescriptors(
  db: DatabasePort,
  activatedIds: readonly string[],
  logger: Logger = defaultLogger,
  generationDeps: Pick<BacWiringGenerationDeps, "bacLabels"> = {},
): Promise<void> {
  // Autorité de composition unique (ADR-0041) : pages d'administration et
  // slots UI passent désormais par le registre d'expérience.
  registerExperienceContributions();
  registerExperienceSurfaces();
  registerSurfaceContextPort(db);
  // S2 : seule autorité de résolution du Space actif pour le Shell.
  registerSpaceContextPort(db);
  // S5 : chaque BAC anonymise ses données via son contributeur enregistré.
  registerAnonymizationContributors(db);
  const orchestrator = bacOrchestrator;
  // Génération fail-closed AVANT tout registerDynamicLoader (M-006 Lot 3,
  // ADR-0056 option 1) : un BAC activé hors allowlist sans factory valide
  // interrompt le boot avec une erreur nommée — plus de fallback silencieux
  // pour les BACs câblés. Les assemblages trust/readers dégradés en
  // `undefined` journalisé restent internes au contexte.
  const wirings = await generateBacDescriptorWirings(db, activatedIds, {
    logger,
    ...(generationDeps.bacLabels !== undefined
      ? { bacLabels: generationDeps.bacLabels }
      : {}),
  });
  await Promise.all(wirings.map((wiring) => wireOne(wiring, orchestrator)));
  await syncDeveloperPortalCatalog(db, orchestrator, logger);

  // ADR-0043 G3 — capability HTTP surface. Opt-in by governance data:
  // without `config/capability-grants.json` nothing is mounted (404 unchanged).
  // A wiring failure must never prevent the Shell from booting: log loudly and
  // keep the surface unmounted (fail-closed).
  try {
    await wirePortfolioCapabilityHttpSurface(db);
    await wireSolaraCapabilityHttpSurface(db, {
      // Lot 4 tranche 1 : résolution d'acteur Lot 1 injectée au kernel
      // capability Solara (fail-closed si le port est indisponible).
      actorResolver: createActorResolverPort(db),
    });
    await wireSpacesCapabilityHttpSurface(db);
  } catch (error) {
    logger.error(
      "[capability-http] surface wiring failed; routes stay unmounted:",
      { error: errorMessage(error) },
    );
  }
}

const SEMVER_RE =
  /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;

/**
 * The catalog projection only accepts semver; degrade unknown versions safely.
 * Exporté (M-006 T2-2 lot B) pour la restauration catalogue du toggle
 * physique, qui repose les mêmes sources `bac:<id>`/`api:<id>`.
 */
export function normalizeVersion(value: string | undefined): string {
  const candidate = (value ?? "").trim();
  return SEMVER_RE.test(candidate) ? candidate : "1.0.0";
}

interface WorkspaceScanDir {
  /** Directory relative to the repository root. */
  base: string;
  /** Catalog type for every package found in this directory. */
  type: "app" | "package";
  /** Optional filter on the sub-directory name. */
  include?: (name: string) => boolean;
}

const WORKSPACE_SCAN_DIRS: WorkspaceScanDir[] = [
  { base: "apps", type: "app", include: (name) => !name.startsWith("_") },
  { base: "plugins", type: "app" },
  { base: "packages", type: "package" },
  { base: "packages/adapters", type: "package" },
  { base: "packages/ports", type: "package" },
];

/**
 * Discovers workspace packages from their `package.json` so the Developer
 * Portal catalogue reflects the real ecosystem. Missing directories are
 * skipped silently (e.g. no `plugins/` folder in this repository).
 */
async function collectWorkspaceEntries(): Promise<CatalogSyncSource[]> {
  const root = process.cwd();
  const seen = new Set<string>();
  const entries: CatalogSyncSource[] = [];

  for (const { base, type, include } of WORKSPACE_SCAN_DIRS) {
    const absDir = join(root, base);
    let dirEntries;
    try {
      dirEntries = await readdir(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const dirEntry of dirEntries) {
      if (!dirEntry.isDirectory()) continue;
      if (include && !include(dirEntry.name)) continue;
      const manifestPath = join(absDir, dirEntry.name, "package.json");
      try {
        const raw = await readFile(manifestPath, "utf8");
        const pkg = JSON.parse(raw) as {
          name?: string;
          version?: string;
          description?: string;
        };
        if (!pkg.name || seen.has(pkg.name)) continue;
        seen.add(pkg.name);
        entries.push({
          sourceId: pkg.name,
          name: pkg.name,
          type,
          version: normalizeVersion(pkg.version),
          description: pkg.description ?? "",
          metadata: { directory: `${base}/${dirEntry.name}` },
        });
      } catch {
        // Not a package directory (no/invalid package.json) — skip.
      }
    }
  }
  return entries;
}

/**
 * Projects the runtime ecosystem into the Developer Portal catalogue:
 * registered BACs, their HTTP surface (APIs), and workspace apps/packages.
 * Idempotent (upsert by `sourceId`) and never blocks boot.
 */
async function syncDeveloperPortalCatalog(db: DatabasePort, orchestrator: BacOrchestrator, logger: Logger = defaultLogger): Promise<void> {
  try {
    const sources: CatalogSyncSource[] = [];
    const bacIds = new Set<string>();

    for (const descriptor of orchestrator.listDescriptors()) {
      const cleanId = descriptor.id.replace(/^@(?:apps|ijideals)\//, "");
      bacIds.add(descriptor.id);
      bacIds.add(cleanId);
      sources.push({
        sourceId: `bac:${cleanId}`,
        name: descriptor.name,
        type: "bac",
        version: normalizeVersion(descriptor.version),
        description: `Bounded Application Context — ${descriptor.name}`,
        metadata: { route: descriptor.routePrefix },
      });
      if (descriptor.routePrefix) {
        sources.push({
          sourceId: `api:${cleanId}`,
          name: `${descriptor.name} API`,
          type: "api",
          version: normalizeVersion(descriptor.version),
          description: `Surface HTTP exposée par ${descriptor.name} sur ${descriptor.routePrefix}`,
          metadata: { route: descriptor.routePrefix, bac: cleanId },
        });
      }
    }

    for (const entry of await collectWorkspaceEntries()) {
      // Avoid duplicating a BAC that is also a workspace app (same name).
      if (entry.type === "app" && bacIds.has(entry.sourceId)) continue;
      sources.push(entry);
    }

    const { syncDeveloperPortalCatalog: sync } = await import(
      "../../apps/developer-portal/src/composition-root.js"
    );
    const result = await sync(db, sources);
    logger.info(
      `[developer-portal] catalog sync: ${result.synced} resources projected` +
        (result.failed > 0 ? `, ${result.failed} failed` : ""),
    );
  } catch (err) {
    logger.warn(
      "[developer-portal] catalog sync skipped:",
      { error: errorMessage(err) },
    );
  }
}

/* ================================================================
 * Recherche modulaire — registre explicite des providers par BAC.
 *
 * Chaque BAC intégré déclare SA factory ici (composition explicite du
 * monolithe, pas de découverte manifest-driven : les kernels et grants
 * sont déjà assemblés explicitement dans ce fichier). Un BAC absent du
 * registre — ou non activé — n'est simplement pas cherchable dans la
 * recherche globale. Ajouter un BAC cherchable = sa capability de
 * recherche + une entrée ici + un port dans search-providers-wiring.ts.
 * ================================================================ */

export type SearchProviderFactory = (
  db: DatabasePort,
  logger: Logger,
) => Promise<SearchProviderPort | undefined>;

export const SEARCH_PROVIDER_FACTORIES: Readonly<
  Record<string, SearchProviderFactory>
> = {
  spaces: createSpacesSearchProvider,
  solara: createSolaraSearchProvider,
};

/**
 * Assemble les providers des BAC activés présents au registre (ordre du
 * registre). Échec d'une factory = provider absent, journalisé — jamais
 * de blocage du boot (même patron que les readers optionnels ci-dessus).
 */
export async function buildSearchProviders(
  db: DatabasePort,
  activatedIds: readonly string[],
  logger: Logger = defaultLogger,
): Promise<SearchProviderPort[]> {
  const wanted = new Set(activatedIds.map((id) => cleanBacId(id)));
  const providers: SearchProviderPort[] = [];
  for (const [bacId, factory] of Object.entries(SEARCH_PROVIDER_FACTORIES)) {
    if (!wanted.has(bacId)) continue;
    try {
      const provider = await factory(db, logger);
      if (provider) providers.push(provider);
    } catch (err) {
      logger.error(`[search] provider ${bacId} indisponible (section absente):`, {
        error: errorMessage(err),
      });
    }
  }
  return providers;
}
