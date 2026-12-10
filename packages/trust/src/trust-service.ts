/**
 * @mosaix/trust — service Trust (ADR-0053, lot 2).
 *
 * Enregistrement de statements, contestations et corrections, évaluation
 * contextualisée sans score. Fail-fast : toute validation précède toute
 * écriture, chaque mutation métier et son batch de journal sont committés
 * ensemble par le `TrustStore`, et le publisher n'est notifié (et awaité)
 * qu'après commit (son échec ne rollback rien et ne perd pas le journal).
 *
 * Aucun port horloge : `now` vient toujours de `OperationContext` ou du
 * paramètre explicite de `evaluate`. Aucun score : l'évaluation produit
 * des indicateurs nommés, explicables (`ruleIds`, `statementIds`).
 */

import { randomUUID } from "node:crypto";

import type {
  ActorReference,
  TrustChallenge,
  TrustChallengeOutcome,
  TrustChallengeResolution,
  TrustContext,
  TrustEvaluationResult,
  TrustPolicy,
  TrustStatement,
} from "@mosaix/contracts";
import {
  collectSupersededIds,
  hasVerifiedEvidence,
  isStatementEligible,
} from "@mosaix/contracts";

import { TrustServiceError } from "./journal.js";
import type {
  OperationContext,
  TrustEventPublisher,
  TrustJournalEntry,
  TrustJournalIntent,
  TrustStore,
} from "./journal.js";
import { createTrustStore } from "./trust-store.js";

/** Entrée d'enregistrement : un `TrustStatement` sans `id` (généré par le service). */
export type NewTrustStatement = Omit<TrustStatement, "id">;

/** Entrée de contestation : statement ciblé et motif déclaré. */
export interface RaiseChallengeInput {
  readonly statementId: string;
  readonly reason: string;
}

/** Entrée de résolution : `correctedToId` est exigé ssi `outcome` vaut `"corrected"`. */
export interface ResolveChallengeInput {
  readonly outcome: TrustChallengeOutcome;
  readonly correctedToId?: string;
}

/** Dépendances optionnelles du service (notification post-commit uniquement). */
export interface TrustServiceDeps {
  readonly publisher?: TrustEventPublisher;
  readonly onPublishError?: (
    error: unknown,
    entry: TrustJournalEntry,
  ) => void;
}

/** Service Trust : mutations asynchrones fail-fast, évaluation en lecture seule. */
export interface TrustService {
  recordStatement(
    input: NewTrustStatement,
    ctx: OperationContext,
  ): Promise<TrustStatement>;
  raiseChallenge(
    input: RaiseChallengeInput,
    ctx: OperationContext,
  ): Promise<TrustChallenge>;
  resolveChallenge(
    challengeId: string,
    input: ResolveChallengeInput,
    ctx: OperationContext,
  ): Promise<TrustChallenge>;
  evaluate(
    policy: TrustPolicy,
    context: TrustContext,
    subject: ActorReference,
    now: Date,
  ): Promise<TrustEvaluationResult>;
}

function isNonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function assertCorrelationId(ctx: OperationContext): void {
  if (!isNonEmpty(ctx.correlationId)) {
    throw new TrustServiceError(
      "Trust mutation refused: correlationId must be a non-empty string",
    );
  }
}

function isSameSubject(a: ActorReference, b: ActorReference): boolean {
  return a.namespace === b.namespace && a.type === b.type && a.id === b.id;
}

function intent(
  type: TrustJournalIntent["type"],
  ctx: OperationContext,
  refs: TrustJournalIntent["refs"],
): TrustJournalIntent {
  return {
    type,
    actorId: ctx.actorId,
    at: ctx.now.toISOString(),
    correlationId: ctx.correlationId,
    refs,
  };
}

/**
 * Notification post-commit, entrée par entrée, awaitée séquentiellement
 * dans le flux de la mutation. Un échec synchrone ou un rejet asynchrone
 * du publisher est rapporté à `onPublishError` (si fourni) puis la
 * notification continue sur les entrées suivantes ; le journal committé
 * et le résultat de la mutation ne changent jamais. Un `onPublishError`
 * qui lève ne casse pas non plus le résultat.
 */
async function notifyPublisher(
  deps: TrustServiceDeps,
  committed: readonly TrustJournalEntry[],
): Promise<void> {
  if (deps.publisher === undefined) {
    return;
  }
  const report = (error: unknown, entry: TrustJournalEntry): void => {
    try {
      deps.onPublishError?.(error, entry);
    } catch {
      // Le gestionnaire d'erreur publisher ne doit jamais perdre le résultat committé.
    }
  };
  for (const entry of committed) {
    try {
      await deps.publisher.publish(entry);
    } catch (error) {
      report(error, entry);
    }
  }
}

/**
 * Localise un challenge et son statement via le journal et le store
 * (`TrustStore` n'expose pas de `getChallenge` : les entrées
 * `trust.challenge.raised` portent `challengeId` + `statementId`, puis
 * `listChallengesForStatement` retrouve l'objet courant).
 */
async function findChallenge(
  store: TrustStore,
  challengeId: string,
): Promise<{ challenge: TrustChallenge; statement: TrustStatement } | null> {
  let statementId: string | undefined;
  for (const entry of await store.journal()) {
    if (entry.type === "trust.challenge.raised" && entry.refs.challengeId === challengeId) {
      statementId = entry.refs.statementId;
      break;
    }
  }
  if (statementId === undefined) {
    return null;
  }
  const challenge = (await store.listChallengesForStatement(statementId)).find(
    (candidate) => candidate.id === challengeId,
  );
  const statement = await store.getStatement(statementId);
  if (challenge === undefined || statement === null) {
    return null;
  }
  return { challenge, statement };
}

/** Compose le service Trust sur un `TrustStore` donné (port de persistance). */
export function createTrustService(
  store: TrustStore,
  deps: TrustServiceDeps = {},
): TrustService {
  return {
    async recordStatement(input, ctx) {
      assertCorrelationId(ctx);
      if (!isNonEmpty(input.provenance?.tenantId)) {
        throw new TrustServiceError(
          "Trust statement refused: provenance.tenantId is required (non-empty string)",
        );
      }
      if (input.supersedesId !== undefined) {
        const superseded = await store.getStatement(input.supersedesId);
        if (superseded === null) {
          throw new TrustServiceError(
            `Trust statement refused: superseded statement not found: ${input.supersedesId}`,
          );
        }
        if (!isSameSubject(superseded.subject, input.subject)) {
          throw new TrustServiceError(
            `Trust statement refused: supersedesId ${input.supersedesId} subject mismatch`,
          );
        }
        if (superseded.provenance.tenantId !== input.provenance.tenantId) {
          throw new TrustServiceError(
            `Trust statement refused: supersedesId ${input.supersedesId} tenant mismatch`,
          );
        }
      }

      const statement: TrustStatement = { ...input, id: randomUUID() };
      const intents: TrustJournalIntent[] = [
        intent("trust.statement.recorded", ctx, { statementId: statement.id }),
      ];
      if (statement.supersedesId !== undefined) {
        intents.push(
          intent("trust.statement.superseded", ctx, {
            statementId: statement.id,
            supersedesId: statement.supersedesId,
          }),
        );
      }
      const committed = await store.appendStatement(statement, intents);
      await notifyPublisher(deps, committed);
      return statement;
    },

    async raiseChallenge(input, ctx) {
      assertCorrelationId(ctx);
      if ((await store.getStatement(input.statementId)) === null) {
        throw new TrustServiceError(
          `Trust challenge refused: statement not found: ${input.statementId}`,
        );
      }
      const challenge: TrustChallenge = {
        id: randomUUID(),
        statementId: input.statementId,
        raisedBy: ctx.actorId,
        reason: input.reason,
        raisedAt: ctx.now.toISOString(),
      };
      const committed = await store.appendChallenge(challenge, [
        intent("trust.challenge.raised", ctx, {
          statementId: challenge.statementId,
          challengeId: challenge.id,
        }),
      ]);
      await notifyPublisher(deps, committed);
      return challenge;
    },

    async resolveChallenge(challengeId, input, ctx) {
      assertCorrelationId(ctx);
      const found = await findChallenge(store, challengeId);
      if (found === null) {
        throw new TrustServiceError(
          `Trust challenge resolution refused: challenge not found: ${challengeId}`,
        );
      }
      const { challenge, statement } = found;
      if (challenge.resolution !== undefined) {
        throw new TrustServiceError(
          `Trust challenge resolution refused: challenge already resolved: ${challengeId}`,
        );
      }
      if (input.outcome !== "corrected" && input.correctedToId !== undefined) {
        throw new TrustServiceError(
          'Trust challenge resolution refused: correctedToId is only allowed when outcome is "corrected"',
        );
      }
      if (input.outcome === "corrected") {
        if (!isNonEmpty(input.correctedToId)) {
          throw new TrustServiceError(
            'Trust challenge resolution refused: outcome "corrected" requires a non-empty correctedToId',
          );
        }
        const corrected = await store.getStatement(input.correctedToId);
        if (corrected === null) {
          throw new TrustServiceError(
            `Trust challenge resolution refused: corrected statement not found: ${input.correctedToId}`,
          );
        }
        if (corrected.supersedesId !== challenge.statementId) {
          throw new TrustServiceError(
            `Trust challenge resolution refused: correctedToId ${input.correctedToId} does not supersede the challenged statement ${challenge.statementId}`,
          );
        }
        if (!isSameSubject(corrected.subject, statement.subject)) {
          throw new TrustServiceError(
            `Trust challenge resolution refused: correctedToId ${input.correctedToId} subject mismatch`,
          );
        }
        if (corrected.provenance.tenantId !== statement.provenance.tenantId) {
          throw new TrustServiceError(
            `Trust challenge resolution refused: correctedToId ${input.correctedToId} tenant mismatch`,
          );
        }
      }

      const resolution: TrustChallengeResolution = {
        outcome: input.outcome,
        resolvedBy: ctx.actorId,
        resolvedAt: ctx.now.toISOString(),
        ...(input.outcome === "corrected"
          ? { correctedToId: input.correctedToId }
          : {}),
      };
      const committed = await store.resolveChallenge(challengeId, resolution, [
        intent("trust.challenge.resolved", ctx, {
          statementId: challenge.statementId,
          challengeId,
          ...(input.outcome === "corrected"
            ? { correctedToId: input.correctedToId }
            : {}),
        }),
      ]);
      await notifyPublisher(deps, committed);
      return (
        (await store.listChallengesForStatement(challenge.statementId)).find(
          (candidate) => candidate.id === challengeId,
        ) ?? {
          ...challenge,
          resolution,
        }
      );
    },

    async evaluate(policy, context, subject, now) {
      const tenantStatements = (await store.listStatementsBySubject(subject)).filter(
        (statement) => statement.provenance.tenantId === context.tenantId,
      );
      const supersededIds = collectSupersededIds(tenantStatements);
      const challenges: TrustChallenge[] = [];
      for (const statement of tenantStatements) {
        challenges.push(
          ...(await store.listChallengesForStatement(statement.id)),
        );
      }
      const eligible = tenantStatements.filter((statement) =>
        isStatementEligible(statement, challenges, now, supersededIds),
      );

      const indicators: Record<string, unknown> = {};
      const ruleIds: string[] = [];
      const statementIds: string[] = [];
      for (const rule of policy.rules) {
        const matching = eligible.filter(
          (statement) =>
            rule.statementKinds === undefined ||
            rule.statementKinds.includes(statement.kind),
        );
        const counted =
          rule.requiresVerifiedEvidence === true
            ? matching.filter(hasVerifiedEvidence)
            : matching;
        if (counted.length === 0) {
          continue;
        }
        indicators[rule.indicator] = true;
        ruleIds.push(rule.id);
        for (const statement of counted) {
          if (!statementIds.includes(statement.id)) {
            statementIds.push(statement.id);
          }
        }
      }
      return { indicators, ruleIds, statementIds };
    },
  };
}

/**
 * Adapter mémoire EXPLICITE opt-in : compose le service sur un store en
 * mémoire volatil. Jamais sélectionné implicitement ailleurs dans ce lot —
 * un composition root choisit cet adapter en connaissance de cause.
 */
export function createInMemoryTrustService(
  deps: TrustServiceDeps = {},
): TrustService {
  return createTrustService(createTrustStore(), deps);
}
