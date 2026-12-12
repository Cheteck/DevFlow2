/**
 * @server/routes — Toggle d'activation BAC (M-006 T1 Lot D).
 *
 * Handler réel exercé via le dispatcher complet (`dispatchApiRequest`,
 * registre système = avant le gate du lot B) : toggle on->off->on relus
 * depuis le service, GET liste, refus 401/403/400/404/500/503 en
 * problem+json sans détail interne, normalisation d'id préfixé, toggle
 * joignable sur un BAC désactivé (et gate effectif ensuite sur ses routes
 * métier), audit structuré des succès/refus. Un cas handler-direct prouve
 * la séparabilité du mécanisme grants (`loadGrants` injecté).
 */
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "@mosaix/http";
import type { CapabilityGrant } from "@mosaix/server";
import {
  dispatchApiRequest,
  type ApiDispatcherContext,
} from "../api-dispatcher.js";
import {
  BacActivationError,
  type BacActivationActor,
  type BacActivationService,
} from "../bac-activation.js";
import type { UserProfile } from "../../shell/profiles.js";
import {
  BAC_ADMIN_PERMISSION,
  handleBacToggleRoutes,
  matchBacToggleRoute,
  type BacToggleRouteDeps,
} from "./bac-toggle-routes.js";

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

function makeUser(
  role: string,
  permissions: string[] = [],
  id = "admin-1",
): UserProfile {
  return {
    id,
    name: id,
    handle: `@${id}`,
    role: role as UserProfile["role"],
    roleLabel: role,
    badgeClass: "",
    avatar: "",
    allowedBacs: [],
    permissions,
  } as UserProfile;
}

const ADMIN_WITH_PERMISSION = () =>
  makeUser("admin", [BAC_ADMIN_PERMISSION], "admin-1");

/** Fake fidèle au contrat du service (mêmes codes d'erreur que l'impl réelle). */
function makeFakeActivation(
  initial: Record<string, boolean>,
  opts: { failPersistence?: boolean } = {},
) {
  const state: Record<string, boolean> = { ...initial };
  let lastActor: BacActivationActor | undefined;
  const clean = (id: string) =>
    id.trim().replace(/^@(?:apps|ijideals)\//u, "").trim();
  const service: BacActivationService = {
    isEnabled: (bacId: string) => state[clean(bacId)] === true,
    getState: () => ({ ...state }),
    setEnabled: async (bacId, enabled, actor) => {
      lastActor = actor;
      if (!actor || actor.userId.trim() === "") {
        throw new BacActivationError("UNAUTHORIZED", "acteur manquant");
      }
      const id = clean(bacId);
      if (!Object.prototype.hasOwnProperty.call(state, id)) {
        throw new BacActivationError("UNKNOWN_BAC", `inconnu "${bacId}"`);
      }
      if (opts.failPersistence) {
        throw new BacActivationError(
          "PERSISTENCE_FAILED",
          "db-boom-secret-detail",
        );
      }
      state[id] = enabled === true;
    },
  };
  return { service, state, lastActor: () => lastActor };
}

function makeCtx(
  overrides: Record<string, unknown> = {},
): ApiDispatcherContext {
  return {
    activeMode: "dark",
    currentUser: ADMIN_WITH_PERMISSION(),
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

let warnSpy: ReturnType<typeof vi.spyOn>;
let logSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  // ConsoleLogger route info+warn via console.log (record JSON) — voir observability.ts.
  logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

function parsedLogRecords(level: string, marker: string): unknown[][] {
  const out: unknown[][] = [];
  for (const call of logSpy.mock.calls) {
    if (typeof call[0] !== "string") continue;
    try {
      const record = JSON.parse(call[0] as string) as {
        level?: string;
        message?: string;
        fields?: Record<string, unknown>;
      };
      if (record.level === level && record.message?.includes(marker)) {
        out.push([record.message, record.fields]);
      }
    } catch {
      // Ligne non-JSON ignorée.
    }
  }
  return out;
}

/** Appels d'audit du toggle réussi uniquement (normalisés [message, fields]). */
function toggleAuditCalls(): unknown[][] {
  return parsedLogRecords("info", "Toggle BAC appliqué");
}

/** Appels de refus d'autorisation uniquement. */
function refusalWarnCalls(): unknown[][] {
  const legacy = warnSpy.mock.calls.filter(
    (call) =>
      typeof call[0] === "string" &&
      (call[0] as string).includes("Refus toggle BAC"),
  );
  return [...legacy, ...parsedLogRecords("warn", "Refus toggle BAC")];
}

describe("routing (matchBacToggleRoute, segments exacts)", () => {
  it("matche la liste et le toggle à un segment", () => {
    expect(matchBacToggleRoute("/api/admin/bacs")).toBe(true);
    expect(matchBacToggleRoute("/api/admin/bacs/solara/toggle")).toBe(true);
    expect(matchBacToggleRoute("/api/admin/bacs/@ijideals/solara/toggle")).toBe(true);
  });

  it("ne matche ni segment en trop, ni slash final, ni autre préfixe", () => {
    expect(matchBacToggleRoute("/api/admin/bacs/")).toBe(false);
    expect(matchBacToggleRoute("/api/admin/bacs/solara/extra/toggle")).toBe(false);
    expect(matchBacToggleRoute("/api/admin/bacs/solara/togglez")).toBe(false);
    expect(matchBacToggleRoute("/api/admin/bacs/solara/toggle/")).toBe(false);
    expect(matchBacToggleRoute("/api/imperia/bacs/solara/toggle")).toBe(false);
    expect(matchBacToggleRoute("/api/admin/users")).toBe(false);
  });
});

describe("dispatch système : toggle on->off->on et GET liste", () => {
  it("bascule l'état, GET reflète, isEnabled suit, acteur transmis au service", async () => {
    const fake = makeFakeActivation({ solara: true, beam: true });

    const off = await runDispatch(
      "POST",
      "/api/admin/bacs/solara/toggle",
      { bacActivation: fake.service },
      JSON.stringify({ enabled: false }),
    );
    expect(off.handled).toBe(true);
    expect(off.state.status).toBe(200);
    expect(JSON.parse(off.state.body)).toEqual({ id: "solara", enabled: false });
    expect(fake.service.isEnabled("solara")).toBe(false);
    expect(fake.lastActor()).toEqual({ userId: "admin-1", roles: ["admin"] });

    const listOff = await runDispatch("GET", "/api/admin/bacs", {
      bacActivation: fake.service,
    });
    expect(listOff.state.status).toBe(200);
    expect(JSON.parse(listOff.state.body)).toEqual({
      bacs: { solara: false, beam: true },
    });

    const on = await runDispatch(
      "POST",
      "/api/admin/bacs/solara/toggle",
      { bacActivation: fake.service },
      JSON.stringify({ enabled: true }),
    );
    expect(on.state.status).toBe(200);
    expect(JSON.parse(on.state.body)).toEqual({ id: "solara", enabled: true });
    expect(fake.service.isEnabled("solara")).toBe(true);

    const listOn = await runDispatch("GET", "/api/admin/bacs", {
      bacActivation: fake.service,
    });
    expect(JSON.parse(listOn.state.body)).toEqual({
      bacs: { solara: true, beam: true },
    });
  });

  it("audit : un log structuré par toggle réussi (actor, bacId, enabled, timestamp ISO)", async () => {
    const fake = makeFakeActivation({ solara: true });
    await runDispatch(
      "POST",
      "/api/admin/bacs/solara/toggle",
      { bacActivation: fake.service },
      JSON.stringify({ enabled: false }),
    );

    const calls = toggleAuditCalls();
    expect(calls).toHaveLength(1);
    const payload = calls[0]![1] as Record<string, unknown>;
    expect(payload["actor"]).toBe("admin-1");
    expect(payload["bacId"]).toBe("solara");
    expect(payload["enabled"]).toBe(false);
    expect(Number.isFinite(Date.parse(String(payload["timestamp"])))).toBe(true);
    // Jamais de secret/signature/payload dans la trace d'audit.
    expect(JSON.stringify(payload)).not.toContain("enabled\":false,\"secret");
    // Clés métier exactes (+ component lié du logger, sans payload).
    expect(Object.keys(payload).sort()).toEqual([
      "actor",
      "bacId",
      "component",
      "enabled",
      "timestamp",
    ]);
  });

  it("toggle joignable quand le BAC cible est désactivé (route système avant le gate), et le gate s'applique ensuite à ses routes métier", async () => {
    const router = new Router();
    router.get("/api/solara/comments", async () => ({
      statusCode: 200,
      body: { comments: [] },
    }));
    const buildSolaraServices = vi.fn(() => ({ router }));
    const fake = makeFakeActivation({ solara: true });
    const ctx = {
      bacActivation: fake.service,
      buildSolaraServices,
    };

    // Off via l'endpoint toggle.
    const off = await runDispatch(
      "POST",
      "/api/admin/bacs/solara/toggle",
      ctx,
      JSON.stringify({ enabled: false }),
    );
    expect(off.state.status).toBe(200);

    // Ses routes métier sont alors gatées (404 gate, factory jamais appelée).
    const gated = await runDispatch("GET", "/api/solara/comments?postId=p1", ctx);
    expectProblem(gated.state, 404);
    expect(
      (JSON.parse(gated.state.body) as Record<string, unknown>)["detail"],
    ).toBe("La ressource d'API /api/solara/comments n'est pas définie.");
    expect(buildSolaraServices).not.toHaveBeenCalled();

    // Le toggle reste joignable alors que solara est désactivé : retour on.
    const on = await runDispatch(
      "POST",
      "/api/admin/bacs/solara/toggle",
      ctx,
      JSON.stringify({ enabled: true }),
    );
    expect(on.state.status).toBe(200);
    expect(JSON.parse(on.state.body)).toEqual({ id: "solara", enabled: true });

    // Et ses routes métier répondent à nouveau.
    const restored = await runDispatch("GET", "/api/solara/comments?postId=p1", ctx);
    expect(restored.state.status).toBe(200);
    expect(buildSolaraServices).toHaveBeenCalledTimes(1);
  });

  it("normalisation d'id : préfixe @ijideals/@apps encodé ou long retiré", async () => {
    const fake = makeFakeActivation({ solara: true, beam: true });

    const encoded = await runDispatch(
      "POST",
      "/api/admin/bacs/%40ijideals%2Fsolara/toggle",
      { bacActivation: fake.service },
      JSON.stringify({ enabled: false }),
    );
    expect(encoded.state.status).toBe(200);
    expect(JSON.parse(encoded.state.body)).toEqual({ id: "solara", enabled: false });

    const longForm = await runDispatch(
      "POST",
      "/api/admin/bacs/@apps/beam/toggle",
      { bacActivation: fake.service },
      JSON.stringify({ enabled: false }),
    );
    expect(longForm.state.status).toBe(200);
    expect(JSON.parse(longForm.state.body)).toEqual({ id: "beam", enabled: false });
    expect(fake.service.getState()).toEqual({ solara: false, beam: false });
  });
});

describe("dispatch système : refus fail-closed (problem+json)", () => {
  const toggleBody = JSON.stringify({ enabled: false });

  it("anonyme -> 401 (POST toggle et GET liste), état inchangé, warn sans payload", async () => {
    const fake = makeFakeActivation({ solara: true });

    const post = await runDispatch("POST", "/api/admin/bacs/solara/toggle", {
      bacActivation: fake.service,
      isAuthenticated: false,
    }, toggleBody);
    expectProblem(post.state, 401);

    const get = await runDispatch("GET", "/api/admin/bacs", {
      bacActivation: fake.service,
      isAuthenticated: false,
    });
    expectProblem(get.state, 401);

    expect(fake.service.isEnabled("solara")).toBe(true);
    expect(toggleAuditCalls()).toHaveLength(0);
    const warns = refusalWarnCalls();
    expect(warns.length).toBeGreaterThanOrEqual(2);
    // Actor connu (profil présent) mais aucun payload du corps.
    expect(JSON.stringify(warns)).not.toContain("enabled");
  });

  it("authentifié non-admin -> 403, même avec la permission dans le profil", async () => {
    const fake = makeFakeActivation({ solara: true });
    const member = makeUser("member", [BAC_ADMIN_PERMISSION], "user-9");

    const post = await runDispatch("POST", "/api/admin/bacs/solara/toggle", {
      bacActivation: fake.service,
      currentUser: member,
    }, toggleBody);
    expectProblem(post.state, 403);

    const get = await runDispatch("GET", "/api/admin/bacs", {
      bacActivation: fake.service,
      currentUser: member,
    });
    expectProblem(get.state, 403);
    expect(fake.service.isEnabled("solara")).toBe(true);
  });

  it("admin sans la permission -> 403 (POST et GET), état inchangé", async () => {
    const fake = makeFakeActivation({ solara: true });
    const adminNoPerm = makeUser("admin", [], "admin-2");

    const post = await runDispatch("POST", "/api/admin/bacs/solara/toggle", {
      bacActivation: fake.service,
      currentUser: adminNoPerm,
    }, toggleBody);
    expectProblem(post.state, 403);

    const get = await runDispatch("GET", "/api/admin/bacs", {
      bacActivation: fake.service,
      currentUser: adminNoPerm,
    });
    expectProblem(get.state, 403);
    expect(fake.service.isEnabled("solara")).toBe(true);
    expect(toggleAuditCalls()).toHaveLength(0);
  });

  it("body invalide -> 400 (enabled non-booléen, JSON illégal, tableau, champ absent)", async () => {
    const fake = makeFakeActivation({ solara: true });
    const invalidBodies = [
      JSON.stringify({ enabled: "false" }),
      JSON.stringify({ enabled: 0 }),
      JSON.stringify({}),
      JSON.stringify([]),
      "{pas-du-json",
      "",
    ];
    for (const body of invalidBodies) {
      const res = await runDispatch("POST", "/api/admin/bacs/solara/toggle", {
        bacActivation: fake.service,
      }, body);
      expectProblem(res.state, 400);
      expect(fake.service.isEnabled("solara")).toBe(true);
    }
    expect(toggleAuditCalls()).toHaveLength(0);
  });

  it("id inconnu -> 404 problem+json", async () => {
    const fake = makeFakeActivation({ solara: true });
    const res = await runDispatch("POST", "/api/admin/bacs/inconnu/toggle", {
      bacActivation: fake.service,
    }, toggleBody);
    expectProblem(res.state, 404);
    expect(fake.service.getState()).toEqual({ solara: true });
  });

  it("service absent du contexte -> 503 (POST et GET, jamais de toggle en aveugle)", async () => {
    const post = await runDispatch("POST", "/api/admin/bacs/solara/toggle", {
      bacActivation: undefined,
    }, toggleBody);
    expectProblem(post.state, 503);

    const get = await runDispatch("GET", "/api/admin/bacs", {
      bacActivation: undefined,
    });
    expectProblem(get.state, 503);
  });

  it("PERSISTENCE_FAILED -> 500 problem+json sans détail interne, état inchangé", async () => {
    const fake = makeFakeActivation(
      { solara: true },
      { failPersistence: true },
    );
    const res = await runDispatch("POST", "/api/admin/bacs/solara/toggle", {
      bacActivation: fake.service,
    }, toggleBody);
    expectProblem(res.state, 500);
    expect(res.state.body).not.toContain("db-boom-secret-detail");
    expect(fake.service.isEnabled("solara")).toBe(true);
    expect(toggleAuditCalls()).toHaveLength(0);
  });

  it("méthode non supportée -> 405", async () => {
    const fake = makeFakeActivation({ solara: true });
    const getToggle = await runDispatch("GET", "/api/admin/bacs/solara/toggle", {
      bacActivation: fake.service,
    });
    expectProblem(getToggle.state, 405);

    const postList = await runDispatch("POST", "/api/admin/bacs", {
      bacActivation: fake.service,
    }, toggleBody);
    expectProblem(postList.state, 405);
    expect(fake.service.isEnabled("solara")).toBe(true);
  });
});

describe("handler direct : mécanisme grants séparable (loadGrants injecté)", () => {
  async function runHandler(
    deps: BacToggleRouteDeps,
    body = JSON.stringify({ enabled: false }),
  ) {
    const { res, state } = makeResponse();
    const handled = await handleBacToggleRoutes(
      makeRequest("POST", "/api/admin/bacs/solara/toggle", body) as never,
      res as never,
      new URL("http://localhost/api/admin/bacs/solara/toggle"),
      deps,
    );
    return { handled, state };
  }

  it("admin sans permission de profil mais grant gouverné role:admin -> 200", async () => {
    const fake = makeFakeActivation({ solara: true });
    const loadGrants = async (): Promise<readonly CapabilityGrant[]> => [
      {
        permission: BAC_ADMIN_PERMISSION,
        tenantId: "tenant-1",
        subject: "role:admin",
      },
    ];
    const { handled, state } = await runHandler({
      currentUser: makeUser("admin", [], "admin-3"),
      tenantId: "tenant-1",
      isAuthenticated: true,
      bacActivation: fake.service,
      loadGrants,
    });
    expect(handled).toBe(true);
    expect(state.status).toBe(200);
    expect(fake.service.isEnabled("solara")).toBe(false);
  });

  it("admin sans permission de profil et sans grant -> 403", async () => {
    const fake = makeFakeActivation({ solara: true });
    const { state } = await runHandler({
      currentUser: makeUser("admin", [], "admin-3"),
      tenantId: "tenant-1",
      isAuthenticated: true,
      bacActivation: fake.service,
      loadGrants: async () => [],
    });
    expectProblem(state, 403);
    expect(fake.service.isEnabled("solara")).toBe(true);
  });

  it("chemin hors endpoint -> false (fall-through de l'appelant direct)", async () => {
    const fake = makeFakeActivation({ solara: true });
    const { res } = makeResponse();
    const handled = await handleBacToggleRoutes(
      makeRequest("GET", "/api/solara/comments") as never,
      res as never,
      new URL("http://localhost/api/solara/comments"),
      {
        currentUser: ADMIN_WITH_PERMISSION(),
        tenantId: "tenant-1",
        isAuthenticated: true,
        bacActivation: fake.service,
      },
    );
    expect(handled).toBe(false);
  });
});
