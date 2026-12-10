/**
 * @server — Trust API wiring (ADR-0053 lot 4a) : fabrique mémoïsée par
 * DatabasePort (WeakMap), même patron que Solara/Portfolio. Les doubles
 * ne servent qu'à la construction (aucune requête émise).
 */
import { describe, expect, it } from "vitest";
import type {
  DatabaseCapabilities,
  DatabaseConnection,
  DatabasePort,
  Dialect,
  MigrationLock,
} from "@mosaix/ports-database";
import { buildTrustServices } from "./trust-api-wiring.js";

class FakeDatabasePort implements DatabasePort {
  readonly capabilities: DatabaseCapabilities;

  constructor(dialect: Dialect) {
    this.capabilities = {
      dialect,
      transactions: true,
      lock: { distributed: false, processSafe: true, runtimeSafe: true },
    };
  }

  async query<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<T[]> {
    void sql;
    void params;
    return [];
  }

  async execute(sql: string, params?: readonly unknown[]): Promise<number> {
    void sql;
    void params;
    return 0;
  }

  async transaction<T>(fn: (tx: DatabaseConnection) => Promise<T>): Promise<T> {
    return fn(this);
  }

  async acquireMigrationLock(): Promise<MigrationLock> {
    return { release: async () => undefined };
  }
}

describe("buildTrustServices", () => {
  it("mémoïse par DatabasePort : même base → même instance service", () => {
    const db = new FakeDatabasePort("postgres");
    const first = buildTrustServices(db);
    const second = buildTrustServices(db);

    expect(second).toBe(first);
    expect(second.service).toBe(first.service);
    expect(typeof first.service.recordStatement).toBe("function");
    expect(typeof first.service.raiseChallenge).toBe("function");
    expect(typeof first.service.resolveChallenge).toBe("function");
    expect(typeof first.service.evaluate).toBe("function");
  });

  it("bases différentes → services différents", () => {
    const a = buildTrustServices(new FakeDatabasePort("postgres"));
    const b = buildTrustServices(new FakeDatabasePort("postgres"));
    expect(b.service).not.toBe(a.service);
  });

  it("dialecte non-postgres déclaré → refus explicite du store PG", () => {
    expect(() => buildTrustServices(new FakeDatabasePort("sqlite"))).toThrow(
      /not postgres/,
    );
  });
});
