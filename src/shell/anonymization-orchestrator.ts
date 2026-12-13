import * as crypto from "node:crypto";
/**
 * @mosaix/shell — GDPR Right-to-be-Forgotten & Anonymization Orchestrator
 *
 * Le Shell coordonne, il n'anonymise pas les données des autres BACs : chaque
 * contexte enregistré fournit son propre contributeur et reste responsable
 * de ses tables. Seul le feed du Shell (`shell_feed`), propriété du Shell, est
 * traité ici.
 *
 * Fail-closed : un contributeur en échec rend `success: false` même si les
 * autres contextes ont abouti ; aucun contexte n'est déclaré mis à jour sans
 * avoir réellement répondu.
 */

import { ConsoleLogger } from "@mosaix/core";
import type { DatabasePort } from "@mosaix/ports-database";
import { QueryBuilder, type SQLDialect } from "@mosaix/orm";
import { initDatabase } from "./database-bootstrap.js";

export interface AnonymizationResult {
  userId: string;
  success: boolean;
  contextsUpdated: string[];
  anonymizedAt: string;
  details: Record<string, number | string>;
}

export interface AnonymizationRequestInfo {
  readonly userId: string;
  readonly pseudonym: string;
  readonly anonymizedAt: string;
}

export interface AnonymizationContributor {
  /** Nom stable du contexte (ex. "citadelle", "solara"). */
  readonly context: string;
  anonymize(
    request: AnonymizationRequestInfo,
  ): Promise<Record<string, number | string>>;
}

const logger = new ConsoleLogger("warn", {
  component: "AnonymizationOrchestrator",
});

const contributors = new Map<string, AnonymizationContributor>();

/** Enregistre (ou remplace) le contributeur d'un contexte. Idempotent par contexte. */
export function registerAnonymizationContributor(
  contributor: AnonymizationContributor,
): void {
  contributors.set(contributor.context, contributor);
}

/** Retire tous les contributeurs (tests, reboot partiel). */
export function clearAnonymizationContributors(): void {
  contributors.clear();
}

export function listAnonymizationContributors(): readonly string[] {
  return [...contributors.keys()];
}

export class AnonymizationOrchestrator {
  constructor(private readonly db?: DatabasePort) {}

  /**
   * Irreversibly anonymizes all personal identifiable information (PII)
   * associated with a user, through each registered BAC contributor, then
   * the Shell-owned feed.
   */
  async anonymizeUser(userId: string): Promise<AnonymizationResult> {
    const timestamp = new Date().toISOString();
    const pseudonym = `anonymized_${crypto.randomBytes(6).toString("hex")}`;
    const contextsUpdated: string[] = [];
    const details: Record<string, number | string> = {};
    let failed = false;

    const request: AnonymizationRequestInfo = { userId, pseudonym, anonymizedAt: timestamp };

    for (const contributor of contributors.values()) {
      try {
        const result = await contributor.anonymize(request);
        for (const [key, value] of Object.entries(result)) {
          details[`${contributor.context}.${key}`] = value;
        }
        contextsUpdated.push(contributor.context);
      } catch (err) {
        failed = true;
        details[`${contributor.context}Error`] = String(err);
        logger.error(
          `[AnonymizationOrchestrator] contributor ${contributor.context} failed:`,
          { error: err instanceof Error ? err.message : String(err) },
        );
      }
    }

    // Donnée propre au Shell : aucune autre table n'est touchée depuis ici.
    if (this.db) {
      try {
        const dialect: SQLDialect = this.db.capabilities?.dialect ?? "sqlite";
        const { sql, params } = QueryBuilder.table("shell_feed", dialect)
          .whereGroup((group) =>
            group.where("author", "=", userId).orWhere("author", "=", pseudonym),
          )
          .update({
            author: "Anonyme",
            content: "[Message supprimé conformément au RGPD]",
          })
          .toSQL();
        const feedChanges = await this.db.execute(sql, params);
        contextsUpdated.push("social_feed");
        details.feedItemsAnonymized = feedChanges;
      } catch (err) {
        failed = true;
        details.socialFeedError = String(err);
        logger.error("[AnonymizationOrchestrator] shell feed failed:", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (contributors.size === 0 && !this.db) {
      failed = true;
      details.error = "no anonymization contributor registered";
    }

    return {
      userId,
      success: !failed,
      contextsUpdated,
      anonymizedAt: timestamp,
      details,
    };
  }
}

let cachedOrchestrator: AnonymizationOrchestrator | undefined;

/**
 * Lazily-built orchestrator singleton — see `getFeedService()`: never bind
 * the database at import time, only on first use after env is loaded.
 * Explicit injection wins over the global cache (first call wins).
 */
export function getAnonymizationOrchestrator(
  db?: DatabasePort,
): AnonymizationOrchestrator {
  cachedOrchestrator ??= new AnonymizationOrchestrator(
    db ?? initDatabase().dbAdapter,
  );
  return cachedOrchestrator;
}
