/**
 * @server — BAC descriptor wiring (composition root helper).
 *
 * Connects every BAC presentation descriptor to the shell orchestrator so a
 * BAC route renders its real interface instead of the discovery fallback card.
 * Called once at boot from `src/start.ts`.
 *
 * Mirrors the `mcp-routes.ts` dynamic-import pattern: BAC modules are loaded
 * lazily so a missing/broken BAC never prevents the shell from booting — the
 * static descriptor fallback stays in place and the failure is logged loudly.
 *
 * Encapsulation: the server only imports each BAC's public composition
 * contract (`apps/<bac>/src/composition-root.ts`) — never its internal
 * `domain/`, `infrastructure/` or `presentation/` layers (enforced by
 * `eslint.config.mjs`, `server` boundary).
 */

import type { DatabasePort } from "@mosaix/ports-database";
import type { BacDescriptor } from "@mosaix/contracts";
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
import { createSolaraSuggestionsReader } from "./solara-suggestions-wiring.js";
import { buildTrustServices } from "./trust-api-wiring.js";
import { createActorResolverPort } from "./actor-wiring.js";

interface BacDescriptorWiring {
  /** Clean BAC id, without `@ijideals/` prefix. */
  id: string;
  load: () => Promise<BacDescriptor>;
}

/**
 * Single registry of BAC descriptor factories. Adding a BAC means adding one
 * entry here (OCP) — the shell never hardcodes a BAC list.
 *
 * `inventory` and `otp` expose no presentation descriptor yet; they keep the
 * discovery fallback until their BAC view lands.
 */
function descriptorWirings(db: DatabasePort): BacDescriptorWiring[] {
  // Service Trust partagé (ADR-0053 lot 4b) : même instance pour les
  // badges Solara et Spaces (buildTrustServices est mémoïsé par base).
  // Échec d'assemblage → undefined journalisé : les descripteurs
  // fonctionnent sans badges, jamais de blocage du boot.
  const trustService = ((): ReturnType<typeof buildTrustServices>["service"] | undefined => {
    try {
      return buildTrustServices(db).service;
    } catch (error) {
      console.error(
        "[trust] shared service assembly failed; descriptors render without badges:",
        error,
      );
      return undefined;
    }
  })();
  return [
    {
      id: "commerce",
      load: async () =>
        (await import("../../apps/commerce/src/composition-root.js"))
          .createCommerceWiredDescriptor(db),
    },
    {
      id: "spaces",
      load: async () => {
        const { createSpacesWiredDescriptor } = await import(
          "../../apps/spaces/src/composition-root.js"
        );
        // Dogfooding Solara : port consommateur des publications ciblant le
        // Space, assemblé sur la capability `solara.feed.read` (échec =
        // section omise, jamais de blocage du boot).
        const publicationsReader = await createSpacesPublicationsReader(db);
        return createSpacesWiredDescriptor(db, {
          ...(publicationsReader ? { publicationsReader } : {}),
          ...(trustService ? { trustEvaluator: trustService } : {}),
        });
      },
    },
    {
      id: "imperia",
      load: async () =>
        (await import("../../apps/imperia/src/composition-root.js"))
          .createImperiaDescriptor(),
    },
    {
      id: "citadelle",
      load: async () =>
        (await import("../../apps/citadelle/src/composition-root.js"))
          .createCitadelleDescriptor(),
    },
    {
      id: "solara",
      load: async () => {
        const { createSolaraWiredDescriptor } = await import(
          "../../apps/solara/src/composition-root.js"
        );
        // Dogfooding Spaces : port consommateur des Spaces suggérables,
        // assemblé sur la capability `spaces.space.read` (échec =
        // repli sur les acteurs Space du feed, jamais de blocage du boot).
        const suggestionsReader = await createSolaraSuggestionsReader(db);
        return createSolaraWiredDescriptor(db, {
          // Lot 7 E1 étape 1 : le descriptor SSR consomme le chemin de
          // gate partagé de solara.profile.read via le port Lot 1.
          actorResolver: createActorResolverPort(db),
          ...(suggestionsReader ? { suggestionsReader } : {}),
          ...(trustService ? { trustEvaluator: trustService } : {}),
        });
      },
    },
    {
      id: "beam",
      load: async () =>
        (await import("../../apps/beam/src/composition-root.js"))
          .createBeamWiredDescriptor(db),
    },
    {
      id: "portfolio",
      load: async () =>
        (await import("../../apps/portfolio/src/composition-root.js"))
          .createPortfolioWiredDescriptor(db),
    },
    {
      id: "solidarity",
      load: async () =>
        (await import("../../apps/solidarity/src/composition-root.js"))
          .createSolidarityWiredDescriptor(db),
    },
    {
      id: "booking",
      load: async () =>
        (await import("../../apps/booking/src/composition-root.js"))
          .createBookingWiredDescriptor(db),
    },
    {
      id: "subscription",
      load: async () =>
        (await import("../../apps/subscription/src/composition-root.js"))
          .createSubscriptionWiredDescriptor(db),
    },
    {
      id: "shifty",
      load: async () =>
        (await import("../../apps/shifty/src/composition-root.js"))
          .createShiftyDescriptor(),
    },
    {
      id: "developer-portal",
      load: async () =>
        (await import("../../apps/developer-portal/src/composition-root.js"))
          .createDeveloperPortalWiredDescriptor(db),
    },
  ];
}

async function wireOne(wiring: BacDescriptorWiring, orchestrator: BacOrchestrator): Promise<void> {
  orchestrator.registerDynamicLoader(wiring.id, wiring.load);
  // Resolve once at boot: a broken BAC is logged at startup (the orchestrator
  // catches loader errors) while the shell keeps booting with the fallback.
  await orchestrator.loadDescriptor(wiring.id);
}

export async function wireBacDescriptors(db: DatabasePort): Promise<void> {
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
  await Promise.all(descriptorWirings(db).map((wiring) => wireOne(wiring, orchestrator)));
  await syncDeveloperPortalCatalog(db, orchestrator);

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
    console.error(
      "[capability-http] surface wiring failed; routes stay unmounted:",
      error,
    );
  }
}

const SEMVER_RE =
  /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;

/** The catalog projection only accepts semver; degrade unknown versions safely. */
function normalizeVersion(value: string | undefined): string {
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
async function syncDeveloperPortalCatalog(db: DatabasePort, orchestrator: BacOrchestrator): Promise<void> {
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
    console.info(
      `[developer-portal] catalog sync: ${result.synced} resources projected` +
        (result.failed > 0 ? `, ${result.failed} failed` : ""),
    );
  } catch (err) {
    console.warn(
      "[developer-portal] catalog sync skipped:",
      err instanceof Error ? err.message : err,
    );
  }
}
