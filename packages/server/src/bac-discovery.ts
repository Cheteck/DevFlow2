/**
 * @mosaix/server — Découverte et chargement des BACs
 */

import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  BacRuntime,
  createBacLoader,
  validateConfig,
  type BacApiRuntime,
  type BacCompositionContext,
  type BacLoadResult,
  type BacRuntimeInitContext,
} from "@mosaix/bac-runtime";
import { ConsoleLogger } from "@mosaix/core";
import { ApplicationManifestSchema } from "@mosaix/schemas";
import type { BacManifest } from "@mosaix/contracts/bac";
import { loadJsonFileFromBase } from "./utils.js";

// Registres typés sur les formes CHARGÉES (contracts) — aucune interface locale.
// `removeByOwner` (M-006 T2-1) est optionnel dans BacApiRuntime : les
// adapters historiques sans retrait restent assignables à ces alias.
export type BacRouteRegistry = Pick<BacApiRuntime, "registerRoute" | "removeByOwner">;
export type BacMiddlewareRegistry = Pick<BacApiRuntime, "registerMiddleware" | "removeByOwner">;
export type { BacCompositionContext };

const logger = new ConsoleLogger("warn", { component: "BacDiscovery" });

/**
 * Convention 3 (`apps/<id>/mosaix.json`) : le fichier est validé contre
 * `ApplicationManifestSchema` (v2) AVANT toute synthèse — un manifeste
 * invalide interromp le démarrage (fail-closed) plutôt que de produire un
 * `BacManifest` dégradé silencieux. L'`id` validé est canonique : son nom
 * nettoyé (préfixe `@ijideals/`/`@apps/` retiré) doit égaler l'id de
 * dossier/configuration, sinon divergence explicite rejetée.
 */
const APP_MANIFEST_RELATIVE = (bacId: string) => `apps/${bacId}/mosaix.json`;

function cleanAppId(id: string): string {
  return id.replace(/^@(?:apps|ijideals)\//, "");
}

interface BacSource {
  readonly manifest: BacManifest;
  readonly loader: () => Promise<import("@mosaix/contracts/bac").BacRuntimeDescriptor>;
}

/**
 * Résout un BAC depuis l'une des trois conventions du dépôt :
 * 1. `bacs/<id>/` — BAC autonome (bac.manifest.json + loader.ts).
 * 2. `apps/<id>/bac.manifest.json` — BAC autonome déplacé sous la convention
 *    canonique des applications (ex. Shifty) : manifeste + routes conservés.
 * 3. `apps/<id>/mosaix.json` — application du projet : manifeste seul, ses
 *    routes/UI restant montées par le Shell (aucune route n'est inventée).
 */
async function resolveBacSource(basePath: string, bacId: string): Promise<BacSource | null> {
  try {
    const manifest = await loadJsonFileFromBase<BacManifest>(basePath, `bacs/${bacId}/bac.manifest.json`);
    return { manifest, loader: await createBacLoader(bacId, basePath) };
  } catch {
    // Pas un BAC autonome sous bacs/ : on tente la convention application.
  }

  try {
    const manifest = await loadJsonFileFromBase<BacManifest>(
      basePath,
      `apps/${bacId}/bac.manifest.json`,
    );
    const loaderUrl = pathToFileURL(join(basePath, "apps", bacId, "src", "loader.ts")).href;
    return {
      manifest,
      loader: async () => {
        const mod = await import(loaderUrl);
        return mod.default ?? mod.createBacRuntimeDescriptor ?? mod.BacRuntimeDescriptor;
      },
    };
  } catch {
    // Pas de manifeste runtime sous apps/ : on tente le manifeste d'application.
  }

  let raw: unknown;
  try {
    raw = await loadJsonFileFromBase<unknown>(basePath, APP_MANIFEST_RELATIVE(bacId));
  } catch {
    // Fichier absent/illisible : comportement historique (skip de la source).
    return null;
  }
  {
    const parsed = ApplicationManifestSchema.safeParse(raw);
    if (!parsed.success) {
      const details = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; ");
      throw new Error(
        `[BacDiscovery] Invalid ApplicationManifest in ${APP_MANIFEST_RELATIVE(bacId)}: ${details}`,
      );
    }
    const app = parsed.data;
    if (cleanAppId(app.id) !== bacId) {
      throw new Error(
        `[BacDiscovery] ${APP_MANIFEST_RELATIVE(bacId)}: manifest id "${app.id}" diverges from folder/config id "${bacId}" (expected "@ijideals/${bacId}").`,
      );
    }
    const appCard = (
      app.experience as { appCard?: { description?: string } } | undefined
    )?.appCard;
    const manifest: BacManifest = {
      id: bacId,
      version: app.version,
      displayName: app.name,
      description: appCard?.description ?? "",
      routes: [],
      middlewares: [],
      dependencies: [],
      provides: (app.capabilities ?? []).flatMap((capability) =>
        typeof capability === "string" ? [capability] : capability.id ? [capability.id] : [],
      ),
    };
    return {
      manifest,
      loader: async () => ({
        manifest,
        loadRoutes: async () => [],
        loadMiddlewares: async () => [],
        initialize: async () => undefined,
        shutdown: async () => undefined,
      }),
    };
  }
}

/** Découvre et charge les BACs activés depuis bacs.json */
export async function discoverAndLoadBacs(
  basePath: string,
  bacsConfig: { bacs: readonly { id: string; enabled: boolean; config?: Record<string, unknown> }[] },
): Promise<BacLoadResult[]> {
  const enabledBacs = bacsConfig.bacs.filter(b => b.enabled).map(b => b.id);

  // 1. Résout la source (BAC autonome ou application) de chaque BAC activé
  const manifests: BacManifest[] = [];
  const sources = new Map<string, BacSource>();
  for (const bacId of enabledBacs) {
    const source = await resolveBacSource(basePath, bacId);
    if (!source) {
      logger.warn(`[BacDiscovery] No BAC source found for "${bacId}" (bacs/${bacId}, apps/${bacId}/bac.manifest.json or apps/${bacId}/mosaix.json)`);
      continue;
    }
    sources.set(bacId, source);
    manifests.push(source.manifest);
  }

  // 2. Valide config de chaque BAC activé (fail-closed : une config invalide
  // interrompt le démarrage plutôt que de charger le BAC dégradé)
  for (const manifest of manifests) {
    const config = bacsConfig.bacs.find(b => b.id === manifest.id)?.config ?? {};
    const result = validateConfig(manifest.configSchema, config);
    if (!result.valid) {
      throw new Error(`[BacDiscovery] Invalid config for BAC "${manifest.id}": ${result.errors.join("; ")}`);
    }
  }

  // 3. Crée BacRuntime et chargeurs
  const bacRuntime = new BacRuntime();
  
  for (const bacId of sources.keys()) {
    bacRuntime.registerBacLoader(bacId, sources.get(bacId)!.loader);
  }

  // 4. Charge tous les BACs dans l'ordre des dépendances
  const results = await bacRuntime.loadAll(manifests);

  // 5. Instance unique (M-006 T2-1) : l'instance BacRuntime créée ici est
  // conservée et attachée à chaque résultat — activateBacs/initializeBacs/
  // shutdownBacs ci-dessous la réutilisent au lieu d'en recréer une par
  // appel (l'état (initialized, registres mémorisés) reste cohérent).
  return results.map((result) => ({ ...result, runtime: bacRuntime }));
}

/**
 * Résout l'instance à utiliser pour un wrapper (M-006 T2-1) : paramètre
 * explicite > instance attachée aux résultats par discoverAndLoadBacs >
 * instance neuve (repli historique pour les appelants qui ne détiennent
 * que des résultats — aucun état partagé récupérable dans ce cas).
 */
function resolveBacRuntime(results: readonly BacLoadResult[], bacRuntime?: BacRuntime): BacRuntime {
  return bacRuntime ?? results.find((result) => result.runtime)?.runtime ?? new BacRuntime();
}

/**
 * Active les BACs (enregistre routes, middlewares, integration points,
 * owner canonique propagé par BacRuntime.activateBacs).
 * `bacRuntime` optionnel : par défaut l'instance attachée aux résultats
 * par discoverAndLoadBacs est réutilisée (M-006 T2-1) ; sans elle ni
 * résultats porteurs, une instance neuve est créée (historique).
 */
export async function activateBacs(
  results: readonly BacLoadResult[],
  routeRegistry: BacRouteRegistry,
  middlewareRegistry: BacMiddlewareRegistry,
  compositionContext: BacCompositionContext,
  bacRuntime?: BacRuntime,
): Promise<void> {
  await resolveBacRuntime(results, bacRuntime).activateBacs(
    results,
    routeRegistry,
    middlewareRegistry,
    compositionContext,
  );
}

/** Initialise les BACs (même instance que l'activation, cf. activateBacs). */
export async function initializeBacs(
  results: readonly BacLoadResult[],
  context: BacRuntimeInitContext,
  bacRuntime?: BacRuntime,
): Promise<void> {
  await resolveBacRuntime(results, bacRuntime).initializeBacs(results, context);
}

/** Arrête les BACs (même instance que l'activation, cf. activateBacs). */
export async function shutdownBacs(results: readonly BacLoadResult[], bacRuntime?: BacRuntime): Promise<void> {
  await resolveBacRuntime(results, bacRuntime).shutdownBacs(results);
}