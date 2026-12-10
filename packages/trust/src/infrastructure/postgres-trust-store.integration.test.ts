/**
 * @mosaix/trust — adaptateur PostgreSQL sur harnais PG RÉEL (lot 3 phase 2).
 *
 * Opt-in only: runs solely when MOSAIX_TEST_DATABASE_URL points at a
 * `postgres` maintenance database (same env-gated patron as
 * `packages/migrations/src/real-postgres.integration.test.ts`). A dedicated
 * disposable database (`trust_test_<rand>`) is created before the suite,
 * the Trust migration is applied through the real engine (Registry →
 * Planner → Runner), and the database is dropped in `afterAll`. It NEVER
 * touches `mosaix_dev`. Without the env var the suite is skipped wholesale
 * — no connection is ever attempted.
 *
 * Ce fichier est la preuve RÉELLE (serveur PostgreSQL) de : verrou
 * advisory transactionnel du journal sous deux pools concurrents (`seq`
 * uniques et contigus), atomicité tout-ou-rien sur échec injecté à
 * l'insert du journal (ROLLBACK serveur), `verifyChain` après
 * recréation d'instance (redémarrage simulé) et détection d'une
 * altération de ligne en base. La logique de chaînage sans serveur est
 * couverte par `postgres-trust-store.test.ts` (faux port, limites
 * documentées là-bas).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { DatabaseConnection, DatabasePort } from "@mosaix/ports-database";
import {
  MigrationPlanner,
  MigrationRegistry,
  MigrationRunner,
  SqlMigrationStore,
} from "@mosaix/migrations";
import type {
  ActorReference,
  TrustChallenge,
  TrustStatement,
} from "@mosaix/contracts";

import { TrustPostgresMigrationProvider } from "./migrations.js";
import { TRUST_TABLES_MIGRATION_ID } from "./migrations/20261210090000_create_trust_tables.js";
import { createPostgresTrustStore } from "./postgres-trust-store.js";
import { createTrustService } from "../trust-service.js";
import type { TrustJournalIntent } from "../journal.js";

const ADMIN_URL = process.env.MOSAIX_TEST_DATABASE_URL;
const runRealPg = typeof ADMIN_URL === "string" && ADMIN_URL.length > 0;

interface AdapterModule {
  PostgresDatabaseAdapter: new (client: unknown) => DatabasePort;
  createPgPoolClient: (connectionString?: string) => unknown;
}

async function loadAdapter(): Promise<AdapterModule> {
  const specifier = new URL(
    "../../../adapters/database-postgres/src/index.ts",
    import.meta.url,
  ).href;
  return (await import(/* @vite-ignore */ specifier)) as AdapterModule;
}

function assertAdminUrl(url: string): void {
  const parsed = new URL(url);
  const dbName = parsed.pathname.replace(/^\//, "");
  if (dbName !== "postgres") {
    throw new Error(
      `MOSAIX_TEST_DATABASE_URL must target the 'postgres' maintenance database (got '${dbName}'); refusing to run against a non-dedicated database.`,
    );
  }
}

const SUBJECT: ActorReference = { namespace: "solara", type: "card", id: "card-1" };
const OTHER_SUBJECT: ActorReference = { namespace: "solara", type: "card", id: "card-2" };
const NOW_ISO = "2026-12-10T12:00:00.000Z";

function intent(
  type: TrustJournalIntent["type"],
  refs: TrustJournalIntent["refs"],
  correlationId = "corr-1",
): TrustJournalIntent {
  return { type, actorId: "actor-1", at: NOW_ISO, correlationId, refs };
}

function makeStatement(id: string, overrides: Partial<TrustStatement> = {}): TrustStatement {
  return {
    id,
    subject: SUBJECT,
    kind: "author-verified",
    claimedBy: "verifier-1",
    evidence: [
      {
        kind: "attestation",
        ref: "evidence://attestation-1",
        verification: {
          verifiedBy: "verifier-1",
          method: "registry-lookup",
          verifiedAt: "2026-12-02T00:00:00.000Z",
          result: "verified",
        },
      },
    ],
    observedAt: "2026-12-01T00:00:00.000Z",
    expiresAt: "2027-12-01T00:00:00.000Z",
    provenance: { source: "solara", contextRef: "card/card-1", tenantId: "tenant-1" },
    ...overrides,
  };
}

function makeChallenge(id: string, statementId: string): TrustChallenge {
  return {
    id,
    statementId,
    raisedBy: "challenger-1",
    reason: "conteste la preuve",
    raisedAt: NOW_ISO,
  };
}

describe.skipIf(!runRealPg)("real PostgreSQL — PostgresTrustStore (lot 3 phase 2)", () => {
  let adapterModule: AdapterModule;
  let testDbName: string;
  let testUrl: string;
  let port: DatabasePort;
  let store: ReturnType<typeof createPostgresTrustStore>;

  const openPorts: DatabasePort[] = [];
  const makePort = (url: string): DatabasePort => {
    const client = adapterModule.createPgPoolClient(url);
    const p = new adapterModule.PostgresDatabaseAdapter(client);
    openPorts.push(p);
    return p;
  };

  beforeAll(async () => {
    assertAdminUrl(ADMIN_URL as string);
    adapterModule = await loadAdapter();
    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    testDbName = `trust_test_${suffix}`;
    if (!/^trust_test_[a-z0-9]+$/.test(testDbName)) {
      throw new Error(`Refusing unsafe test database name: ${testDbName}`);
    }
    const admin = new URL(ADMIN_URL as string);
    testUrl = new URL(admin.href);
    testUrl.pathname = `/${testDbName}`;
    const adminPort = makePort(admin.href);
    await adminPort.execute(`CREATE DATABASE "${testDbName}"`);

    port = makePort(testUrl.href);
    store = createPostgresTrustStore(port);

    // Apply the Trust migration through the real engine on the disposable DB.
    const registry = new MigrationRegistry();
    registry.register(new TrustPostgresMigrationProvider(), 1);
    const migrationStore = new SqlMigrationStore(port);
    const plan = await new MigrationPlanner(registry, migrationStore, {
      dialect: "postgres",
      capabilities: port.capabilities,
    }).plan();
    const result = await new MigrationRunner(port, migrationStore).run(plan);
    expect(result.applied).toEqual([TRUST_TABLES_MIGRATION_ID]);
    expect((await migrationStore.list()).map((row) => row.id)).toEqual([
      TRUST_TABLES_MIGRATION_ID,
    ]);
  }, 60_000);

  afterAll(async () => {
    for (const p of openPorts) {
      try {
        await (p as { close?: () => Promise<void> }).close?.();
      } catch {
        // Best-effort pool shutdown before database drop.
      }
    }
    try {
      const cleanup = makePort(ADMIN_URL as string);
      await cleanup.execute(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${testDbName}' AND pid <> pg_backend_pid()`,
      );
      await cleanup.execute(`DROP DATABASE IF EXISTS "${testDbName}"`);
      await (cleanup as { close?: () => Promise<void> }).close?.();
    } catch {
      // Best-effort cleanup: a leftover disposable test database is reported
      // by ops, never silently widened to DROP anything else.
    }
  }, 60_000);

  it("migration appliquée : schéma trust et ses trois tables existent", async () => {
    const rows = await port.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'trust' AND table_name IN ('statements', 'challenges', 'journal')
        ORDER BY table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      "challenges",
      "journal",
      "statements",
    ]);
    expect(await store.journal()).toEqual([]);
    expect(await store.verifyChain()).toBe(true);
  });

  it("appendStatement atomique + aller-retour + isolation par sujet", async () => {
    const statement = makeStatement("stmt-real-1");
    const committed = await store.appendStatement(statement, [
      intent("trust.statement.recorded", { statementId: statement.id }),
    ]);
    expect(committed).toHaveLength(1);
    expect(committed[0]).toMatchObject({
      seq: 1,
      type: "trust.statement.recorded",
      refs: { statementId: "stmt-real-1" },
    });
    expect(committed[0]!.hash).toMatch(/^[0-9a-f]{64}$/);

    expect(await store.getStatement("stmt-real-1")).toEqual(statement);
    expect(await store.getStatement("missing")).toBeNull();
    expect(await store.listStatementsBySubject(SUBJECT)).toEqual([statement]);
    expect(await store.listStatementsBySubject(OTHER_SUBJECT)).toEqual([]);
    expect(await store.verifyChain()).toBe(true);
  });

  it("service Trust composé sur le store PG réel : record/evaluate", async () => {
    const service = createTrustService(createPostgresTrustStore(makePort(testUrl.href)));
    const base = makeStatement("unused-by-service");
    const recorded = await service.recordStatement(
      {
        subject: base.subject,
        kind: base.kind,
        claimedBy: base.claimedBy,
        evidence: base.evidence,
        observedAt: base.observedAt,
        expiresAt: base.expiresAt,
        provenance: base.provenance,
      },
      {
        actorId: "actor-1",
        now: new Date(NOW_ISO),
        correlationId: "corr-real-svc",
      },
    );
    const result = await service.evaluate(
      {
        id: "author-trust",
        version: "1.0.0",
        rules: [
          {
            id: "rule-1",
            description: "verified attestation",
            indicator: "authorVerified",
            requiresVerifiedEvidence: true,
          },
        ],
      },
      { tenantId: "tenant-1", domain: "solara/cards" },
      SUBJECT,
      new Date(NOW_ISO),
    );
    expect(result.statementIds).toContain(recorded.id);
    expect(result.indicators).toEqual({ authorVerified: true });
  });

  it("challenge : cycle complet, refus sans écriture (inconnu / déjà résolu / doublon statement)", async () => {
    await store.appendChallenge(makeChallenge("ch-real-1", "stmt-real-1"), [
      intent(
        "trust.challenge.raised",
        { statementId: "stmt-real-1", challengeId: "ch-real-1" },
        "corr-ch-1",
      ),
    ]);
    const resolution = {
      outcome: "rejected" as const,
      resolvedBy: "judge-1",
      resolvedAt: NOW_ISO,
    };
    await store.resolveChallenge("ch-real-1", resolution, [
      intent(
        "trust.challenge.resolved",
        { statementId: "stmt-real-1", challengeId: "ch-real-1" },
        "corr-ch-2",
      ),
    ]);
    expect(await store.listChallengesForStatement("stmt-real-1")).toEqual([
      { ...makeChallenge("ch-real-1", "stmt-real-1"), resolution },
    ]);

    const journalLength = (await store.journal()).length;
    await expect(
      store.resolveChallenge("ch-real-1", resolution, [
        intent(
          "trust.challenge.resolved",
          { statementId: "stmt-real-1", challengeId: "ch-real-1" },
          "corr-ch-3",
        ),
      ]),
    ).rejects.toThrow(/already resolved/);
    await expect(
      store.resolveChallenge("unknown-ch", resolution, [
        intent(
          "trust.challenge.resolved",
          { statementId: "stmt-real-1", challengeId: "unknown-ch" },
          "corr-ch-4",
        ),
      ]),
    ).rejects.toThrow(/challenge not found/);
    await expect(
      store.appendStatement(makeStatement("stmt-real-1"), [
        intent("trust.statement.recorded", { statementId: "stmt-real-1" }, "corr-dup"),
      ]),
    ).rejects.toThrow(/already exists/);
    await expect(
      store.appendChallenge(makeChallenge("ch-real-x", "missing-stmt"), [
        intent(
          "trust.challenge.raised",
          { statementId: "missing-stmt", challengeId: "ch-real-x" },
          "corr-ch-5",
        ),
      ]),
    ).rejects.toThrow(/statement not found/);

    expect((await store.journal()).length).toBe(journalLength);
    expect(await store.verifyChain()).toBe(true);
  });

  it("concurrence réelle : deux pools, Promise.all -> seq uniques contigus, chaîne valide", async () => {
    const portA = makePort(testUrl.href);
    const portB = makePort(testUrl.href);
    const storeA = createPostgresTrustStore(portA);
    const storeB = createPostgresTrustStore(portB);
    const headBefore = (await storeA.journal()).length;

    const ids = ["conc-1", "conc-2", "conc-3", "conc-4"];
    const results = await Promise.all(
      ids.map((id, index) =>
        (index % 2 === 0 ? storeA : storeB).appendStatement(makeStatement(id), [
          intent("trust.statement.recorded", { statementId: id }, `corr-${id}`),
        ]),
      ),
    );

    const seqs = results
      .flatMap((entries) => entries.map((e) => e.seq))
      .sort((a, b) => a - b);
    expect(seqs).toEqual([
      headBefore + 1,
      headBefore + 2,
      headBefore + 3,
      headBefore + 4,
    ]);
    expect(new Set(seqs).size).toBe(4);
    expect(await storeA.verifyChain()).toBe(true);
    expect(await storeB.verifyChain()).toBe(true);
  }, 30_000);

  it("rollback réel : échec injecté à l'insert du journal annule le statement (zéro écriture partielle)", async () => {
    const real = makePort(testUrl.href);
    let armed = true;
    const wrapped: DatabasePort = {
      capabilities: real.capabilities,
      query: (sql, params) => real.query(sql, params),
      execute: (sql, params) => real.execute(sql, params),
      acquireMigrationLock: () => real.acquireMigrationLock(),
      transaction: <T>(fn: (tx: DatabaseConnection) => Promise<T>): Promise<T> =>
        real.transaction(async (tx) =>
          fn({
            query: async <R = Record<string, unknown>>(
              sql: string,
              params?: readonly unknown[],
            ): Promise<R[]> => {
              if (armed && sql.includes('INSERT INTO "trust"."journal"')) {
                armed = false;
                throw new Error("injected failure on journal insert (real PG transaction)");
              }
              return tx.query<R>(sql, params);
            },
            execute: (sql, params) => tx.execute(sql, params),
          }),
        ),
    };
    const wrappedStore = createPostgresTrustStore(wrapped);
    const journalBefore = await store.journal();

    await expect(
      wrappedStore.appendStatement(makeStatement("rollback-1"), [
        intent("trust.statement.recorded", { statementId: "rollback-1" }, "corr-rollback"),
      ]),
    ).rejects.toThrow(/injected failure/);

    // Rollback serveur réel : ni le statement ni l'entrée de journal ne
    // sont visibles après l'échec injecté au milieu du batch.
    expect(await store.getStatement("rollback-1")).toBeNull();
    expect(await store.journal()).toEqual(journalBefore);
    expect(await store.verifyChain()).toBe(true);
  }, 30_000);

  it("redémarrage simulé + altération en base : verifyChain détecte la ligne touchée", async () => {
    const restarted = createPostgresTrustStore(makePort(testUrl.href));
    expect(await restarted.verifyChain()).toBe(true);
    expect((await restarted.journal()).length).toBeGreaterThan(0);

    await port.execute(
      `UPDATE "trust"."journal" SET "actor_id" = 'tampered' WHERE "seq" = 1`,
    );
    expect(await restarted.verifyChain()).toBe(false);
  }, 30_000);
});
