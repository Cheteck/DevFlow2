import { describe, it, expect, afterEach } from "vitest";
import { BacOrchestrator } from "./bac-orchestrator.js";
import {
  setBacActivationService,
  type BacActivationService,
} from "../bac-access.js";
import type { BacDescriptor, PlatformSettings } from "@mosaix/contracts";

describe("BacOrchestrator", () => {
  it("resolves the default BAC configured in platform settings", async () => {
    const orchestrator = new BacOrchestrator();

    const mockSolara: BacDescriptor = {
      id: "solara",
      name: "Solara Social",
      version: "1.0.0",
      routePrefix: "/solara",
      icon: "☀️",
      isEnabled: true,
      async isAvailable() {
        return true;
      },
      async render() {
        return { contentHtml: "<div>Solara Feed</div>", pageTitle: "Solara" };
      },
    };
    orchestrator.register(mockSolara);

    const settings: PlatformSettings = {
      defaultBacId: "solara",
      fallbackBacId: "citadelle",
      platformName: "MosaiX",
      maintenanceMode: false,
      allowedRolesInMaintenance: ["admin"],
      unauthenticatedStrategy: "redirect_login",
      authBacId: "citadelle",
    };

    const resolved = await orchestrator.resolveDefaultBac(settings, ["solara", "commerce"]);
    expect(resolved).not.toBeNull();
    expect(resolved?.descriptor.id).toBe("solara");
    expect(resolved?.isFallback).toBe(false);
  });

  it("dynamically resolves an alternative default BAC without changing shell code", async () => {
    const orchestrator = new BacOrchestrator();

    const mockPortfolio: BacDescriptor = {
      id: "portfolio",
      name: "Portfolio PIM",
      version: "1.0.0",
      routePrefix: "/portfolio",
      icon: "🎨",
      isEnabled: true,
      async isAvailable() {
        return true;
      },
      async render() {
        return { contentHtml: "<div>Catalog</div>", pageTitle: "Portfolio" };
      },
    };
    orchestrator.register(mockPortfolio);

    // Platform configured to use Portfolio as default BAC instead of Solara
    const settings: PlatformSettings = {
      defaultBacId: "portfolio",
      fallbackBacId: "citadelle",
      platformName: "Catalog Platform",
      maintenanceMode: false,
      allowedRolesInMaintenance: ["admin"],
      unauthenticatedStrategy: "redirect_login",
      authBacId: "citadelle",
    };

    const resolved = await orchestrator.resolveDefaultBac(settings, ["portfolio", "solara"]);
    expect(resolved).not.toBeNull();
    expect(resolved?.descriptor.id).toBe("portfolio");
    expect(resolved?.isFallback).toBe(false);
  });

  it("falls back gracefully when the user lacks authorization for the default BAC", async () => {
    const orchestrator = new BacOrchestrator();

    const mockSolara: BacDescriptor = {
      id: "solara",
      name: "Solara Social",
      version: "1.0.0",
      routePrefix: "/solara",
      icon: "☀️",
      isEnabled: true,
      async isAvailable() {
        return true;
      },
      async render() {
        return { contentHtml: "<div>Solara Feed</div>" };
      },
    };
    const mockCommerce: BacDescriptor = {
      id: "commerce",
      name: "Commerce",
      version: "1.0.0",
      routePrefix: "/commerce",
      icon: "🛒",
      isEnabled: true,
      async isAvailable() {
        return true;
      },
      async render() {
        return { contentHtml: "<div>Store</div>" };
      },
    };

    orchestrator.register(mockSolara);
    orchestrator.register(mockCommerce);

    const settings: PlatformSettings = {
      defaultBacId: "solara",
      fallbackBacId: "commerce",
      platformName: "MosaiX",
      maintenanceMode: false,
      allowedRolesInMaintenance: ["admin"],
      unauthenticatedStrategy: "redirect_login",
      authBacId: "citadelle",
    };

    // User only has permission to 'commerce', not 'solara'
    const resolved = await orchestrator.resolveDefaultBac(settings, ["commerce"]);
    expect(resolved).not.toBeNull();
    expect(resolved?.descriptor.id).toBe("commerce");
    expect(resolved?.isFallback).toBe(true);
  });

  it("handles render errors with the built-in Error Boundary", async () => {
    const orchestrator = new BacOrchestrator();

    const crashingBac: BacDescriptor = {
      id: "crashing-bac",
      name: "Crashing BAC",
      version: "1.0.0",
      routePrefix: "/crash",
      icon: "💥",
      isEnabled: true,
      async isAvailable() {
        return true;
      },
      async render() {
        throw new Error("Internal crash in BAC rendering pipeline");
      },
    };
    orchestrator.register(crashingBac);

    const result = await orchestrator.renderBac("crashing-bac", {
      tenantId: "default",
      spaceId: null,
      user: { id: "u-1", roles: ["member"], permissions: [], isAuthenticated: true },
      theme: { mode: "dark" },
      request: { path: "/crash", query: {}, headers: {} },
    });

    expect(result.contentHtml).toContain("Erreur d'Exécution du Module Crashing BAC");
    expect(result.contentHtml).toContain("Internal crash in BAC rendering pipeline");
    expect(result.pageTitle).toContain("Erreur");
  });

  it("lets a late wired loader replace an already-cached fallback descriptor", async () => {
    const orchestrator = new BacOrchestrator();

    // Register a fallback loader for commerce (simulating a static fallback
    // registered at boot). The Shell itself no longer ships BAC loaders in
    // durable (OCP): each project registers its own loaders via
    // registerBacLoader().
    const fallbackLoader = async (): Promise<BacDescriptor> => ({
      id: "commerce",
      name: "Commerce Store (fallback)",
      version: "1.0.0",
      routePrefix: "/commerce",
      icon: "🛒",
      isEnabled: true,
      async isAvailable() {
        return true;
      },
      async render() {
        return { contentHtml: "<div>Fallback Store</div>", pageTitle: "Commerce" };
      },
    });
    orchestrator.registerBacLoader("commerce", fallbackLoader);

    // The fallback loader resolves commerce.
    const fallback = await orchestrator.loadDescriptor("commerce");
    expect(fallback).toBeDefined();
    expect(fallback?.name).toBe("Commerce Store (fallback)");

    // Simulate boot order inversion: the Postgres wiring runs later and
    // replaces the loader for the same BAC id.
    const wired: BacDescriptor = {
      id: "@ijideals/commerce",
      name: "Commerce Marketplace (wired)",
      version: "1.0.0",
      routePrefix: "/commerce",
      icon: "🛒",
      isEnabled: true,
      async isAvailable() {
        return true;
      },
      async render() {
        return { contentHtml: "<div>Wired Store</div>", pageTitle: "Commerce" };
      },
    };
    orchestrator.registerBacLoader("commerce", async () => wired);

    // The stale fallback must not stay frozen in cache.
    const resolved = await orchestrator.loadDescriptor("commerce");
    expect(resolved?.name).toBe("Commerce Marketplace (wired)");
    expect(orchestrator.getDescriptor("@ijideals/commerce")?.name).toBe(
      "Commerce Marketplace (wired)",
    );
  });

  // M-006 T2-1 : désenregistrement explicite (primitives, aucun câblage).
  describe("evictDescriptor / unregisterDynamicLoader (M-006 T2-1)", () => {
    const makeDescriptor = (id: string): BacDescriptor => ({
      id,
      name: id,
      version: "1.0.0",
      routePrefix: `/${id.replace(/^@(?:apps|ijideals)\//, "")}`,
      icon: "x",
      isEnabled: true,
      async isAvailable() {
        return true;
      },
      async render() {
        return { contentHtml: `<div>${id}</div>`, pageTitle: id };
      },
    });

    it("evictDescriptor retire le descripteur sous les deux formes d'id et retourne true, puis false", () => {
      const orchestrator = new BacOrchestrator();
      orchestrator.register(makeDescriptor("@ijideals/commerce"));

      expect(orchestrator.getDescriptor("commerce")).toBeDefined();
      expect(orchestrator.evictDescriptor("commerce")).toBe(true);
      expect(orchestrator.getDescriptor("commerce")).toBeUndefined();
      expect(orchestrator.getDescriptor("@ijideals/commerce")).toBeUndefined();
      expect(orchestrator.evictDescriptor("@ijideals/commerce")).toBe(false);
    });

    it("unregisterDynamicLoader retire le loader ET évince le descripteur caché", async () => {
      const orchestrator = new BacOrchestrator();
      orchestrator.registerBacLoader("commerce", async () => makeDescriptor("commerce"));
      expect(await orchestrator.loadDescriptor("commerce")).toBeDefined();
      expect(orchestrator.getDescriptor("@ijideals/commerce")).toBeDefined();

      expect(orchestrator.unregisterDynamicLoader("@ijideals/commerce")).toBe(true);
      expect(orchestrator.getDescriptor("commerce")).toBeUndefined();
      // Le loader est parti : plus aucune résolution dynamique possible.
      expect(await orchestrator.loadDescriptor("commerce")).toBeUndefined();
      // Idempotent
      expect(orchestrator.unregisterDynamicLoader("commerce")).toBe(false);
    });

    it("ne touche pas les autres BAC", async () => {
      const orchestrator = new BacOrchestrator();
      orchestrator.register(makeDescriptor("commerce"));
      // Loader AVANT le descripteur : registerBacLoader évince tout
      // descripteur déjà caché (politique last-registration-wins existante).
      orchestrator.registerBacLoader("solara", async () => makeDescriptor("solara"));
      orchestrator.register(makeDescriptor("solara"));

      orchestrator.unregisterDynamicLoader("commerce");

      expect(orchestrator.getDescriptor("solara")).toBeDefined();
      expect(await orchestrator.loadDescriptor("solara")).toBeDefined();
    });
  });

  // M-006 T1 Lot C : les descripteurs codent isEnabled:true en dur — la
  // coupure admin (service d'activation) doit exclure les désactivés de
  // la résolution par défaut, sinon le pipeline les refuse après coup
  // (403) au lieu de choisir le BAC suivant.
  describe("activation BAC (M-006 T1 Lot C)", () => {
    afterEach(() => {
      setBacActivationService(null);
    });

    const fakeActivationService = (
      state: Record<string, boolean>,
    ): BacActivationService => ({
      isEnabled: (bacId) => state[bacId] === true,
      getState: () => ({ ...state }),
      setEnabled: async () => {},
    });

    const makeDescriptor = (id: string): BacDescriptor => ({
      id,
      name: id,
      version: "1.0.0",
      routePrefix: `/${id}`,
      icon: "x",
      isEnabled: true, // codé en dur par les apps réelles — ne suffit pas
      async isAvailable() {
        return true;
      },
      async render() {
        return { contentHtml: `<div>${id}</div>`, pageTitle: id };
      },
    });

    const settings = (overrides: Partial<PlatformSettings> = {}): PlatformSettings => ({
      defaultBacId: "solara",
      fallbackBacId: "commerce",
      platformName: "Test",
      maintenanceMode: false,
      allowedRolesInMaintenance: ["admin"],
      unauthenticatedStrategy: "redirect_login",
      authBacId: "citadelle",
      ...overrides,
    });

    it("défaut désactivé → résout le fallback activé", async () => {
      const orchestrator = new BacOrchestrator();
      orchestrator.register(makeDescriptor("solara"));
      orchestrator.register(makeDescriptor("commerce"));
      setBacActivationService(
        fakeActivationService({ solara: false, commerce: true }),
      );

      const resolved = await orchestrator.resolveDefaultBac(
        settings(),
        ["solara", "commerce"],
      );
      expect(resolved?.descriptor.id).toBe("commerce");
      expect(resolved?.isFallback).toBe(true);
    });

    it("défaut et fallback désactivés, candidat autorisé désactivé → null", async () => {
      const orchestrator = new BacOrchestrator();
      orchestrator.register(makeDescriptor("solara"));
      orchestrator.register(makeDescriptor("commerce"));
      orchestrator.register(makeDescriptor("portfolio"));
      setBacActivationService(
        fakeActivationService({
          solara: false,
          commerce: false,
          portfolio: false,
        }),
      );

      const resolved = await orchestrator.resolveDefaultBac(settings(), [
        "solara",
        "commerce",
        "portfolio",
      ]);
      expect(resolved).toBeNull();
    });

    it("wildcard '*' avec défaut désactivé → ne résout pas le désactivé", async () => {
      const orchestrator = new BacOrchestrator();
      orchestrator.register(makeDescriptor("solara"));
      setBacActivationService(fakeActivationService({ solara: false }));

      const resolved = await orchestrator.resolveDefaultBac(
        settings({ fallbackBacId: undefined }),
        ["*"],
      );
      expect(resolved).toBeNull();
    });

    it("service absent → résolution historique inchangée (défaut isEnabled:true retenu)", async () => {
      const orchestrator = new BacOrchestrator();
      orchestrator.register(makeDescriptor("solara"));

      const resolved = await orchestrator.resolveDefaultBac(settings(), [
        "solara",
      ]);
      expect(resolved?.descriptor.id).toBe("solara");
      expect(resolved?.isFallback).toBe(false);
    });
  });
});
