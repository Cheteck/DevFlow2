/**
 * @server — Câblage des contributeurs d'anonymisation (S5).
 *
 * Le Shell n'émet aucun SQL vers les tables d'identité : Citadelle répond via
 * son service, Solara via son repository.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  DatabaseConnection,
  DatabasePort,
} from "@mosaix/ports-database";
import { registerAnonymizationContributors } from "./anonymization-wiring.js";
import {
  getSharedAuthComposition,
  resetSharedAuthComposition,
} from "../../bootstrap/auth-composition.js";
import {
  AnonymizationOrchestrator,
  clearAnonymizationContributors,
  listAnonymizationContributors,
} from "../shell/anonymization-orchestrator.js";

function fakeDb() {
  const statements: string[] = [];
  const query = async <T = Record<string, unknown>>(
    sql: string,
  ): Promise<T[]> => {
    statements.push(sql);
    return [];
  };
  const execute = async (sql: string): Promise<number> => {
    statements.push(sql);
    return 1;
  };
  const tx: DatabaseConnection = { query, execute };
  const db: DatabasePort = {
    capabilities: {
      dialect: "postgres",
      transactions: true,
      lock: { distributed: true, processSafe: true, runtimeSafe: true },
    },
    query,
    execute,
    transaction: async (fn) => fn(tx),
    acquireMigrationLock: async () => ({ release: async () => {} }),
  };
  return { statements, db };
}

afterEach(() => {
  clearAnonymizationContributors();
  resetSharedAuthComposition();
});

describe("registerAnonymizationContributors", () => {
  it("enregistre les contributeurs Citadelle et Solara", () => {
    const { db } = fakeDb();
    registerAnonymizationContributors(db);
    expect(listAnonymizationContributors()).toEqual(["citadelle", "solara"]);
  });

  it("révoque les sessions Citadelle après anonymisation du compte", async () => {
    const { db } = fakeDb();
    const revoke = vi.fn(async () => 2);
    registerAnonymizationContributors(db, {
      anonymizeCitadelleUser: async () => 1,
      revokeCitadelleSessions: revoke,
    });

    const result = await new AnonymizationOrchestrator(db).anonymizeUser("user-1");

    expect(revoke).toHaveBeenCalledWith("user-1");
    expect(result.details["citadelle.usersUpdated"]).toBe(1);
    expect(result.details["citadelle.sessionsRevoked"]).toBe(2);
  });

  it("un échec de révocation fait échouer le contributeur Citadelle", async () => {
    const { db } = fakeDb();
    registerAnonymizationContributors(db, {
      anonymizeCitadelleUser: async () => 1,
      revokeCitadelleSessions: async () => {
        throw new Error("session store indisponible");
      },
    });

    const result = await new AnonymizationOrchestrator(db).anonymizeUser("user-1");

    expect(result.success).toBe(false);
    expect(result.details["citadelleError"]).toContain("session store indisponible");
  });

  it("révoque tokens par session puis sessions, uniquement pour l'identité concernée", async () => {
    const sessions = new Map([
      ["s1", { id: "s1", identityId: "user-1" }],
      ["s2", { id: "s2", identityId: "user-1" }],
      ["s3", { id: "s3", identityId: "user-2" }],
    ]);
    const revokedTokenSessions: string[] = [];
    const sessionStore = {
      create: async () => {},
      get: async () => null,
      revoke: async (id: string) => { sessions.delete(id); },
      revokeAllForIdentity: async (identityId: string) => {
        for (const [id, s] of sessions) {
          if (s.identityId === identityId) sessions.delete(id);
        }
      },
      listActiveForIdentity: async (identityId: string) =>
        [...sessions.values()].filter((s) => s.identityId === identityId),
    };
    const tokenStore = {
      save: async () => {},
      findById: async () => null,
      revoke: async () => {},
      revokeAllForSession: async (sessionId: string) => {
        revokedTokenSessions.push(sessionId);
      },
    };
    getSharedAuthComposition({ sessionStore: sessionStore as never, tokenStore: tokenStore as never });

    const { db } = fakeDb();
    registerAnonymizationContributors(db, {
      anonymizeCitadelleUser: async () => 1,
      // revokeCitadelleSessions volontairement non injecté : chemin réel par défaut.
    });

    const result = await new AnonymizationOrchestrator(db).anonymizeUser("user-1");

    expect(revokedTokenSessions.sort()).toEqual(["s1", "s2"]);
    expect([...sessions.keys()]).toEqual(["s3"]);
    expect(result.details["citadelle.sessionsRevoked"]).toBe(2);
  });

  it("échec de révocation token : sessions intactes (reprenable), succès global faux", async () => {
    const sessions = new Map([
      ["s1", { id: "s1", identityId: "user-1" }],
      ["s2", { id: "s2", identityId: "user-1" }],
    ]);
    const sessionStore = {
      create: async () => {},
      get: async () => null,
      revoke: async (id: string) => { sessions.delete(id); },
      revokeAllForIdentity: vi.fn(async (identityId: string) => {
        for (const [id, s] of sessions) {
          if (s.identityId === identityId) sessions.delete(id);
        }
      }),
      listActiveForIdentity: async (identityId: string) =>
        [...sessions.values()].filter((s) => s.identityId === identityId),
    };
    const tokenStore = {
      save: async () => {},
      findById: async () => null,
      revoke: async () => {},
      revokeAllForSession: async (sessionId: string) => {
        if (sessionId === "s2") throw new Error("token store down");
      },
    };
    getSharedAuthComposition({ sessionStore: sessionStore as never, tokenStore: tokenStore as never });

    const { db } = fakeDb();
    registerAnonymizationContributors(db, {
      anonymizeCitadelleUser: async () => 1,
    });

    const result = await new AnonymizationOrchestrator(db).anonymizeUser("user-1");

    expect(result.success).toBe(false);
    expect(sessionStore.revokeAllForIdentity).not.toHaveBeenCalled();
    expect(sessions.size).toBe(2);
  });

  it("route l'anonymisation via les BACs, jamais via SQL d'identité du Shell", async () => {
    const { statements, db } = fakeDb();
    registerAnonymizationContributors(db);

    const result = await new AnonymizationOrchestrator(db).anonymizeUser("user-1");

    // Citadelle ne trouve pas l'utilisateur dans la base factice : échec
    // explicite du contributeur, mais Solara a bien traité ses données.
    expect(result.success).toBe(false);
    expect(result.contextsUpdated).toContain("solara");
    expect(statements.some((s) => s.includes('"solara"."posts"'))).toBe(true);
    // Aucune écriture d'identité émise par l'orchestrateur du Shell : Citadelle
    // passe par son repository (lectures comprises), Solara par le sien.
    expect(
      statements.some((s) => /UPDATE\s+("?identities"?|"?credentials"?)/i.test(s)),
    ).toBe(false);
    expect(
      statements.some((s) => /DELETE\s+FROM\s+"?(identities|credentials)/i.test(s)),
    ).toBe(false);
  });
});
