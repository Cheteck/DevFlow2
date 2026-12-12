/**
 * @server — Gate d'activation BAC du dispatcher API (M-006 T1 Lot B).
 *
 * Table curatée BAC -> préfixes (segment complet, plus-long-d'abord),
 * point de coupe en tête de la boucle handlers (404 problem+json
 * identique au fallback), exemptions webhook exactes (warn structuré
 * bac+chemin uniquement, seulement sur acceptation exemptée), serving
 * média Solara gaté. Service absent = comportement historique.
 */
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "@mosaix/http";
import {
  BAC_ACTIVATION_GATE_TABLE,
  apiRouteRegistry,
  dispatchApiRequest,
  isBacActivationWebhookExemption,
  resolveBacActivationGate,
  type ApiDispatcherContext,
  type ApiRouteHandler,
} from "./api-dispatcher.js";
import { apiRouteRegistry as frameworkApiRouteRegistry } from "@mosaix/api-runtime";
import { PORTFOLIO_CAPABILITY_OWNER } from "./capability-http-wiring.js";
import { SOLARA_CAPABILITY_OWNER } from "./solara-capability-wiring.js";
import { handleSolaraMediaServing } from "./routes/solara-routes.js";
import type { BacActivationService } from "./bac-activation.js";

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
      state.status = status;
      if (headers) Object.assign(state.headers, headers);
      return res;
    },
    end(chunk?: string) {
      if (chunk) state.body += String(chunk);
    },
  };
  return { res, state };
}

function makeCtx(overrides: Record<string, unknown> = {}): ApiDispatcherContext {
  return {
    activeMode: "dark",
    currentUser: { id: "user-1", role: "member", permissions: [] },
    tenantId: "tenant-1",
    db: { capabilities: { dialect: "sqlite" } },
    isAuthenticated: true,
    ...overrides,
  } as unknown as ApiDispatcherContext;
}

/** Fake explicite : activé partout sauf les ids listés (désactivés). */
function fakeActivation(disabledIds: readonly string[] = []): BacActivationService {
  const disabled = new Set(disabledIds);
  return {
    isEnabled: (bacId: string) => !disabled.has(bacId),
    getState: () => ({}),
    setEnabled: async () => {},
  };
}

async function run(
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

/** Corps EXACT du 404 problem+json (gate ET fallback historique). */
function expectGate404(
  state: { status: number; body: string; headers: Record<string, string> },
  pathname: string,
): void {
  expect(state.status).toBe(404);
  expect(state.headers["Content-Type"]).toContain("application/problem+json");
  expect(JSON.parse(state.body)).toMatchObject({
    title: "Endpoint Not Found",
    status: 404,
    detail: `La ressource d'API ${pathname} n'est pas définie.`,
  });
}

let warnSpy: ReturnType<typeof vi.spyOn>;
let logSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  // ConsoleLogger route les warns via console.log (record JSON {level,message,fields})
  // depuis observability.ts — le spy warn seul ne les voit plus.
  logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Warns d'exemption uniquement (les autres warns éventuels sont ignorés), normalisés [message, fields]. */
function exemptionWarns(): unknown[][] {
  const legacy = warnSpy.mock.calls.filter(
    (call) =>
      typeof call[0] === "string" &&
      (call[0] as string).includes("Webhook exempté"),
  );
  const logged: unknown[][] = [];
  for (const call of logSpy.mock.calls) {
    if (typeof call[0] !== "string") continue;
    try {
      const record = JSON.parse(call[0] as string) as {
        level?: string;
        message?: string;
        fields?: Record<string, unknown>;
      };
      if (record.level === "warn" && record.message?.includes("Webhook exempté")) {
        logged.push([record.message, record.fields]);
      }
    } catch {
      // Ligne de log non-JSON : ignorée.
    }
  }
  return [...legacy, ...logged];
}

describe("table curatée BAC -> préfixes (resolveBacActivationGate)", () => {
  const mapping: Array<[string, string]> = [
    ["/api/admin/users", "citadelle"],
    ["/api/admin/users/42", "citadelle"],
    ["/api/commerce", "commerce"],
    ["/api/commerce/orders", "commerce"],
    ["/api/solara", "solara"],
    ["/api/solara/feed", "solara"],
    ["/api/feed", "solara"],
    ["/api/feed/anything", "solara"],
    ["/media/assets/asset-1/gallery", "solara"],
    ["/api/booking", "booking"],
    ["/api/booking/reservations", "booking"],
    ["/api/spaces", "spaces"],
    ["/api/spaces/space-1/profile", "spaces"],
    ["/api/space/switch", "spaces"],
    ["/api/beam", "beam"],
    ["/api/beam/messages", "beam"],
    ["/api/portfolio", "portfolio"],
    ["/api/portfolio/vendables/v1/media", "portfolio"],
    ["/api/imperia", "imperia"],
    ["/api/imperia/maintenance", "imperia"],
    ["/api/shifty", "shifty"],
    ["/api/shifty/webhooks/stripe", "shifty"],
    ["/api/payments", "payment-processing"],
    ["/api/payments/webhook", "payment-processing"],
  ];

  it.each(mapping)("%s -> %s", (path, bacId) => {
    expect(resolveBacActivationGate(path)?.bacId).toBe(bacId);
  });

  const neverGated: string[] = [
    // Citadelle : seuls /api/admin/users* sont gatés.
    "/api/auth/login",
    "/api/auth/register",
    "/api/user/me",
    "/api/user/profile",
    // Exemptions plateforme permanentes.
    "/api/trust/statements",
    "/api/psp/webhook",
    // Discipline par segment complet (aucun préfixe partiel).
    "/api/commerce-malicious",
    "/api/commerce-malicious/orders",
    "/api/feedback",
    "/api/feed-malicious",
    "/api/solara-malicious",
    "/api/admin/usersx",
    "/api/admin/user",
    "/api/spacesx",
    "/api/beamx",
    "/api/portfoliox",
    "/api/imperiax",
    "/api/shiftyx",
    "/api/paymentsx",
    "/api/bookingx",
    // Spaces : l'entrée exacte /api/space/switch ne couvre ni ses
    // enfants, ni le préfixe /api/spaces (segment distinct).
    "/api/space",
    "/api/space/switch/extra",
    "/api/space/switches",
    // BAC sans préfixe dispatcher (no-op documenté).
    "/api/developer-portal/anything",
    "/api/subscription/anything",
    "/api/inventory/anything",
    // Statique portfolio : gaté dans http-pipeline, pas dans cette table.
    "/media/portfolio/vendables/x.png",
    "/media/assetsx/a/b",
    "/api",
    "/healthz",
    "/commerce",
  ];

  it.each(neverGated)("%s n'est jamais gaté par le dispatcher", (path) => {
    expect(resolveBacActivationGate(path)).toBeUndefined();
  });

  it("citadelle : une seule entrée (/api/admin/users)", () => {
    expect(
      BAC_ACTIVATION_GATE_TABLE.filter((e) => e.bacId === "citadelle"),
    ).toEqual([{ bacId: "citadelle", kind: "prefix", path: "/api/admin/users" }]);
  });

  it("spaces : préfixe /api/spaces + entrée EXACTE /api/space/switch", () => {
    expect(
      BAC_ACTIVATION_GATE_TABLE.filter((e) => e.bacId === "spaces"),
    ).toEqual([
      { bacId: "spaces", kind: "exact", path: "/api/space/switch" },
      { bacId: "spaces", kind: "prefix", path: "/api/spaces" },
    ]);
  });

  it("solidarity : préfixe /api/solidarity gaté (surface dispatcher câblée)", () => {
    expect(
      BAC_ACTIVATION_GATE_TABLE.filter((e) => e.bacId === "solidarity"),
    ).toEqual([{ bacId: "solidarity", kind: "prefix", path: "/api/solidarity" }]);
    expect(resolveBacActivationGate("/api/solidarity/anything")?.bacId).toBe("solidarity");
  });

  it("tri plus-long-d'abord (longueurs non croissantes)", () => {
    const lengths = BAC_ACTIVATION_GATE_TABLE.map((e) => e.path.length);
    expect(lengths).toEqual([...lengths].sort((a, b) => b - a));
  });

  it("aucun BAC no-op ni exemption plateforme dans la table", () => {
    const bacs = new Set(BAC_ACTIVATION_GATE_TABLE.map((e) => e.bacId));
    for (const noop of ["developer-portal", "subscription", "inventory"]) {
      expect(bacs.has(noop)).toBe(false);
    }
    expect(BAC_ACTIVATION_GATE_TABLE.some((e) => e.path.startsWith("/api/trust"))).toBe(false);
    expect(BAC_ACTIVATION_GATE_TABLE.some((e) => e.path === "/api/psp/webhook")).toBe(false);
  });
});

describe("exemptions webhook exactes (prédicat)", () => {
  const positives: Array<[string, string]> = [
    ["POST", "/api/payments/webhook"],
    ["POST", "/api/commerce/checkout/webhook"],
    ["POST", "/api/shifty/webhooks/stripe_123"],
    ["POST", "/api/shifty/webhooks/a-b.c_d"],
  ];

  it.each(positives)("exempté : %s %s", (method, path) => {
    expect(isBacActivationWebhookExemption(method, path)).toBe(true);
  });

  const negatives: Array<[string, string]> = [
    ["GET", "/api/payments/webhook"],
    ["PUT", "/api/payments/webhook"],
    ["DELETE", "/api/commerce/checkout/webhook"],
    ["GET", "/api/shifty/webhooks/stripe_123"],
    ["POST", "/api/payments/webhook/"],
    ["POST", "/api/payments/webhook/extra"],
    ["POST", "/api/payments/webhookx"],
    ["POST", "/api/payments/webhooks"],
    ["POST", "/api/commerce/checkout/webhook/extra"],
    ["POST", "/api/commerce/checkout/webhooks"],
    ["POST", "/api/commerce/webhook"],
    ["POST", "/api/shifty/webhooks"],
    ["POST", "/api/shifty/webhooks/"],
    ["POST", "/api/shifty/webhooks/a/b"],
    ["POST", "/api/shifty/webhooks/a/"],
  ];

  it.each(negatives)("gaté normalement : %s %s", (method, path) => {
    expect(isBacActivationWebhookExemption(method, path)).toBe(false);
  });
});

describe("dispatch : gate par BAC (off = 404 avant handlers, on = handlers atteints)", () => {
  it("citadelle off : /api/admin/users gaté, factory jamais appelée ; on : 200", async () => {
    const listUsers = vi.fn(async () => ({ users: [], total: 0, limit: 50, offset: 0 }));
    const buildCitadelleServices = vi.fn(() => ({
      userService: {
        listUsers,
        create: vi.fn(async () => ({})),
        lookup: vi.fn(async () => null),
        updateUser: vi.fn(async () => null),
        deleteUser: vi.fn(async () => false),
      },
    }));
    const admin = { id: "admin-1", role: "admin", permissions: [] };

    const off = await run("GET", "/api/admin/users", {
      currentUser: admin,
      buildCitadelleServices,
      bacActivation: fakeActivation(["citadelle"]),
    });
    expectGate404(off.state, "/api/admin/users");
    expect(buildCitadelleServices).not.toHaveBeenCalled();
    expect(listUsers).not.toHaveBeenCalled();

    buildCitadelleServices.mockClear();
    const on = await run("GET", "/api/admin/users", {
      currentUser: admin,
      buildCitadelleServices,
      bacActivation: fakeActivation([]),
    });
    expect(on.state.status).toBe(200);
    expect(buildCitadelleServices).toHaveBeenCalledTimes(1);
    expect(listUsers).toHaveBeenCalledTimes(1);
  });

  it("citadelle off : /api/auth/login JAMAIS gaté (400 métier du handler, pas le gate)", async () => {
    const { state } = await run("POST", "/api/auth/login", {
      bacActivation: fakeActivation(["citadelle"]),
    }, JSON.stringify({}));
    expect(state.status).toBe(400);
    expect(state.body).not.toContain("La ressource d'API /api/auth/login n'est pas définie.");
    expect(exemptionWarns()).toHaveLength(0);
  });

  it("commerce off : gaté sans factory ; on : route atteinte (200)", async () => {
    const router = new Router();
    router.get("/api/commerce/orders", async () => ({
      statusCode: 200,
      body: { orders: [] },
    }));
    const buildCommerceServices = vi.fn(() => ({ router }));

    const off = await run("GET", "/api/commerce/orders", {
      buildCommerceServices,
      bacActivation: fakeActivation(["commerce"]),
    });
    expectGate404(off.state, "/api/commerce/orders");
    expect(buildCommerceServices).not.toHaveBeenCalled();

    const on = await run("GET", "/api/commerce/orders", {
      buildCommerceServices,
      bacActivation: fakeActivation([]),
    });
    expect(on.state.status).toBe(200);
    expect(JSON.parse(on.state.body)).toEqual({ orders: [] });
    expect(buildCommerceServices).toHaveBeenCalledTimes(1);
  });

  it("solara off : /api/solara/* gaté ; /api/feed (exact) gaté aussi", async () => {
    const router = new Router();
    router.get("/api/solara/comments", async () => ({
      statusCode: 200,
      body: { comments: [] },
    }));
    const buildSolaraServices = vi.fn(() => ({ router }));

    const offApi = await run("GET", "/api/solara/comments?postId=p1", {
      buildSolaraServices,
      bacActivation: fakeActivation(["solara"]),
    });
    expectGate404(offApi.state, "/api/solara/comments");
    expect(buildSolaraServices).not.toHaveBeenCalled();

    const offFeed = await run("GET", "/api/feed", {
      bacActivation: fakeActivation(["solara"]),
      feedService: { getFeed: vi.fn(async () => ({ items: [], nextCursor: undefined })) },
    });
    expectGate404(offFeed.state, "/api/feed");
  });

  it("solara on : /api/solara/* atteint (200) et /api/feed servi (200)", async () => {
    const router = new Router();
    router.get("/api/solara/comments", async () => ({
      statusCode: 200,
      body: { comments: [] },
    }));
    const buildSolaraServices = vi.fn(() => ({ router }));

    const onApi = await run("GET", "/api/solara/comments?postId=p1", {
      buildSolaraServices,
      bacActivation: fakeActivation([]),
    });
    expect(onApi.state.status).toBe(200);
    expect(buildSolaraServices).toHaveBeenCalledTimes(1);

    const getFeed = vi.fn(async () => ({ items: [], nextCursor: undefined }));
    const onFeed = await run("GET", "/api/feed", {
      bacActivation: fakeActivation([]),
      feedService: { getFeed },
    });
    expect(onFeed.state.status).toBe(200);
    expect(JSON.parse(onFeed.state.body)).toEqual({ posts: [], hasMore: false });
    expect(getFeed).toHaveBeenCalledTimes(1);
  });

  it("service absent : historique inchangé (solara atteint sans gate)", async () => {
    const router = new Router();
    router.get("/api/solara/comments", async () => ({
      statusCode: 200,
      body: { comments: [] },
    }));
    const { state } = await run("GET", "/api/solara/comments?postId=p1", {
      buildSolaraServices: () => ({ router }),
    });
    expect(state.status).toBe(200);
  });

  it("booking off : gaté sans factory ; on : route atteinte (201)", async () => {
    const router = new Router();
    router.post("/api/booking/reservations", async () => ({
      statusCode: 201,
      body: { id: "res-1" },
    }));
    const buildBookingServices = vi.fn(() => ({ router }));

    const off = await run("POST", "/api/booking/reservations", {
      buildBookingServices,
      bacActivation: fakeActivation(["booking"]),
    }, JSON.stringify({}));
    expectGate404(off.state, "/api/booking/reservations");
    expect(buildBookingServices).not.toHaveBeenCalled();

    const on = await run("POST", "/api/booking/reservations", {
      buildBookingServices,
      bacActivation: fakeActivation([]),
    }, JSON.stringify({}));
    expect(on.state.status).toBe(201);
    expect(buildBookingServices).toHaveBeenCalledTimes(1);
  });

  it("spaces off : POST /api/spaces gaté ; on : handler atteint (GET délégué, 404 faute de routeur dans le mock)", async () => {
    const buildSpaceServices = vi.fn(() => ({
      spaceService: {
        createSpaceFromTemplate: vi.fn(async () => ({ id: "s1", name: "S", slug: "s" })),
      },
    }));

    const off = await run("GET", "/api/spaces", {
      buildSpaceServices,
      bacActivation: fakeActivation(["spaces"]),
    });
    expectGate404(off.state, "/api/spaces");
    expect(buildSpaceServices).not.toHaveBeenCalled();

    const on = await run("GET", "/api/spaces", {
      buildSpaceServices,
      bacActivation: fakeActivation([]),
    });
    // GET : le handler de création retourne false (délégation 6f) qui
    // rappelle la factory — sans routeur dans le mock, fallback 404.
    expect(on.state.status).toBe(404);
    expect(buildSpaceServices).toHaveBeenCalledTimes(2);
  });

  it("spaces off : /api/space/switch gaté par la règle exacte ; on : 401 métier, jamais le gate", async () => {
    const off = await run("POST", "/api/space/switch?spaceId=space-1", {
      isAuthenticated: false,
      bacActivation: fakeActivation(["spaces"]),
    });
    expectGate404(off.state, "/api/space/switch");

    const on = await run("POST", "/api/space/switch?spaceId=space-1", {
      isAuthenticated: false,
      bacActivation: fakeActivation([]),
    });
    expect(on.state.status).toBe(401);
    expect(on.state.body).not.toContain("La ressource d'API /api/space/switch n'est pas définie.");
  });

  it("beam off : gaté sans factory ; on : message envoyé (201)", async () => {
    const messagingService = {
      listConversationsAsync: vi.fn(async () => []),
      getConversationAsync: vi.fn(async () => ({
        id: "c1",
        type: "direct",
        participants: ["user-1", "user-2"],
        createdAt: new Date().toISOString(),
      })),
      getMessagesAsync: vi.fn(async () => []),
      sendMessage: vi.fn(async (conversationId: string, senderId: string, content: string) => ({
        id: "m1",
        conversationId,
        senderId,
        content,
        sentAt: new Date().toISOString(),
      })),
      createConversation: vi.fn(async () => ({
        id: "c2",
        type: "direct" as const,
        participants: ["user-1"],
        createdAt: new Date().toISOString(),
      })),
    };
    const buildBeamServices = vi.fn(() => ({ messagingService }));
    const body = JSON.stringify({ conversationId: "c1", content: "salut" });

    const off = await run("POST", "/api/beam/messages", {
      buildBeamServices,
      bacActivation: fakeActivation(["beam"]),
    }, body);
    expectGate404(off.state, "/api/beam/messages");
    expect(buildBeamServices).not.toHaveBeenCalled();

    const on = await run("POST", "/api/beam/messages", {
      buildBeamServices,
      bacActivation: fakeActivation([]),
    }, body);
    expect(on.state.status).toBe(201);
    expect(buildBeamServices).toHaveBeenCalledTimes(1);
    expect(messagingService.sendMessage).toHaveBeenCalledTimes(1);
  });

  it("portfolio off : gaté sans factory ; on : factory appelée (boucle prise)", async () => {
    const buildPortfolioServices = vi.fn(() => ({ controller: {} }));

    const off = await run("GET", "/api/portfolio/anything", {
      buildPortfolioServices,
      bacActivation: fakeActivation(["portfolio"]),
    });
    expectGate404(off.state, "/api/portfolio/anything");
    expect(buildPortfolioServices).not.toHaveBeenCalled();

    const on = await run("GET", "/api/portfolio/anything", {
      buildPortfolioServices,
      bacActivation: fakeActivation([]),
    });
    // Aucun handler métier pour ce chemin : fallback 404 historique,
    // mais la factory prouve que la boucle handlers a été atteinte.
    // Deux entrées Portfolio consultent la factory (médias puis API
    // générale) : 2 appels sur un chemin non routé.
    expect(buildPortfolioServices).toHaveBeenCalledTimes(2);
    expect(on.state.status).toBe(404);
  });

  it("imperia off : /api/imperia/* gaté (maintenance incluse) ; on : 200", async () => {
    const getHealth = vi.fn(async () => ({ statusCode: 200, body: { status: "ok" } }));
    const buildImperiaServices = vi.fn(async () => ({ controller: { getHealth } }));
    const admin = { id: "admin-1", role: "admin", permissions: [] };

    const off = await run("GET", "/api/imperia/health", {
      currentUser: admin,
      buildImperiaServices,
      bacActivation: fakeActivation(["imperia"]),
    });
    expectGate404(off.state, "/api/imperia/health");
    expect(buildImperiaServices).not.toHaveBeenCalled();

    const offMaintenance = await run("GET", "/api/imperia/maintenance", {
      currentUser: admin,
      bacActivation: fakeActivation(["imperia"]),
    });
    expectGate404(offMaintenance.state, "/api/imperia/maintenance");

    const onMaintenance = await run("GET", "/api/imperia/maintenance", {
      currentUser: admin,
      bacActivation: fakeActivation([]),
    });
    expect(onMaintenance.state.status).toBe(200);
  });

  it("shifty off : gaté (404 gate) ; service absent : fallback historique", async () => {
    const off = await run("GET", "/api/shifty/anything", {
      bacActivation: fakeActivation(["shifty"]),
    });
    expectGate404(off.state, "/api/shifty/anything");
    expect(exemptionWarns()).toHaveLength(0);

    // Aucun handler dispatcher pour /api/shifty/* : le corps du fallback
    // est identique par construction ; la table (ci-dessus) prouve que
    // seul le service présent déclenche le branchement du gate.
    const absent = await run("GET", "/api/shifty/anything", {});
    expectGate404(absent.state, "/api/shifty/anything");
    expect(exemptionWarns()).toHaveLength(0);
  });

  it("fail-closed : isEnabled qui lève = BAC désactivé (gaté)", async () => {
    const throwing: BacActivationService = {
      isEnabled: () => {
        throw new Error("NOT_INITIALIZED");
      },
      getState: () => ({}),
      setEnabled: async () => {},
    };
    const router = new Router();
    router.get("/api/solara/comments", async () => ({
      statusCode: 200,
      body: { comments: [] },
    }));
    const buildSolaraServices = vi.fn(() => ({ router }));

    const { state } = await run("GET", "/api/solara/comments?postId=p1", {
      buildSolaraServices,
      bacActivation: throwing,
    });
    expectGate404(state, "/api/solara/comments");
    expect(buildSolaraServices).not.toHaveBeenCalled();
  });
});

describe("dispatch : exemptions webhook (warn seulement sur acceptation exemptée)", () => {
  it("POST /api/payments/webhook accepté malgré payment-processing désactivé (warn bac+path)", async () => {
    const { state } = await run("POST", "/api/payments/webhook", {
      bacActivation: fakeActivation(["payment-processing"]),
    }, JSON.stringify({ event: "probe" }));

    const warns = exemptionWarns();
    expect(warns).toHaveLength(1);
    // Champs structurés : bac + chemin (+ component lié du logger) — jamais payload/secret.
    expect(warns[0]![1]).toEqual(
      expect.objectContaining({
        bac: "payment-processing",
        path: "/api/payments/webhook",
      }),
    );
    expect(Object.keys(warns[0]![1] as object).sort()).toEqual(["bac", "component", "path"]);
    // Poursuite normale de la boucle : ici fallback historique du
    // dispatcher (aucun handler /api/payments/* enregistré au niveau
    // dispatcher) — le warn ci-dessus est la preuve de l'exemption.
    expectGate404(state, "/api/payments/webhook");
  });

  it("POST /api/commerce/checkout/webhook accepté : handler atteint + warn", async () => {
    const router = new Router();
    router.post("/api/commerce/checkout/webhook", async () => ({
      statusCode: 200,
      body: { received: true },
    }));
    const buildCommerceServices = vi.fn(() => ({ router }));

    const { state } = await run("POST", "/api/commerce/checkout/webhook", {
      buildCommerceServices,
      bacActivation: fakeActivation(["commerce"]),
    }, JSON.stringify({ event: "probe" }));

    expect(state.status).toBe(200);
    expect(JSON.parse(state.body)).toEqual({ received: true });
    expect(buildCommerceServices).toHaveBeenCalledTimes(1);
    const warns = exemptionWarns();
    expect(warns).toHaveLength(1);
    expect(warns[0]![1]).toEqual(
      expect.objectContaining({
        bac: "commerce",
        path: "/api/commerce/checkout/webhook",
      }),
    );
    expect(Object.keys(warns[0]![1] as object).sort()).toEqual(["bac", "component", "path"]);
  });

  it("POST /api/shifty/webhooks/<segment> accepté : warn, puis boucle normale", async () => {
    const { state } = await run("POST", "/api/shifty/webhooks/stripe_123", {
      bacActivation: fakeActivation(["shifty"]),
    }, JSON.stringify({ event: "probe" }));

    const warns = exemptionWarns();
    expect(warns).toHaveLength(1);
    expect(warns[0]![1]).toEqual(
      expect.objectContaining({
        bac: "shifty",
        path: "/api/shifty/webhooks/stripe_123",
      }),
    );
    expect(Object.keys(warns[0]![1] as object).sort()).toEqual(["bac", "component", "path"]);
    expectGate404(state, "/api/shifty/webhooks/stripe_123");
  });

  const gatedVariants: Array<[string, string, string]> = [
    ["GET", "/api/payments/webhook", "payment-processing"],
    ["POST", "/api/payments/webhook/extra", "payment-processing"],
    ["POST", "/api/commerce/checkout/webhook/extra", "commerce"],
    ["GET", "/api/commerce/checkout/webhook", "commerce"],
    ["POST", "/api/shifty/webhooks/a/b", "shifty"],
    ["POST", "/api/shifty/webhooks/", "shifty"],
    ["GET", "/api/shifty/webhooks/stripe_123", "shifty"],
  ];

  it.each(gatedVariants)(
    "variante gatée sans warn : %s %s (BAC %s off)",
    async (method, path, bacId) => {
      const { state } = await run(method, path, {
        bacActivation: fakeActivation([bacId]),
      }, JSON.stringify({ event: "probe" }));
      expectGate404(state, path);
      expect(exemptionWarns()).toHaveLength(0);
    },
  );

  it("webhook exempté mais BAC activé : aucun warn (cas normal)", async () => {
    await run("POST", "/api/payments/webhook", {
      bacActivation: fakeActivation([]),
    }, JSON.stringify({ event: "probe" }));
    expect(exemptionWarns()).toHaveLength(0);
  });

  it("webhook sans service d'activation : aucun warn (historique)", async () => {
    await run("POST", "/api/payments/webhook", {}, JSON.stringify({ event: "probe" }));
    expect(exemptionWarns()).toHaveLength(0);
  });
});

describe("serving média Solara gaté (/media/assets)", () => {
  it("dispatcher : solara off -> 404 problem+json avant le store", async () => {
    const { handled, state } = await run("GET", "/media/assets/asset-1/gallery", {
      bacActivation: fakeActivation(["solara"]),
    });
    expect(handled).toBe(true);
    expectGate404(state, "/media/assets/asset-1/gallery");
  });

  it("dispatcher : solara on / service absent -> handler atteint (404 métier du store)", async () => {
    const on = await run("GET", "/media/assets/asset-1/gallery", {
      db: undefined,
      bacActivation: fakeActivation([]),
    });
    expect(on.handled).toBe(true);
    expect(on.state.status).toBe(404);
    // Corps du handler (pas le problem+json du gate) : sans db ni
    // services injectés, le serving répond son propre 404.
    expect(JSON.parse(on.state.body)).toEqual({ error: "Not found" });

    const absent = await run("GET", "/media/assets/asset-1/gallery", {
      db: undefined,
    });
    expect(absent.state.status).toBe(404);
    expect(JSON.parse(absent.state.body)).toEqual({ error: "Not found" });
  });

  it("handler direct : solara off -> 404 sans toucher au store ; on -> store atteint", async () => {
    const mediaServices = vi.fn(() => {
      throw new Error("store should not be reached");
    });
    const deps = {
      currentUser: { id: "user-1", role: "member", permissions: [] },
      tenantId: "default",
      isAuthenticated: true,
      mediaServices,
    };

    const { res: offRes, state: offState } = makeResponse();
    const offHandled = await handleSolaraMediaServing(
      makeRequest("GET", "/media/assets/asset-1/gallery") as never,
      offRes as never,
      new URL("http://localhost/media/assets/asset-1/gallery"),
      { ...deps, bacActivation: fakeActivation(["solara"]) } as never,
    );
    expect(offHandled).toBe(true);
    expect(offState.status).toBe(404);
    expect(mediaServices).not.toHaveBeenCalled();

    const { res: onRes } = makeResponse();
    await expect(
      handleSolaraMediaServing(
        makeRequest("GET", "/media/assets/asset-1/gallery") as never,
        onRes as never,
        new URL("http://localhost/media/assets/asset-1/gallery"),
        { ...deps, bacActivation: fakeActivation([]) } as never,
      ),
    ).rejects.toThrow("store should not be reached");
    expect(mediaServices).toHaveBeenCalledTimes(1);
  });
});

describe("façade dispatcher — retrait sélectif capability par owner (M-006 T2-2 Lot A)", () => {
  it("deux surfaces tagguées via register(handler, owner) : removeByOwner retire portfolio seule, solara reste servie via dispatchApiRequest réel", async () => {
    const portfolioHandler: ApiRouteHandler = async (req, res, parsedUrl) => {
      if (req.method !== "POST" || parsedUrl.pathname !== "/api/portfolio/vendables/search") {
        return false;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ surface: "portfolio" }));
      return true;
    };
    const solaraHandler: ApiRouteHandler = async (req, res, parsedUrl) => {
      if (req.method !== "POST" || parsedUrl.pathname !== "/api/solara/posts") {
        return false;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ surface: "solara" }));
      return true;
    };

    apiRouteRegistry.register(portfolioHandler, PORTFOLIO_CAPABILITY_OWNER);
    apiRouteRegistry.register(solaraHandler, SOLARA_CAPABILITY_OWNER);
    try {
      expect(frameworkApiRouteRegistry.hasOwner(PORTFOLIO_CAPABILITY_OWNER)).toBe(true);
      expect(frameworkApiRouteRegistry.hasOwner(SOLARA_CAPABILITY_OWNER)).toBe(true);

      const portfolioBefore = await run("POST", "/api/portfolio/vendables/search");
      expect(portfolioBefore.handled).toBe(true);
      expect(portfolioBefore.state.status).toBe(200);
      expect(JSON.parse(portfolioBefore.state.body)).toEqual({ surface: "portfolio" });

      const solaraBefore = await run("POST", "/api/solara/posts");
      expect(solaraBefore.handled).toBe(true);
      expect(JSON.parse(solaraBefore.state.body)).toEqual({ surface: "solara" });

      // Retrait sélectif via la façade (délègue au registre framework).
      // Compteur >= 1 : l'owner portfolio porte aussi la closure média
      // tagguée du dispatcher lui-même (enregistrée à l'import du module)
      // en plus de la surface capability factice ci-dessus — le retrait
      // par owner métier les retire toutes, aucune autre.
      expect(apiRouteRegistry.removeByOwner(PORTFOLIO_CAPABILITY_OWNER)).toBeGreaterThanOrEqual(1);
      expect(frameworkApiRouteRegistry.hasOwner(PORTFOLIO_CAPABILITY_OWNER)).toBe(false);
      expect(frameworkApiRouteRegistry.hasOwner(SOLARA_CAPABILITY_OWNER)).toBe(true);

      // Portfolio : surface retirée -> fallback 404 problem+json identique.
      const portfolioAfter = await run("POST", "/api/portfolio/vendables/search");
      expect(portfolioAfter.handled).toBe(true);
      expectGate404(portfolioAfter.state, "/api/portfolio/vendables/search");

      // Solara : autre owner, toujours servie par le dispatcher réel.
      const solaraAfter = await run("POST", "/api/solara/posts");
      expect(solaraAfter.handled).toBe(true);
      expect(solaraAfter.state.status).toBe(200);
      expect(JSON.parse(solaraAfter.state.body)).toEqual({ surface: "solara" });
    } finally {
      frameworkApiRouteRegistry.removeByOwner(PORTFOLIO_CAPABILITY_OWNER);
      frameworkApiRouteRegistry.removeByOwner(SOLARA_CAPABILITY_OWNER);
    }
  });
});
