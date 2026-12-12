import { type Migration, type MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM =
  "db7076c4ae46b4ef3604a86402644c3b435d7fee371a050242f440a0ca9a8cb5";
/* checksum:end */

/**
 * geon.schema.v1.002 — qualification réelle P5.2 reserve : le service Geon
 * génère des identifiants PRÉFIXÉS (`place-<uuid>`, `addr-<uuid>`,
 * `loc-<uuid>`, `area-<uuid>`, `extref-<uuid>` — voir geon.service.ts),
 * incompatibles avec les colonnes `uuid` de v1.001 : toute création réelle
 * échouait en PostgreSQL (« invalid input syntax for type uuid »), et les
 * FK v1.001 interdisent un simple ALTER TYPE. Cette migration recrée les
 * tables (ordre de dépendance inverse) avec des colonnes d'identifiants en
 * `string` — forme exacte consommée par le service — puis reseed le
 * catalogue de types. BAC dormant : aucune donnée métier à perdre.
 */
const SEED_CREATED_AT = "2026-12-02T00:00:00.000Z";

function createAll(context: MigrationContext): void {
  const { schema, data } = context;

  schema.createTable("geon_places", (table) => {
    table.string("id").primary();
    table.string("name");
    table.string("slug");
    table.text("description").nullable();
    table.string("type").default("poi");
    table.string("customType").nullable();
    table.string("status").default("active");
    table.string("visibility").default("space");
    table.string("primaryAddressId").nullable();
    table.string("primaryLocationId").nullable();
    table.string("spaceId").nullable();
    table.string("ownerId").nullable();
    table.json("metadata").default("{}");
    table.json("tags").default("[]");
    table.timestamp("createdAt");
    table.timestamp("updatedAt");
    table.timestamp("archivedAt").nullable();
    table.unique("uniq_geon_places_slug_space", ["slug", "spaceId"]);
    table.index("idx_geon_places_space_id", ["spaceId"]);
    table.index("idx_geon_places_owner_id", ["ownerId"]);
    table.index("idx_geon_places_type", ["type"]);
    table.index("idx_geon_places_visibility", ["visibility"]);
    table.index("idx_geon_places_status", ["status"]);
  });

  schema.createTable("geon_addresses", (table) => {
    table.string("id").primary();
    table.string("placeId").nullable();
    table.string("type").default("postal");
    table.boolean("isPrimary").default(false);
    table.text("recipient").nullable();
    table.text("department").nullable();
    table.text("thoroughfare").nullable();
    table.string("premiseNumber").nullable();
    table.text("subPremise").nullable();
    table.text("thoroughfareName").nullable();
    table.text("thoroughfareType").nullable();
    table.text("dependentLocality").nullable();
    table.text("locality").nullable();
    table.text("dependentAdministrativeArea").nullable();
    table.text("administrativeArea").nullable();
    table.string("postalCode").nullable();
    table.string("country").nullable();
    table.string("countryCode", 2).nullable();
    table.string("language").nullable();
    table.string("script").nullable();
    table.text("formatted").nullable();
    table.real("longitude").nullable();
    table.real("latitude").nullable();
    table.real("altitude").nullable();
    table.real("confidence").nullable();
    table.text("provenance").nullable();
    table.text("providerId").nullable();
    table.text("providerPlaceId").nullable();
    table.timestamp("verifiedAt").nullable();
    table.string("verifiedBy").nullable();
    table.string("status").default("draft");
    table.json("metadata").default("{}");
    table.timestamp("createdAt");
    table.timestamp("updatedAt");
    table.foreignKey("placeId", "geon_places", "id");
    table.index("idx_geon_addresses_place_id", ["placeId"]);
    table.index("idx_geon_addresses_country_code", ["countryCode"]);
    table.index("idx_geon_addresses_postal_code", ["postalCode"]);
    table.index("idx_geon_addresses_status", ["status"]);
    table.index("idx_geon_addresses_is_primary", ["isPrimary"]);
  });

  schema.createTable("geon_locations", (table) => {
    table.string("id").primary();
    table.string("placeId").nullable();
    table.real("longitude");
    table.real("latitude");
    table.real("altitude").nullable();
    table.real("accuracy").nullable();
    table.text("label").nullable();
    table.text("purpose").nullable();
    table.text("customPurpose").nullable();
    table.timestamp("observedAt");
    table.timestamp("validUntil").nullable();
    table.text("source");
    table.text("providerId").nullable();
    table.text("providerLocationId").nullable();
    table.real("confidence").nullable();
    table.string("privacyLevel").default("public");
    table.string("consentId").nullable();
    table.json("metadata").default("{}");
    table.timestamp("createdAt");
    table.timestamp("updatedAt");
    table.foreignKey("placeId", "geon_places", "id");
    table.index("idx_geon_locations_place_id", ["placeId"]);
    table.index("idx_geon_locations_privacy_level", ["privacyLevel"]);
    table.index("idx_geon_locations_observed_at", ["observedAt"]);
    table.index("idx_geon_locations_valid_until", ["validUntil"]);
    table.index("idx_geon_locations_source", ["source"]);
  });

  schema.createTable("geon_areas", (table) => {
    table.string("id").primary();
    table.string("name");
    table.text("description").nullable();
    table.string("type").default("custom");
    table.string("customType").nullable();
    table.string("geometryType").default("Polygon");
    table.json("geometryCoordinates");
    table.string("geometryCrs").default("EPSG:4326");
    table.string("spaceId").nullable();
    table.string("ownerId").nullable();
    table.json("metadata").default("{}");
    table.json("tags").default("[]");
    table.timestamp("validFrom").nullable();
    table.timestamp("validUntil").nullable();
    table.timestamp("createdAt");
    table.timestamp("updatedAt");
    table.index("idx_geon_areas_space_id", ["spaceId"]);
    table.index("idx_geon_areas_owner_id", ["ownerId"]);
    table.index("idx_geon_areas_type", ["type"]);
    table.index("idx_geon_areas_valid_from", ["validFrom"]);
    table.index("idx_geon_areas_valid_until", ["validUntil"]);
  });

  schema.createTable("geon_external_references", (table) => {
    table.string("id").primary();
    table.string("placeId").nullable();
    table.string("areaId").nullable();
    table.string("entityType");
    table.string("entityId");
    table.string("relationship").default("references");
    table.text("customRelationship").nullable();
    table.json("metadata").default("{}");
    table.timestamp("createdAt");
    table.index("idx_geon_extref_place_id", ["placeId"]);
    table.index("idx_geon_extref_area_id", ["areaId"]);
    table.index("idx_geon_extref_entity", ["entityType", "entityId"]);
    table.index("idx_geon_extref_relationship", ["relationship"]);
  });

  schema.createTable("geon_place_addresses", (table) => {
    table.string("placeId");
    table.string("addressId");
    table.boolean("isPrimary").default(false);
    table.timestamp("createdAt");
    table.primary(["placeId", "addressId"]);
    table.index("idx_geon_place_addresses_address_id", ["addressId"]);
  });

  schema.createTable("geon_place_locations", (table) => {
    table.string("placeId");
    table.string("locationId");
    table.timestamp("createdAt");
    table.primary(["placeId", "locationId"]);
    table.index("idx_geon_place_locations_location_id", ["locationId"]);
  });

  schema.createTable("geon_place_areas", (table) => {
    table.string("placeId");
    table.string("areaId");
    table.timestamp("createdAt");
    table.primary(["placeId", "areaId"]);
    table.index("idx_geon_place_areas_area_id", ["areaId"]);
  });

  schema.createTable("geon_place_types", (table) => {
    table.string("code").primary();
    table.string("label");
    table.string("parentCode").nullable();
    table.boolean("isActive").default(true);
    table.json("metadata").default("{}");
    table.timestamp("createdAt");
    table.index("idx_geon_place_types_parent_code", ["parentCode"]);
  });

  const placeTypes: { code: string; label: string }[] = [
    { code: "shop", label: "Commerce" },
    { code: "restaurant", label: "Restaurant" },
    { code: "cafe", label: "Café" },
    { code: "hotel", label: "Hôtel" },
    { code: "bank", label: "Banque" },
    { code: "pharmacy", label: "Pharmacie" },
    { code: "supermarket", label: "Supermarché" },
    { code: "school", label: "École" },
    { code: "hospital", label: "Hôpital" },
    { code: "post_office", label: "Bureau de poste" },
    { code: "park", label: "Parc" },
    { code: "warehouse", label: "Entrepôt" },
    { code: "office", label: "Bureau" },
    { code: "poi", label: "Point d'intérêt" },
  ];
  for (const placeType of placeTypes) {
    data.insert(
      "geon_place_types",
      {
        code: placeType.code,
        label: placeType.label,
        parentCode: null,
        isActive: true,
        metadata: {},
        createdAt: SEED_CREATED_AT,
      },
      { onConflictIgnore: true },
    );
  }
}

const DROP_ORDER = [
  "geon_place_areas",
  "geon_place_locations",
  "geon_place_addresses",
  "geon_external_references",
  "geon_addresses",
  "geon_locations",
  "geon_areas",
  "geon_places",
  "geon_place_types",
] as const;

export const migration: Migration = {
  id: "geon.schema.v1.002_alter_id_columns_to_string",
  checksum: MIGRATION_CHECKSUM,
  up: (context: MigrationContext) => {
    for (const name of DROP_ORDER) {
      context.schema.dropTable(name);
    }
    createAll(context);
  },
  downMigration: (context: MigrationContext) => {
    for (const name of DROP_ORDER) {
      context.schema.dropTable(name);
    }
  },
  resources: ["table:geon_places", "table:geon_addresses", "table:geon_locations", "table:geon_areas"],
};
