/**
 * @mosaix/shell — Orchestration RGPD par contributeurs (S5).
 *
 * Le Shell coordonne ; chaque contexte anonymise ses propres données.
 * Un échec de contributeur rend le résultat global en échec, sans empêcher
 * les autres contextes de traiter.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AnonymizationOrchestrator,
  clearAnonymizationContributors,
  registerAnonymizationContributor,
  type AnonymizationRequestInfo,
} from "./anonymization-orchestrator.js";

afterEach(() => {
  clearAnonymizationContributors();
});

describe("orchestrateur d'anonymisation", () => {
  it("appelle chaque contributeur avec le même pseudonyme et agrège les détails", async () => {
    const seen: AnonymizationRequestInfo[] = [];
    registerAnonymizationContributor({
      context: "citadelle",
      async anonymize(request) {
        seen.push(request);
        return { usersUpdated: 1 };
      },
    });
    registerAnonymizationContributor({
      context: "solara",
      async anonymize(request) {
        seen.push(request);
        return { posts: 3 };
      },
    });

    const result = await new AnonymizationOrchestrator().anonymizeUser("user-1");

    expect(result.success).toBe(true);
    expect(result.contextsUpdated).toEqual(["citadelle", "solara"]);
    expect(result.details["citadelle.usersUpdated"]).toBe(1);
    expect(result.details["solara.posts"]).toBe(3);
    expect(seen).toHaveLength(2);
    expect(seen[0]!.pseudonym).toBe(seen[1]!.pseudonym);
    expect(seen[0]!.pseudonym).toMatch(/^anonymized_[0-9a-f]+$/);
  });

  it("un contributeur en échec rend success=false sans bloquer les autres", async () => {
    const ok = vi.fn(async () => ({ updated: 1 }));
    registerAnonymizationContributor({
      context: "cassé",
      async anonymize() {
        throw new Error("boom");
      },
    });
    registerAnonymizationContributor({ context: "solara", anonymize: ok });

    const result = await new AnonymizationOrchestrator().anonymizeUser("user-1");

    expect(ok).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(false);
    expect(result.contextsUpdated).toEqual(["solara"]);
    expect(result.details["casséError"]).toContain("boom");
  });

  it("sans contributeur ni base, l'opération échoue explicitement", async () => {
    const result = await new AnonymizationOrchestrator().anonymizeUser("user-1");
    expect(result.success).toBe(false);
    expect(result.contextsUpdated).toEqual([]);
    expect(result.details.error).toContain("no anonymization contributor");
  });

  it("anonymise uniquement le feed propre au Shell quand une base est fournie", async () => {
    const executed: Array<{ sql: string; params: unknown[] }> = [];
    const fakeDb = {
      execute: async (sql: string, params?: readonly unknown[]) => {
        executed.push({ sql, params: params ? [...params] : [] });
        return 2;
      },
    };

    const result = await new AnonymizationOrchestrator(
      fakeDb as never,
    ).anonymizeUser("user-1");

    expect(result.success).toBe(true);
    expect(result.contextsUpdated).toEqual(["social_feed"]);
    expect(result.details.feedItemsAnonymized).toBe(2);
    expect(executed).toHaveLength(1);
    expect(executed[0]!.sql).toContain("shell_feed");
    expect(executed[0]!.sql).not.toContain("identities");
  });
});
