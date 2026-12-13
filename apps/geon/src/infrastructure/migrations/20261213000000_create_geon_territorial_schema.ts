/**
 * @ijideals/geon — Migration: create_geon_territorial_schema
 * geon.schema.v1.003 — Tranche T1 préparée (NON appliquée à ce stade) :
 * référentiel d'entités territoriales (pays, wilayas, communes, villes,
 * quartiers…) distinct des lieux (`geon_places`), conformément à la
 * conception cible validée (`.project/reports/GEON-TARGET-ARCHITECTURE-2026-12-13.md`
 * §§3, 12, 13 — arbitrage ChatGPT intégré, décisions Admin enregistrées).
 *
 * Forme : tables additives + colonnes FK additives nullables sur les tables
 * existantes. Aucun seed territorial (reporté par décision Admin) ; seul le
 * catalogue de types territoriaux est seedé (patron `geon_place_types`).
 * Aucun SQL brut : tout passe par le DSL SchemaBuilder.
 */

import { equals, isNotNull, type Migration, type MigrationContext } from "@mosaix/migrations";

/* checksum:begin */
export const MIGRATION_CHECKSUM = "7436c687c5d831ead684dd3b5824636a96cd883af6b20dcba38d9ba38da997a5";
/* checksum:end */

const SEED_CREATED_AT = "2026-12-13T00:00:00.000Z";

export const migration: Migration = {
  id: "geon.schema.v1.003_create_geon_territorial_schema",
  checksum: MIGRATION_CHECKSUM,
  resources: [
    "table:geon_territorial_kinds",
    "table:geon_territorial_entities",
    "table:geon_territorial_names",
    "table:geon_territorial_areas",
    "table:geon_postal_codes",
    "table:geon_places",
    "table:geon_addresses",
    "table:geon_external_references",
  ],
  up: async (context: MigrationContext) => {
    const { schema, data } = context;

    // ─── Catalogue des types territoriaux (clé naturelle = code) ───
    schema.createTable("geon_territorial_kinds", (table) => {
      table.string("code").primary();
      table.string("label");
      table.string("category");
      table.boolean("isSystem").default(true);
      table.boolean("isActive").default(true);
      table.json("metadata").default("{}");
      table.timestamp("createdAt");
    });

    // ─── Entités territoriales (table unique auto-référencée) ───
    schema.createTable("geon_territorial_entities", (table) => {
      table.string("id").primary();
      table.string("parentId").nullable();
      table.string("mergedIntoId").nullable();
      table.string("countryCode", 2).nullable();
      table.string("kind");
      table.string("code").nullable();
      table.string("codeAuthority").nullable();
      table.string("name");
      table.string("nameAscii");
      table.string("slug");
      table.string("status").default("active");
      table.bigInteger("population").nullable();
      table.integer("populationYear").nullable();
      table.string("timezone").nullable();
      table.real("centroidLongitude").nullable();
      table.real("centroidLatitude").nullable();
      table.json("bbox").nullable();
      table.string("iso3166Alpha3").nullable();
      table.string("iso3166Numeric").nullable();
      table.string("capitalName").nullable();
      table.string("phoneCode").nullable();
      table.string("currencyCode").nullable();
      table.string("tld").nullable();
      table.string("flagEmoji").nullable();
      table.string("continentCode", 2).nullable();
      table.json("languages").nullable();
      table.string("provenance").nullable();
      table.string("providerId").nullable();
      table.string("providerEntityId").nullable();
      table.real("confidence").nullable();
      table.timestamp("verifiedAt").nullable();
      table.string("verifiedBy").nullable();
      table.timestamp("validFrom").nullable();
      table.timestamp("validUntil").nullable();
      table.json("metadata").default("{}");
      table.timestamp("createdAt");
      table.timestamp("updatedAt");
      table.foreignKey("parentId", "geon_territorial_entities", "id");
      table.foreignKey("mergedIntoId", "geon_territorial_entities", "id");
      table.foreignKey("kind", "geon_territorial_kinds", "code");
      table.index("idx_geon_terr_country_kind", ["countryCode", "kind"]);
      table.index("idx_geon_terr_parent_id", ["parentId"]);
      table.index("idx_geon_terr_name_ascii", ["nameAscii"]);
      table.index("idx_geon_terr_status", ["status"]);
      table.index("idx_geon_terr_centroid", ["centroidLongitude", "centroidLatitude"]);
    });

    // Une entité canonique kind=country par pays (alpha-2 non nul).
    schema.createIndex("geon_territorial_entities", "uniq_geon_terr_country_root", ["countryCode"], {
      unique: true,
      where: [equals("kind", "country"), isNotNull("countryCode")],
    });
    // Unicité des codes officiels (autorité + pays + type + code), hors codes absents.
    schema.createIndex(
      "geon_territorial_entities",
      "uniq_geon_terr_official_code",
      ["countryCode", "codeAuthority", "kind", "code"],
      { unique: true, where: [isNotNull("code"), isNotNull("countryCode")] },
    );
    // Idempotence des imports : une référence fournisseur par entité.
    schema.createIndex(
      "geon_territorial_entities",
      "uniq_geon_terr_provider_entity",
      ["providerId", "providerEntityId"],
      { unique: true, where: isNotNull("providerEntityId") },
    );

    // ─── Noms alternatifs / localisés / historiques ───
    schema.createTable("geon_territorial_names", (table) => {
      table.string("id").primary();
      table.string("territorialEntityId");
      table.string("language");
      table.string("script").nullable();
      table.string("name");
      table.string("nameAscii");
      table.string("nameType").default("alternate");
      table.boolean("isPreferred").default(false);
      table.timestamp("createdAt");
      table.foreignKey("territorialEntityId", "geon_territorial_entities", "id");
      table.index("idx_geon_terr_names_entity_id", ["territorialEntityId"]);
      table.index("idx_geon_terr_names_name_ascii", ["nameAscii"]);
      table.index("idx_geon_terr_names_language", ["language"]);
    });

    // ─── Jointure entité territoriale ↔ géométries (limites datées) ───
    schema.createTable("geon_territorial_areas", (table) => {
      table.string("territorialEntityId");
      table.string("areaId");
      table.boolean("isPrimary").default(false);
      table.timestamp("createdAt");
      table.primary(["territorialEntityId", "areaId"]);
      table.index("idx_geon_terr_areas_area_id", ["areaId"]);
    });

    // ─── Codes postaux ───
    schema.createTable("geon_postal_codes", (table) => {
      table.string("id").primary();
      table.string("countryCode", 2);
      table.string("code");
      table.string("territorialEntityId").nullable();
      table.string("label").nullable();
      table.real("latitude").nullable();
      table.real("longitude").nullable();
      table.integer("accuracy").nullable();
      table.string("provenance").nullable();
      table.string("providerId").nullable();
      table.json("metadata").default("{}");
      table.timestamp("createdAt");
      table.foreignKey("territorialEntityId", "geon_territorial_entities", "id");
      table.index("idx_geon_postal_country_code", ["countryCode", "code"]);
      table.index("idx_geon_postal_territorial_entity_id", ["territorialEntityId"]);
    });

    // ─── Rattachement territorial additif (nullable, sans backfill) ───
    schema.addColumn("geon_places", "territorialEntityId", "string", (col) => col.nullable());
    schema.createIndex("geon_places", "idx_geon_places_territorial_entity_id", ["territorialEntityId"]);
    schema.addColumn("geon_addresses", "territorialEntityId", "string", (col) => col.nullable());
    schema.createIndex("geon_addresses", "idx_geon_addresses_territorial_entity_id", ["territorialEntityId"]);
    schema.addColumn("geon_external_references", "territorialEntityId", "string", (col) => col.nullable());
    schema.createIndex(
      "geon_external_references",
      "idx_geon_extref_territorial_entity_id",
      ["territorialEntityId"],
    );

    // Données initiales — catalogue des types territoriaux système
    const territorialKinds: { code: string; label: string; category: string }[] = [
      { code: "country", label: "Pays", category: "administrative" },
      { code: "continent", label: "Continent", category: "geographic" },
      { code: "region", label: "Région", category: "administrative" },
      { code: "state", label: "État", category: "administrative" },
      { code: "province", label: "Province", category: "administrative" },
      { code: "department", label: "Département", category: "administrative" },
      { code: "wilaya", label: "Wilaya", category: "administrative" },
      { code: "daira", label: "Daïra", category: "administrative" },
      { code: "commune", label: "Commune", category: "administrative" },
      { code: "municipality", label: "Municipalité", category: "administrative" },
      { code: "city", label: "Ville", category: "settlement" },
      { code: "locality", label: "Localité", category: "settlement" },
      { code: "district", label: "District", category: "administrative" },
      { code: "neighborhood", label: "Quartier", category: "settlement" },
      { code: "custom", label: "Personnalisé", category: "custom" },
    ];

    for (const kind of territorialKinds) {
      data.insert(
        "geon_territorial_kinds",
        {
          code: kind.code,
          label: kind.label,
          category: kind.category,
          isSystem: true,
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
    schema.dropColumn("geon_external_references", "territorialEntityId", { ifExists: true });
    schema.dropColumn("geon_addresses", "territorialEntityId", { ifExists: true });
    schema.dropColumn("geon_places", "territorialEntityId", { ifExists: true });
    schema.dropTable("geon_postal_codes");
    schema.dropTable("geon_territorial_areas");
    schema.dropTable("geon_territorial_names");
    schema.dropTable("geon_territorial_entities");
    schema.dropTable("geon_territorial_kinds");
  },
};

export default migration;
