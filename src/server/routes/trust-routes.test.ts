/**
 * @server/routes — Trust API surface (ADR-0053, lot 4a).
 *
 * Garde par permission effective (grants gouvernés réels du dépôt,
 * tenant `default`), identité/tenant imposés par le serveur, règle de
 * vérification des preuves (conservée+`verifiedBy` écrasé si
 * `trust:evidence:verify:tenant`, sinon retirée de toutes les preuves),
 * mapping d'erreurs du service. Service réel sur store mémoire explicite.
 */
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { hasVerifiedEvidence } from "@mosaix/contracts";
import {
  createTrustService,
  createTrustStore,
} from "../../../packages/trust/src/index.js";
import type {
  NewTrustStatement,
  TrustService,
  TrustStore,
} from "../../../packages/trust/src/index.js";
import type { UserProfile } from "../../shell/profiles.js";
import { handleTrustRoutes, type TrustRouteDeps } from "./trust-routes.js";

type Role = "member" | "moderator" | "admin" | "superadmin";

function makeUser(role: Role, id: string, permissions: string[] = []): UserProfile {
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
  };
}

function makeRequest(
  method: string,
  url: string,
  body = "",
  headers: Record<string, string> = {},
) {
  const req = Readable.from([Buffer.from(body)]) as unknown as {
    method: string;
    url: string;
    headers: Record<string, string>;
  };
  req.method = method;
  req.url = url;
  req.headers = { "content-type": "application/json", ...headers };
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

const SUBJECT = { namespace: "solara", type: "card", id: "card-1" };

function verifiedEvidence() {
  return {
    kind: "attestation",
    ref: "evidence://attestation-1",
    verification: {
      verifiedBy: "forged-verifier",
      method: "registry-lookup",
      verifiedAt: "2026-12-02T00:00:00.000Z",
      result: "verified",
    },
  };
}

function statementBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    subject: SUBJECT,
    kind: "author-verified",
    claimedBy: "forged-claimant",
    evidence: [verifiedEvidence()],
    observedAt: "2026-12-01T00:00:00.000Z",
    provenance: {
      source: "solara",
      contextRef: "card/card-1",
      tenantId: "evil-tenant",
    },
    ...overrides,
  });
}

function seedInput(overrides: Partial<NewTrustStatement> = {}): NewTrustStatement {
  return {
    subject: SUBJECT,
    kind: "author-verified",
    claimedBy: "seed-actor",
    evidence: [{ kind: "attestation", ref: "evidence://attestation-1" }],
    observedAt: "2026-12-01T00:00:00.000Z",
    provenance: { source: "solara", contextRef: "card/card-1", tenantId: "default" },
    ...overrides,
  };
}

interface Harness {
  store: TrustStore;
  service: TrustService;
  depsFor: (opts: {
    role: Role;
    id: string;
    permissions?: string[];
    tenantId?: string;
    isAuthenticated?: boolean;
  }) => TrustRouteDeps;
  seedStatement: (overrides?: Partial<NewTrustStatement>) => Promise<string>;
}

function makeHarness(): Harness {
  const store = createTrustStore();
  const service = createTrustService(store);
  return {
    store,
    service,
    depsFor: ({ role, id, permissions = [], tenantId = "default", isAuthenticated = true }) => ({
      currentUser: makeUser(role, id, permissions),
      tenantId,
      isAuthenticated,
      service,
    }),
    seedStatement: async (overrides = {}) => {
      const statement = await service.recordStatement(seedInput(overrides), {
        actorId: "seed-actor",
        now: new Date("2026-12-10T12:00:00.000Z"),
        correlationId: "seed-corr",
      });
      return statement.id;
    },
  };
}

describe("POST /api/trust/statements", () => {
  it("admin (grants réels) → 201, claimedBy/tenant imposés par le serveur, vérification estampillée serveur", async () => {
    const { store, depsFor } = makeHarness();
    const { res, state } = makeResponse();
    const before = Date.now();
    const handled = await handleTrustRoutes(
      makeRequest("POST", "/api/trust/statements", statementBody()) as never,
      res as never,
      new URL("http://localhost/api/trust/statements"),
      depsFor({ role: "admin", id: "admin-1" }),
    );
    const after = Date.now();

    expect(handled).toBe(true);
    expect(state.status).toBe(201);
    const { statement } = JSON.parse(state.body) as {
      statement: {
        id: string;
        claimedBy: string;
        provenance: { tenantId: string };
        evidence: Array<{
          verification?: { verifiedBy: string; method: string; verifiedAt: string; result: string };
        }>;
      };
    };
    expect(statement.claimedBy).toBe("admin-1");
    expect(statement.provenance.tenantId).toBe("default");
    // verifiedBy/method/verifiedAt du payload ("forged-verifier",
    // "registry-lookup", 2026-12-02) sont intégralement remplacés côté serveur.
    expect(statement.evidence[0]?.verification?.verifiedBy).toBe("admin-1");
    expect(statement.evidence[0]?.verification?.method).toBe("manual-attestation");
    expect(statement.evidence[0]?.verification?.result).toBe("verified");
    const verifiedAtMs = Date.parse(statement.evidence[0]?.verification?.verifiedAt ?? "");
    expect(verifiedAtMs).toBeGreaterThanOrEqual(before);
    expect(verifiedAtMs).toBeLessThanOrEqual(after);

    const stored = await store.getStatement(statement.id);
    expect(stored?.evidence[0]?.verification?.verifiedBy).toBe("admin-1");
    expect(hasVerifiedEvidence(stored!)).toBe(true);
  });

  it("membre (raise seul via grants) → 403, rien n'est enregistré", async () => {
    const { store, depsFor } = makeHarness();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest("POST", "/api/trust/statements", statementBody()) as never,
      res as never,
      new URL("http://localhost/api/trust/statements"),
      depsFor({ role: "member", id: "member-1" }),
    );

    expect(state.status).toBe(403);
    expect(await store.listStatementsBySubject(SUBJECT)).toHaveLength(0);
    expect(await store.journal()).toHaveLength(0);
  });

  it("détenteur de record sans verify → verification retirée de TOUTES les preuves (multi-evidence)", async () => {
    const { store, depsFor } = makeHarness();
    const { res, state } = makeResponse();
    const body = statementBody({
      evidence: [
        verifiedEvidence(),
        {
          kind: "observation",
          ref: "evidence://observation-1",
          verification: {
            verifiedBy: "forged-verifier",
            method: "manual-check",
            verifiedAt: "2026-12-02T00:00:00.000Z",
            result: "pending",
          },
        },
        { kind: "external-proof", ref: "evidence://proof-1", hash: "sha256:abc" },
      ],
    });
    await handleTrustRoutes(
      makeRequest("POST", "/api/trust/statements", body) as never,
      res as never,
      new URL("http://localhost/api/trust/statements"),
      // Record vient du profil de session (base), verify est absente :
      // le membre ne peut pas s'auto-délivrer une preuve vérifiée.
      depsFor({
        role: "member",
        id: "member-1",
        permissions: ["trust:statement:record:tenant"],
      }),
    );

    expect(state.status).toBe(201);
    const { statement } = JSON.parse(state.body) as {
      statement: { id: string; evidence: Array<Record<string, unknown>> };
    };
    expect(statement.evidence).toHaveLength(3);
    for (const evidence of statement.evidence) {
      expect(evidence["verification"]).toBeUndefined();
    }
    expect(statement.evidence[2]?.["hash"]).toBe("sha256:abc");

    // Assertion via lecture du store (pas seulement la réponse HTTP).
    const stored = await store.getStatement(statement.id);
    expect(stored).not.toBeNull();
    expect(stored!.evidence.every((e) => e.verification === undefined)).toBe(true);
    expect(hasVerifiedEvidence(stored!)).toBe(false);
  });

  it("tenant différent de default → grants non appliqués → 403", async () => {
    const { store, depsFor } = makeHarness();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest("POST", "/api/trust/statements", statementBody()) as never,
      res as never,
      new URL("http://localhost/api/trust/statements"),
      depsFor({ role: "admin", id: "admin-1", tenantId: "tenant-2" }),
    );

    expect(state.status).toBe(403);
    expect(await store.journal()).toHaveLength(0);
  });

  it("invité → principal absent → 401 (statut réel de ce lot), même avec permissions de profil", async () => {
    const { store, depsFor } = makeHarness();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest("POST", "/api/trust/statements", statementBody()) as never,
      res as never,
      new URL("http://localhost/api/trust/statements"),
      depsFor({
        role: "admin",
        id: "admin-1",
        permissions: ["trust:statement:record:tenant"],
        isAuthenticated: false,
      }),
    );

    expect(state.status).toBe(401);
    expect(await store.journal()).toHaveLength(0);
  });

  it("validation du body → 400 (sujet, kind de preuve, provenance, dates, JSON illisible)", async () => {
    const { store, depsFor } = makeHarness();
    const deps = depsFor({ role: "admin", id: "admin-1" });
    const cases = [
      statementBody({ subject: { namespace: "solara", type: "card" } }),
      statementBody({ kind: "" }),
      statementBody({
        evidence: [{ kind: "screenshot", ref: "evidence://x" }],
      }),
      statementBody({ provenance: { source: "solara" } }),
      statementBody({ observedAt: "not-a-date" }),
      "{ not json",
    ];
    for (const body of cases) {
      const { res, state } = makeResponse();
      await handleTrustRoutes(
        makeRequest("POST", "/api/trust/statements", body) as never,
        res as never,
        new URL("http://localhost/api/trust/statements"),
        deps,
      );
      expect(state.status).toBe(400);
    }
    expect(await store.journal()).toHaveLength(0);
  });

  it("correlationId : en-tête entrant conservé, sinon UUID généré serveur", async () => {
    const { store, depsFor } = makeHarness();
    const deps = depsFor({ role: "admin", id: "admin-1" });

    const first = makeResponse();
    await handleTrustRoutes(
      makeRequest("POST", "/api/trust/statements", statementBody(), {
        "x-correlation-id": "corr-route-1",
      }) as never,
      first.res as never,
      new URL("http://localhost/api/trust/statements"),
      deps,
    );
    expect(first.state.status).toBe(201);

    const second = makeResponse();
    await handleTrustRoutes(
      makeRequest("POST", "/api/trust/statements", statementBody()) as never,
      second.res as never,
      new URL("http://localhost/api/trust/statements"),
      deps,
    );
    expect(second.state.status).toBe(201);

    const journal = await store.journal();
    expect(journal).toHaveLength(2);
    expect(journal[0]?.correlationId).toBe("corr-route-1");
    expect(journal[1]?.correlationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it("supersedesId inconnu → 404 du service", async () => {
    const { depsFor } = makeHarness();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        "/api/trust/statements",
        statementBody({ supersedesId: "missing-statement" }),
      ) as never,
      res as never,
      new URL("http://localhost/api/trust/statements"),
      depsFor({ role: "admin", id: "admin-1" }),
    );
    expect(state.status).toBe(404);
  });

  it("supersedesId d'un autre tenant → 404 (tenant mismatch du service, aucune fuite)", async () => {
    const { store, depsFor, seedStatement } = makeHarness();
    const otherTenantId = await seedStatement({
      provenance: { source: "solara", contextRef: "card/card-1", tenantId: "other-tenant" },
    });
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        "/api/trust/statements",
        statementBody({ supersedesId: otherTenantId }),
      ) as never,
      res as never,
      new URL("http://localhost/api/trust/statements"),
      depsFor({ role: "admin", id: "admin-1" }),
    );

    expect(state.status).toBe(404);
    // Aucun statement route n'a été ajouté côté tenant default.
    expect(await store.listStatementsBySubject(SUBJECT)).toHaveLength(1);
  });

  it("supersedesId de sujet différent → 400 (subject mismatch du service)", async () => {
    const { depsFor, seedStatement } = makeHarness();
    const otherSubject = await seedStatement({
      subject: { namespace: "solara", type: "card", id: "card-2" },
    });
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        "/api/trust/statements",
        statementBody({ supersedesId: otherSubject }),
      ) as never,
      res as never,
      new URL("http://localhost/api/trust/statements"),
      depsFor({ role: "admin", id: "admin-1" }),
    );
    expect(state.status).toBe(400);
  });
});

describe("POST /api/trust/challenges", () => {
  it("membre (raise via grants) → 201, raisedBy = principal serveur", async () => {
    const { depsFor, seedStatement } = makeHarness();
    const statementId = await seedStatement();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        "/api/trust/challenges",
        JSON.stringify({
          statementId,
          reason: "Attestation does not match the card author",
          raisedBy: "forged-raiser",
        }),
      ) as never,
      res as never,
      new URL("http://localhost/api/trust/challenges"),
      depsFor({ role: "member", id: "member-1" }),
    );

    expect(state.status).toBe(201);
    const { challenge } = JSON.parse(state.body) as {
      challenge: { raisedBy: string; statementId: string; resolution?: unknown };
    };
    expect(challenge.raisedBy).toBe("member-1");
    expect(challenge.statementId).toBe(statementId);
    expect(challenge.resolution).toBeUndefined();
  });

  it("statement inconnu → 404 du service", async () => {
    const { depsFor } = makeHarness();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        "/api/trust/challenges",
        JSON.stringify({ statementId: "missing-statement", reason: "Contesté" }),
      ) as never,
      res as never,
      new URL("http://localhost/api/trust/challenges"),
      depsFor({ role: "member", id: "member-1" }),
    );
    expect(state.status).toBe(404);
  });

  it("validation : reason vide ou statementId absent → 400", async () => {
    const { depsFor, seedStatement } = makeHarness();
    const statementId = await seedStatement();
    const deps = depsFor({ role: "member", id: "member-1" });
    for (const body of [
      JSON.stringify({ statementId, reason: "  " }),
      JSON.stringify({ reason: "Contesté" }),
    ]) {
      const { res, state } = makeResponse();
      await handleTrustRoutes(
        makeRequest("POST", "/api/trust/challenges", body) as never,
        res as never,
        new URL("http://localhost/api/trust/challenges"),
        deps,
      );
      expect(state.status).toBe(400);
    }
  });
});

describe("POST /api/trust/challenges/{id}/resolve", () => {
  async function setupChallenge() {
    const harness = makeHarness();
    const statementId = await harness.seedStatement();
    const challenge = await harness.service.raiseChallenge(
      { statementId, reason: "Contesté côté route" },
      {
        actorId: "member-1",
        now: new Date("2026-12-10T12:00:00.000Z"),
        correlationId: "seed-corr",
      },
    );
    return { ...harness, statementId, challengeId: challenge.id };
  }

  it("membre (raise seul, sans resolve) → 403 distinct, challenge toujours ouvert", async () => {
    const { store, depsFor, statementId, challengeId } = await setupChallenge();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        `/api/trust/challenges/${challengeId}/resolve`,
        JSON.stringify({ outcome: "rejected" }),
      ) as never,
      res as never,
      new URL(`http://localhost/api/trust/challenges/${challengeId}/resolve`),
      depsFor({ role: "member", id: "member-1" }),
    );

    expect(state.status).toBe(403);
    const challenges = await store.listChallengesForStatement(statementId);
    expect(challenges[0]?.resolution).toBeUndefined();
  });

  it("admin → 200 rejected, resolvedBy = principal serveur", async () => {
    const { depsFor, challengeId } = await setupChallenge();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        `/api/trust/challenges/${challengeId}/resolve`,
        JSON.stringify({ outcome: "rejected" }),
      ) as never,
      res as never,
      new URL(`http://localhost/api/trust/challenges/${challengeId}/resolve`),
      depsFor({ role: "admin", id: "admin-1" }),
    );

    expect(state.status).toBe(200);
    const { challenge } = JSON.parse(state.body) as {
      challenge: { resolution?: { outcome: string; resolvedBy: string } };
    };
    expect(challenge.resolution).toMatchObject({
      outcome: "rejected",
      resolvedBy: "admin-1",
    });
  });

  it("challenge déjà résolu → 409 (conflit d'état du service)", async () => {
    const { depsFor, challengeId } = await setupChallenge();
    const deps = depsFor({ role: "admin", id: "admin-1" });
    const url = `/api/trust/challenges/${challengeId}/resolve`;

    const first = makeResponse();
    await handleTrustRoutes(
      makeRequest("POST", url, JSON.stringify({ outcome: "rejected" })) as never,
      first.res as never,
      new URL(`http://localhost${url}`),
      deps,
    );
    expect(first.state.status).toBe(200);

    const second = makeResponse();
    await handleTrustRoutes(
      makeRequest("POST", url, JSON.stringify({ outcome: "upheld" })) as never,
      second.res as never,
      new URL(`http://localhost${url}`),
      deps,
    );
    expect(second.state.status).toBe(409);
  });

  it("challenge inconnu → 404 du service", async () => {
    const { depsFor } = makeHarness();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        "/api/trust/challenges/missing-challenge/resolve",
        JSON.stringify({ outcome: "rejected" }),
      ) as never,
      res as never,
      new URL("http://localhost/api/trust/challenges/missing-challenge/resolve"),
      depsFor({ role: "admin", id: "admin-1" }),
    );
    expect(state.status).toBe(404);
  });

  it("outcome invalide → 400", async () => {
    const { depsFor, challengeId } = await setupChallenge();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        `/api/trust/challenges/${challengeId}/resolve`,
        JSON.stringify({ outcome: "maybe" }),
      ) as never,
      res as never,
      new URL(`http://localhost/api/trust/challenges/${challengeId}/resolve`),
      depsFor({ role: "admin", id: "admin-1" }),
    );
    expect(state.status).toBe(400);
  });

  it('outcome "corrected" sans correctedToId → 400 (garde du service)', async () => {
    const { depsFor, challengeId } = await setupChallenge();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        `/api/trust/challenges/${challengeId}/resolve`,
        JSON.stringify({ outcome: "corrected" }),
      ) as never,
      res as never,
      new URL(`http://localhost/api/trust/challenges/${challengeId}/resolve`),
      depsFor({ role: "admin", id: "admin-1" }),
    );
    expect(state.status).toBe(400);
  });

  it("correction incohérente (correctedToId ne supersède pas le statement contesté) → 400", async () => {
    const { depsFor, seedStatement, challengeId } = await setupChallenge();
    const unrelatedId = await seedStatement();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        `/api/trust/challenges/${challengeId}/resolve`,
        JSON.stringify({ outcome: "corrected", correctedToId: unrelatedId }),
      ) as never,
      res as never,
      new URL(`http://localhost/api/trust/challenges/${challengeId}/resolve`),
      depsFor({ role: "admin", id: "admin-1" }),
    );
    expect(state.status).toBe(400);
  });

  it("correctedToId inconnu → 404 du service", async () => {
    const { depsFor, challengeId } = await setupChallenge();
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        `/api/trust/challenges/${challengeId}/resolve`,
        JSON.stringify({ outcome: "corrected", correctedToId: "missing-statement" }),
      ) as never,
      res as never,
      new URL(`http://localhost/api/trust/challenges/${challengeId}/resolve`),
      depsFor({ role: "admin", id: "admin-1" }),
    );
    expect(state.status).toBe(404);
  });

  it("correction valide (statement supersédant) → 200 corrected", async () => {
    const { depsFor, seedStatement, statementId, challengeId } = await setupChallenge();
    const correctedId = await seedStatement({ supersedesId: statementId });
    const { res, state } = makeResponse();
    await handleTrustRoutes(
      makeRequest(
        "POST",
        `/api/trust/challenges/${challengeId}/resolve`,
        JSON.stringify({ outcome: "corrected", correctedToId: correctedId }),
      ) as never,
      res as never,
      new URL(`http://localhost/api/trust/challenges/${challengeId}/resolve`),
      depsFor({ role: "admin", id: "admin-1" }),
    );

    expect(state.status).toBe(200);
    const { challenge } = JSON.parse(state.body) as {
      challenge: { resolution?: { outcome: string; correctedToId?: string } };
    };
    expect(challenge.resolution).toMatchObject({
      outcome: "corrected",
      correctedToId: correctedId,
    });
  });
});

describe("routage", () => {
  it("hors préfixe /api/trust/ → false, réponse intacte", async () => {
    const { depsFor } = makeHarness();
    const { res, state } = makeResponse();
    const handled = await handleTrustRoutes(
      makeRequest("POST", "/api/solara/comments", "{}") as never,
      res as never,
      new URL("http://localhost/api/solara/comments"),
      depsFor({ role: "admin", id: "admin-1" }),
    );
    expect(handled).toBe(false);
    expect(state.status).toBe(0);
  });

  it("méthode/path non supportés sous /api/trust/ → false (evaluate sans endpoint)", async () => {
    const { depsFor } = makeHarness();
    const deps = depsFor({ role: "admin", id: "admin-1" });
    for (const [method, path] of [
      ["GET", "/api/trust/statements"],
      ["POST", "/api/trust/evaluate"],
      ["POST", "/api/trust/statements/extra"],
      ["DELETE", "/api/trust/challenges/some-id/resolve"],
    ] as const) {
      const { res, state } = makeResponse();
      const handled = await handleTrustRoutes(
        makeRequest(method, path, "{}") as never,
        res as never,
        new URL(`http://localhost${path}`),
        deps,
      );
      expect(handled).toBe(false);
      expect(state.status).toBe(0);
    }
  });
});
