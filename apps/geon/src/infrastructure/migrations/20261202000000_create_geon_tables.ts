/**
 * @ijideals/geon — Migration: create_geon_tables
 * Crée les tables géospatiales du BAC Geon.
 *
 * Le schéma est déclaré via le DSL SchemaBuilder : le moteur compile les
 * blueprints avec la grammaire du dialecte et exécute les instructions
 * résultantes. Aucune chaîne SQL n'est portée par la migration.
 *
 * Les colonnes suivent la convention du dépôt : camelCase, identiques aux
 * propriétés des modèles `@mosaix/orm` (aucune conversion de nom à la lecture).
 * Les coordonnées sont stockées en colonnes `longitude`/`latitude` et les
 * géométries de zone en JSON : les recherches spatiales fonctionnent sans
 * extension PostGIS (voir PostgresGeonRepository).
 */

import { type Migration, type MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM = "45a369dcf9825a774a112d667df2320d92dd31b7feb9c9323ddbf4b0bf492ac0";
/* checksum:end */

const SEED_CREATED_AT = "2026-12-02T00:00:00.000Z";

export const migration: Migration = {
  id: "geon.schema.v1.001_create_geon_tables",
  checksum: MIGRATION_CHECKSUM,
  resources: [
    "table:geon_places",
    "table:geon_addresses",
    "table:geon_locations",
    "table:geon_areas",
    "table:geon_external_references",
    "table:geon_place_addresses",
    "table:geon_place_locations",
    "table:geon_place_areas",
    "table:geon_place_types",
  ],
  up: async (context: MigrationContext) => {
    const { schema, data } = context;

    // ─── Places ───
    schema.createTable("geon_places", (table) => {
      table.uuid("id").primary();
      table.string("name");
      table.string("slug");
      table.text("description").nullable();
      table.string("type").default("poi");
      table.string("customType").nullable();
      table.string("status").default("active");
      table.string("visibility").default("space");
      table.uuid("primaryAddressId").nullable();
      table.uuid("primaryLocationId").nullable();
      table.uuid("spaceId").nullable();
      table.uuid("ownerId").nullable();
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

    // ─── Addresses ───
    schema.createTable("geon_addresses", (table) => {
      table.uuid("id").primary();
      table.uuid("placeId").nullable();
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
      table.uuid("verifiedBy").nullable();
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

    // ─── Locations ───
    schema.createTable("geon_locations", (table) => {
      table.uuid("id").primary();
      table.uuid("placeId").nullable();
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
      table.uuid("consentId").nullable();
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

    // ─── Areas ───
    schema.createTable("geon_areas", (table) => {
      table.uuid("id").primary();
      table.string("name");
      table.text("description").nullable();
      table.string("type").default("custom");
      table.string("customType").nullable();
      table.string("geometryType").default("Polygon");
      table.json("geometryCoordinates");
      table.string("geometryCrs").default("EPSG:4326");
      table.uuid("spaceId").nullable();
      table.uuid("ownerId").nullable();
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

    // ─── External References ───
    schema.createTable("geon_external_references", (table) => {
      table.uuid("id").primary();
      table.uuid("placeId").nullable();
      table.uuid("areaId").nullable();
      table.string("entityType");
      table.uuid("entityId");
      table.string("relationship").default("references");
      table.text("customRelationship").nullable();
      table.json("metadata").default("{}");
      table.timestamp("createdAt");
      table.index("idx_geon_extref_place_id", ["placeId"]);
      table.index("idx_geon_extref_area_id", ["areaId"]);
      table.index("idx_geon_extref_entity", ["entityType", "entityId"]);
      table.index("idx_geon_extref_relationship", ["relationship"]);
    });

    // ─── Jointure Place ↔ Addresses ───
    schema.createTable("geon_place_addresses", (table) => {
      table.uuid("placeId");
      table.uuid("addressId");
      table.boolean("isPrimary").default(false);
      table.timestamp("createdAt");
      table.primary(["placeId", "addressId"]);
      table.index("idx_geon_place_addresses_address_id", ["addressId"]);
    });

    // ─── Jointure Place ↔ Locations ───
    schema.createTable("geon_place_locations", (table) => {
      table.uuid("placeId");
      table.uuid("locationId");
      table.timestamp("createdAt");
      table.primary(["placeId", "locationId"]);
      table.index("idx_geon_place_locations_location_id", ["locationId"]);
    });

    // ─── Jointure Place ↔ Areas ───
    schema.createTable("geon_place_areas", (table) => {
      table.uuid("placeId");
      table.uuid("areaId");
      table.timestamp("createdAt");
      table.primary(["placeId", "areaId"]);
      table.index("idx_geon_place_areas_area_id", ["areaId"]);
    });

    // ─── Types de lieux ───
    // Catalogue de référence : la clé naturelle est le code (vocabulaire
    // PLACE_TYPES du domaine). Aucun identifiant synthétique n'est nécessaire.
    schema.createTable("geon_place_types", (table) => {
      table.string("code").primary();
      table.string("label");
      table.string("parentCode").nullable();
      table.boolean("isActive").default(true);
      table.json("metadata").default("{}");
      table.timestamp("createdAt");
      table.index("idx_geon_place_types_parent_code", ["parentCode"]);
    });

    // Données initiales — jeu de base des types de lieux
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
  },
  downMigration: (context: MigrationContext) => {
    const { schema } = context;
    schema.dropTable("geon_place_areas");
    schema.dropTable("geon_place_locations");
    schema.dropTable("geon_place_addresses");
    schema.dropTable("geon_external_references");
    schema.dropTable("geon_areas");
    schema.dropTable("geon_locations");
    schema.dropTable("geon_addresses");
    schema.dropTable("geon_places");
    schema.dropTable("geon_place_types");
  },
};

export default migration;
