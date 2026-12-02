/**
 * @mosaix/server — Découverte et chargement des BACs
 */

import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { BacRuntime, createBacLoader, type BacLoadResult, type BacRuntimeInitContext } from "@mosaix/bac-runtime";
import type { BacManifest } from "@mosaix/contracts/bac";
import { registerBacRoutes } from "@mosaix/api-runtime";
import { loadJsonFileFromBase } from "./utils.js";

export interface BacRouteRegistry {
  registerRoute(handler: any): void;
}

export interface BacMiddlewareRegistry {
  registerMiddleware(mw: any): void;
}

export interface BacCompositionContext {
  registerIntegrationPoint(ip: any): void;
}

/**
 * Manifeste d'application (`apps/<id>/mosaix.json`) réduit à ce dont le
 * runtime a besoin. Les applications gardent la propriété de leurs routes
 * HTTP et de leur UI : le Shell les monte (discovery + descriptors), le
 * runtime BAC ne porte ici que leur manifeste.
 */
interface AppMosaixManifest {
  readonly id: string;
  readonly name?: string;
  readonly version?: string;
  readonly capabilities?: readonly { readonly id: string }[];
  readonly experience?: {
    readonly appCard?: { readonly description?: string };
  };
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

  try {
    const app = await loadJsonFileFromBase<AppMosaixManifest>(basePath, `apps/${bacId}/mosaix.json`);
    const manifest: BacManifest = {
      id: bacId,
      version: app.version ?? "1.0.0",
      displayName: app.name ?? bacId,
      description: app.experience?.appCard?.description ?? "",
      routes: [],
      middlewares: [],
      dependencies: [],
      provides: (app.capabilities ?? []).map((capability) => capability.id),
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
  } catch {
    return null;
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
      console.warn(`[BacDiscovery] No BAC source found for "${bacId}" (bacs/${bacId}, apps/${bacId}/bac.manifest.json or apps/${bacId}/mosaix.json)`);
      continue;
    }
    sources.set(bacId, source);
    manifests.push(source.manifest);
  }

  // 2. Valide config de chaque BAC activé
  for (const manifest of manifests) {
    const bacConfig = bacsConfig.bacs.find(b => b.id === manifest.id)?.config ?? {};
    // TODO: validateConfig(manifest.configSchema, bacConfig);
  }

  // 3. Crée BacRuntime et chargeurs
  const bacRuntime = new BacRuntime();
  
  for (const bacId of sources.keys()) {
    bacRuntime.registerBacLoader(bacId, sources.get(bacId)!.loader);
  }

  // 4. Charge tous les BACs dans l'ordre des dépendances
  const results = await bacRuntime.loadAll(manifests);
  
  return results;
}

/*** Active les BACs (enregistre routes, middlewares, integration points) */
export async function activateBacs(
  results: readonly BacLoadResult[],
  routeRegistry: BacRouteRegistry,
  middlewareRegistry: BacMiddlewareRegistry,
  compositionContext: BacCompositionContext,
): Promise<void> {
  const bacRuntime = new BacRuntime(); // Note: in real impl, use the same instance

  await bacRuntime.activateBacs(results, routeRegistry, middlewareRegistry, compositionContext);
}

/** Initialise les BACs */
export async function initializeBacs(
  results: readonly BacLoadResult[],
  context: BacRuntimeInitContext,
): Promise<void> {
  const bacRuntime = new BacRuntime();
  await bacRuntime.initializeBacs(results, context);
}

/** Arrête les BACs */
export async function shutdownBacs(results: readonly BacLoadResult[]): Promise<void> {
  const bacRuntime = new BacRuntime();
  await bacRuntime.shutdownBacs(results);
}