/**
 * Validation bout-en-bout du BAC Geon contre un PostgreSQL réel.
 * Crée un schéma jetable, applique la migration compilée, exerce le
 * repository (SQL camelCase + helpers spatiaux), puis supprime le schéma.
 */
import { Client } from "pg";
import { MigrationCompiler, PostgresGrammar } from "@mosaix/migrations";
import type {
  DatabasePort,
  DatabaseConnection,
  DatabaseCapabilities,
  MigrationLock,
} from "@mosaix/ports-database";
import { migration } from "./apps/geon/src/infrastructure/migrations/20261202000000_create_geon_tables.ts";
import { PostgresGeonRepository } from "./apps/geon/src/infrastructure/postgres-repository.ts";

const SCHEMA = "geon_validation";
const connectionString =
  process.env.MOSAIX_DATABASE_URL ?? "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev";

function translate(sql: string): string {
  let index = 0;
  return sql.replace(/\?\?|\?/g, (match) => (match === "??" ? match : `$${++index}`));
}

const client = new Client({ connectionString });
await client.connect();

const capabilities: DatabaseCapabilities = {
  dialect: "postgres",
  transactions: true,
  lock: { distributed: true, processSafe: true, runtimeSafe: true },
};

const port: DatabasePort = {
  capabilities,
  async execute(sql, params = []) {
    const result = await client.query(translate(sql), params as unknown[]);
    return result.rowCount ?? 0;
  },
  async query<T = Record<string, unknown>>(sql: string, params: readonly unknown[] = []) {
    const result = await client.query(translate(sql), params as unknown[]);
    return result.rows as T[];
  },
  async transaction<T>(fn: (tx: DatabaseConnection) => Promise<T>) {
    await client.query("BEGIN");
    try {
      const out = await fn(port as unknown as DatabaseConnection);
      await client.query("COMMIT");
      return out;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  },
  async acquireMigrationLock() {
    return { release: async () => {} } as unknown as MigrationLock;
  },
};

const ok = (label: string, detail?: unknown) =>
  console.log(`  ok  ${label}${detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`);

try {
  await client.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
  await client.query(`CREATE SCHEMA "${SCHEMA}"`);
  await client.query(`SET search_path TO "${SCHEMA}", public`);

  // ─── Migration compilée ───
  const compiler = new MigrationCompiler(new PostgresGrammar(), "postgres", {
    dialect: "postgres",
    capabilities,
  });
  const up = await compiler.compileUpAsync(migration);
  for (const statement of up.statements) {
    await client.query(translate(statement.sql), [...(statement.params ?? [])]);
  }
  ok(`migration appliquée (${up.statements.length} statements)`);

  const seeds = await client.query(`SELECT COUNT(*)::int AS n FROM "geon_place_types"`);
  ok("seed geon_place_types", seeds.rows[0]);

  const repo = new PostgresGeonRepository({ databasePort: port, schema: SCHEMA });

  const now = new Date().toISOString();
  const spaceId = crypto.randomUUID();
  const ownerId = crypto.randomUUID();
  const placeId = crypto.randomUUID();

  // ─── Places ───
  await repo.createPlace({
    id: placeId,
    name: "Café Central",
    slug: "cafe-central",
    description: "Café de test",
    type: "cafe",
    status: "active",
    visibility: "space",
    addresses: [],
    locations: [],
    areas: [],
    externalReferences: [],
    metadata: { capacity: 40 },
    tags: ["terrasse", "wifi"],
    spaceId,
    ownerId,
    createdAt: now,
    updatedAt: now,
  });
  ok("createPlace");

  const fetched = await repo.getPlace(placeId);
  ok("getPlace", { slug: fetched?.slug, tags: fetched?.tags, metadata: fetched?.metadata });

  const bySlug = await repo.getPlaceBySlug("cafe-central", spaceId);
  ok("getPlaceBySlug", bySlug?.id === placeId);

  ok("isSlugAvailable(false)", await repo.isSlugAvailable("cafe-central", spaceId));
  ok("isSlugAvailable(true)", await repo.isSlugAvailable("cafe-central", crypto.randomUUID()));

  // ─── Addresses ───
  const addressId = crypto.randomUUID();
  await repo.createAddress({
    id: addressId,
    placeId,
    type: "postal",
    isPrimary: true,
    thoroughfareName: "Rue Didouche Mourad",
    premiseNumber: "12",
    locality: "Alger",
    country: "Algérie",
    countryCode: "DZ",
    coordinates: { longitude: 3.0588, latitude: 36.7538 },
    status: "draft",
    metadata: { source: "test" },
    createdAt: now,
    updatedAt: now,
  });
  ok("createAddress (coordonnées aplaties)");

  const address = await repo.getAddress(addressId);
  ok("getAddress", { locality: address?.locality, coordinates: address?.coordinates });

  const updatedAddress = await repo.updateAddress(addressId, {
    coordinates: { longitude: 3.06, latitude: 36.75 },
    postalCode: "16000",
    status: "draft",
  });
  ok("updateAddress (coordinates + postalCode)", {
    postalCode: updatedAddress?.postalCode,
    lon: updatedAddress?.coordinates?.longitude,
  });

  const verified = await repo.verifyAddress(addressId, ownerId, 0.92, "test-provider");
  ok("verifyAddress", { status: verified?.status, providerId: verified?.providerId });

  await repo.addAddressToPlace(placeId, addressId, true);
  ok("addAddressToPlace");

  const byPlace = await repo.getAddressesByPlace(placeId);
  ok("getAddressesByPlace", byPlace.length);

  const listedAddresses = await repo.listAddresses({ placeId, countryCode: "DZ" });
  ok("listAddresses", listedAddresses.length);

  // ─── Locations ───
  const locationId = crypto.randomUUID();
  await repo.createLocation({
    id: locationId,
    placeId,
    coordinates: { longitude: 3.0588, latitude: 36.7538 },
    accuracy: 12,
    label: "Entrée principale",
    purpose: "entrance",
    observedAt: now,
    source: "survey",
    confidence: 0.9,
    privacyLevel: "public",
    metadata: {},
    createdAt: now,
    updatedAt: now,
  });
  await repo.addLocationToPlace(placeId, locationId);
  ok("createLocation + addLocationToPlace");

  const placeWithRelations = await repo.getPlace(placeId);
  ok("getPlace hydrate les relations", {
    addresses: placeWithRelations?.addresses.length,
    locations: placeWithRelations?.locations.length,
  });

  const nearby = await repo.searchLocationsNearby(
    { longitude: 3.06, latitude: 36.75 },
    2000,
    { privacyLevel: ["public"], limit: 10 },
  );
  ok("searchLocationsNearby", nearby.length);

  // ─── Zones ───
  const circleId = crypto.randomUUID();
  await repo.createArea({
    id: circleId,
    name: "Centre-ville",
    type: "coverage",
    geometry: { type: "Circle", center: { longitude: 3.0588, latitude: 36.7538 }, radius: 1500 },
    externalReferences: [],
    spaceId,
    ownerId,
    metadata: {},
    tags: ["livraison"],
    validFrom: "2026-01-01T00:00:00.000Z",
    createdAt: now,
    updatedAt: now,
  });
  ok("createArea (cercle)");

  const polygonId = crypto.randomUUID();
  await repo.createArea({
    id: polygonId,
    name: "Zone polygone",
    type: "commercial",
    geometry: {
      type: "Polygon",
      coordinates: [[
        [3.0, 36.7],
        [3.1, 36.7],
        [3.1, 36.8],
        [3.0, 36.8],
        [3.0, 36.7],
      ]],
    },
    externalReferences: [],
    spaceId,
    ownerId,
    metadata: {},
    tags: ["commercial"],
    createdAt: now,
    updatedAt: now,
  });
  ok("createArea (polygone)");

  await repo.addAreaToPlace(placeId, circleId);
  ok("addAreaToPlace");

  ok("containsPoint(cercle)", await repo.containsPoint(circleId, { longitude: 3.06, latitude: 36.75 }));
  ok("containsPoint(hors zone)", await repo.containsPoint(circleId, { longitude: 10, latitude: 50 }));

  const containing = await repo.findContainingAreas({ longitude: 3.06, latitude: 36.75 }, { spaceId });
  ok("findContainingAreas", containing.map((a) => a.name));

  const intersecting = await repo.findIntersectingAreas(
    { type: "Circle", center: { longitude: 3.0588, latitude: 36.7538 }, radius: 500 },
    { spaceId },
  );
  ok("findIntersectingAreas", intersecting.map((a) => a.name));

  const listedAreas = await repo.listAreas({ spaceId, tags: ["commercial"], validAt: now });
  ok("listAreas (tags + validAt)", listedAreas.map((a) => a.name));

  const areasBySpace = await repo.getAreasBySpace(spaceId);
  ok("getAreasBySpace", areasBySpace.length);

  const updatedArea = await repo.updateArea(circleId, {
    geometry: { type: "Circle", center: { longitude: 3.06, latitude: 36.75 }, radius: 2000 },
    tags: ["livraison", "étendu"],
  });
  ok("updateArea (geometry → colonnes)", { tags: updatedArea?.tags, radius: (updatedArea?.geometry as { radius?: number }).radius });

  // ─── Recherche spatiale sur les lieux ───
  const nearbyPlaces = await repo.searchNearby(
    { longitude: 3.06, latitude: 36.75 },
    3000,
    { spaceId },
  );
  ok("searchNearby", nearbyPlaces.map((p) => ({ slug: p.slug, distance: p.distance })));

  const listed = await repo.listPlaces({
    spaceId,
    placeTypes: ["cafe"],
    tags: ["wifi"],
    center: { longitude: 3.06, latitude: 36.75 },
    radius: 3000,
    sortBy: "distance",
    sortOrder: "asc",
    limit: 10,
    offset: 0,
  });
  ok("listPlaces (radius + tags + distance)", { total: listed.total, first: listed.places[0]?.slug });

  const count = await repo.countPlaces({
    spaceId,
    placeTypes: ["cafe"],
    tags: ["wifi"],
    withinRadius: { center: { longitude: 3.06, latitude: 36.75 }, radius: 3000 },
    withinArea: circleId,
  });
  ok("countPlaces (radius + area + tags)", count);

  const inArea = await repo.searchInArea(circleId, { spaceId, limit: 10 });
  ok("searchInArea", inArea.map((p) => p.slug));

  const inGeometry = await repo.searchInGeometry(
    {
      type: "Polygon",
      coordinates: [[
        [3.0, 36.7],
        [3.1, 36.7],
        [3.1, 36.8],
        [3.0, 36.8],
        [3.0, 36.7],
      ]],
    },
    { spaceId, limit: 10 },
  );
  ok("searchInGeometry", inGeometry.map((p) => p.slug));

  // ─── Références externes ───
  const refId = crypto.randomUUID();
  await repo.createReference({
    id: refId,
    placeId,
    entityType: "@ijideals/commerce",
    entityId: crypto.randomUUID(),
    relationship: "references",
    metadata: {},
    createdAt: now,
  });
  ok("createReference");

  const refs = await repo.getReferencesByPlace(placeId);
  ok("getReferencesByPlace", refs.length);

  // ─── Mises à jour / archivage ───
  const patched = await repo.updatePlace(placeId, {
    name: "Café Central 2",
    tags: ["terrasse", "wifi", "brunch"],
    metadata: { capacity: 60 },
    // clés non persistables : doivent être ignorées sans casser le SQL
    addresses: [addressId],
    locations: [locationId],
    externalReferences: [],
  });
  ok("updatePlace (liste blanche de colonnes)", {
    name: patched?.name,
    tags: patched?.tags,
    metadata: patched?.metadata,
  });

  const archived = await repo.archivePlace(placeId);
  ok("archivePlace", { status: archived?.status, archivedAt: Boolean(archived?.archivedAt) });

  // ─── Nettoyage des positions temporaires ───
  const ephemeralId = crypto.randomUUID();
  await repo.createLocation({
    id: ephemeralId,
    placeId,
    coordinates: { longitude: 3.05, latitude: 36.74 },
    observedAt: "2020-01-01T00:00:00.000Z",
    validUntil: "2020-01-02T00:00:00.000Z",
    source: "sensor",
    privacyLevel: "ephemeral",
    metadata: {},
    createdAt: now,
    updatedAt: now,
  });
  const expired = await repo.getExpiredTemporaryLocations();
  ok("getExpiredTemporaryLocations", expired.length);
  ok("cleanupExpiredTemporaryLocations", await repo.cleanupExpiredTemporaryLocations());

  console.log("\nValidation PostgreSQL : SUCCÈS");
} catch (error) {
  console.error("\nValidation PostgreSQL : ÉCHEC");
  console.error(error);
  process.exitCode = 1;
} finally {
  try {
    await client.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
  } catch {
    /* ignore */
  }
  await client.end();
}
