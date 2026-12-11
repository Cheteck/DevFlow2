/**
 * @server — Toggle d'activation BAC physique (M-006 T2-2 lot B).
 *
 * Cycle complet exercé via le dispatcher réel (`dispatchApiRequest`) :
 * toggle off -> handler métier ABSENT du registre framework (preuve
 * physique `hasOwner`, distincte du gate qui répond avant la boucle —
 * le compteur factory prouve l'effet gate en plus), webhook exempté
 * toujours atteint malgré le démontage, toggle on -> closure capturée
 * ré-enregistrée et handler restauré. Ordre transactionnel prouvé par
 * snapshots d'état au moment des appels runtime (persist-first en
 * désactivation, persist-last en réactivation). Refus dépendance 409 et
 * cycle 409 sans effet, échec physique simulé (registre sans
 * `removeByOwner`) -> `DEACTIVATION_PARTIAL_FAILURE` avec état désactivé
 * conservé, échec d'activation -> `ACTIVATION_FAILED` avec état
 * désactivé persisté inchangé, réconciliation boot simulée.
 *
 * Les surfaces non-registre (runtime/orchestrateur/capability/expé-
 * rience/access/catalogue) sont des ports factices fidèles aux contrats
 * réels ; le registre de routes et les closures dispatcher sont RÉELS.
 */
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BacDescriptor } from "@mosaix/contracts";
import { Router } from "@mosaix/http";
import { apiRouteRegistry as frameworkApiRouteRegistry } from "@mosaix/api-runtime";
import {
  apiRouteRegistry,
  dispatchApiRequest,
  reregisterBacDispatcherHandlers,
  type ApiDispatcherContext,
} from "./api-dispatcher.js";
import {
  BacActivationError,
  type BacActivationActor,
  type BacActivationService,
} from "./bac-activation.js";
import {
  createBacTogglePhysicalCoordinator,
  type BacToggleCapabilityWirePort,
  type BacToggleOrchestratorPort,
  type BacToggleRuntimePort,
} from "./bac-toggle-physical.js";
import { BAC_ADMIN_PERMISSION } from "./routes/bac-toggle-routes.js";
import type { UserProfile } from "../shell/profiles.js";

// ─── Harnesses ─────────────────────────────────────────────────────────────

function makeRequest(method: string, url: string, body = "") {
  const req = Readable.from([Buffer.from(body)]) as unknown as {
    method: string;
    url: string;
    headers: Record<string, string>;
  };
  req.method = method;
  req.url = url;
  req.headers = { "content-type": "application/json", accept: "application/json" };
  return req;
}

function makeResponse() {
  const state = { status: 0, body: "", headers: {} as Record<string, string> };
  const res = {
    setHeader(name: string, value: string) {
      state.headers[name] = value;
    },
    writeHead(status: number, headers?: Record<string, string>) {
      if (headers) Object.assign(state.headers, headers);
      state.status = status;
      return res;
    },
    end(chunk?: string) {
      if (chunk) state.body += String(chunk);
    },
  };
  return { res, state };
}

function makeAdmin(): UserProfile {
  return {
    id: "admin-1",
    name: "admin-1",
    handle: "@admin-1",
    role: "admin",
    roleLabel: "admin",
    badgeClass: "",
    avatar: "",
    allowedBacs: [],
    permissions: [BAC_ADMIN_PERMISSION],
  } as unknown as UserProfile;
}

function makeCtx(overrides: Record<string, unknown> = {}): ApiDispatcherContext {
  return {
    activeMode: "dark",
    currentUser: makeAdmin(),
    tenantId: "tenant-1",
    db: { capabilities: { dialect: "sqlite" } },
    isAuthenticated: true,
    ...overrides,
  } as unknown as ApiDispatcherContext;
}

async function runDispatch(
  method: string,
  path: string,
  overrides: Record<string, unknown> = {},
  body = "",
) {
  const { res, state } = makeResponse();
  const handled = await dispatchApiRequest(
    makeRequest(method, path, body) as never,
    res as never,
    new URL(`http://localhost${path}`),
    makeCtx(overrides),
  );
  return { handled, state };
}

function expectProblem(
  state: { status: number; body: string; headers: Record<string, string> },
  status: number,
): Record<string, unknown> {
  expect(state.status).toBe(status);
  expect(state.headers["Content-Type"]).toContain("application/problem+json");
  const problem = JSON.parse(state.body) as Record<string, unknown>;
  expect(problem["status"]).toBe(status);
  return problem;
}

function fakeDescriptor(bacId: string): BacDescriptor {
  return {
    id: bacId,
    name: bacId,
    version: "1.0.0",
    routePrefix: `/${bacId}`,
    isEnabled: true,
    isAvailable: async () => true,
    render: async () => ({ contentHtml: "" }),
  } as unknown as BacDescriptor;
}

function makeFakeActivation(initial: Record<string, boolean>) {
  const state: Record<string, boolean> = { ...initial };
  const clean = (id: string) =>
    id.trim().replace(/^@(?:apps|ijideals)\//u, "").trim();
  const service: BacActivationService = {
    isEnabled: (bacId) => state[clean(bacId)] === true,
    getState: () => ({ ...state }),
    setEnabled: async (bacId, enabled, actor: BacActivationActor) => {
      if (!actor || actor.userId.trim() === "") {
        throw new BacActivationError("UNAUTHORIZED", "acteur manquant");
      }
      const id = clean(bacId);
      if (!Object.prototype.hasOwnProperty.call(state, id)) {
        throw new BacActivationError("UNKNOWN_BAC", `inconnu "${bacId}"`);
      }
      state[id] = enabled === true;
    },
  };
  return { service, state };
}

function makeFakeRuntime(activation: BacActivationService) {
  const calls = {
    activate: [] as string[],
    deactivate: [] as string[],
    enabledAtActivate: [] as boolean[],
    enabledAtDeactivate: [] as boolean[],
  };
  const port: BacToggleRuntimePort = {
    activateBac: async (bacId) => {
      calls.activate.push(bacId);
      calls.enabledAtActivate.push(activation.isEnabled(bacId));
    },
    deactivateBac: async (bacId) => {
      calls.deactivate.push(bacId);
      calls.enabledAtDeactivate.push(activation.isEnabled(bacId));
    },
  };
  return { port, calls };
}

function makeFakeOrchestrator(seedIds: readonly string[] = []) {
  const descriptors = new Map<string, BacDescriptor>();
  const loaders = new Map<string, () => Promise<BacDescriptor>>();
  for (const id of seedIds) descriptors.set(id, fakeDescriptor(id));
  const calls = {
    unregister: [] as string[],
    evict: [] as string[],
    register: [] as string[],
    load: [] as string[],
  };
  const port: BacToggleOrchestratorPort = {
    evictDescriptor: (id) => {
      calls.evict.push(id);
      return descriptors.delete(id);
    },
    unregisterDynamicLoader: (id) => {
      calls.unregister.push(id);
      const hadLoader = loaders.delete(id);
      descriptors.delete(id);
      return hadLoader;
    },
    registerDynamicLoader: (id, loader) => {
      calls.register.push(id);
      loaders.set(id, loader);
    },
    loadDescriptor: async (id) => {
      calls.load.push(id);
      const loader = loaders.get(id);
      if (!loader) return descriptors.get(id);
      const descriptor = await loader();
      descriptors.set(id, descriptor);
      return descriptor;
    },
    getDescriptor: (id) => descriptors.get(id),
  };
  return { port, descriptors, loaders, calls };
}

function makeFakeCapabilityWire(): BacToggleCapabilityWirePort & {
  unwireCalls: number;
  wireCalls: number;
} {
  const fake = {
    unwireCalls: 0,
    wireCalls: 0,
    unwire(): void {
      fake.unwireCalls += 1;
    },
    async wire(): Promise<boolean> {
      fake.wireCalls += 1;
      return true;
    },
  };
  return fake;
}

interface CoordinatorFakes {
  runtimeCalls: ReturnType<typeof makeFakeRuntime>["calls"];
  orchestratorCalls: ReturnType<typeof makeFakeOrchestrator>["calls"];
  accessUnregister: string[];
  accessRegister: string[];
  experienceRemove: string[];
  experienceRegister: string[];
  tombstone: string[];
  restore: string[];
  generate: string[];
  capability: ReturnType<typeof makeFakeCapabilityWire>;
}

function makeCoordinator(
  activation: BacActivationService,
  opts: {
    manifests?: readonly { id: string; dependencies?: readonly string[] }[];
    seedDescriptors?: readonly string[];
    generateImpl?: (bacId: string) => Promise<never>;
    apiRouteRegistryPort?: { removeByOwner?: (owner: string) => number; hasOwner?: (owner: string) => boolean };
    orchestratorPort?: BacToggleOrchestratorPort;
    runtimePort?: BacToggleRuntimePort;
    isMounted?: (bacId: string) => boolean;
  } = {},
) {
  const runtime = makeFakeRuntime(activation);
  const orchestrator = makeFakeOrchestrator(opts.seedDescriptors ?? []);
  const fakes: CoordinatorFakes = {
    runtimeCalls: runtime.calls,
    orchestratorCalls: orchestrator.calls,
    accessUnregister: [],
    accessRegister: [],
    experienceRemove: [],
    experienceRegister: [],
    tombstone: [],
    restore: [],
    generate: [],
    capability: makeFakeCapabilityWire(),
  };
  const coordinator = createBacTogglePhysicalCoordinator({
    activation,
    runtime: opts.runtimePort ?? runtime.port,
    orchestrator: opts.orchestratorPort ?? orchestrator.port,
    manifests: opts.manifests ?? [{ id: "solara", dependencies: [] }],
    generateWirings: async (bacId) => {
      fakes.generate.push(bacId);
      if (opts.generateImpl) return opts.generateImpl(bacId);
      return [{ id: bacId, load: async () => fakeDescriptor(bacId) }];
    },
    ...(opts.apiRouteRegistryPort !== undefined
      ? { apiRouteRegistry: opts.apiRouteRegistryPort }
      : {}),
    ...(opts.isMounted !== undefined ? { isMounted: opts.isMounted } : {}),
    capabilityWires: {
      solara: fakes.capability,
      portfolio: fakes.capability,
      spaces: fakes.capability,
    },
    unregisterAccessRule: (bacId) => {
      fakes.accessUnregister.push(bacId);
      return true;
    },
    registerAccessRule: (bacId) => {
      fakes.accessRegister.push(bacId);
    },
    removeExperience: (bacId) => {
      fakes.experienceRemove.push(bacId);
    },
    registerExperience: (bacId) => {
      fakes.experienceRegister.push(bacId);
    },
    tombstoneCatalog: (bacId) => {
      fakes.tombstone.push(bacId);
    },
    restoreCatalog: (bacId) => {
      fakes.restore.push(bacId);
    },
  });
  return { coordinator, fakes, orchestrator, runtime };
}

let errorSpy: ReturnType<typeof vi.spyOn>;
let infoSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  // Le registre framework est un singleton de module : garantir la
  // closure Solara capturée pour les autres suites du même fichier.
  if (!frameworkApiRouteRegistry.hasOwner("solara")) {
    reregisterBacDispatcherHandlers("solara");
  }
});

function toggleBody(enabled: boolean): string {
  return JSON.stringify({ enabled });
}

// ─── Cycle complet (registre réel + dispatcher réel) ───────────────────────

describe("cycle physique complet solara (dispatcher réel, registre réel)", () => {
  it("off : closure retirée du registre + surfaces démontées, persistance d'abord ; on : restauré, persistance en dernier", async () => {
    const fake = makeFakeActivation({ solara: true });
    const { coordinator, fakes, orchestrator } = makeCoordinator(fake.service, {
      seedDescriptors: ["solara"],
    });
    const router = new Router();
    router.get("/api/solara/comments", async () => ({
      statusCode: 200,
      body: { comments: [] },
    }));
    const buildSolaraServices = vi.fn(() => ({ router }));
    const ctx = {
      bacActivation: fake.service,
      bacTogglePhysical: coordinator,
      buildSolaraServices,
    };

    try {
      // État initial monté : closure Solara présente au registre réel.
      expect(frameworkApiRouteRegistry.hasOwner("solara")).toBe(true);
      const before = await runDispatch("GET", "/api/solara/comments?postId=p1", ctx);
      expect(before.state.status).toBe(200);
      expect(buildSolaraServices).toHaveBeenCalledTimes(1);

      // OFF via le toggle HTTP dispatcher.
      const off = await runDispatch(
        "POST",
        "/api/admin/bacs/solara/toggle",
        ctx,
        toggleBody(false),
      );
      expect(off.state.status).toBe(200);
      expect(JSON.parse(off.state.body)).toEqual({ id: "solara", enabled: false });
      expect(fake.service.isEnabled("solara")).toBe(false);

      // Ordre : persistance AVANT démontage runtime (snapshot false).
      expect(fakes.runtimeCalls.deactivate).toEqual(["solara"]);
      expect(fakes.runtimeCalls.enabledAtDeactivate).toEqual([false]);
      // Démontage physique prouvé au REGISTRE (pas seulement le gate).
      expect(frameworkApiRouteRegistry.hasOwner("solara")).toBe(false);
      expect(orchestrator.descriptors.has("solara")).toBe(false);
      expect(fakes.capability.unwireCalls).toBe(1);
      expect(fakes.tombstone).toEqual(["solara"]);
      expect(fakes.accessUnregister).toEqual(["solara"]);
      expect(fakes.experienceRemove).toEqual(["solara"]);

      // Dispatch métier après off : 404 gate, factory jamais rappelée.
      const gated = await runDispatch("GET", "/api/solara/comments?postId=p1", ctx);
      expect(gated.state.status).toBe(404);
      expect(buildSolaraServices).toHaveBeenCalledTimes(1);

      // ON via le toggle (route système joignable BAC désactivé).
      const on = await runDispatch(
        "POST",
        "/api/admin/bacs/solara/toggle",
        ctx,
        toggleBody(true),
      );
      expect(on.state.status).toBe(200);
      expect(JSON.parse(on.state.body)).toEqual({ id: "solara", enabled: true });
      expect(fake.service.isEnabled("solara")).toBe(true);

      // Ordre : remontage runtime AVANT persistance (snapshot false).
      expect(fakes.runtimeCalls.activate).toEqual(["solara"]);
      expect(fakes.runtimeCalls.enabledAtActivate).toEqual([false]);
      expect(fakes.generate).toEqual(["solara"]);
      expect(orchestrator.descriptors.has("solara")).toBe(true);
      // Closure capturée ré-enregistrée au registre réel.
      expect(frameworkApiRouteRegistry.hasOwner("solara")).toBe(true);
      expect(fakes.capability.wireCalls).toBe(1);
      expect(fakes.restore).toEqual(["solara"]);
      expect(fakes.accessRegister).toEqual(["solara"]);
      expect(fakes.experienceRegister).toEqual(["solara"]);

      // Le handler métier répond à nouveau via le dispatcher réel.
      const restored = await runDispatch("GET", "/api/solara/comments?postId=p1", ctx);
      expect(restored.state.status).toBe(200);
      expect(buildSolaraServices).toHaveBeenCalledTimes(2);
    } finally {
      if (!frameworkApiRouteRegistry.hasOwner("solara")) {
        reregisterBacDispatcherHandlers("solara");
      }
    }
  });

  it("webhook exempté toujours atteint après off ; le webhook survit au démontage par owner", async () => {
    const fake = makeFakeActivation({ "payment-processing": true });
    const { coordinator, fakes } = makeCoordinator(fake.service, {
      manifests: [{ id: "payment-processing", dependencies: [] }],
      seedDescriptors: ["payment-processing"],
    });
    const webhookHandler = async (
      req: { method?: string },
      res: { writeHead: (s: number, h?: Record<string, string>) => void; end: (b?: string) => void },
      parsedUrl: URL,
    ): Promise<boolean> => {
      if (req.method !== "POST" || parsedUrl.pathname !== "/api/payments/webhook") {
        return false;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ webhook: true }));
      return true;
    };
    const businessHandler = async (
      req: { method?: string },
      res: { writeHead: (s: number, h?: Record<string, string>) => void; end: (b?: string) => void },
      parsedUrl: URL,
    ): Promise<boolean> => {
      if (req.method !== "GET" || parsedUrl.pathname !== "/api/payments/charge") {
        return false;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ charge: true }));
      return true;
    };
    apiRouteRegistry.register(webhookHandler as never, "payment-processing#webhook");
    apiRouteRegistry.register(businessHandler as never, "payment-processing");
    try {
      expect(frameworkApiRouteRegistry.hasOwner("payment-processing#webhook")).toBe(true);
      expect(frameworkApiRouteRegistry.hasOwner("payment-processing")).toBe(true);

      const ctx = { bacActivation: fake.service, bacTogglePhysical: coordinator };
      const off = await runDispatch(
        "POST",
        "/api/admin/bacs/payment-processing/toggle",
        ctx,
        toggleBody(false),
      );
      expect(off.state.status).toBe(200);
      expect(fakes.runtimeCalls.deactivate).toEqual(["payment-processing"]);

      // Owner métier retiré, owner webhook séparé (lot A) intact.
      expect(frameworkApiRouteRegistry.hasOwner("payment-processing")).toBe(false);
      expect(frameworkApiRouteRegistry.hasOwner("payment-processing#webhook")).toBe(true);

      // Callback webhook toujours atteint malgré le BAC désactivé.
      const webhook = await runDispatch("POST", "/api/payments/webhook", ctx, "{}");
      expect(webhook.state.status).toBe(200);
      expect(JSON.parse(webhook.state.body)).toEqual({ webhook: true });

      // Route métier : gate 404 (et handler physique absent du registre).
      const business = await runDispatch("GET", "/api/payments/charge", ctx);
      expect(business.state.status).toBe(404);
    } finally {
      frameworkApiRouteRegistry.removeByOwner("payment-processing");
      frameworkApiRouteRegistry.removeByOwner("payment-processing#webhook");
    }
  });
});

// ─── Fermeture de dépendances ──────────────────────────────────────────────

describe("fermeture de dépendances (avant toute persistance)", () => {
  it("cible requise transitivement par des BACs activés -> 409 DEPENDENCY_CONFLICT sans effet", async () => {
    const fake = makeFakeActivation({ solara: true, imperia: true, beam: true });
    const { coordinator, fakes } = makeCoordinator(fake.service, {
      manifests: [
        { id: "solara", dependencies: [] },
        { id: "imperia", dependencies: ["solara"] },
        { id: "beam", dependencies: ["imperia"] },
      ],
    });
    const res = await runDispatch(
      "POST",
      "/api/admin/bacs/solara/toggle",
      { bacActivation: fake.service, bacTogglePhysical: coordinator },
      toggleBody(false),
    );
    const problem = expectProblem(res.state, 409);
    expect(problem["code"]).toBe("DEPENDENCY_CONFLICT");
    expect(problem["bacId"]).toBe("solara");
    expect(problem["dependents"]).toEqual(["beam", "imperia"]);
    // Aucun effet : ni persistance, ni démontage.
    expect(fake.service.isEnabled("solara")).toBe(true);
    expect(fakes.runtimeCalls.deactivate).toEqual([]);
    expect(fakes.orchestratorCalls.unregister).toEqual([]);
  });

  it("cycle dans les données -> 409 CIRCULAR_DEPENDENCY nommé, sans effet", async () => {
    const fake = makeFakeActivation({ alpha: true, beta: true });
    const { coordinator, fakes } = makeCoordinator(fake.service, {
      manifests: [
        { id: "alpha", dependencies: ["beta"] },
        { id: "beta", dependencies: ["alpha"] },
      ],
    });
    const res = await runDispatch(
      "POST",
      "/api/admin/bacs/alpha/toggle",
      { bacActivation: fake.service, bacTogglePhysical: coordinator },
      toggleBody(false),
    );
    const problem = expectProblem(res.state, 409);
    expect(problem["code"]).toBe("CIRCULAR_DEPENDENCY");
    expect(problem["bacId"]).toBe("alpha");
    expect(Array.isArray(problem["cycle"])).toBe(true);
    expect(fake.service.isEnabled("alpha")).toBe(true);
    expect(fakes.runtimeCalls.deactivate).toEqual([]);
  });
});

// ─── Échecs physiques ──────────────────────────────────────────────────────

describe("échecs physiques transactionnels", () => {
  it("registre sans removeByOwner -> DEACTIVATION_PARTIAL_FAILURE, état désactivé conservé, autres étapes tentées, log structuré", async () => {
    const fake = makeFakeActivation({ solara: true });
    const { coordinator, fakes } = makeCoordinator(fake.service, {
      seedDescriptors: ["solara"],
      apiRouteRegistryPort: {},
    });
    const res = await runDispatch(
      "POST",
      "/api/admin/bacs/solara/toggle",
      { bacActivation: fake.service, bacTogglePhysical: coordinator },
      toggleBody(false),
    );
    const problem = expectProblem(res.state, 500);
    expect(problem["code"]).toBe("DEACTIVATION_PARTIAL_FAILURE");
    expect(problem["bacId"]).toBe("solara");
    expect(problem["enabled"]).toBe(false);
    expect(problem["failedSurfaces"]).toContain("api-route-registry");

    // État désactivé CONSERVÉ (persisté en premier), gate fermé.
    expect(fake.service.isEnabled("solara")).toBe(false);
    // Best-effort : les autres étapes ont été tentées malgré l'échec.
    expect(fakes.runtimeCalls.deactivate).toEqual(["solara"]);
    expect(fakes.orchestratorCalls.unregister).toEqual(["solara"]);
    // Tombstone catalogue seulement sur succès physique complet.
    expect(fakes.tombstone).toEqual([]);
    // Log structuré de l'échec partiel.
    const errorLogs = errorSpy.mock.calls.filter(
      (call) =>
        typeof call[0] === "string" &&
        (call[0] as string).includes("DEACTIVATION_PARTIAL_FAILURE"),
    );
    expect(errorLogs.length).toBeGreaterThanOrEqual(1);
    // Le logger structuré du module (ConsoleLogger) sérialise le record en
    // un seul argument JSON sur console.error : les champs vivent sous
    // `fields`. Repli sur le second argument si un logger l'émet en clair.
    const firstLog = errorLogs[0]!;
    const logFields =
      firstLog[1] ??
      (JSON.parse(firstLog[0] as string) as { fields?: unknown }).fields;
    expect(logFields).toMatchObject({ bacId: "solara", enabled: false });
    // Jamais un succès complet : pas d'audit de toggle réussi.
    const audits = infoSpy.mock.calls.filter(
      (call) =>
        typeof call[0] === "string" &&
        (call[0] as string).includes("Toggle BAC appliqué"),
    );
    expect(audits).toHaveLength(0);
  });

  it("échec de génération au remontage -> ACTIVATION_FAILED, reste désactivé persisté, rollback runtime", async () => {
    const fake = makeFakeActivation({ solara: false });
    const { coordinator, fakes } = makeCoordinator(fake.service, {
      generateImpl: async () => {
        throw new Error("factory boom secret detail");
      },
    });
    const res = await runDispatch(
      "POST",
      "/api/admin/bacs/solara/toggle",
      { bacActivation: fake.service, bacTogglePhysical: coordinator },
      toggleBody(true),
    );
    const problem = expectProblem(res.state, 500);
    expect(problem["code"]).toBe("ACTIVATION_FAILED");
    expect(problem["bacId"]).toBe("solara");
    expect(problem["enabled"]).toBe(false);
    expect(problem["failedSurfaces"]).toEqual(["bac-orchestrator"]);
    expect(res.state.body).not.toContain("factory boom secret detail");

    expect(fake.service.isEnabled("solara")).toBe(false);
    // Runtime activé puis rollback démonté après l'échec.
    expect(fakes.runtimeCalls.activate).toEqual(["solara"]);
    expect(fakes.runtimeCalls.deactivate).toEqual(["solara"]);
  });

  it("échec de persistance à la réactivation (persist-last) -> rollback physique, état inchangé", async () => {
    const base = makeFakeActivation({ solara: false });
    const service: BacActivationService = {
      ...base.service,
      setEnabled: async (bacId, enabled, actor) => {
        if (enabled === true) {
          throw new BacActivationError("PERSISTENCE_FAILED", "db-boom");
        }
        return base.service.setEnabled(bacId, enabled, actor);
      },
    };
    const { coordinator, fakes, orchestrator } = makeCoordinator(service, {});
    const res = await runDispatch(
      "POST",
      "/api/admin/bacs/solara/toggle",
      { bacActivation: service, bacTogglePhysical: coordinator },
      toggleBody(true),
    );
    expectProblem(res.state, 500);
    expect(base.service.isEnabled("solara")).toBe(false);
    // Le remontage avait eu lieu (orchestrateur) puis rollback l'a retiré.
    expect(fakes.runtimeCalls.activate).toEqual(["solara"]);
    expect(fakes.runtimeCalls.deactivate).toEqual(["solara"]);
    expect(orchestrator.descriptors.has("solara")).toBe(false);
  });
});

// ─── Réconciliation au boot ────────────────────────────────────────────────

describe("réconciliation au boot", () => {
  it("persisté off encore monté -> démantelé ; persisté on non monté (recovery) -> remonté ; idempotent", async () => {
    const fake = makeFakeActivation({ solara: false, beam: true });
    const orchestrator = makeFakeOrchestrator(["solara"]);
    const { coordinator, fakes } = makeCoordinator(fake.service, {
      manifests: [
        { id: "solara", dependencies: [] },
        { id: "beam", dependencies: [] },
      ],
      seedDescriptors: ["solara"],
      orchestratorPort: orchestrator.port,
      apiRouteRegistryPort: { removeByOwner: () => 0, hasOwner: () => false },
      isMounted: (bacId) => orchestrator.descriptors.has(bacId),
    });

    const summary = await coordinator.reconcileAtBoot();
    expect(summary.deactivated).toEqual(["solara"]);
    expect(summary.activated).toEqual(["beam"]);
    expect(summary.unchanged).toEqual([]);
    expect(orchestrator.descriptors.has("solara")).toBe(false);
    expect(orchestrator.descriptors.has("beam")).toBe(true);
    expect(fakes.runtimeCalls.deactivate).toEqual(["solara"]);
    expect(fakes.runtimeCalls.activate).toEqual(["beam"]);
    expect(fakes.tombstone).toEqual(["solara"]);
    expect(fakes.restore).toEqual(["beam"]);

    // Idempotence : second passage = tout inchangé.
    const second = await coordinator.reconcileAtBoot();
    expect(second.deactivated).toEqual([]);
    expect(second.activated).toEqual([]);
    expect([...second.unchanged].sort()).toEqual(["beam", "solara"]);
  });

  it("échec de réconciliation -> RECONCILIATION_FAILED bruyant (boot refusé avant trafic)", async () => {
    const fake = makeFakeActivation({ solara: false });
    const throwingOrchestrator: BacToggleOrchestratorPort = {
      evictDescriptor: (id) => id.length > 0,
      unregisterDynamicLoader: () => {
        throw new Error("orchestrator boom");
      },
      registerDynamicLoader: () => {},
      loadDescriptor: async () => undefined,
      getDescriptor: () => fakeDescriptor("solara"),
    };
    const { coordinator } = makeCoordinator(fake.service, {
      orchestratorPort: throwingOrchestrator,
      apiRouteRegistryPort: { removeByOwner: () => 0, hasOwner: () => false },
      isMounted: () => true,
    });

    await expect(coordinator.reconcileAtBoot()).rejects.toMatchObject({
      code: "RECONCILIATION_FAILED",
    });
    const loudLogs = errorSpy.mock.calls.filter(
      (call) =>
        typeof call[0] === "string" &&
        (call[0] as string).includes("RECONCILIATION_FAILED"),
    );
    expect(loudLogs.length).toBeGreaterThanOrEqual(1);
  });
});
