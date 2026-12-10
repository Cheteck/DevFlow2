import { describe, expect, it, vi } from "vitest";

import type {
  ActorReference,
  TrustContext,
  TrustEvidence,
  TrustPolicy,
  TrustRule,
  TrustStatement,
} from "@mosaix/contracts";

import {
  TrustServiceError,
  canonicalStringify,
  createInMemoryTrustStore,
  createTrustService,
  hashJournalEntry,
} from "./index.js";
import type {
  NewTrustStatement,
  OperationContext,
  TrustJournalEntry,
  TrustJournalIntent,
  TrustStore,
} from "./index.js";

const SUBJECT: ActorReference = { namespace: "solara", type: "card", id: "card-1" };
const OTHER_SUBJECT: ActorReference = { namespace: "solara", type: "card", id: "card-2" };
const NOW = new Date("2026-12-10T12:00:00.000Z");
const CONTEXT: TrustContext = { tenantId: "tenant-1", domain: "solara/cards" };

function ctx(overrides: Partial<OperationContext> = {}): OperationContext {
  return { actorId: "actor-1", now: NOW, correlationId: "corr-1", ...overrides };
}

function verifiedEvidence(): TrustEvidence {
  return {
    kind: "attestation",
    ref: "evidence://attestation-1",
    verification: {
      verifiedBy: "verifier-1",
      method: "registry-lookup",
      verifiedAt: "2026-12-02T00:00:00.000Z",
      result: "verified",
    },
  };
}

function makeInput(overrides: Partial<NewTrustStatement> = {}): NewTrustStatement {
  return {
    subject: SUBJECT,
    kind: "author-verified",
    claimedBy: "verifier-1",
    evidence: [verifiedEvidence()],
    observedAt: "2026-12-01T00:00:00.000Z",
    provenance: { source: "solara", contextRef: "card/card-1", tenantId: "tenant-1" },
    ...overrides,
  };
}

function makeRule(overrides: Partial<TrustRule> = {}): TrustRule {
  return {
    id: "rule-author-verified",
    description: "The statement carries a verified attestation",
    indicator: "authorVerified",
    requiresVerifiedEvidence: true,
    ...overrides,
  };
}

function makePolicy(rules: readonly TrustRule[]): TrustPolicy {
  return { id: "author-trust", version: "1.0.0", rules };
}

function setup(deps?: Parameters<typeof createTrustService>[1]) {
  const store = createInMemoryTrustStore();
  const service = createTrustService(store, deps);
  return { store, service };
}

describe("record -> evaluate (cycle complet)", () => {
  it("produces the named indicator with ruleIds and statementIds, no score", () => {
    const { service } = setup();
    const statement = service.recordStatement(makeInput(), ctx());

    expect(statement.id).toBeTruthy();
    expect(statement.provenance.tenantId).toBe("tenant-1");

    const result = service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(result.indicators).toEqual({ authorVerified: true });
    expect(result.ruleIds).toEqual(["rule-author-verified"]);
    expect(result.statementIds).toEqual([statement.id]);
    expect(Object.keys(result)).toEqual(
      expect.arrayContaining(["indicators", "ruleIds", "statementIds"]),
    );
  });

  it("filters by statementKinds: absent counts every kind, present only listed kinds", () => {
    const { service } = setup();
    const author = service.recordStatement(makeInput(), ctx());
    const membership = service.recordStatement(
      makeInput({ kind: "membership", observedAt: "2026-12-02T00:00:00.000Z" }),
      ctx({ correlationId: "corr-2" }),
    );

    const filtered = service.evaluate(
      makePolicy([makeRule({ statementKinds: ["membership"] })]),
      CONTEXT,
      SUBJECT,
      NOW,
    );
    expect(filtered.ruleIds).toEqual(["rule-author-verified"]);
    expect(filtered.statementIds).toEqual([membership.id]);

    const all = service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(all.statementIds).toEqual(expect.arrayContaining([author.id, membership.id]));
    expect(all.statementIds).toHaveLength(2);
  });
});

describe("isolation tenant", () => {
  it("makes statements of another tenant invisible even with matching kind and verified evidence", () => {
    const { service } = setup();
    const foreign = service.recordStatement(
      makeInput({
        provenance: { source: "solara", contextRef: "card/card-1", tenantId: "tenant-2" },
      }),
      ctx(),
    );

    const result = service.evaluate(
      makePolicy([makeRule({ statementKinds: ["author-verified"] })]),
      CONTEXT,
      SUBJECT,
      NOW,
    );
    expect(result.indicators).toEqual({});
    expect(result.ruleIds).toEqual([]);
    expect(result.statementIds).toEqual([]);
    expect(result.statementIds).not.toContain(foreign.id);

    const own = service.recordStatement(makeInput(), ctx({ correlationId: "corr-2" }));
    const mixed = service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(mixed.statementIds).toEqual([own.id]);
  });

  it("refuses to record a statement without provenance.tenantId, without writing", () => {
    const { store, service } = setup();
    const withoutTenant = makeInput({
      provenance: { source: "solara", contextRef: "card/card-1" } as NewTrustStatement["provenance"],
    });

    expect(() => service.recordStatement(withoutTenant, ctx())).toThrow(TrustServiceError);
    expect(() => service.recordStatement(withoutTenant, ctx())).toThrow(/tenantId/);
    expect(store.journal()).toHaveLength(0);
    expect(store.listStatementsBySubject(SUBJECT)).toHaveLength(0);
  });

  it("never considers a stored statement lacking a compatible tenant as eligible", () => {
    const { store, service } = setup();
    const tenantless = {
      ...makeInput(),
      id: "statement-tenantless",
      provenance: { source: "solara", contextRef: "card/card-1" },
    } as unknown as TrustStatement;
    store.appendStatement(tenantless, [
      {
        type: "trust.statement.recorded",
        actorId: "actor-1",
        at: NOW.toISOString(),
        correlationId: "corr-1",
        refs: { statementId: tenantless.id },
      },
    ]);

    const result = service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(result.indicators).toEqual({});
    expect(result.statementIds).toEqual([]);
  });
});

describe("preuve vérifiée requise par règle", () => {
  it("excludes unverified statements only for rules requiring verified evidence", () => {
    const { service } = setup();
    const unverified = service.recordStatement(
      makeInput({ evidence: [{ kind: "declaration", ref: "evidence://declared-1" }] }),
      ctx(),
    );

    const strict = service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(strict.indicators).toEqual({});
    expect(strict.ruleIds).toEqual([]);
    expect(strict.statementIds).toEqual([]);

    const lenient = service.evaluate(
      makePolicy([makeRule({ requiresVerifiedEvidence: false })]),
      CONTEXT,
      SUBJECT,
      NOW,
    );
    expect(lenient.indicators).toEqual({ authorVerified: true });
    expect(lenient.statementIds).toEqual([unverified.id]);
  });
});

describe("contestation", () => {
  it("excludes a contested statement, then reintegrates it when the challenge is rejected", () => {
    const { service } = setup();
    const statement = service.recordStatement(makeInput(), ctx());
    const challenge = service.raiseChallenge(
      { statementId: statement.id, reason: "Attestation does not match the card author" },
      ctx({ correlationId: "corr-2" }),
    );

    const contested = service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(contested.indicators).toEqual({});
    expect(contested.statementIds).toEqual([]);

    const resolved = service.resolveChallenge(
      challenge.id,
      { outcome: "rejected" },
      ctx({ correlationId: "corr-3" }),
    );
    expect(resolved.resolution?.outcome).toBe("rejected");

    const restored = service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(restored.indicators).toEqual({ authorVerified: true });
    expect(restored.statementIds).toEqual([statement.id]);
  });

  it("durably excludes a statement whose challenge was upheld", () => {
    const { service } = setup();
    const statement = service.recordStatement(makeInput(), ctx());
    const challenge = service.raiseChallenge(
      { statementId: statement.id, reason: "Forged attestation" },
      ctx({ correlationId: "corr-2" }),
    );
    service.resolveChallenge(challenge.id, { outcome: "upheld" }, ctx({ correlationId: "corr-3" }));

    const result = service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(result.indicators).toEqual({});
    expect(result.statementIds).toEqual([]);
  });

  it("refuses raising a challenge on an unknown statement, without writing", () => {
    const { store, service } = setup();
    expect(() =>
      service.raiseChallenge({ statementId: "missing", reason: "x" }, ctx()),
    ).toThrow(/statement not found/);
    expect(store.journal()).toHaveLength(0);
  });

  it("refuses resolving an unknown or already resolved challenge", () => {
    const { store, service } = setup();
    const statement = service.recordStatement(makeInput(), ctx());
    const challenge = service.raiseChallenge(
      { statementId: statement.id, reason: "x" },
      ctx({ correlationId: "corr-2" }),
    );

    expect(() =>
      service.resolveChallenge("missing", { outcome: "rejected" }, ctx({ correlationId: "corr-3" })),
    ).toThrow(/challenge not found/);

    service.resolveChallenge(challenge.id, { outcome: "rejected" }, ctx({ correlationId: "corr-3" }));
    const journalLength = store.journal().length;
    expect(() =>
      service.resolveChallenge(challenge.id, { outcome: "upheld" }, ctx({ correlationId: "corr-4" })),
    ).toThrow(/already resolved/);
    expect(store.journal()).toHaveLength(journalLength);
  });
});

describe("correction par supersession", () => {
  it("makes the previous statement ineligible and the correction eligible (independent correction)", () => {
    const { store, service } = setup();
    const previous = service.recordStatement(makeInput(), ctx());
    const correction = service.recordStatement(
      makeInput({ supersedesId: previous.id, observedAt: "2026-12-09T00:00:00.000Z" }),
      ctx({ correlationId: "corr-2" }),
    );

    const result = service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(result.statementIds).toEqual([correction.id]);
    expect(result.indicators).toEqual({ authorVerified: true });
    expect(store.journal().map((entry) => entry.type)).toContain("trust.statement.superseded");
  });

  it("resolves a challenge as corrected towards a superseding statement", () => {
    const { service } = setup();
    const statement = service.recordStatement(makeInput(), ctx());
    const challenge = service.raiseChallenge(
      { statementId: statement.id, reason: "Wrong author" },
      ctx({ correlationId: "corr-2" }),
    );
    const correction = service.recordStatement(
      makeInput({ supersedesId: statement.id, observedAt: "2026-12-09T00:00:00.000Z" }),
      ctx({ correlationId: "corr-3" }),
    );

    const resolved = service.resolveChallenge(
      challenge.id,
      { outcome: "corrected", correctedToId: correction.id },
      ctx({ correlationId: "corr-4" }),
    );
    expect(resolved.resolution?.outcome).toBe("corrected");
    expect(resolved.resolution?.correctedToId).toBe(correction.id);

    const result = service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(result.statementIds).toEqual([correction.id]);
  });

  it("refuses a correction whose correctedToId does not supersede the challenged statement", () => {
    const { store, service } = setup();
    const statement = service.recordStatement(makeInput(), ctx());
    const challenge = service.raiseChallenge(
      { statementId: statement.id, reason: "Wrong author" },
      ctx({ correlationId: "corr-2" }),
    );
    const unrelated = service.recordStatement(
      makeInput({ observedAt: "2026-12-09T00:00:00.000Z" }),
      ctx({ correlationId: "corr-3" }),
    );
    const journalLength = store.journal().length;

    expect(() =>
      service.resolveChallenge(
        challenge.id,
        { outcome: "corrected", correctedToId: unrelated.id },
        ctx({ correlationId: "corr-4" }),
      ),
    ).toThrow(/does not supersede/);
    expect(store.journal()).toHaveLength(journalLength);
  });

  it("refuses a correctedToId with the wrong subject or the wrong tenant", () => {
    const { store, service } = setup();
    const statement = service.recordStatement(makeInput(), ctx());
    const challenge = service.raiseChallenge(
      { statementId: statement.id, reason: "Wrong author" },
      ctx({ correlationId: "corr-2" }),
    );

    const wrongSubject: TrustStatement = {
      ...makeInput({ supersedesId: statement.id, subject: OTHER_SUBJECT }),
      id: "statement-wrong-subject",
    };
    const wrongTenant: TrustStatement = {
      ...makeInput({
        supersedesId: statement.id,
        provenance: { source: "solara", contextRef: "card/card-1", tenantId: "tenant-2" },
      }),
      id: "statement-wrong-tenant",
    };
    store.appendStatement(wrongSubject, []);
    store.appendStatement(wrongTenant, []);
    const journalLength = store.journal().length;

    expect(() =>
      service.resolveChallenge(
        challenge.id,
        { outcome: "corrected", correctedToId: wrongSubject.id },
        ctx({ correlationId: "corr-3" }),
      ),
    ).toThrow(/subject mismatch/);
    expect(() =>
      service.resolveChallenge(
        challenge.id,
        { outcome: "corrected", correctedToId: wrongTenant.id },
        ctx({ correlationId: "corr-3" }),
      ),
    ).toThrow(/tenant mismatch/);
    expect(store.journal()).toHaveLength(journalLength);
  });

  it("refuses correctedToId outside outcome corrected, and outcome corrected without correctedToId", () => {
    const { store, service } = setup();
    const statement = service.recordStatement(makeInput(), ctx());
    const challenge = service.raiseChallenge(
      { statementId: statement.id, reason: "x" },
      ctx({ correlationId: "corr-2" }),
    );

    expect(() =>
      service.resolveChallenge(
        challenge.id,
        { outcome: "rejected", correctedToId: statement.id },
        ctx({ correlationId: "corr-3" }),
      ),
    ).toThrow(/correctedToId is only allowed/);
    expect(() =>
      service.resolveChallenge(
        challenge.id,
        { outcome: "corrected" },
        ctx({ correlationId: "corr-3" }),
      ),
    ).toThrow(/requires a non-empty correctedToId/);
    // Challenge toujours ouvert : aucune résolution n'a été écrite.
    expect(store.journal().filter((e) => e.type === "trust.challenge.resolved")).toHaveLength(0);
  });

  it("refuses recording a superseding statement with unknown target, wrong subject or wrong tenant", () => {
    const { store, service } = setup();
    const previous = service.recordStatement(makeInput(), ctx());
    const journalLength = store.journal().length;

    expect(() =>
      service.recordStatement(makeInput({ supersedesId: "missing" }), ctx({ correlationId: "c2" })),
    ).toThrow(/superseded statement not found/);
    expect(() =>
      service.recordStatement(
        makeInput({ supersedesId: previous.id, subject: OTHER_SUBJECT }),
        ctx({ correlationId: "c2" }),
      ),
    ).toThrow(/subject mismatch/);
    expect(() =>
      service.recordStatement(
        makeInput({
          supersedesId: previous.id,
          provenance: { source: "solara", contextRef: "card/card-1", tenantId: "tenant-2" },
        }),
        ctx({ correlationId: "c2" }),
      ),
    ).toThrow(/tenant mismatch/);
    expect(store.journal()).toHaveLength(journalLength);
    expect(store.listStatementsBySubject(SUBJECT)).toHaveLength(1);
  });
});

describe("correlationId", () => {
  it("refuses every mutation with an empty correlationId, before any write", () => {
    const { store, service } = setup();

    expect(() => service.recordStatement(makeInput(), ctx({ correlationId: "" }))).toThrow(/correlationId/);
    expect(() => service.recordStatement(makeInput(), ctx({ correlationId: "   " }))).toThrow(
      TrustServiceError,
    );
    expect(store.journal()).toHaveLength(0);

    const statement = service.recordStatement(makeInput(), ctx());
    expect(() =>
      service.raiseChallenge({ statementId: statement.id, reason: "x" }, ctx({ correlationId: "" })),
    ).toThrow(/correlationId/);
    const challenge = service.raiseChallenge(
      { statementId: statement.id, reason: "x" },
      ctx({ correlationId: "corr-2" }),
    );
    expect(() =>
      service.resolveChallenge(challenge.id, { outcome: "rejected" }, ctx({ correlationId: "" })),
    ).toThrow(/correlationId/);
    expect(store.journal().filter((e) => e.type === "trust.challenge.resolved")).toHaveLength(0);
  });
});

describe("journal chaîné", () => {
  it("keeps seq continuous, links prevHash, hashes each entry, and verifies", () => {
    const { store, service } = setup();
    const statement = service.recordStatement(makeInput(), ctx());
    const challenge = service.raiseChallenge(
      { statementId: statement.id, reason: "x" },
      ctx({ correlationId: "corr-2" }),
    );
    service.resolveChallenge(challenge.id, { outcome: "rejected" }, ctx({ correlationId: "corr-3" }));

    const journal = store.journal();
    expect(journal.map((entry) => entry.seq)).toEqual([1, 2, 3]);
    expect(journal[1].prevHash).toBe(journal[0].hash);
    expect(journal[2].prevHash).toBe(journal[1].hash);
    for (const entry of journal) {
      const { hash, ...withoutHash } = entry;
      expect(hashJournalEntry(entry.prevHash, withoutHash)).toBe(hash);
    }
    expect(store.verifyChain()).toBe(true);
  });

  it("detects a tampered stored entry (direct mutation of the internal array)", () => {
    const { store, service } = setup();
    service.recordStatement(makeInput(), ctx());
    expect(store.verifyChain()).toBe(true);

    const internal = store.journal() as unknown as Array<TrustJournalEntry & { hash: string }>;
    internal[0].hash = "tampered-hash";
    expect(store.verifyChain()).toBe(false);
  });

  it("canonicalises deterministically regardless of key insertion order", () => {
    expect(canonicalStringify({ b: 1, a: { d: 4, c: 3 } })).toBe(
      canonicalStringify({ a: { c: 3, d: 4 }, b: 1 }),
    );

    const storeA = createInMemoryTrustStore();
    const storeB = createInMemoryTrustStore();
    const intentA: TrustJournalIntent = {
      type: "trust.challenge.raised",
      actorId: "actor-1",
      at: NOW.toISOString(),
      correlationId: "corr-1",
      refs: { statementId: "s1", challengeId: "ch1" },
    };
    const intentB: TrustJournalIntent = {
      refs: { challengeId: "ch1", statementId: "s1" },
      correlationId: "corr-1",
      at: NOW.toISOString(),
      actorId: "actor-1",
      type: "trust.challenge.raised",
    };
    const [entryA] = storeA.appendBatch([intentA]);
    const [entryB] = storeB.appendBatch([intentB]);
    expect(entryB.hash).toBe(entryA.hash);
    expect(storeA.verifyChain()).toBe(true);
    expect(storeB.verifyChain()).toBe(true);
  });
});

describe("publisher en échec", () => {
  it("keeps the journal intact, reports via onPublishError, and still returns the result (sync failure)", () => {
    const failure = new Error("publisher down");
    const onPublishError = vi.fn();
    const { store, service } = setup({
      publisher: {
        publish: () => {
          throw failure;
        },
      },
      onPublishError,
    });

    const statement = service.recordStatement(makeInput(), ctx());
    expect(statement.id).toBeTruthy();
    expect(onPublishError).toHaveBeenCalledTimes(1);
    expect(onPublishError).toHaveBeenCalledWith(failure, expect.objectContaining({ seq: 1 }));
    expect(store.journal()).toHaveLength(1);
    expect(store.verifyChain()).toBe(true);
    expect(store.getStatement(statement.id)?.id).toBe(statement.id);

    const result = service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(result.statementIds).toEqual([statement.id]);
  });

  it("reports asynchronous publisher rejections without losing committed entries", async () => {
    const failure = new Error("async publisher down");
    const onPublishError = vi.fn();
    const { store, service } = setup({
      publisher: { publish: () => Promise.reject(failure) },
      onPublishError,
    });

    service.recordStatement(makeInput(), ctx());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onPublishError).toHaveBeenCalledWith(failure, expect.objectContaining({ seq: 1 }));
    expect(store.journal()).toHaveLength(1);
    expect(store.verifyChain()).toBe(true);
  });

  it("notifies the publisher after commit for each journal entry", () => {
    const published: TrustJournalEntry[] = [];
    const { service } = setup({
      publisher: {
        publish: (entry) => {
          published.push(entry);
        },
      },
    });
    const statement = service.recordStatement(
      makeInput({ supersedesId: undefined }),
      ctx(),
    );
    service.recordStatement(
      makeInput({ supersedesId: statement.id, observedAt: "2026-12-09T00:00:00.000Z" }),
      ctx({ correlationId: "corr-2" }),
    );

    expect(published.map((entry) => entry.type)).toEqual([
      "trust.statement.recorded",
      "trust.statement.recorded",
      "trust.statement.superseded",
    ]);
    expect(published.map((entry) => entry.seq)).toEqual([1, 2, 3]);
  });
});

describe("store atomique", () => {
  it("refuses duplicate statement/challenge ids without writing", () => {
    const store: TrustStore = createInMemoryTrustStore();
    const statement: TrustStatement = { ...makeInput(), id: "statement-1" };
    store.appendStatement(statement, []);
    expect(() => store.appendStatement(statement, [])).toThrow(/already exists/);
    expect(store.journal()).toHaveLength(0);

    expect(() =>
      store.appendChallenge(
        {
          id: "challenge-1",
          statementId: "missing",
          raisedBy: "actor-1",
          reason: "x",
          raisedAt: NOW.toISOString(),
        },
        [],
      ),
    ).toThrow(/statement not found/);
  });
});
