/**
 * @mosaix/trust — store mémoire du port `TrustStore` (ADR-0053, lot 2).
 *
 * Adapter mémoire EXPLICITE et opt-in : volatil, jamais sélectionné
 * implicitement ailleurs. L'implémentation interne reste synchrone : les
 * méthodes du port sont `async` (résolution immédiate, refus en rejet de
 * promesse) mais leur corps ne contient aucun `await` — les entrées et leur
 * chaînage sont calculés depuis l'état courant AVANT tout commit, puis la
 * mutation métier et les appends sont appliqués ensemble, dans la même
 * exécution synchrone — tout ou rien en mémoire.
 *
 * `journal()` résout vers le tableau interne (vue `readonly`) : les entrées
 * exposées sont des références vivantes, comme les statements stockés.
 * C'est un adapter de test/démonstration opt-in, pas une frontière
 * d'encapsulation forte ; `verifyChain()` détecte toute altération.
 */

import type {
  ActorReference,
  TrustChallenge,
  TrustStatement,
} from "@mosaix/contracts";

import {
  GENESIS_PREV_HASH,
  TrustServiceError,
  hashJournalEntry,
} from "./journal.js";
import type {
  TrustJournalEntry,
  TrustJournalIntent,
  TrustStore,
} from "./journal.js";

function isSameSubject(a: ActorReference, b: ActorReference): boolean {
  return a.namespace === b.namespace && a.type === b.type && a.id === b.id;
}

/** Crée un store mémoire vide, prêt à recevoir les mutations du service. */
export function createTrustStore(): TrustStore {
  const statements = new Map<string, TrustStatement>();
  const challenges = new Map<string, TrustChallenge>();
  const entries: TrustJournalEntry[] = [];

  // Pur : calcule le batch chaîné depuis la queue courante sans rien écrire.
  function buildEntries(
    intents: readonly TrustJournalIntent[],
  ): TrustJournalEntry[] {
    let seq = entries.length;
    let prevHash = entries.length > 0 ? entries[entries.length - 1].hash : GENESIS_PREV_HASH;
    return intents.map((intent) => {
      seq += 1;
      const withoutHash: Omit<TrustJournalEntry, "hash"> = {
        type: intent.type,
        actorId: intent.actorId,
        at: intent.at,
        correlationId: intent.correlationId,
        refs: { ...intent.refs },
        seq,
        prevHash,
      };
      const hash = hashJournalEntry(prevHash, withoutHash);
      const entry: TrustJournalEntry = { ...withoutHash, hash };
      prevHash = hash;
      return entry;
    });
  }

  return {
    async appendBatch(intents) {
      const committed = buildEntries(intents);
      entries.push(...committed);
      return committed;
    },

    async appendStatement(statement, intents) {
      if (statements.has(statement.id)) {
        throw new TrustServiceError(
          `Trust statement refused: statement already exists: ${statement.id}`,
        );
      }
      const committed = buildEntries(intents);
      statements.set(statement.id, statement);
      entries.push(...committed);
      return committed;
    },

    async appendChallenge(challenge, intents) {
      if (challenges.has(challenge.id)) {
        throw new TrustServiceError(
          `Trust challenge refused: challenge already exists: ${challenge.id}`,
        );
      }
      if (!statements.has(challenge.statementId)) {
        throw new TrustServiceError(
          `Trust challenge refused: statement not found: ${challenge.statementId}`,
        );
      }
      const committed = buildEntries(intents);
      challenges.set(challenge.id, challenge);
      entries.push(...committed);
      return committed;
    },

    async resolveChallenge(challengeId, resolution, intents) {
      const existing = challenges.get(challengeId);
      if (existing === undefined) {
        throw new TrustServiceError(
          `Trust challenge resolution refused: challenge not found: ${challengeId}`,
        );
      }
      if (existing.resolution !== undefined) {
        throw new TrustServiceError(
          `Trust challenge resolution refused: challenge already resolved: ${challengeId}`,
        );
      }
      const committed = buildEntries(intents);
      challenges.set(challengeId, { ...existing, resolution });
      entries.push(...committed);
      return committed;
    },

    async getStatement(id) {
      return statements.get(id) ?? null;
    },

    async listStatementsBySubject(subject) {
      return [...statements.values()].filter((statement) =>
        isSameSubject(statement.subject, subject),
      );
    },

    async listChallengesForStatement(statementId) {
      return [...challenges.values()].filter(
        (challenge) => challenge.statementId === statementId,
      );
    },

    async journal() {
      return entries;
    },

    async verifyChain() {
      let prevHash = GENESIS_PREV_HASH;
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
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
    },
  };
}

/**
 * Alias explicite de l'adapter mémoire (opt-in). Le service compose le
 * store via `createTrustStore` ; ce nom documente l'intention « mémoire »
 * pour les composition roots et les tests qui choisissent cet adapter.
 */
export const createInMemoryTrustStore: () => TrustStore = createTrustStore;
