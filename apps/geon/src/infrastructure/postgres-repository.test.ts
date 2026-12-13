import { describe, expect, it } from "vitest";
import type { DatabaseConnection, DatabasePort } from "@mosaix/ports-database";
import { PostgresGeonRepository } from "./postgres-repository.js";
import { GeonDomainService, type AuthorizationContext } from "../application/geon.service.js";
import type {
  AreaRepositoryPort,
  LocationRepositoryPort,
  PlaceRepositoryPort,
} from "../application/ports/geon-ports.js";
import type { GeoAreaGeometry, Place, SpatialSearchParams, UUID } from "../domain/types.js";

// ============================================================
// Fake DatabasePort capturing compiled ORM SQL.
// The handler routes by SQL shape and honours LIMIT/OFFSET for
// the places table so pagination windows are characterised
// against the rows a real engine would return for the page.
// ============================================================

interface Call {
  sql: string;
  params?: readonly unknown[];
}

interface FakeData {
  places?: Record<string, unknown>[];
  totalPlaces?: number;
  areaLinks?: Record<string, unknown>[];
  areas?: Record<string, unknown>[];
  bboxLocations?: Record<string, unknown>[];
}

function limitOffsetOf(sql: string, params: readonly unknown[]): { limit?: number; offset?: number } {
  const pick = (keyword: string): number | undefined => {
    // The ORM inlines validated integer limits as literals ("LIMIT 50");
    // bound placeholders ("LIMIT $3") are accepted too.
    const literal = sql.match(new RegExp(`${keyword}\\s+(\\d+)`, "i"));
    if (literal) return Number(literal[1]);
    const bound = sql.match(new RegExp(`${keyword}\\s+\\$(\\d+)`, "i"));
    if (!bound) return undefined;
    const value = params[Number(bound[1]) - 1];
    return typeof value === "number" ? value : undefined;
  };
  return { limit: pick("LIMIT"), offset: pick("OFFSET") };
}

function fakeDatabase(data: FakeData): { db: DatabasePort; calls: Call[] } {
  const calls: Call[] = [];
  const handler = (sql: string, params: readonly unknown[] = []): unknown[] => {
    calls.push({ sql, params });
    const upper = sql.toUpperCase();
    if (upper.includes("COUNT(") || upper.includes("COUNT(*)")) {
      return [{ cnt: String(data.totalPlaces ?? data.places?.length ?? 0) }];
    }
    if (upper.includes("BETWEEN")) {
      return data.bboxLocations ?? [];
    }
    if (sql.includes(`FROM "geon_places"`) || sql.includes(`FROM geon_places`)) {
      const rows = [...(data.places ?? [])];
      const { limit, offset } = limitOffsetOf(sql, params);
      const start = offset ?? 0;
      return limit === undefined ? rows.slice(start) : rows.slice(start, start + limit);
    }
    if (sql.includes(`FROM "geon_place_areas"`) && !Array.isArray(params[0])) {
      return data.areaLinks ?? [];
    }
    if (sql.includes(`FROM "geon_areas"`)) {
      return data.areas ?? [];
    }
    return [];
  };
  const txConn: DatabaseConnection = {
    async execute(sql: string, params?: readonly unknown[]) {
      calls.push({ sql, params });
      return 1;
    },
    async query<T>(sql: string, params?: readonly unknown[]): Promise<T[]> {
      return handler(sql, params ?? []) as T[];
    },
  };
  const db: DatabasePort = {
    capabilities: {
      dialect: "postgres" as const,
      transactions: true,
      lock: { distributed: false, processSafe: true, runtimeSafe: true },
    },
    query: (sql, params) => handler(sql, params ?? []) as unknown as Promise<never>,
    execute: (sql, params) => txConn.execute(sql, params),
    transaction: async (fn) => fn(txConn),
    async acquireMigrationLock() {
      return { release: async () => {} };
    },
  };
  return { db: db as DatabasePort, calls };
}

function placeRow(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    name: `Place ${id}`,
    slug: `place-${id}`,
    description: null,
    type: "cafe",
    customType: null,
    status: "active",
    visibility: "public",
    primaryAddressId: null,
    primaryLocationId: null,
    spaceId: null,
    ownerId: "owner-1",
    metadata: {},
    tags: [],
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function circleAreaRow(id: string, longitude: number, latitude: number): Record<string, unknown> {
  return {
    id,
    name: `Area ${id}`,
    description: null,
    type: "circle",
    customType: null,
    geometryType: "Circle",
    geometryCoordinates: { center: { longitude, latitude }, radius: 1000 },
    geometryCrs: "EPSG:4326",
    spaceId: null,
    ownerId: "owner-1",
    metadata: {},
    tags: [],
    validFrom: null,
    validUntil: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

const CENTER = { longitude: 3.0588, latitude: 36.7538 };

describe("PostgresGeonRepository — listPlaces window", () => {
  it("honours explicit limit/offset and reports total/hasMore", async () => {
    const places = ["p1", "p2", "p3", "p4", "p5"].map((id) => placeRow(id));
    const { db, calls } = fakeDatabase({ places, totalPlaces: 5 });
    const repo = new PostgresGeonRepository({ databasePort: db });

    const result = await repo.listPlaces({ limit: 2, offset: 3 });

    expect(result.places.map((p) => p.id)).toEqual(["p4", "p5"]);
    expect(result.total).toBe(5);
    expect(result.limit).toBe(2);
    expect(result.offset).toBe(3);
    expect(result.hasMore).toBe(false);

    const dataCall = calls.find((c) => c.sql.includes(`FROM "geon_places"`) && !c.sql.toUpperCase().includes("COUNT("));
    expect(dataCall?.sql).toContain(`ORDER BY "createdAt" DESC`);
    const { limit, offset } = limitOffsetOf(dataCall?.sql ?? "", dataCall?.params ?? []);
    expect(limit).toBe(2);
    expect(offset).toBe(3);
  });

  it("executes without a LIMIT clause when the caller passes no limit (application owns defaults)", async () => {
    const { db, calls } = fakeDatabase({ places: [placeRow("p1")], totalPlaces: 1 });
    const repo = new PostgresGeonRepository({ databasePort: db });

    const result = await repo.listPlaces({});

    expect(result.limit).toBe(1);
    expect(result.offset).toBe(0);
    const dataCall = calls.find((c) => c.sql.includes(`FROM "geon_places"`) && !c.sql.toUpperCase().includes("COUNT("));
    expect(dataCall?.sql.toUpperCase()).not.toContain("LIMIT");
  });

  it("pushes the readable filter into SQL (visibility/owner/space) before pagination", async () => {
    const { db, calls } = fakeDatabase({ places: [placeRow("p1")], totalPlaces: 1 });
    const repo = new PostgresGeonRepository({ databasePort: db });

    await repo.listPlaces({
      limit: 2,
      readableBy: { userId: "user-9", spaceId: "space-9", transverse: false },
    });

    const dataCall = calls.find((c) => c.sql.includes(`FROM "geon_places"`) && !c.sql.toUpperCase().includes("COUNT("));
    expect(dataCall?.sql).toContain(`"visibility" = $1 OR "ownerId" = $2`);
    expect(dataCall?.params).toContain("user-9");
    expect(dataCall?.params).toContain("space-9");
    // Le comptage subit le même filtre (total lisible, pas de fenêtre tronquée).
    const countCall = calls.find((c) => c.sql.toUpperCase().includes("COUNT("));
    expect(countCall?.sql).toContain(`"visibility" = $1`);
  });

  it("skips the readable filter for transverse rights holders", async () => {
    const { db, calls } = fakeDatabase({ places: [placeRow("p1")], totalPlaces: 1 });
    const repo = new PostgresGeonRepository({ databasePort: db });

    await repo.listPlaces({
      readableBy: { userId: "admin-1", transverse: true },
    });

    const dataCall = calls.find((c) => c.sql.includes(`FROM "geon_places"`) && !c.sql.toUpperCase().includes("COUNT("));
    expect(dataCall?.sql).not.toContain(`"ownerId" = $`);
  });
});

describe("PostgresGeonRepository — searchLocationsNearby executes the given limit", () => {
  it("binds exactly the limit passed in (clamping is application policy)", async () => {
    for (const limit of [50, 500, 1, 25]) {
      const { db, calls } = fakeDatabase({});
      const repo = new PostgresGeonRepository({ databasePort: db });
      await repo.searchLocationsNearby(CENTER, 1000, { limit });
      const call = calls.find((c) => c.sql.includes(`FROM "geon_locations"`));
      expect(call, `limit=${limit}`).toBeDefined();
      expect(limitOffsetOf(call?.sql ?? "", call?.params ?? []).limit).toBe(limit);
      expect(call?.sql).toContain("6371000");
    }
  });
});

describe("PostgresGeonRepository — findContainingAreas slice", () => {
  it("returns only containing areas, in row order, sliced to the explicit limit", async () => {
    const areas = [
      circleAreaRow("a1", CENTER.longitude, CENTER.latitude),
      circleAreaRow("a2", CENTER.longitude, CENTER.latitude),
      circleAreaRow("aFar", 2.3488, 48.8534),
      circleAreaRow("a3", CENTER.longitude, CENTER.latitude),
    ];
    const { db } = fakeDatabase({ areas });
    const repo = new PostgresGeonRepository({ databasePort: db });

    const result = await repo.findContainingAreas(CENTER, { limit: 2 });

    expect(result.map((a) => a.id)).toEqual(["a1", "a2"]);
  });

  it("returns every containing area when no limit is passed (application passes the default 100)", async () => {
    const areas = Array.from({ length: 105 }, (_, i) =>
      circleAreaRow(`a${i}`, CENTER.longitude, CENTER.latitude),
    );
    const { db } = fakeDatabase({ areas });
    const repo = new PostgresGeonRepository({ databasePort: db });

    const result = await repo.findContainingAreas(CENTER);

    expect(result).toHaveLength(105);
    expect(result[0]?.id).toBe("a0");
    expect(result[104]?.id).toBe("a104");
  });
});

describe("PostgresGeonRepository — searchInGeometry returns every geometry match", () => {
  const SQUARE: GeoAreaGeometry = {
    type: "Polygon",
    coordinates: [
      [
        [3.0, 36.7],
        [3.2, 36.7],
        [3.2, 36.9],
        [3.0, 36.9],
        [3.0, 36.7],
      ],
    ],
  };

  it("returns all matches in order; tags filter and slice are application policy", async () => {
    const places = [
      placeRow("p1", { tags: ["x"] }),
      placeRow("p2", { tags: ["x"] }),
      placeRow("p3", { tags: ["y"] }),
      placeRow("p4", { tags: ["x"] }),
      placeRow("p5", { tags: ["x"] }),
    ];
    const { db } = fakeDatabase({
      places,
      bboxLocations: [
        { placeId: "p1", longitude: 3.1, latitude: 36.8 },
        { placeId: "pOut", longitude: 0, latitude: 0 },
      ],
    });
    const repo = new PostgresGeonRepository({ databasePort: db });

    const result = await repo.searchInGeometry(SQUARE, { tags: ["x"], limit: 2, offset: 1 });

    // The repository returns every match (fake places query returns the
    // full superset); GeonDomainService then applies the tags filter and
    // the [offset, offset+limit) window — same final window as before
    // this tranche, pinned by the service-policy tests below.
    expect(result.map((p) => p.id)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
  });
});

describe("PostgresGeonRepository — searchInArea executes the SQL page only", () => {
  it("applies limit/offset in SQL; the tags post-filter is application policy", async () => {
    const places = [
      placeRow("p1", { tags: ["x"] }),
      placeRow("p2", { tags: ["y"] }),
      placeRow("p3", { tags: ["x"] }),
    ];
    const { db } = fakeDatabase({
      places,
      areaLinks: [{ placeId: "p1" }, { placeId: "p2" }, { placeId: "p3" }],
    });
    const repo = new PostgresGeonRepository({ databasePort: db });

    const result = await repo.searchInArea("area-1" as never, { tags: ["x"], limit: 2, offset: 0 });

    // SQL page is [p1, p2] (tags are not a SQL predicate here and the
    // post-filter moved to the application service).
    expect(result.map((p) => p.id)).toEqual(["p1", "p2"]);
  });
});

// ============================================================
// Application pagination policy (formerly repository-internal):
// the service resolves defaults/clamps and passes them to ports.
// These tests pin the same effective windows as before the move.
// ============================================================

const AUTH: AuthorizationContext = {
  userId: "user-1" as UUID,
  roles: [],
  permissions: ["geon:place:read:tenant", "geon:location:read:tenant", "geon:area:read:tenant"],
  tenantId: "tenant-1" as UUID,
};

function stubPlace(id: string, tags: string[] = []): Place {
  // G1 : le service prunes les lieux illisibles (canReadPlace) — un lieu
  // du domaine porte toujours une visibilité ; ces fixtures de pagination
  // sont des lieux publics ordinaires.
  return { id, tags, visibility: "public", ownerId: "user-1" } as Place;
}

function makeService(overrides: {
  placeRepo?: Partial<PlaceRepositoryPort>;
  locationRepo?: Partial<LocationRepositoryPort>;
  areaRepo?: Partial<AreaRepositoryPort>;
}): GeonDomainService {
  return new GeonDomainService(
    overrides.placeRepo as PlaceRepositoryPort,
    {} as never,
    overrides.locationRepo as LocationRepositoryPort,
    overrides.areaRepo as AreaRepositoryPort,
    {} as never,
    new Map(),
    new Map(),
    "nominatim",
    "osrm",
  );
}

describe("GeonDomainService — pagination policy passed to ports", () => {
  it("listPlaces defaults limit 50 / offset 0 and passes explicit values through", async () => {
    const seen: SpatialSearchParams[] = [];
    const service = makeService({
      placeRepo: {
        listPlaces: async (params) => {
          seen.push(params);
          return { places: [], total: 0, limit: params.limit ?? 0, offset: params.offset ?? 0, hasMore: false };
        },
      },
    });

    await service.listPlaces({}, AUTH);
    await service.listPlaces({ limit: 7, offset: 3 }, AUTH);

    expect(seen[0]?.limit).toBe(50);
    expect(seen[0]?.offset).toBe(0);
    expect(seen[1]?.limit).toBe(7);
    expect(seen[1]?.offset).toBe(3);
  });

  it("searchLocationsNearby clamps to [1, 500] with default 50", async () => {
    const seen: (number | undefined)[] = [];
    const service = makeService({
      locationRepo: {
        searchLocationsNearby: async (_center, _radius, options) => {
          seen.push(options?.limit);
          return [];
        },
      },
    });

    await service.searchLocationsNearby(CENTER, 1000, {}, AUTH);
    await service.searchLocationsNearby(CENTER, 1000, { limit: 9999 }, AUTH);
    await service.searchLocationsNearby(CENTER, 1000, { limit: 0 }, AUTH);
    await service.searchLocationsNearby(CENTER, 1000, { limit: 25 }, AUTH);

    expect(seen).toEqual([50, 500, 1, 25]);
  });

  it("findContainingAreas defaults the limit to 100", async () => {
    const seen: (number | undefined)[] = [];
    const service = makeService({
      areaRepo: {
        findContainingAreas: async (_point, options) => {
          seen.push(options?.limit);
          return [];
        },
      },
    });

    await service.findContainingAreas(CENTER, {}, AUTH);
    await service.findContainingAreas(CENTER, { limit: 5 }, AUTH);

    expect(seen).toEqual([100, 5]);
  });

  it("searchInArea filters tags within the returned SQL page", async () => {
    const service = makeService({
      placeRepo: {
        searchInArea: async () => [stubPlace("p1", ["x"]), stubPlace("p2", ["y"])],
      },
    });

    const result = await service.searchInArea("area-1" as UUID, { tags: ["x"], limit: 2 }, AUTH);

    expect(result.map((p) => p.id)).toEqual(["p1"]);
  });

  it("searchInGeometry applies tags filter then [offset, offset+limit) window", async () => {
    const service = makeService({
      placeRepo: {
        searchInGeometry: async () => [
          stubPlace("p1", ["x"]),
          stubPlace("p2", ["x"]),
          stubPlace("p3", ["y"]),
          stubPlace("p4", ["x"]),
          stubPlace("p5", ["x"]),
        ],
      },
    });
    const square: GeoAreaGeometry = {
      type: "Polygon",
      coordinates: [
        [
          [3.0, 36.7],
          [3.2, 36.7],
          [3.2, 36.9],
          [3.0, 36.9],
          [3.0, 36.7],
        ],
      ],
    };

    const result = await service.searchInGeometry(square, { tags: ["x"], limit: 2, offset: 1 }, AUTH);

    expect(result.map((p) => p.id)).toEqual(["p2", "p4"]);
  });
});
