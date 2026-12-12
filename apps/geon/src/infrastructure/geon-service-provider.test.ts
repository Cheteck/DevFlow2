import { describe, expect, it } from "vitest";
import { Container } from "@mosaix/sdk";
import { CommandBus } from "@mosaix/commands";
import type { DatabaseConnection, DatabasePort } from "@mosaix/ports-database";
import { GeonServiceProvider, type TracedNoopEventPort } from "./geon-service-provider.js";
import { GeonDomainService, type AuthorizationContext } from "../application/geon.service.js";
import { InvalidCoordinatesError, type UUID } from "../domain/types.js";

// ============================================================
// Fake DatabasePort (stateless: reads return no rows, writes
// are recorded). Modelled on postgres-repository.test.ts.
// ============================================================

function fakeDatabasePort(calls: string[]): DatabasePort {
  const connection: DatabaseConnection = {
    execute: async (sql) => {
      calls.push(sql);
      return 1;
    },
    query: async (sql): Promise<never[]> => {
      calls.push(sql);
      return [];
    },
  };
  return {
    capabilities: {
      dialect: "postgres",
      transactions: true,
      lock: { distributed: false, processSafe: true, runtimeSafe: true },
    },
    execute: connection.execute,
    query: connection.query,
    transaction: async (fn) => fn(connection),
    acquireMigrationLock: async () => ({ release: async () => {} }),
  };
}

const AUTH: AuthorizationContext = {
  userId: "user-1" as UUID,
  roles: [],
  permissions: [
    "geon:place:create:tenant",
    "geon:place:read:tenant",
    "geon:address:create:tenant",
    "geon:location:create:tenant",
    "geon:area:create:tenant",
  ],
  tenantId: "tenant-1" as UUID,
};

function makeCommandBus(): { bus: CommandBus; calls: string[] } {
  const calls: string[] = [];
  const container = new Container();
  new GeonServiceProvider({ databasePort: fakeDatabasePort(calls) }).register(container);
  return { bus: container.resolve<CommandBus>(CommandBus), calls };
}

// The internal bus is untyped at runtime: callers can hand any
// `unknown` input to a handler. Each handler must parse it
// (lot 8.2) before calling the service.
function execute(bus: CommandBus, commandName: string, input: unknown): Promise<unknown> {
  return bus.execute({ commandName, payload: { input, auth: AUTH } });
}

describe("GeonServiceProvider — CommandBus handlers (lot 8.2)", () => {
  it("rejects invalid input with InvalidCoordinatesError before reaching the service", async () => {
    const { bus, calls } = makeCommandBus();

    const invalidInputs: readonly (readonly [string, unknown])[] = [
      ["CreatePlace", { type: "cafe" }],
      ["CreateAddress", { type: "postal", isPrimary: true }],
      ["CreateArea", { name: "Zone", type: "circle", externalReferences: [] }],
      [
        "CreateLocation",
        {
          coordinates: { longitude: 3.0588, latitude: 91 },
          observedAt: "2026-01-01T00:00:00.000Z",
          source: "manual",
          privacyLevel: "public",
        },
      ],
    ];

    for (const [commandName, input] of invalidInputs) {
      await expect(execute(bus, commandName, input), commandName).rejects.toBeInstanceOf(
        InvalidCoordinatesError,
      );
    }
    expect(calls).toEqual([]);
  });

  it("creates an address through CreateAddress (parsed input reaches the service)", async () => {
    const { bus } = makeCommandBus();

    const result = await execute(bus, "CreateAddress", {
      type: "postal",
      isPrimary: true,
      status: "draft",
      locality: "Alger",
      countryCode: "dz",
    });

    expect(result).toMatchObject({ type: "postal", locality: "Alger", countryCode: "DZ" });
  });

  it("creates a location through CreateLocation", async () => {
    const { bus } = makeCommandBus();

    const result = await execute(bus, "CreateLocation", {
      coordinates: { longitude: 3.0588, latitude: 36.7538 },
      observedAt: "2026-01-01T00:00:00.000Z",
      source: "manual",
      privacyLevel: "public",
    });

    expect(result).toMatchObject({
      coordinates: { longitude: 3.0588, latitude: 36.7538 },
      privacyLevel: "public",
    });
  });

  it("creates an area through CreateArea", async () => {
    const { bus } = makeCommandBus();

    const result = await execute(bus, "CreateArea", {
      name: "Zone centre-ville",
      type: "circle",
      geometry: {
        type: "Circle",
        center: { longitude: 3.0588, latitude: 36.7538 },
        radius: 1000,
      },
      externalReferences: [],
    });

    expect(result).toMatchObject({ name: "Zone centre-ville", type: "circle" });
  });

  it("creates a place through CreatePlace (INSERT issued; stateless fake re-read returns nothing)", async () => {
    const { bus, calls } = makeCommandBus();

    await execute(bus, "CreatePlace", { name: "Café Central", type: "cafe" });

    expect(calls.some((sql) => sql.includes("geon_places"))).toBe(true);
  });
});

describe("GeonServiceProvider — eventPort NOOP tracé (G3)", () => {
  it("sans eventPort injecté, le conteneur expose un NOOP tracé qui consigne les publications", async () => {
    const calls: string[] = [];
    const container = new Container();
    new GeonServiceProvider({ databasePort: fakeDatabasePort(calls) }).register(container);

    const eventPort = container.resolve<TracedNoopEventPort>("geonEventPort");
    const service = container.resolve<GeonDomainService>("geonService");
    await service.createArea(
      {
        name: "Zone Tracée",
        type: "circle",
        geometry: {
          type: "Circle",
          center: { longitude: 3.0588, latitude: 36.7538 },
          radius: 1000,
        },
        externalReferences: [],
      },
      AUTH,
    );

    expect(eventPort.dropped.map((e) => e.type)).toEqual(["geon.area.created"]);
  });
});
