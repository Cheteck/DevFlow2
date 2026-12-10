/**
 * @mosaix/trust — adaptateur PostgreSQL sur FAUX `DatabasePort` transactionnel.
 *
 * Couverture TOUJOURS exécutée (sans PostgreSQL) de la logique du store :
 * chaînage seq/prevHash/hash, refus sans écriture, résolution vérifiée
 * dans la transaction, lecture de tête sous verrou (le faux enregistre
 * que `pg_advisory_xact_lock(...)` est bien la première instruction de
 * chaque transaction), rollback sur échec injecté à l'insert du journal.
 *
 * LIMITES EXPLICITES du faux (ne pas les confondre avec des preuves réelles) :
 * - le verrou advisory PostgreSQL y est un no-op enregistré, pas un verrou
 *   serveur ; la sérialisation des transactions concurrentes est simulée
 *   par une file mutex du faux — la preuve réelle du verrou PG et de
 *   l'atomicité serveur est dans `postgres-trust-store.integration.test.ts`
 *   (harnais réel env-gaté `MOSAIX_TEST_DATABASE_URL`) ;
 * - le rollback y est un staging en mémoire jeté en cas d'erreur, pas un
 *   ROLLBACK PostgreSQL ;
 * - le SQL interprété est le sous-ensemble émis par `@mosaix/orm` pour
 *   les opérations du store (INSERT/SELECT/UPDATE sur `trust.*`).
 */
import { describe, expect, it } from "vitest";

import type { DatabaseCapabilities, DatabaseConnection, DatabasePort, MigrationLock } from "@mosaix/ports-database";
import type { ActorReference, TrustChallenge, TrustStatement } from "@mosaix/contracts";

import { TrustServiceError } from "../journal.js";
import type { TrustJournalIntent } from "../journal.js";
import { createTrustService } from "../trust-service.js";
import { createPostgresTrustStore } from "./postgres-trust-store.js";

type Row = Record<string, unknown>;
type Tables = Record<"statements" | "challenges" | "journal", Row[]>;

function parseAssignments(segment: string, params: readonly unknown[]): Array<[string, unknown]> {
  const out: Array<[string, unknown]> = [];
  for (const match of segment.matchAll(/"(\w+)" = \$(\d+)/g)) {
    out.push([match[1]!, params[Number(match[2]) - 1]]);
  }
  return out;
}

function compareValues(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a ?? "").localeCompare(String(b ?? ""));
}

class FakeTrustDatabasePort implements DatabasePort {
  readonly capabilities: DatabaseCapabilities = {
    dialect: "postgres",
    transactions: true,
    lock: { distributed: false, processSafe: true, runtimeSafe: true },
  };

  tables: Tables = { statements: [], challenges: [], journal: [] };
  /** Pour chaque transaction ouverte : sa 1re instruction était-elle le verrou advisory ? */
  readonly txFirstStatementWasLock: boolean[] = [];
  /** Injection de panne : le prochain INSERT dans `trust.journal` échoue. */
  failNextJournalInsert = false;

  private txChain: Promise<unknown> = Promise.resolve();

  private runSql(tables: Tables, sql: string, params: readonly unknown[] = []): Row[] | number {
    if (sql.includes("pg_advisory_xact_lock")) return [];

    const insert = /^INSERT INTO "trust"\."(\w+)" \(([^)]+)\) VALUES \(([^)]+)\)(?: RETURNING \*)?$/.exec(sql);
    if (insert) {
      const table = insert[1] as keyof Tables;
      if (table === "journal" && this.failNextJournalInsert) {
        this.failNextJournalInsert = false;
        throw new Error("injected failure on journal insert (fake port)");
      }
      const cols = insert[2]!.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
      const placeholders = insert[3]!.split(",").map((p) => p.trim());
      const row: Row = {};
      cols.forEach((col, i) => {
        const m = /^\$(\d+)$/.exec(placeholders[i]!);
        row[col] = m ? params[Number(m[1]) - 1] : undefined;
      });
      const rows = tables[table];
      if ((table === "statements" || table === "challenges") && rows.some((r) => r["id"] === row["id"])) {
        throw new Error(`duplicate key value violates unique constraint (fake PK ${table}.id)`);
      }
      if (table === "journal" && rows.some((r) => r["seq"] === row["seq"] || r["hash"] === row["hash"])) {
        throw new Error("duplicate key value violates unique constraint (fake PK/unique journal)");
      }
      if (table === "challenges" && !tables.statements.some((r) => r["id"] === row["statement_id"])) {
        throw new Error("insert or update on table \"challenges\" violates foreign key constraint (fake FK)");
      }
      if (
        table === "statements" &&
        row["supersedes_id"] !== null &&
        row["supersedes_id"] !== undefined &&
        !tables.statements.some((r) => r["id"] === row["supersedes_id"])
      ) {
        throw new Error("insert or update on table \"statements\" violates foreign key constraint (fake FK supersedes)");
      }
      rows.push(structuredClone(row));
      return [structuredClone(row)];
    }

    const select = /^SELECT .* FROM "trust"\."(\w+)"(?: WHERE (.+?))?(?: ORDER BY (.+?))?(?: LIMIT (\d+))?(?: OFFSET (\d+))?$/.exec(sql);
    if (select) {
      const table = select[1] as keyof Tables;
      let rows = tables[table].map((r) => structuredClone(r));
      if (select[2]) {
        for (const [col, value] of parseAssignments(select[2], params)) {
          rows = rows.filter((r) => r[col] === value);
        }
      }
      if (select[3]) {
        const terms = [...select[3].matchAll(/"(\w+)" (ASC|DESC)/g)].map((m) => ({
          col: m[1]!,
          desc: m[2] === "DESC",
        }));
        rows.sort((a, b) => {
          for (const term of terms) {
            const c = compareValues(a[term.col], b[term.col]);
            if (c !== 0) return term.desc ? -c : c;
          }
          return 0;
        });
      }
      const offset = select[5] ? Number(select[5]) : 0;
      if (offset > 0) rows = rows.slice(offset);
      if (select[4]) rows = rows.slice(0, Number(select[4]));
      return rows;
    }

    const update = /^UPDATE "trust"\."(\w+)" SET (.+?) WHERE (.+)$/.exec(sql);
    if (update) {
      const table = update[1] as keyof Tables;
      const assignments = parseAssignments(update[2]!, params);
      const wheres = parseAssignments(update[3]!, params);
      let count = 0;
      for (const row of tables[table]) {
        if (wheres.every(([col, value]) => row[col] === value)) {
          for (const [col, value] of assignments) row[col] = value;
          count += 1;
        }
      }
      return count;
    }

    throw new Error(`FakeTrustDatabasePort: unsupported SQL: ${sql}`);
  }

  private connectionOver(tables: Tables, onFirstStatement?: (sql: string) => void): DatabaseConnection {
    let first = true;
    const spy = (sql: string): void => {
      if (first) {
        first = false;
        onFirstStatement?.(sql);
      }
    };
    return {
      query: async <T = Row>(sql: string, params?: readonly unknown[]): Promise<T[]> => {
        spy(sql);
        return this.runSql(tables, sql, params) as T[];
      },
      execute: async (sql: string, params?: readonly unknown[]): Promise<number> => {
        spy(sql);
        const result = this.runSql(tables, sql, params);
        return Array.isArray(result) ? result.length : result;
      },
    };
  }

  async query<T = Row>(sql: string, params?: readonly unknown[]): Promise<T[]> {
    return this.runSql(this.tables, sql, params) as T[];
  }

  async execute(sql: string, params?: readonly unknown[]): Promise<number> {
    const result = this.runSql(this.tables, sql, params);
    return Array.isArray(result) ? result.length : result;
  }

  async transaction<T>(fn: (tx: DatabaseConnection) => Promise<T>): Promise<T> {
    // Sérialisation SIMULÉE des transactions concurrentes (mutex du faux) :
    // elle mime l'effet du verrou advisory réel, sans le prouver.
    const run = async (): Promise<T> => {
      const staged = structuredClone(this.tables);
      const conn = this.connectionOver(staged, (sql) => {
        this.txFirstStatementWasLock.push(sql.includes("pg_advisory_xact_lock"));
      });
      const result = await fn(conn);
      this.tables = staged;
      return result;
    };
    const result = this.txChain.then(run, run);
    this.txChain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  async acquireMigrationLock(): Promise<MigrationLock> {
    return { release: async () => undefined };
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
  const statement: TrustStatement = {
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
  return statement;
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

describe("PostgresTrustStore sur faux DatabasePort (logique — pas le vrai verrou PG)", () => {
  it("appendStatement : aller-retour complet, chaîne seq/hash valide, lecture par sujet", async () => {
    const fake = new FakeTrustDatabasePort();
    const store = createPostgresTrustStore(fake);
    const statement = makeStatement("stmt-1");

    const committed = await store.appendStatement(statement, [
      intent("trust.statement.recorded", { statementId: "stmt-1" }),
    ]);

    expect(committed).toHaveLength(1);
    expect(committed[0]).toMatchObject({
      seq: 1,
      prevHash: "0".repeat(64),
      type: "trust.statement.recorded",
      actorId: "actor-1",
      correlationId: "corr-1",
      refs: { statementId: "stmt-1" },
    });
    expect(committed[0]!.hash).toMatch(/^[0-9a-f]{64}$/);

    const read = await store.getStatement("stmt-1");
    expect(read).toEqual(statement);
    expect(await store.getStatement("missing")).toBeNull();
    expect(await store.listStatementsBySubject(SUBJECT)).toEqual([statement]);
    expect(await store.listStatementsBySubject(OTHER_SUBJECT)).toEqual([]);
    expect(await store.verifyChain()).toBe(true);
  });

  it("verrou advisory : première instruction de chaque transaction", async () => {
    const fake = new FakeTrustDatabasePort();
    const store = createPostgresTrustStore(fake);
    await store.appendStatement(makeStatement("stmt-1"), [
      intent("trust.statement.recorded", { statementId: "stmt-1" }),
    ]);
    await store.appendBatch([
      intent("trust.statement.recorded", { statementId: "batch-1" }, "corr-2"),
    ]);
    expect(fake.txFirstStatementWasLock.length).toBeGreaterThanOrEqual(2);
    expect(fake.txFirstStatementWasLock.every(Boolean)).toBe(true);
  });

  it("appendBatch : continue la chaîne depuis la tête persistée", async () => {
    const fake = new FakeTrustDatabasePort();
    const store = createPostgresTrustStore(fake);
    await store.appendStatement(makeStatement("stmt-1"), [
      intent("trust.statement.recorded", { statementId: "stmt-1" }),
    ]);
    const batch = await store.appendBatch([
      intent("trust.challenge.raised", { statementId: "stmt-1", challengeId: "ch-1" }, "corr-2"),
      intent("trust.challenge.resolved", { statementId: "stmt-1", challengeId: "ch-1" }, "corr-3"),
    ]);
    expect(batch.map((e) => e.seq)).toEqual([2, 3]);
    expect(batch[0]!.prevHash).toBe((await store.journal())[0]!.hash);
    expect(batch[1]!.prevHash).toBe(batch[0]!.hash);
    expect(await store.verifyChain()).toBe(true);
  });

  it("doublon de statement : refus, zéro écriture ajoutée", async () => {
    const fake = new FakeTrustDatabasePort();
    const store = createPostgresTrustStore(fake);
    const statement = makeStatement("stmt-1");
    await store.appendStatement(statement, [
      intent("trust.statement.recorded", { statementId: "stmt-1" }),
    ]);
    const journalLength = (await store.journal()).length;

    await expect(
      store.appendStatement(statement, [
        intent("trust.statement.recorded", { statementId: "stmt-1" }, "corr-dup"),
      ]),
    ).rejects.toThrowError(TrustServiceError);
    await expect(
      store.appendStatement(statement, [
        intent("trust.statement.recorded", { statementId: "stmt-1" }, "corr-dup"),
      ]),
    ).rejects.toThrow(/already exists/);
    expect((await store.journal()).length).toBe(journalLength);
    expect(await store.verifyChain()).toBe(true);
  });

  it("challenge : statement inconnu refusé sans écriture ; cycle raise/resolve ; double résolution refusée", async () => {
    const fake = new FakeTrustDatabasePort();
    const store = createPostgresTrustStore(fake);

    await expect(
      store.appendChallenge(makeChallenge("ch-x", "missing"), [
        intent("trust.challenge.raised", { statementId: "missing", challengeId: "ch-x" }),
      ]),
    ).rejects.toThrow(/statement not found/);
    expect(await store.journal()).toHaveLength(0);

    await store.appendStatement(makeStatement("stmt-1"), [
      intent("trust.statement.recorded", { statementId: "stmt-1" }),
    ]);
    await store.appendChallenge(makeChallenge("ch-1", "stmt-1"), [
      intent("trust.challenge.raised", { statementId: "stmt-1", challengeId: "ch-1" }, "corr-2"),
    ]);
    expect(await store.listChallengesForStatement("stmt-1")).toEqual([
      makeChallenge("ch-1", "stmt-1"),
    ]);

    const resolution = {
      outcome: "rejected" as const,
      resolvedBy: "judge-1",
      resolvedAt: NOW_ISO,
    };
    await store.resolveChallenge("ch-1", resolution, [
      intent("trust.challenge.resolved", { statementId: "stmt-1", challengeId: "ch-1" }, "corr-3"),
    ]);
    expect(await store.listChallengesForStatement("stmt-1")).toEqual([
      { ...makeChallenge("ch-1", "stmt-1"), resolution },
    ]);
    expect(await store.verifyChain()).toBe(true);

    const journalLength = (await store.journal()).length;
    await expect(
      store.resolveChallenge("ch-1", resolution, [
        intent("trust.challenge.resolved", { statementId: "stmt-1", challengeId: "ch-1" }, "corr-4"),
      ]),
    ).rejects.toThrow(/already resolved/);
    await expect(
      store.resolveChallenge("unknown", resolution, [
        intent("trust.challenge.resolved", { statementId: "stmt-1", challengeId: "unknown" }, "corr-5"),
      ]),
    ).rejects.toThrow(/challenge not found/);
    expect((await store.journal()).length).toBe(journalLength);
  });

  it("rollback SIMULÉ : échec injecté à l'insert du journal annule le statement (staging jeté)", async () => {
    const fake = new FakeTrustDatabasePort();
    const store = createPostgresTrustStore(fake);
    fake.failNextJournalInsert = true;

    await expect(
      store.appendStatement(makeStatement("stmt-1"), [
        intent("trust.statement.recorded", { statementId: "stmt-1" }),
      ]),
    ).rejects.toThrow(/injected failure/);

    expect(await store.getStatement("stmt-1")).toBeNull();
    expect(await store.journal()).toEqual([]);
  });

  it("concurrence SIMULÉE : Promise.all d'append -> seq uniques 1..N, chaîne valide", async () => {
    const fake = new FakeTrustDatabasePort();
    const store = createPostgresTrustStore(fake);
    const ids = ["c-1", "c-2", "c-3", "c-4", "c-5"];

    const results = await Promise.all(
      ids.map((id) =>
        store.appendStatement(makeStatement(id), [
          intent("trust.statement.recorded", { statementId: id }, `corr-${id}`),
        ]),
      ),
    );

    const seqs = results.flatMap((entries) => entries.map((e) => e.seq)).sort((a, b) => a - b);
    expect(seqs).toEqual([1, 2, 3, 4, 5]);
    expect(await store.verifyChain()).toBe(true);
    expect((await store.journal()).map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
  });

  it("verifyChain détecte une altération d'une ligne persistée", async () => {
    const fake = new FakeTrustDatabasePort();
    const store = createPostgresTrustStore(fake);
    await store.appendStatement(makeStatement("stmt-1"), [
      intent("trust.statement.recorded", { statementId: "stmt-1" }),
    ]);
    expect(await store.verifyChain()).toBe(true);

    fake.tables.journal[0]!["actor_id"] = "tampered";
    const restarted = createPostgresTrustStore(fake);
    expect(await restarted.verifyChain()).toBe(false);
  });

  it("composition service + store Postgres (faux port) : record/evaluate de bout en bout", async () => {
    const fake = new FakeTrustDatabasePort();
    const service = createTrustService(createPostgresTrustStore(fake));
    const statement = await service.recordStatement(
      {
        subject: SUBJECT,
        kind: "author-verified",
        claimedBy: "verifier-1",
        evidence: makeStatement("unused").evidence,
        observedAt: "2026-12-01T00:00:00.000Z",
        provenance: { source: "solara", contextRef: "card/card-1", tenantId: "tenant-1" },
      },
      { actorId: "actor-1", now: new Date(NOW_ISO), correlationId: "corr-svc" },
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
    expect(result.statementIds).toEqual([statement.id]);
    expect(result.indicators).toEqual({ authorVerified: true });
  });
});
