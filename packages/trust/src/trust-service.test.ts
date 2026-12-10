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
  it("produces the named indicator with ruleIds and statementIds, no score", async () => {
    const { service } = setup();
    const statement = await service.recordStatement(makeInput(), ctx());

    expect(statement.id).toBeTruthy();
    expect(statement.provenance.tenantId).toBe("tenant-1");

    const result = await service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(result.indicators).toEqual({ authorVerified: true });
    expect(result.ruleIds).toEqual(["rule-author-verified"]);
    expect(result.statementIds).toEqual([statement.id]);
    expect(Object.keys(result)).toEqual(
      expect.arrayContaining(["indicators", "ruleIds", "statementIds"]),
    );
  });

  it("filters by statementKinds: absent counts every kind, present only listed kinds", async () => {
    const { service } = setup();
    const author = await service.recordStatement(makeInput(), ctx());
    const membership = await service.recordStatement(
      makeInput({ kind: "membership", observedAt: "2026-12-02T00:00:00.000Z" }),
      ctx({ correlationId: "corr-2" }),
    );

    const filtered = await service.evaluate(
      makePolicy([makeRule({ statementKinds: ["membership"] })]),
      CONTEXT,
      SUBJECT,
      NOW,
    );
    expect(filtered.ruleIds).toEqual(["rule-author-verified"]);
    expect(filtered.statementIds).toEqual([membership.id]);

    const all = await service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(all.statementIds).toEqual(expect.arrayContaining([author.id, membership.id]));
    expect(all.statementIds).toHaveLength(2);
  });
});

describe("isolation tenant", () => {
  it("makes statements of another tenant invisible even with matching kind and verified evidence", async () => {
    const { service } = setup();
    const foreign = await service.recordStatement(
      makeInput({
        provenance: { source: "solara", contextRef: "card/card-1", tenantId: "tenant-2" },
      }),
      ctx(),
    );

    const result = await service.evaluate(
      makePolicy([makeRule({ statementKinds: ["author-verified"] })]),
      CONTEXT,
      SUBJECT,
      NOW,
    );
    expect(result.indicators).toEqual({});
    expect(result.ruleIds).toEqual([]);
    expect(result.statementIds).toEqual([]);
    expect(result.statementIds).not.toContain(foreign.id);

    const own = await service.recordStatement(makeInput(), ctx({ correlationId: "corr-2" }));
    const mixed = await service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(mixed.statementIds).toEqual([own.id]);
  });

  it("refuses to record a statement without provenance.tenantId, without writing", async () => {
    const { store, service } = setup();
    const withoutTenant = makeInput({
      provenance: { source: "solara", contextRef: "card/card-1" } as NewTrustStatement["provenance"],
    });

    await expect(service.recordStatement(withoutTenant, ctx())).rejects.toThrow(TrustServiceError);
    await expect(service.recordStatement(withoutTenant, ctx())).rejects.toThrow(/tenantId/);
    expect(await store.journal()).toHaveLength(0);
    expect(await store.listStatementsBySubject(SUBJECT)).toHaveLength(0);
  });

  it("never considers a stored statement lacking a compatible tenant as eligible", async () => {
    const { store, service } = setup();
    const tenantless = {
      ...makeInput(),
      id: "statement-tenantless",
      provenance: { source: "solara", contextRef: "card/card-1" },
    } as unknown as TrustStatement;
    await store.appendStatement(tenantless, [
      {
        type: "trust.statement.recorded",
        actorId: "actor-1",
        at: NOW.toISOString(),
        correlationId: "corr-1",
        refs: { statementId: tenantless.id },
      },
    ]);

    const result = await service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(result.indicators).toEqual({});
    expect(result.statementIds).toEqual([]);
  });
});

describe("preuve vérifiée requise par règle", () => {
  it("excludes unverified statements only for rules requiring verified evidence", async () => {
    const { service } = setup();
    const unverified = await service.recordStatement(
      makeInput({ evidence: [{ kind: "declaration", ref: "evidence://declared-1" }] }),
      ctx(),
    );

    const strict = await service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(strict.indicators).toEqual({});
    expect(strict.ruleIds).toEqual([]);
    expect(strict.statementIds).toEqual([]);

    const lenient = await service.evaluate(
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
  it("excludes a contested statement, then reintegrates it when the challenge is rejected", async () => {
    const { service } = setup();
    const statement = await service.recordStatement(makeInput(), ctx());
    const challenge = await service.raiseChallenge(
      { statementId: statement.id, reason: "Attestation does not match the card author" },
      ctx({ correlationId: "corr-2" }),
    );

    const contested = await service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(contested.indicators).toEqual({});
    expect(contested.statementIds).toEqual([]);

    const resolved = await service.resolveChallenge(
      challenge.id,
      { outcome: "rejected" },
      ctx({ correlationId: "corr-3" }),
    );
    expect(resolved.resolution?.outcome).toBe("rejected");

    const restored = await service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(restored.indicators).toEqual({ authorVerified: true });
    expect(restored.statementIds).toEqual([statement.id]);
  });

  it("durably excludes a statement whose challenge was upheld", async () => {
    const { service } = setup();
    const statement = await service.recordStatement(makeInput(), ctx());
    const challenge = await service.raiseChallenge(
      { statementId: statement.id, reason: "Forged attestation" },
      ctx({ correlationId: "corr-2" }),
    );
    await service.resolveChallenge(challenge.id, { outcome: "upheld" }, ctx({ correlationId: "corr-3" }));

    const result = await service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(result.indicators).toEqual({});
    expect(result.statementIds).toEqual([]);
  });

  it("refuses raising a challenge on an unknown statement, without writing", async () => {
    const { store, service } = setup();
    await expect(
      service.raiseChallenge({ statementId: "missing", reason: "x" }, ctx()),
    ).rejects.toThrow(/statement not found/);
    expect(await store.journal()).toHaveLength(0);
  });

  it("refuses resolving an unknown or already resolved challenge", async () => {
    const { store, service } = setup();
    const statement = await service.recordStatement(makeInput(), ctx());
    const challenge = await service.raiseChallenge(
      { statementId: statement.id, reason: "x" },
      ctx({ correlationId: "corr-2" }),
    );

    await expect(
      service.resolveChallenge("missing", { outcome: "rejected" }, ctx({ correlationId: "corr-3" })),
    ).rejects.toThrow(/challenge not found/);

    await service.resolveChallenge(challenge.id, { outcome: "rejected" }, ctx({ correlationId: "corr-3" }));
    const journalLength = (await store.journal()).length;
    await expect(
      service.resolveChallenge(challenge.id, { outcome: "upheld" }, ctx({ correlationId: "corr-4" })),
    ).rejects.toThrow(/already resolved/);
    expect(await store.journal()).toHaveLength(journalLength);
  });
});

describe("correction par supersession", () => {
  it("makes the previous statement ineligible and the correction eligible (independent correction)", async () => {
    const { store, service } = setup();
    const previous = await service.recordStatement(makeInput(), ctx());
    const correction = await service.recordStatement(
      makeInput({ supersedesId: previous.id, observedAt: "2026-12-09T00:00:00.000Z" }),
      ctx({ correlationId: "corr-2" }),
    );

    const result = await service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(result.statementIds).toEqual([correction.id]);
    expect(result.indicators).toEqual({ authorVerified: true });
    expect((await store.journal()).map((entry) => entry.type)).toContain("trust.statement.superseded");
  });

  it("resolves a challenge as corrected towards a superseding statement", async () => {
    const { service } = setup();
    const statement = await service.recordStatement(makeInput(), ctx());
    const challenge = await service.raiseChallenge(
      { statementId: statement.id, reason: "Wrong author" },
      ctx({ correlationId: "corr-2" }),
    );
    const correction = await service.recordStatement(
      makeInput({ supersedesId: statement.id, observedAt: "2026-12-09T00:00:00.000Z" }),
      ctx({ correlationId: "corr-3" }),
    );

    const resolved = await service.resolveChallenge(
      challenge.id,
      { outcome: "corrected", correctedToId: correction.id },
      ctx({ correlationId: "corr-4" }),
    );
    expect(resolved.resolution?.outcome).toBe("corrected");
    expect(resolved.resolution?.correctedToId).toBe(correction.id);

    const result = await service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(result.statementIds).toEqual([correction.id]);
  });

  it("refuses a correction whose correctedToId does not supersede the challenged statement", async () => {
    const { store, service } = setup();
    const statement = await service.recordStatement(makeInput(), ctx());
    const challenge = await service.raiseChallenge(
      { statementId: statement.id, reason: "Wrong author" },
      ctx({ correlationId: "corr-2" }),
    );
    const unrelated = await service.recordStatement(
      makeInput({ observedAt: "2026-12-09T00:00:00.000Z" }),
      ctx({ correlationId: "corr-3" }),
    );
    const journalLength = (await store.journal()).length;

    await expect(
      service.resolveChallenge(
        challenge.id,
        { outcome: "corrected", correctedToId: unrelated.id },
        ctx({ correlationId: "corr-4" }),
      ),
    ).rejects.toThrow(/does not supersede/);
    expect(await store.journal()).toHaveLength(journalLength);
  });

  it("refuses a correctedToId with the wrong subject or the wrong tenant", async () => {
    const { store, service } = setup();
    const statement = await service.recordStatement(makeInput(), ctx());
    const challenge = await service.raiseChallenge(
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
    await store.appendStatement(wrongSubject, []);
    await store.appendStatement(wrongTenant, []);
    const journalLength = (await store.journal()).length;

    await expect(
      service.resolveChallenge(
        challenge.id,
        { outcome: "corrected", correctedToId: wrongSubject.id },
        ctx({ correlationId: "corr-3" }),
      ),
    ).rejects.toThrow(/subject mismatch/);
    await expect(
      service.resolveChallenge(
        challenge.id,
        { outcome: "corrected", correctedToId: wrongTenant.id },
        ctx({ correlationId: "corr-3" }),
      ),
    ).rejects.toThrow(/tenant mismatch/);
    expect(await store.journal()).toHaveLength(journalLength);
  });

  it("refuses correctedToId outside outcome corrected, and outcome corrected without correctedToId", async () => {
    const { store, service } = setup();
    const statement = await service.recordStatement(makeInput(), ctx());
    const challenge = await service.raiseChallenge(
      { statementId: statement.id, reason: "x" },
      ctx({ correlationId: "corr-2" }),
    );

    await expect(
      service.resolveChallenge(
        challenge.id,
        { outcome: "rejected", correctedToId: statement.id },
        ctx({ correlationId: "corr-3" }),
      ),
    ).rejects.toThrow(/correctedToId is only allowed/);
    await expect(
      service.resolveChallenge(
        challenge.id,
        { outcome: "corrected" },
        ctx({ correlationId: "corr-3" }),
      ),
    ).rejects.toThrow(/requires a non-empty correctedToId/);
    // Challenge toujours ouvert : aucune résolution n'a été écrite.
    expect((await store.journal()).filter((e) => e.type === "trust.challenge.resolved")).toHaveLength(0);
  });

  it("refuses recording a superseding statement with unknown target, wrong subject or wrong tenant", async () => {
    const { store, service } = setup();
    const previous = await service.recordStatement(makeInput(), ctx());
    const journalLength = (await store.journal()).length;

    await expect(
      service.recordStatement(makeInput({ supersedesId: "missing" }), ctx({ correlationId: "c2" })),
    ).rejects.toThrow(/superseded statement not found/);
    await expect(
      service.recordStatement(
        makeInput({ supersedesId: previous.id, subject: OTHER_SUBJECT }),
        ctx({ correlationId: "c2" }),
      ),
    ).rejects.toThrow(/subject mismatch/);
    await expect(
      service.recordStatement(
        makeInput({
          supersedesId: previous.id,
          provenance: { source: "solara", contextRef: "card/card-1", tenantId: "tenant-2" },
        }),
        ctx({ correlationId: "c2" }),
      ),
    ).rejects.toThrow(/tenant mismatch/);
    expect(await store.journal()).toHaveLength(journalLength);
    expect(await store.listStatementsBySubject(SUBJECT)).toHaveLength(1);
  });
});

describe("correlationId", () => {
  it("refuses every mutation with an empty correlationId, before any write", async () => {
    const { store, service } = setup();

    await expect(service.recordStatement(makeInput(), ctx({ correlationId: "" }))).rejects.toThrow(/correlationId/);
    await expect(service.recordStatement(makeInput(), ctx({ correlationId: "   " }))).rejects.toThrow(
      TrustServiceError,
    );
    expect(await store.journal()).toHaveLength(0);

    const statement = await service.recordStatement(makeInput(), ctx());
    await expect(
      service.raiseChallenge({ statementId: statement.id, reason: "x" }, ctx({ correlationId: "" })),
    ).rejects.toThrow(/correlationId/);
    const challenge = await service.raiseChallenge(
      { statementId: statement.id, reason: "x" },
      ctx({ correlationId: "corr-2" }),
    );
    await expect(
      service.resolveChallenge(challenge.id, { outcome: "rejected" }, ctx({ correlationId: "" })),
    ).rejects.toThrow(/correlationId/);
    expect((await store.journal()).filter((e) => e.type === "trust.challenge.resolved")).toHaveLength(0);
  });
});

describe("journal chaîné", () => {
  it("keeps seq continuous, links prevHash, hashes each entry, and verifies", async () => {
    const { store, service } = setup();
    const statement = await service.recordStatement(makeInput(), ctx());
    const challenge = await service.raiseChallenge(
      { statementId: statement.id, reason: "x" },
      ctx({ correlationId: "corr-2" }),
    );
    await service.resolveChallenge(challenge.id, { outcome: "rejected" }, ctx({ correlationId: "corr-3" }));

    const journal = await store.journal();
    expect(journal.map((entry) => entry.seq)).toEqual([1, 2, 3]);
    expect(journal[1].prevHash).toBe(journal[0].hash);
    expect(journal[2].prevHash).toBe(journal[1].hash);
    for (const entry of journal) {
      const { hash, ...withoutHash } = entry;
      expect(hashJournalEntry(entry.prevHash, withoutHash)).toBe(hash);
    }
    expect(await store.verifyChain()).toBe(true);
  });

  it("detects a tampered stored entry (direct mutation of the internal array)", async () => {
    const { store, service } = setup();
    await service.recordStatement(makeInput(), ctx());
    expect(await store.verifyChain()).toBe(true);

    const internal = (await store.journal()) as unknown as Array<TrustJournalEntry & { hash: string }>;
    internal[0].hash = "tampered-hash";
    expect(await store.verifyChain()).toBe(false);
  });

  it("canonicalises deterministically regardless of key insertion order", async () => {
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
    const [entryA] = await storeA.appendBatch([intentA]);
    const [entryB] = await storeB.appendBatch([intentB]);
    expect(entryB.hash).toBe(entryA.hash);
    expect(await storeA.verifyChain()).toBe(true);
    expect(await storeB.verifyChain()).toBe(true);
  });
});

describe("publisher en échec", () => {
  it("keeps the journal intact, reports via onPublishError, and still returns the result (sync failure)", async () => {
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

    const statement = await service.recordStatement(makeInput(), ctx());
    expect(statement.id).toBeTruthy();
    expect(onPublishError).toHaveBeenCalledTimes(1);
    expect(onPublishError).toHaveBeenCalledWith(failure, expect.objectContaining({ seq: 1 }));
    expect(await store.journal()).toHaveLength(1);
    expect(await store.verifyChain()).toBe(true);
    expect((await store.getStatement(statement.id))?.id).toBe(statement.id);

    const result = await service.evaluate(makePolicy([makeRule()]), CONTEXT, SUBJECT, NOW);
    expect(result.statementIds).toEqual([statement.id]);
  });

  it("reports asynchronous publisher rejections without losing committed entries", async () => {
    const failure = new Error("async publisher down");
    const onPublishError = vi.fn();
    const { store, service } = setup({
      publisher: { publish: () => Promise.reject(failure) },
      onPublishError,
    });

    await service.recordStatement(makeInput(), ctx());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onPublishError).toHaveBeenCalledWith(failure, expect.objectContaining({ seq: 1 }));
    expect(await store.journal()).toHaveLength(1);
    expect(await store.verifyChain()).toBe(true);
  });

  it("notifies the publisher after commit for each journal entry", async () => {
    const published: TrustJournalEntry[] = [];
    const { service } = setup({
      publisher: {
        publish: (entry) => {
          published.push(entry);
        },
      },
    });
    const statement = await service.recordStatement(
      makeInput({ supersedesId: undefined }),
      ctx(),
    );
    await service.recordStatement(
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
  it("refuses duplicate statement/challenge ids without writing", async () => {
    const store: TrustStore = createInMemoryTrustStore();
    const statement: TrustStatement = { ...makeInput(), id: "statement-1" };
    await store.appendStatement(statement, []);
    await expect(store.appendStatement(statement, [])).rejects.toThrow(/already exists/);
    expect(await store.journal()).toHaveLength(0);

    await expect(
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
    ).rejects.toThrow(/statement not found/);
  });
});
