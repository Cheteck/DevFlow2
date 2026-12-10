/**
 * @mosaix/trust — adaptateur PostgreSQL du port `TrustStore` (ADR-0053, lot 3 phase 2).
 *
 * Patron `@mosaix/orm` (cf. `postgres-social-repository` de Solara et
 * `token-store-postgres` pour `withCapabilities`) : les seuls points
 * touchant le `DatabasePort` sont la fabrique {@link createPostgresTrustStore}
 * et la transaction. Toutes les mutations passent par
 * `Repository.transactionWith` sur les repositories des trois tables —
 * aucune détection structurelle, aucun SQL métier hors le verrou advisory
 * du journal.
 *
 * Atomicité : chaque mutation ouvre UNE transaction `DatabasePort`
 * (via `transactionWith`, connexion dédiée). Premier acte dans la
 * transaction, AVANT toute lecture de tête du journal : le verrou
 * consultatif transactionnel global
 * `SELECT pg_advisory_xact_lock(<clé dédiée trust-journal>)` sur la
 * connexion transactionnelle. Sous ce verrou, la tête (`max seq`,
 * `prev_hash`) est lue, le batch est chaîné ({@link chainJournalIntents}),
 * puis inserts métier ET entrées de journal sont écrits dans la MÊME
 * transaction : tout-ou-rien, zéro écriture partielle. Le verrou est
 * relâché par le COMMIT/ROLLBACK (`pg_advisory_xact_lock` = portée
 * transaction). Deux appends concurrents se sérialisent donc sur le
 * serveur PostgreSQL : `seq` uniques et contigus, chaîne valide.
 *
 * Lectures et `verifyChain` relisent les lignes persistées et
 * recalculent la chaîne : une altération en base est détectée.
 * `resolveChallenge` relit le challenge DANS la transaction (sous
 * verrou) et n'écrit que la colonne `resolution` — refus sans écriture
 * si le challenge est inconnu ou déjà résolu.
 *
 * Dates : `timestamptz` ↔ chaînes ISO du contrat par conversion explicite
 * bornée ({@link toIsoString}) — une valeur illisible est conservée
 * verbatim plutôt que réécrite, pour que `verifyChain` détecte
 * l'altération au lieu de la masquer.
 */

import { Model, Repository } from "@mosaix/orm";
import type { DatabaseConnection, DatabasePort } from "@mosaix/ports-database";

import type {
  ActorReference,
  TrustChallenge,
  TrustChallengeResolution,
  TrustStatement,
} from "@mosaix/contracts";

import {
  GENESIS_PREV_HASH,
  TrustServiceError,
  chainJournalIntents,
  hashJournalEntry,
} from "../journal.js";
import type {
  TrustJournalEntry,
  TrustJournalIntent,
  TrustJournalRefs,
  TrustStore,
} from "../journal.js";

/**
 * Clé fixe dédiée du verrou consultatif transactionnel du journal Trust
 * (`pg_advisory_xact_lock`). Ne collisionne ni avec la clé du verrou de
 * migration des adapters (1104) ni, par construction, avec un autre
 * verrou applicatif : elle est propre au journal Trust.
 */
export const TRUST_JOURNAL_LOCK_KEY = 727_003_001;

class TrustStatementRow extends Model {
  static tableName = "trust.statements";
  static override casts = {
    evidence: "json",
    provenance: "json",
    observed_at: "date",
    expires_at: "date",
  } as const;
}

class TrustChallengeRow extends Model {
  static tableName = "trust.challenges";
  static override casts = {
    raised_at: "date",
    resolution: "json",
  } as const;
}

class TrustJournalRow extends Model {
  static tableName = "trust.journal";
  static override primaryKey = "seq";
  static override casts = {
    seq: "number",
    at: "date",
    refs: "json",
  } as const;
}

interface TrustTxRepos {
  readonly tx: DatabaseConnection;
  readonly statements: Repository<TrustStatementRow>;
  readonly challenges: Repository<TrustChallengeRow>;
  readonly journal: Repository<TrustJournalRow>;
}

function toRecord(value: unknown): Record<string, unknown> {
  return (
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {}
  );
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

/**
 * Conversion bornée `timestamptz`/driver → ISO 8601 du contrat.
 * `Date` valide → `toISOString()` ; chaîne parsable → forme ISO
 * canonique ; toute autre valeur illisible est retournée verbatim
 * (jamais réécrite silencieusement) afin que `verifyChain` la détecte.
 */
function toIsoString(value: unknown): string {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  }
  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return value === null || value === undefined ? "" : String(value);
}

function toSeq(value: unknown): number {
  const seq = typeof value === "bigint" ? Number(value) : Number(value);
  return Number.isSafeInteger(seq) && seq >= 0 ? seq : 0;
}

/** JSONB peut revenir objet (driver pg) ou chaîne (autres drivers) : les deux formes sont acceptées, jamais inventées. */
function asJsonValue<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

function statementRecord(statement: TrustStatement): Record<string, unknown> {
  return {
    id: statement.id,
    subject_namespace: statement.subject.namespace,
    subject_type: statement.subject.type,
    subject_id: statement.subject.id,
    kind: statement.kind,
    claimed_by: statement.claimedBy,
    evidence: statement.evidence,
    observed_at: statement.observedAt,
    expires_at: statement.expiresAt ?? null,
    provenance: statement.provenance,
    supersedes_id: statement.supersedesId ?? null,
  };
}

function rowToStatement(raw: Record<string, unknown>): TrustStatement {
  const expiresAt = raw["expires_at"];
  const supersedesId = raw["supersedes_id"];
  return {
    id: asString(raw["id"]),
    subject: {
      namespace: asString(raw["subject_namespace"]),
      type: asString(raw["subject_type"]),
      id: asString(raw["subject_id"]),
    },
    kind: asString(raw["kind"]),
    claimedBy: asString(raw["claimed_by"]),
    evidence: asJsonValue(raw["evidence"], []),
    observedAt: toIsoString(raw["observed_at"]),
    ...(expiresAt !== null && expiresAt !== undefined
      ? { expiresAt: toIsoString(expiresAt) }
      : {}),
    provenance: asJsonValue(raw["provenance"], {
      source: "",
      contextRef: "",
      tenantId: "",
    }),
    ...(typeof supersedesId === "string" && supersedesId.length > 0
      ? { supersedesId }
      : {}),
  };
}

function challengeRecord(challenge: TrustChallenge): Record<string, unknown> {
  return {
    id: challenge.id,
    statement_id: challenge.statementId,
    raised_by: challenge.raisedBy,
    reason: challenge.reason,
    raised_at: challenge.raisedAt,
    resolution: challenge.resolution ?? null,
  };
}

function rowToChallenge(raw: Record<string, unknown>): TrustChallenge {
  const resolution = raw["resolution"];
  return {
    id: asString(raw["id"]),
    statementId: asString(raw["statement_id"]),
    raisedBy: asString(raw["raised_by"]),
    reason: asString(raw["reason"]),
    raisedAt: toIsoString(raw["raised_at"]),
    ...(resolution !== null && resolution !== undefined
      ? {
          resolution: asJsonValue<TrustChallengeResolution>(
            resolution,
            resolution as TrustChallengeResolution,
          ),
        }
      : {}),
  };
}

function journalEntryRecord(entry: TrustJournalEntry): Record<string, unknown> {
  return {
    seq: entry.seq,
    prev_hash: entry.prevHash,
    hash: entry.hash,
    type: entry.type,
    actor_id: entry.actorId,
    at: entry.at,
    correlation_id: entry.correlationId,
    refs: entry.refs,
  };
}

function rowToJournalEntry(raw: Record<string, unknown>): TrustJournalEntry {
  const refs = asJsonValue<Record<string, unknown>>(raw["refs"], {});
  return {
    seq: toSeq(raw["seq"]),
    prevHash: asString(raw["prev_hash"]),
    hash: asString(raw["hash"]),
    type: asString(raw["type"]) as TrustJournalEntry["type"],
    actorId: asString(raw["actor_id"]),
    at: toIsoString(raw["at"]),
    correlationId: asString(raw["correlation_id"]),
    // Toutes les clés persistées sont conservées : en perdre une
    // masquerait une altération du JSONB au lieu de la détecter.
    refs: refs as TrustJournalRefs,
  };
}

export class PostgresTrustStore implements TrustStore {
  private readonly db: DatabasePort;
  private readonly statementsRepo: Repository<TrustStatementRow>;
  private readonly challengesRepo: Repository<TrustChallengeRow>;
  private readonly journalRepo: Repository<TrustJournalRow>;

  constructor(db: DatabasePort) {
    this.db = PostgresTrustStore.withCapabilities(db);
    this.statementsRepo = new Repository<TrustStatementRow>(
      this.db,
      TrustStatementRow,
      "trust.statements",
      "id",
    );
    this.challengesRepo = new Repository<TrustChallengeRow>(
      this.db,
      TrustChallengeRow,
      "trust.challenges",
      "id",
    );
    this.journalRepo = new Repository<TrustJournalRow>(
      this.db,
      TrustJournalRow,
      "trust.journal",
      "seq",
    );
  }

  /**
   * The DatabasePort contract always carries `capabilities` (the Repository
   * derives its dialect from it); this fallback only keeps minimal test
   * doubles exposing query/execute working, as they did with hand-written
   * SQL (patron `token-store-postgres`). A port that DECLARES another
   * dialect is refused loudly: `pg_advisory_xact_lock` is PostgreSQL-only
   * and must never be silently skipped.
   */
  private static withCapabilities(db: DatabasePort): DatabasePort {
    if (db.capabilities?.dialect) {
      if (db.capabilities.dialect !== "postgres") {
        throw new TrustServiceError(
          `PostgresTrustStore refused: dialect "${db.capabilities.dialect}" is not postgres (pg_advisory_xact_lock unavailable)`,
        );
      }
      return db;
    }
    return {
      capabilities: {
        dialect: "postgres",
        transactions: true,
        lock: { distributed: false, processSafe: true, runtimeSafe: true },
      },
      query: (sql, params) => db.query(sql, params),
      execute: (sql, params) => db.execute(sql, params),
      transaction: (fn) => db.transaction(fn),
      acquireMigrationLock: () => db.acquireMigrationLock(),
    };
  }

  /**
   * Une transaction par mutation ; premier acte : le verrou consultatif
   * transactionnel du journal, AVANT toute lecture de tête.
   */
  private async withJournalTransaction<R>(
    fn: (repos: TrustTxRepos) => Promise<R>,
  ): Promise<R> {
    return this.statementsRepo.transactionWith(async (repoFor, tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(${TRUST_JOURNAL_LOCK_KEY})`);
      return fn({
        tx,
        statements: repoFor(TrustStatementRow, "trust.statements", "id"),
        challenges: repoFor(TrustChallengeRow, "trust.challenges", "id"),
        journal: repoFor(TrustJournalRow, "trust.journal", "seq"),
      });
    });
  }

  /** Tête de chaîne courante — à lire UNIQUEMENT sous le verrou du journal. */
  private async readJournalHead(
    journal: Repository<TrustJournalRow>,
  ): Promise<{ seq: number; prevHash: string }> {
    const rows = await journal.executeQuery(
      journal.query().orderBy("seq", "DESC").limit(1),
    );
    const first = rows[0] as unknown;
    if (first === undefined) {
      return { seq: 0, prevHash: GENESIS_PREV_HASH };
    }
    const row = toRecord(first);
    return {
      seq: toSeq(row["seq"]),
      // La tête chaînée est le HASH de la dernière entrée committée
      // (c'est lui qui devient le `prevHash` du batch suivant).
      prevHash: asString(row["hash"], GENESIS_PREV_HASH),
    };
  }

  private async insertJournalEntries(
    journal: Repository<TrustJournalRow>,
    entries: readonly TrustJournalEntry[],
  ): Promise<void> {
    for (const entry of entries) {
      await journal.create(journalEntryRecord(entry));
    }
  }

  private async statementExists(
    statements: Repository<TrustStatementRow>,
    id: string,
  ): Promise<boolean> {
    const rows = await statements.executeQuery(
      statements.query().where("id", "=", id).limit(1),
    );
    return rows.length > 0;
  }

  private async challengeExists(
    challenges: Repository<TrustChallengeRow>,
    id: string,
  ): Promise<boolean> {
    const rows = await challenges.executeQuery(
      challenges.query().where("id", "=", id).limit(1),
    );
    return rows.length > 0;
  }

  async appendBatch(
    intents: readonly TrustJournalIntent[],
  ): Promise<TrustJournalEntry[]> {
    return this.withJournalTransaction(async ({ journal }) => {
      const head = await this.readJournalHead(journal);
      const committed = chainJournalIntents(intents, head.seq, head.prevHash);
      await this.insertJournalEntries(journal, committed);
      return committed;
    });
  }

  async appendStatement(
    statement: TrustStatement,
    intents: readonly TrustJournalIntent[],
  ): Promise<TrustJournalEntry[]> {
    return this.withJournalTransaction(async ({ statements, journal }) => {
      if (await this.statementExists(statements, statement.id)) {
        throw new TrustServiceError(
          `Trust statement refused: statement already exists: ${statement.id}`,
        );
      }
      const head = await this.readJournalHead(journal);
      const committed = chainJournalIntents(intents, head.seq, head.prevHash);
      // La PK `trust.statements.id` reste le garde-fou final : un doublon
      // concurrent hors verrou coopératif fait échouer l'INSERT, et la
      // transaction rollback en entier (zéro écriture partielle).
      await statements.create(statementRecord(statement));
      await this.insertJournalEntries(journal, committed);
      return committed;
    });
  }

  async appendChallenge(
    challenge: TrustChallenge,
    intents: readonly TrustJournalIntent[],
  ): Promise<TrustJournalEntry[]> {
    return this.withJournalTransaction(async ({ statements, challenges, journal }) => {
      if (await this.challengeExists(challenges, challenge.id)) {
        throw new TrustServiceError(
          `Trust challenge refused: challenge already exists: ${challenge.id}`,
        );
      }
      if (!(await this.statementExists(statements, challenge.statementId))) {
        throw new TrustServiceError(
          `Trust challenge refused: statement not found: ${challenge.statementId}`,
        );
      }
      const head = await this.readJournalHead(journal);
      const committed = chainJournalIntents(intents, head.seq, head.prevHash);
      await challenges.create(challengeRecord(challenge));
      await this.insertJournalEntries(journal, committed);
      return committed;
    });
  }

  async resolveChallenge(
    challengeId: string,
    resolution: TrustChallengeResolution,
    intents: readonly TrustJournalIntent[],
  ): Promise<TrustJournalEntry[]> {
    return this.withJournalTransaction(async ({ challenges, journal }) => {
      const rows = await challenges.executeQuery(
        challenges.query().where("id", "=", challengeId).limit(1),
      );
      const existingRow = rows[0] as unknown;
      if (existingRow === undefined) {
        throw new TrustServiceError(
          `Trust challenge resolution refused: challenge not found: ${challengeId}`,
        );
      }
      const existing = rowToChallenge(toRecord(existingRow));
      if (existing.resolution !== undefined) {
        throw new TrustServiceError(
          `Trust challenge resolution refused: challenge already resolved: ${challengeId}`,
        );
      }
      const head = await this.readJournalHead(journal);
      const committed = chainJournalIntents(intents, head.seq, head.prevHash);
      // Seule la colonne `resolution` est mise à jour — jamais les autres.
      const updated = await challenges.updateWhere(
        { id: challengeId },
        { resolution },
      );
      if (updated === 0) {
        throw new TrustServiceError(
          `Trust challenge resolution refused: challenge not found: ${challengeId}`,
        );
      }
      await this.insertJournalEntries(journal, committed);
      return committed;
    });
  }

  async getStatement(id: string): Promise<TrustStatement | null> {
    const rows = await this.statementsRepo.executeQuery(
      this.statementsRepo.query().where("id", "=", id).limit(1),
    );
    const first = rows[0] as unknown;
    return first === undefined ? null : rowToStatement(toRecord(first));
  }

  async listStatementsBySubject(
    subject: ActorReference,
  ): Promise<readonly TrustStatement[]> {
    const rows = await this.statementsRepo.executeQuery(
      this.statementsRepo
        .query()
        .where("subject_namespace", "=", subject.namespace)
        .where("subject_type", "=", subject.type)
        .where("subject_id", "=", subject.id)
        .orderBy("observed_at", "ASC")
        .orderBy("id", "ASC"),
    );
    return rows.map((row) =>
      rowToStatement(toRecord(row as unknown)),
    );
  }

  async listChallengesForStatement(
    statementId: string,
  ): Promise<readonly TrustChallenge[]> {
    const rows = await this.challengesRepo.executeQuery(
      this.challengesRepo
        .query()
        .where("statement_id", "=", statementId)
        .orderBy("raised_at", "ASC")
        .orderBy("id", "ASC"),
    );
    return rows.map((row) => rowToChallenge(toRecord(row as unknown)));
  }

  async journal(): Promise<readonly TrustJournalEntry[]> {
    const rows = await this.journalRepo.executeQuery(
      this.journalRepo.query().orderBy("seq", "ASC"),
    );
    return rows.map((row) => rowToJournalEntry(toRecord(row as unknown)));
  }

  async verifyChain(): Promise<boolean> {
    const entries = await this.journal();
    let prevHash = GENESIS_PREV_HASH;
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index]!;
      if (entry.seq !== index + 1) {
        return false;
      }
      if (entry.prevHash !== prevHash) {
        return false;
      }
      const { hash, ...withoutHash } = entry;
      if (hashJournalEntry(entry.prevHash, withoutHash) !== hash) {
        return false;
      }
      prevHash = entry.hash;
    }
    return true;
  }
}

/**
 * Fabrique de composition : seul point recevant le `DatabasePort` pour
 * construire l'adaptateur PostgreSQL du `TrustStore`. Aucun composition
 * root ne le consomme dans ce lot — l'appelant choisit explicitement
 * cet adapter (le `createTrustService` inchangé le compose tel quel).
 */
export function createPostgresTrustStore(db: DatabasePort): TrustStore {
  return new PostgresTrustStore(db);
}
