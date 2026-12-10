/**
 * @mosaix/server — Discovery convention 3 (apps/<id>/mosaix.json) validation.
 *
 * Fail-closed contract (M-006 B1): an invalid ApplicationManifest, or an
 * id diverging from the folder/config id, aborts discovery with an
 * explicit error naming the file. A missing file keeps the historical
 * warn-and-skip behaviour.
 */
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ApiRouteRegistry, MiddlewarePipeline } from "@mosaix/api-runtime";
import type { BacRuntimeInitContext } from "@mosaix/bac-runtime";
import {
  activateBacs,
  discoverAndLoadBacs,
  initializeBacs,
} from "./bac-discovery.js";
import {
  createCompositionContext,
  createLoadedMiddlewareRegistryAdapter,
} from "./start-mosaix.js";

const VALID_MANIFEST = {
  id: "@ijideals/demo",
  name: "Demo App",
  version: "1.0.0",
  runtime: { entrypoint: "./src/index.ts", isolation: "trusted" },
  capabilities: [{ id: "demo.ping", version: "1.0.0" }],
  permissions: ["demo:ping:run:tenant"],
  events: [],
  experience: { appCard: { description: "Demo" } },
};

let baseDir: string | undefined;

async function makeWorkspace(manifest: unknown): Promise<string> {
  baseDir = await mkdtemp(join(tmpdir(), "bac-discovery-"));
  const appDir = join(baseDir, "apps", "demo");
  await mkdir(appDir, { recursive: true });
  await writeFile(join(appDir, "mosaix.json"), JSON.stringify(manifest), "utf-8");
  return baseDir;
}

afterEach(async () => {
  if (baseDir) {
    await rm(baseDir, { recursive: true, force: true });
    baseDir = undefined;
  }
});

const config = { bacs: [{ id: "demo", enabled: true }] };

describe("discoverAndLoadBacs — convention mosaix.json (M-006 B1)", () => {
  it("loads a valid manifest and synthesizes the BacManifest", async () => {
    const base = await makeWorkspace(VALID_MANIFEST);

    const results = await discoverAndLoadBacs(base, config);

    expect(results).toHaveLength(1);
    expect(results[0]!.manifest.id).toBe("demo");
    expect(results[0]!.manifest.version).toBe("1.0.0");
    expect(results[0]!.manifest.displayName).toBe("Demo App");
    expect(results[0]!.manifest.provides).toEqual(["demo.ping"]);
  });

  it("rejects an invalid manifest fail-closed, naming the file", async () => {
    const base = await makeWorkspace({
      ...VALID_MANIFEST,
      version: "not-semver",
      runtime: {},
    });

    await expect(discoverAndLoadBacs(base, config)).rejects.toThrow(
      /Invalid ApplicationManifest in apps\/demo\/mosaix\.json/,
    );
  });

  it("rejects a manifest id diverging from the folder id", async () => {
    const base = await makeWorkspace({ ...VALID_MANIFEST, id: "@ijideals/other" });

    await expect(discoverAndLoadBacs(base, config)).rejects.toThrow(/diverges/);
  });

  it("keeps the historical warn-and-skip when the file is absent", async () => {
    baseDir = await mkdtemp(join(tmpdir(), "bac-discovery-"));

    const results = await discoverAndLoadBacs(baseDir, config);

    expect(results).toEqual([]);
  });
});

/**
 * Convention 1 (bacs/<id>/ loader.ts réel) : compteurs initialize/shutdown
 * observables via globalThis, pour prouver l'instance unique (M-006 T2-1)
 * et le cycle activate/deactivate sur les registres réels.
 */
const DEMO2_MANIFEST = {
  id: "demo2",
  version: "1.0.0",
  displayName: "Demo2",
  routes: [],
  middlewares: [],
  dependencies: [],
  integrationPoints: [{ slot: "slot.demo2", component: "Demo2Widget" }],
};

const DEMO2_LOADER = `
const g = globalThis;
export default {
  manifest: { id: "demo2", version: "1.0.0", displayName: "Demo2" },
  loadRoutes: async () => [{ method: "GET", path: "/api/demo2/ping", handler: async () => true }],
  loadMiddlewares: async () => [{ phase: "request", handler: async () => true }],
  initialize: async () => { g.__demo2Init = (g.__demo2Init ?? 0) + 1; },
  shutdown: async () => { g.__demo2Shutdown = (g.__demo2Shutdown ?? 0) + 1; },
};
`;

function demo2Counter(key: "__demo2Init" | "__demo2Shutdown"): number {
  return (globalThis as unknown as Record<string, number>)[key] ?? 0;
}

async function makeLoaderWorkspace(): Promise<string> {
  baseDir = await mkdtemp(join(tmpdir(), "bac-discovery-loader-"));
  const bacDir = join(baseDir, "bacs", "demo2");
  await mkdir(bacDir, { recursive: true });
  await writeFile(join(bacDir, "bac.manifest.json"), JSON.stringify(DEMO2_MANIFEST), "utf-8");
  await writeFile(join(bacDir, "loader.ts"), DEMO2_LOADER, "utf-8");
  return baseDir;
}

function makeLogger(): BacRuntimeInitContext["logger"] {
  return {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    child: () => makeLogger(),
  };
}

const initContext: BacRuntimeInitContext = {
  config: {},
  container: {
    get: () => undefined,
    has: () => false,
    set: () => undefined,
  },
  logger: makeLogger(),
};

const demo2Config = { bacs: [{ id: "demo2", enabled: true }] };

describe("instance unique + owner (M-006 T2-1)", () => {
  it("discover -> activate -> initialize -> deactivate -> activate sur la même instance, registres réels", async () => {
    delete (globalThis as unknown as Record<string, unknown>).__demo2Init;
    delete (globalThis as unknown as Record<string, unknown>).__demo2Shutdown;
    const base = await makeLoaderWorkspace();

    const results = await discoverAndLoadBacs(base, demo2Config);
    expect(results).toHaveLength(1);
    const runtime = results[0]!.runtime;
    expect(runtime).toBeDefined();
    expect(results[0]!.runtime).toBe(runtime);

    const routes = new ApiRouteRegistry();
    const pipeline = new MiddlewarePipeline();
    const composition = createCompositionContext();

    await activateBacs(
      results,
      routes,
      createLoadedMiddlewareRegistryAdapter(pipeline),
      composition,
    );

    // Owner canonique propagé aux trois registres via les vrais adapters
    expect(routes.getEntries().map((entry) => entry.owner)).toEqual(["demo2"]);
    expect(pipeline.list().request.map((mw) => mw.owner)).toEqual(["demo2"]);
    expect(composition.getIntegrationPoints()).toHaveLength(1);

    // Même instance : la garde `initialized` est partagée entre les deux
    // appels wrappers — initialize ne tourne qu'une fois. (Avec une
    // instance neuve par appel, le compteur vaudrait 2.)
    await initializeBacs(results, initContext);
    await initializeBacs(results, initContext);
    expect(demo2Counter("__demo2Init")).toBe(1);

    // Désactivation via l'instance attachée : shutdown puis retraits.
    await runtime!.deactivateBac("demo2");
    expect(demo2Counter("__demo2Shutdown")).toBe(1);
    expect(routes.getEntries()).toEqual([]);
    expect(pipeline.list().request).toEqual([]);
    expect(composition.getIntegrationPoints()).toEqual([]);

    // Déjà-désactivé = no-op résolu (shutdown non rappelé)
    await runtime!.deactivateBac("@ijideals/demo2");
    expect(demo2Counter("__demo2Shutdown")).toBe(1);

    // Réactivation symétrique sur la même instance, registres restaurés
    await runtime!.activateBac("demo2");
    expect(routes.getEntries().map((entry) => entry.owner)).toEqual(["demo2"]);
    expect(pipeline.list().request.map((mw) => mw.owner)).toEqual(["demo2"]);
    expect(composition.getIntegrationPoints()).toHaveLength(1);
    expect(demo2Counter("__demo2Init")).toBe(2);
  });

  it("repli historique : sans runtime attaché, les wrappers créent une instance neuve par appel (comportement inchangé)", async () => {
    delete (globalThis as unknown as Record<string, unknown>).__demo2Init;
    const base = await makeLoaderWorkspace();
    const results = await discoverAndLoadBacs(base, demo2Config);
    // Résultats « historiques » : aucun runtime attaché.
    const legacyResults = results.map((r) => ({ descriptor: r.descriptor, manifest: r.manifest }));

    await initializeBacs(legacyResults, initContext);
    await initializeBacs(legacyResults, initContext);

    // Instance neuve à chaque appel : initialize tourne deux fois,
    // exactement comme avant M-006 T2-1 pour les appelants historiques.
    expect(demo2Counter("__demo2Init")).toBe(2);
  });
});
