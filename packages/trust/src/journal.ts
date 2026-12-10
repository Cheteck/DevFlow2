/**
 * @mosaix/trust — journal append-only et port de persistance (ADR-0053, lot 2).
 *
 * Formes du journal, chaînage d'empreintes (sha256 sur forme canonique à
 * clés triées récursivement) et interface `TrustStore`. Les formes Trust
 * métier vivent dans `@mosaix/contracts` ; ce module ne dépend que de
 * `node:crypto` natif en plus des contrats.
 */

import { createHash } from "node:crypto";

import type {
  ActorReference,
  TrustChallenge,
  TrustChallengeResolution,
  TrustStatement,
} from "@mosaix/contracts";

/**
 * Contexte d'une opération de mutation : acteur attribué, horodatage
 * injecté (aucun port horloge) et `correlationId` de traçabilité.
 * `correlationId` doit être non vide sur toute mutation (fail-fast).
 */
export interface OperationContext {
  readonly actorId: string;
  readonly now: Date;
  readonly correlationId: string;
}

/** Types d'événements du journal Trust (ADR-0053 §4). */
export type TrustJournalEventType =
  | "trust.statement.recorded"
  | "trust.challenge.raised"
  | "trust.challenge.resolved"
  | "trust.statement.superseded";

/** Références portées par une entrée de journal. */
export interface TrustJournalRefs {
  readonly statementId?: string;
  readonly challengeId?: string;
  readonly supersedesId?: string;
  readonly correctedToId?: string;
}

/**
 * Intention d'entrée de journal : tout ce qui ne dépend pas de la position
 * dans la chaîne. `seq`, `prevHash` et `hash` sont attribués par le store
 * au moment du commit, dans une seule opération atomique.
 */
export interface TrustJournalIntent {
  readonly type: TrustJournalEventType;
  readonly actorId: string;
  /** ISO 8601 dérivé de `OperationContext.now`. */
  readonly at: string;
  readonly correlationId: string;
  readonly refs: TrustJournalRefs;
}

/** Entrée de journal committée : intention + position chaînée. */
export interface TrustJournalEntry extends TrustJournalIntent {
  readonly seq: number;
  readonly prevHash: string;
  readonly hash: string;
}

/**
 * Port de notification des entrées committées. Notifié APRÈS commit :
 * un échec n'entraîne ni rollback ni perte du journal (voir le service).
 */
export interface TrustEventPublisher {
  publish(entry: TrustJournalEntry): Promise<void> | void;
}

/** Erreur de refus du service Trust : messages précis, aucune écriture partielle. */
export class TrustServiceError extends Error {
  readonly name = "TrustServiceError";

  constructor(message: string) {
    super(message);
    this.name = "TrustServiceError";
  }
}

/** `prevHash` de la première entrée du journal (genèse). */
export const GENESIS_PREV_HASH = "0".repeat(64);

/**
 * Sérialisation canonique déterministe : clés d'objets triées récursivement,
 * propriétés `undefined` omises (comme `JSON.stringify`), tableaux dans
 * l'ordre. Deux valeurs égales construites avec des ordres de clés
 * différents produisent la même chaîne — donc la même empreinte.
 */
export function canonicalStringify(value: unknown): string {
  if (value === null || value === undefined) {
    return "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const parts = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalStringify(record[key])}`);
    return `{${parts.join(",")}}`;
  }
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return JSON.stringify(value);
  }
  return "null";
}

/** `sha256(prevHash + canonicalStringify(entrySansHash))` en hexadécimal. */
export function hashJournalEntry(
  prevHash: string,
  entryWithoutHash: Omit<TrustJournalEntry, "hash">,
): string {
  return createHash("sha256")
    .update(prevHash + canonicalStringify(entryWithoutHash))
    .digest("hex");
}

/**
 * Enchaîne un batch d'intentions depuis une tête de chaîne donnée
 * (`headSeq` = dernier `seq` committé, 0 si journal vide ; `headPrevHash`
 * = dernier `hash` committé, {@link GENESIS_PREV_HASH} si vide). Pur et
 * sans I/O : les adapters appellent ce helper DANS leur transaction,
 * après lecture de la tête sous verrou, puis persistent les entrées
 * retournées dans la même transaction. Sémantique identique à celle de
 * l'adapter mémoire (`trust-store.ts`).
 */
export function chainJournalIntents(
  intents: readonly TrustJournalIntent[],
  headSeq: number,
  headPrevHash: string,
): TrustJournalEntry[] {
  let seq = headSeq;
  let prevHash = headPrevHash;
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

/**
 * Port de persistance Trust : toutes les méthodes sont asynchrones et les
 * mutations sont atomiques.
 *
 * `appendBatch` attribue `seq`/`prevHash`/`hash` à toutes les entrées dans
 * une seule opération atomique de l'implémentation (pour l'adapter mémoire :
 * une seule section critique sans `await` entre la lecture du `prevHash`
 * courant et les appends). Les méthodes `appendStatement`,
 * `appendChallenge` et `resolveChallenge` committent la mutation métier et
 * son batch de journal dans la même opération : tout ou rien. Un refus
 * (doublon, challenge inconnu ou déjà résolu…) n'écrit rien et rejette la
 * promesse retournée.
 */
export interface TrustStore {
  appendBatch(
    intents: readonly TrustJournalIntent[],
  ): Promise<TrustJournalEntry[]>;
  appendStatement(
    statement: TrustStatement,
    intents: readonly TrustJournalIntent[],
  ): Promise<TrustJournalEntry[]>;
  appendChallenge(
    challenge: TrustChallenge,
    intents: readonly TrustJournalIntent[],
  ): Promise<TrustJournalEntry[]>;
  resolveChallenge(
    challengeId: string,
    resolution: TrustChallengeResolution,
    intents: readonly TrustJournalIntent[],
  ): Promise<TrustJournalEntry[]>;
  getStatement(id: string): Promise<TrustStatement | null>;
  listStatementsBySubject(
    subject: ActorReference,
  ): Promise<readonly TrustStatement[]>;
  listChallengesForStatement(
    statementId: string,
  ): Promise<readonly TrustChallenge[]>;
  journal(): Promise<readonly TrustJournalEntry[]>;
  verifyChain(): Promise<boolean>;
}
