/**
 * Contrat d'initialisation du ShellModule : BAC init → Shell init → kernel.start.
 *
 * Test d'intégration de l'orchestration `startMosaix` : les collaborateurs aux
 * frontières (configuration, kernel HTTP, découverte BAC, plugins) sont
 * remplacés par des doubles, mais la séquence exécutée est celle du vrai
 * `startMosaix`. Aucun port n'est ouvert.
 */

import { describe, expect, it, vi } from "vitest";

const { events, fakeKernel, capturedKernelConfig, capturedInitContext, capturedLoadAllConfigOptions } = vi.hoisted(() => {
  const events: string[] = [];
  const capturedKernelConfig: { port?: number; host?: string } = {};
  const capturedInitContext: { context?: unknown } = {};
  const capturedLoadAllConfigOptions: { options?: unknown } = {};
  const fakeKernel = {
    onRequest: () => {},
    start: async () => {
      events.push("kernel-start");
    },
    stop: async () => {},
  };
  return { events, fakeKernel, capturedKernelConfig, capturedInitContext, capturedLoadAllConfigOptions };
});

vi.mock("./config-loader.js", () => ({
  loadAllConfig: async (
    _basePath: string,
    options?: { shellConfig?: unknown; bacs?: unknown },
  ) => {
    capturedLoadAllConfigOptions.options = options;
    return {
      platform: {
        defaultBacId: "home",
        fallbackBacId: "home",
        compositionId: "default",
        defaultThemeId: "default",
        maintenanceMode: false,
        requestTimeoutMs: 1000,
        port: 0,
        host: "127.0.0.1",
      },
      shell: options?.shellConfig ?? {
        branding: { platformName: "Test" },
        navigation: { primary: [] },
        layouts: {},
        workspaces: {},
      },
      // Comme le vrai loadAllConfig : l'override bacs fourni fait foi.
      bacs: options?.bacs ?? { bacs: [] },
      plugins: [],
    };
  },
}));

vi.mock("@mosaix/http", () => ({
  createServerKernel: (config: { port?: number; host?: string }) => {
    Object.assign(capturedKernelConfig, config);
    return fakeKernel;
  },
  createFailFastMiddleware: () => async (_context: unknown, _response: unknown, next: () => unknown) => next(),
  createTimeoutMiddleware: () => async (_context: unknown, _response: unknown, next: () => unknown) => next(),
}));

vi.mock("./bac-discovery.js", () => ({
  discoverAndLoadBacs: async () => [],
  activateBacs: async () => {},
  initializeBacs: async (_results: unknown, context: unknown) => {
    capturedInitContext.context = context;
    events.push("bac-init");
  },
  shutdownBacs: async () => {},
}));

vi.mock("./plugin-loader.js", () => ({
  loadPlugins: async () => ({
    engine: {},
    registry: {},
    lifecycle: {},
    loadedPlugins: [],
    failedPlugins: [],
  }),
}));

vi.mock("./plugin-kernel-adapter.js", () => ({
  createPluginKernelAdapter: () => ({}),
}));

import { Container } from "@mosaix/container";
import { startMosaix } from "./start-mosaix.js";

describe("startMosaix boot sequence", () => {
  it("initializes BACs, then the Shell exactly once, then starts the kernel", async () => {
    const initialize = vi.fn(async () => {
      events.push("shell-init");
    });
    const parentContainer = new Container();
    const databasePort = { query: async () => [] };
    parentContainer.instance("databasePort", databasePort);

    const server = await startMosaix({
      configPath: ".",
      shellModule: {
        initialize,
        handleRequest: async () => null,
      },
      container: parentContainer,
    });

    expect(initialize).toHaveBeenCalledTimes(1);
    // Sans override shellConfig : aucun second argument transmis (historique).
    expect(capturedLoadAllConfigOptions.options).toBeUndefined();
    expect(events).toEqual(["bac-init", "shell-init", "kernel-start"]);
    // Le port/hôte configurés parviennent au kernel : aucune valeur en dur.
    expect(capturedKernelConfig).toMatchObject({ port: 0, host: "127.0.0.1" });
    // Le conteneur d'init BAC est un enfant : il résout les services de l'app.
    const bacContainer = (capturedInitContext.context as {
      container: { get: (token: string) => unknown };
    }).container;
    expect(bacContainer.get("databasePort")).toBe(databasePort);

    await server.stop();
  });

  it("hooks lot B : onBacsLoaded après discovery, onBeforeStart avant kernel.start (M-006 T2-2 lot B)", async () => {
    const before = events.length;
    const loaded: unknown[] = [];
    const server = await startMosaix({
      configPath: ".",
      shellModule: {
        initialize: async () => {
          events.push("shell-init-hooks");
        },
        handleRequest: async () => null,
      },
      onBacsLoaded: (results) => {
        loaded.push(results.length);
        events.push("bacs-loaded");
      },
      onBeforeStart: async () => {
        events.push("before-start-hooks");
      },
    });

    expect(loaded).toEqual([0]);
    expect(events.slice(before)).toEqual([
      "bacs-loaded",
      "bac-init",
      "shell-init-hooks",
      "before-start-hooks",
      "kernel-start",
    ]);

    await server.stop();
  });

  it("hooks lot B : un échec onBeforeStart empêche kernel.start (fail-closed, aucun trafic)", async () => {
    const before = events.length;
    await expect(
      startMosaix({
        configPath: ".",
        shellModule: {
          handleRequest: async () => null,
        },
        onBeforeStart: async () => {
          throw new Error("RECONCILIATION_FAILED simulé");
        },
      }),
    ).rejects.toThrow("RECONCILIATION_FAILED simulé");
    expect(events.slice(before)).not.toContain("kernel-start");
  });

  it("transmet shellConfig à loadAllConfig (M-006 Lot 2 : aucun second argument sans override, override transmis sinon)", async () => {
    const shellConfig = {
      branding: { platformName: "OverrideBrand" },
      navigation: { primary: [] },
      layouts: {},
      workspaces: {},
    };

    const server = await startMosaix({
      configPath: ".",
      shellConfig,
      shellModule: {
        handleRequest: async () => null,
      },
    });

    // L'override de l'hôte parvient à loadAllConfig : shell.config.json
    // n'est alors pas relu par le serveur (configuration unique).
    expect(capturedLoadAllConfigOptions.options).toEqual({ shellConfig });
    expect(capturedLoadAllConfigOptions.options).not.toHaveProperty("bacs");
    // Et il alimente le contexte d'init BAC via le merge inchangé
    // {...config.platform, ...config.shell, bacs}.
    const initConfig = (
      capturedInitContext.context as {
        config: { branding?: { platformName?: string } };
      }
    ).config;
    expect(initConfig.branding?.platformName).toBe("OverrideBrand");

    await server.stop();
  });

  it("transmet bacsConfig à loadAllConfig (lot dédup bacs.json : aucun second argument sans override, override transmis sinon)", async () => {
    const bacsConfig = {
      bacs: [
        { id: "alpha", enabled: true, config: { customKey: "v" } },
        { id: "beta", enabled: true },
        { id: "gamma-off", enabled: false, config: { customKey: "off" } },
      ],
    };

    const server = await startMosaix({
      configPath: ".",
      bacsConfig,
      shellModule: {
        handleRequest: async () => null,
      },
    });

    // L'override de l'hôte parvient à loadAllConfig sous la clé `bacs` :
    // config/bacs.json n'est alors pas relu par le serveur ; aucun
    // shellConfig n'est ajouté quand il n'est pas fourni.
    expect(capturedLoadAllConfigOptions.options).toEqual({ bacs: bacsConfig });
    // Et il alimente le contexte d'init BAC via config.bacs (même référence).
    const initConfig = (
      capturedInitContext.context as {
        config: { bacs?: unknown };
      }
    ).config;
    expect(initConfig.bacs).toBe(bacsConfig);
    // Correction HOLD : champ `config` arbitraire et entrée désactivée
    // conservés tels quels dans la config transmise à la discovery.
    const transmittedBacs = (
      initConfig.bacs as {
        bacs: Array<{ id: string; enabled: boolean; config?: unknown }>;
      }
    ).bacs;
    expect(transmittedBacs[0]?.config).toEqual({ customKey: "v" });
    expect(transmittedBacs[2]).toEqual({
      id: "gamma-off",
      enabled: false,
      config: { customKey: "off" },
    });

    await server.stop();
  });
});
