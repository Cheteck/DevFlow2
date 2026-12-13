# Audit du Schéma de Base de Données — BAC Geon

**Date :** 2026-12-13  
**Version auditée :** Migration v1.002 (`geon.schema.v1.002_alter_id_columns_to_string`)  
**Auteur :** Agent d'audit automatique

---

## 1. Résumé Exécutif

Le schéma actuel de Geon (migrations v1.001 + v1.002) fournit un socle **opérationnel et propre** pour les primitives géographiques de base (Places, Addresses, Locations, Areas). Il respecte les conventions MosaiX (camelCase, pas d'ORM leak, migrations DSL).

**Points forts :**
- Adresses structurées selon standard xAL/UPU S42 (champs `thoroughfare`, `locality`, `administrativeArea`, `countryCode`, etc.)
- Coordonnées stockées en colonnes `longitude`/`latitude` `REAL` + `altitude` optionnelle
- Niveaux de confidentialité (`PrivacyLevel`) pour positions
- Géométries de zones en JSONB (Point, Polygon, MultiPolygon, Circle)
- Catalogue de types de lieux (`geon_place_types`) extensible

**Lacunes majeures identifiées pour "villes, pays, coordonnées" :**
| Domaine | État actuel | Problème |
|---------|-------------|----------|
| **Villes** | Champ `locality` libre dans `geon_addresses` | Pas de référentiel villes, pas de hiérarchie admin, pas de population, pas de fuseau horaire |
| **Pays** | Champ `countryCode` (ISO 3166-1 alpha-2) + `country` (libre) | Pas de table de référence pays, pas de noms multilingues, pas de capitale, pas de téléphone/indicatif |
| **Régions/États** | `administrativeArea` + `dependentAdministrativeArea` (libres) | Pas de norme (ISO 3166-2), pas de hiérarchie pays→région→ville |
| **Coordonnées villes** | Uniquement via adresses/locations liées à un `Place` | Pas de centroïde ville, pas de bounding box ville, pas de géométrie administrative |
| **Fuseaux horaires** | Absent | Requis pour affichage heures locales, planification événements |
| **Codes postaux** | `postalCode` libre | Pas de validation, pas de lien ville↔code postal |

---

## 2. Analyse Détaillée du Schéma Actuel

### 2.1 Tables Principales (Migration v1.002)

```sql
-- geon_places : Lieu identifiable (POI, établissement, etc.)
id (PK, string)        -- format "place-<uuid>"
name, slug, description
type (FK→geon_place_types.code)
customType, status, visibility
primaryAddressId, primaryLocationId (FK string)
spaceId, ownerId
metadata (JSONB), tags (JSONB)
createdAt, updatedAt, archivedAt

-- geon_addresses : Adresse postale structurée
id (PK, string)        -- format "addr-<uuid>"
placeId (FK→geon_places)
type (postal|physical|billing|shipping|registered|other)
isPrimary
recipient, department, thoroughfare, premiseNumber, subPremise
thoroughfareName, thoroughfareType
dependentLocality, locality          -- ← VILLE ICI (texte libre)
dependentAdministrativeArea, administrativeArea  -- ← RÉGION/ÉTAT ICI
postalCode, country, countryCode (2 chars)  -- ← PAYS ICI
language, script, formatted
longitude, latitude, altitude (REAL, nullable)
confidence, provenance, providerId, providerPlaceId
verifiedAt, verifiedBy, status (draft|verified|disputed|obsolete)
metadata (JSONB)

-- geon_locations : Position géographique ponctuelle
id (PK, string)        -- format "loc-<uuid>"
placeId (FK→geon_places)
longitude, latitude (REAL, NOT NULL)
altitude, accuracy
label, purpose (primary|entrance|access|delivery|parking|centroid|custom)
observedAt, validUntil
source (GeoProvenance), providerId, providerLocationId
confidence, privacyLevel (public|space|private|ephemeral)
consentId, metadata (JSONB)

-- geon_areas : Zone / géométrie
id (PK, string)        -- format "area-<uuid>"
name, description
type (circle|polygon|multipolygon|administrative|coverage|...)
geometryType, geometryCoordinates (JSONB), geometryCrs (default EPSG:4326)
spaceId, ownerId, metadata, tags
validFrom, validUntil

-- geon_place_types : Catalogue types de lieux (clé naturelle = code)
code (PK), label, parentCode, isActive, metadata
```

### 2.2 Index Existant (Spatial)

| Table | Index |
|-------|-------|
| `geon_addresses` | `countryCode`, `postalCode`, `placeId`, `status`, `isPrimary` |
| `geon_locations` | `placeId`, `privacyLevel`, `observedAt`, `validUntil`, `source` |
| `geon_places` | `spaceId`, `ownerId`, `type`, `visibility`, `status`, `slug+spaceId` (unique) |
| `geon_areas` | `spaceId`, `ownerId`, `type`, `validFrom`, `validUntil` |

**Manquant :** Index spatial performant (haversine en `WHERE` = scan séquentiel). Pas de `PostGIS`, pas de `GIST` sur `ll_to_earth` / `earth_box`.

---

## 3. Gaps Identifiés par Cas d'Usage

### 3.1 Recherche / Autocomplétion Villes

| Besoin | État | Solution requise |
|--------|------|------------------|
| Suggérer "Alger", "Oran", "Constantine" à la saisie | `locality` texte libre, pas d'index trigram | Table `geon_cities` + index `pg_trgm` sur `name_ascii` / `name_local` |
| Filtrer par pays/région | `countryCode` + `administrativeArea` textes libres | FK vers `geon_countries` + `geon_admin_divisions` |
| Population pour tri pertinence | Absent | Colonne `population` sur `geon_cities` |
| Noms alternatifs / exonymes | Absent | Table `geon_city_names` (langue, nom, type: official/alternate/historic) |

### 3.2 Géocodage Inverse (Coordonnées → Ville/Pays)

| Besoin | État | Solution requise |
|--------|------|------------------|
| "Quelle ville pour lat/lon ?" | Requête `ST_Contains` sur polygones admin absents | Polygones administratifs dans `geon_admin_divisions.geometry` + index spatial |
| "Quel pays pour lat/lon ?" | `countryCode` sur adresse la plus proche (approx.) | Polygone pays dans `geon_countries.geometry` ou jointure admin level 0 |

### 3.3 Calcul Distance / Routage

| Besoin | État | Solution requise |
|--------|------|------------------|
| Distance ville→ville | Haversine sur centroïdes adresses (imprécis) | Centroïde ville (`geon_cities.centroid`) + géométrie admin pour distance bord-à-bord |
| Routage urbain | Fournisseurs externes (OSRM/Valhalla) | OK via adapters, mais pas de cache géométrique local |

### 3.4 Affichage / Localisation

| Besoin | État | Solution requise |
|--------|------|------------------|
| Fuseau horaire ville | Absent | `geon_cities.timezone` (ex: `Africa/Algiers`) |
| Nom localisé ville | `locality` unique | `geon_city_names` par langue |
| Indicatif téléphone pays | Absent | `geon_countries.phone_code` |
| Drapeau / emoji pays | Absent | `geon_countries.flag_emoji` ou `emoji_code` |

---

## 4. Proposition d'Évolution du Schéma

### 4.1 Nouvelles Tables de Référence (Migration v1.003)

```sql
-- ─── Pays (ISO 3166-1) ───
CREATE TABLE geon_countries (
  code        CHAR(2) PRIMARY KEY,           -- ISO 3166-1 alpha-2 (ex: DZ, FR, US)
  code3       CHAR(3) NOT NULL,              -- ISO 3166-1 alpha-3 (ex: DZA, FRA, USA)
  numeric     SMALLINT NOT NULL,             -- ISO 3166-1 numeric (ex: 012, 250, 840)
  name_en     VARCHAR(100) NOT NULL,         -- Nom anglais officiel
  name_fr     VARCHAR(100) NOT NULL,         -- Nom français officiel
  name_local  VARCHAR(100),                  -- Nom dans langue officielle du pays
  capital     VARCHAR(100),                  -- Ville capitale
  continent   VARCHAR(2) NOT NULL,           -- AF, AN, AS, EU, NA, OC, SA
  region      VARCHAR(50),                   -- Sous-région UN M49
  subregion   VARCHAR(50),
  phone_code  VARCHAR(10),                   -- Indicatif téléphonique (ex: +213, +33, +1)
  tld         VARCHAR(10),                   -- TLD (ex: .dz, .fr, .us)
  currency    CHAR(3),                       -- ISO 4217 (ex: DZD, EUR, USD)
  languages   TEXT[],                        -- Codes ISO 639-1 (ex: {ar,fr}, {fr}, {en})
  flag_emoji  VARCHAR(10),                   -- Emoji drapeau (🇩🇿, 🇫🇷, 🇺🇸)
  is_active   BOOLEAN DEFAULT true,
  geometry    JSONB,                         -- Polygone/MultiPolygone pays (EPSG:4326)
  bbox        JSONB,                         -- {minLon, minLat, maxLon, maxLat} précalculé
  metadata    JSONB DEFAULT '{}',
  created_at  TIMESTAMPTZ DEFAULT now(),
  updated_at  TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_geon_countries_continent ON geon_countries(continent);
CREATE INDEX idx_geon_countries_region ON geon_countries(region);
-- Index spatial si PostGIS : CREATE INDEX idx_geon_countries_geom ON geon_countries USING GIST (geometry);

-- ─── Divisions Administratives (ISO 3166-2 + niveaux inférieurs) ───
-- Niveaux : 0=pays, 1=région/état/province, 2=département/comté, 3=ville/commune, 4=arrondissement/quartier
CREATE TABLE geon_admin_divisions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code    CHAR(2) NOT NULL REFERENCES geon_countries(code),
  parent_id       UUID REFERENCES geon_admin_divisions(id),  -- Hiérarchie
  level           SMALLINT NOT NULL CHECK (level BETWEEN 0 AND 4),
  code            VARCHAR(20) NOT NULL,                      -- Code ISO 3166-2 (niv.1) ou code local
  name_en         VARCHAR(150) NOT NULL,
  name_fr         VARCHAR(150),
  name_local      VARCHAR(150),
  name_ascii      VARCHAR(150),                              -- Sans diacritiques pour recherche
  type            VARCHAR(50),                               -- region, state, province, department, county, city, commune, district, arrondissement
  geometry        JSONB,                                     -- Polygone/MultiPolygone (EPSG:4326)
  bbox            JSONB,                                     -- Bounding box précalculé
  centroid        JSONB,                                     -- {lon, lat} centroïde
  population      BIGINT,
  timezone        VARCHAR(50),                               -- IANA tz (ex: Africa/Algiers)
  metadata        JSONB DEFAULT '{}',
  is_active       BOOLEAN DEFAULT true,
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now(),
  UNIQUE (country_code, code, level)
);

CREATE INDEX idx_geon_admin_div_parent ON geon_admin_divisions(parent_id);
CREATE INDEX idx_geon_admin_div_level ON geon_admin_divisions(level);
CREATE INDEX idx_geon_admin_div_code ON geon_admin_divisions(country_code, code);
CREATE INDEX idx_geon_admin_div_name_ascii ON geon_admin_divisions USING gin (name_ascii gin_trgm_ops);
-- Index spatial si PostGIS : CREATE INDEX idx_geon_admin_div_geom ON geon_admin_divisions USING GIST (geometry);

-- ─── Villes / Communes (niveau 3 principalement, mais extensible) ───
-- Vue matérialisée ou table déduplicée depuis admin_divisions level 3/4
CREATE TABLE geon_cities (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_division_id UUID NOT NULL REFERENCES geon_admin_divisions(id),  -- Lien vers la division admin
  country_code    CHAR(2) NOT NULL REFERENCES geon_countries(code),
  name_en         VARCHAR(150) NOT NULL,
  name_fr         VARCHAR(150),
  name_local      VARCHAR(150),
  name_ascii      VARCHAR(150) NOT NULL,
  latitude        REAL NOT NULL,
  longitude       REAL NOT NULL,
  altitude        INTEGER,                          -- En mètres
  population      BIGINT,
  timezone        VARCHAR(50) NOT NULL,             -- IANA tz
  feature_class   CHAR(1),                          -- P=ville, A=administratif (GeoNames)
  feature_code    VARCHAR(10),                      -- PPL, PPLA, PPLC, etc.
  is_capital      BOOLEAN DEFAULT false,
  is_major        BOOLEAN DEFAULT false,            -- Ville majeure (population > seuil)
  metadata        JSONB DEFAULT '{}',
  created_at      TIMESTAMPTZ DEFAULT now(),
  updated_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_geon_cities_country ON geon_cities(country_code);
CREATE INDEX idx_geon_cities_name_ascii ON geon_cities USING gin (name_ascii gin_trgm_ops);
CREATE INDEX idx_geon_cities_population ON geon_cities(population DESC);
CREATE INDEX idx_geon_cities_coords ON geon_cities(longitude, latitude);
-- Index spatial si PostGIS : CREATE INDEX idx_geon_cities_point ON geon_cities USING GIST (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326));

-- ─── Noms Alternatifs Villes (exonymes, historiques, langues) ───
CREATE TABLE geon_city_names (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  city_id         UUID NOT NULL REFERENCES geon_cities(id) ON DELETE CASCADE,
  language        CHAR(3) NOT NULL,                 -- ISO 639-2/T ou 639-1
  name            VARCHAR(200) NOT NULL,
  name_ascii      VARCHAR(200),
  type            VARCHAR(20) DEFAULT 'alternate',  -- official, alternate, historic, colloquial, short
  is_preferred    BOOLEAN DEFAULT false,
  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_geon_city_names_city ON geon_city_names(city_id);
CREATE INDEX idx_geon_city_names_lang ON geon_city_names(language);
CREATE INDEX idx_geon_city_names_ascii ON geon_city_names USING gin (name_ascii gin_trgm_ops);

-- ─── Codes Postaux (liaison Ville ↔ Code Postal) ───
CREATE TABLE geon_postal_codes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code    CHAR(2) NOT NULL REFERENCES geon_countries(code),
  postal_code     VARCHAR(20) NOT NULL,
  city_id         UUID REFERENCES geon_cities(id),
  admin_division_id UUID REFERENCES geon_admin_divisions(id),  -- Niveau 2 ou 3
  latitude        REAL,
  longitude       REAL,
  accuracy        SMALLINT,                               -- 1=centroïde ville, 2=approx, 3=boîte postale
  metadata        JSONB DEFAULT '{}',
  created_at      TIMESTAMPTZ DEFAULT now(),
  UNIQUE (country_code, postal_code)
);

CREATE INDEX idx_geon_postal_city ON geon_postal_codes(city_id);
CREATE INDEX idx_geon_postal_admin ON geon_postal_codes(admin_division_id);
```

### 4.2 Modifications Tables Existantes (Migration v1.004)

```sql
-- ─── geon_addresses : Ajouter FK vers villes/pays normalisés ───
ALTER TABLE geon_addresses
  ADD COLUMN city_id UUID REFERENCES geon_cities(id),
  ADD COLUMN admin_division_id UUID REFERENCES geon_admin_divisions(id),
  ADD COLUMN country_id CHAR(2) REFERENCES geon_countries(code),  -- Redondant avec countryCode mais FK explicite
  -- Garder locality, administrativeArea, countryCode pour compatibilité / saisie libre
  -- Mais ajouter contrainte : si city_id présent → locality/admin_division/country_id déduits

-- ─── geon_places : Ajouter référence ville/pays pour filtrage rapide ───
ALTER TABLE geon_places
  ADD COLUMN city_id UUID REFERENCES geon_cities(id),
  ADD COLUMN admin_division_id UUID REFERENCES geon_admin_divisions(id),
  ADD COLUMN country_id CHAR(2) REFERENCES geon_countries(code);

CREATE INDEX idx_geon_places_city ON geon_places(city_id);
CREATE INDEX idx_geon_places_admin_div ON geon_places(admin_division_id);
CREATE INDEX idx_geon_places_country ON geon_places(country_id);

-- ─── geon_locations : Ajouter timezone déduite ───
ALTER TABLE geon_locations
  ADD COLUMN timezone VARCHAR(50);  -- Calculé via géométrie admin_divisions ou table timezone
```

---

## 5. Stratégie de Peuplement (Seed Data)

### 5.1 Sources Recommandées

| Donnée | Source | Licence | Méthode |
|--------|--------|---------|---------|
| Pays (ISO 3166-1) | ISO / Unicode CLDR | Libre | Import statique JSON |
| Divisions admin (ISO 3166-2) | GeoNames / GADM / OSM | Variable | Import shapefile → JSONB |
| Villes (GeoNames) | geonames.org | Creative Commons BY 4.0 | Dump `cities15000.txt` + `alternateNames.txt` |
| Codes postaux | GeoNames / pays officiels | Variable | Import par pays |
| Fuseaux horaires | IANA tz database | Domaine public | Inclus dans GeoNames |
| Polygones admin | Natural Earth / GADM / OSM | Variable | Simplification (Douglas-Peucker) pour stockage JSONB |

### 5.2 Couverture Prioritaire (Phase 1)

1. **Algérie** (pays cible IJIDeals) — 58 wilayas + communes, codes postaux, fuseau `Africa/Algiers`
2. **France** — Régions, départements, communes, codes postaux, fuseau `Europe/Paris`
3. **International** — Pays + capitales + grandes villes (population > 100k)

### 5.3 Script de Seed (Exemple)

```typescript
// apps/geon/src/infrastructure/seeds/seed-countries.ts
import { data } from "@mosaix/migrations";
// Insert depuis @mosaix/schemas/countries.json (généré depuis CLDR)

export async function seedCountries(context: MigrationContext) {
  const countries = await import("../../../schemas/data/countries.json");
  for (const c of countries.default) {
    await context.data.insert("geon_countries", {
      code: c.alpha2,
      code3: c.alpha3,
      numeric: c.numeric,
      name_en: c.name.en,
      name_fr: c.name.fr,
      name_local: c.name.local,
      capital: c.capital,
      continent: c.continent,
      region: c.region,
      subregion: c.subregion,
      phone_code: c.phoneCode,
      tld: c.tld,
      currency: c.currency,
      languages: c.languages,
      flag_emoji: c.flag,
      geometry: c.geometry,     // GeoJSON Polygon/MultiPolygon
      bbox: c.bbox,
      is_active: true,
      metadata: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, { onConflictIgnore: true });
  }
}
```

---

## 6. Impact sur le Code Existant

### 6.1 Domain Types (`src/domain/types.ts`)

**Ajouts requis :**
```typescript
// Nouvelles interfaces
export interface Country {
  readonly code: string;           // ISO 3166-1 alpha-2
  readonly code3: string;
  readonly numeric: number;
  readonly nameEn: string;
  readonly nameFr: string;
  readonly nameLocal?: string;
  readonly capital?: string;
  readonly continent: string;
  readonly region?: string;
  readonly subregion?: string;
  readonly phoneCode?: string;
  readonly tld?: string;
  readonly currency?: string;
  readonly languages: string[];
  readonly flagEmoji?: string;
  readonly geometry?: GeoJSONPolygon | GeoJSONMultiPolygon;
  readonly bbox?: { minLon: number; minLat: number; maxLon: number; maxLat: number };
}

export interface AdminDivision {
  readonly id: UUID;
  readonly countryCode: string;
  readonly parentId?: UUID;
  readonly level: 0 | 1 | 2 | 3 | 4;
  readonly code: string;
  readonly nameEn: string;
  readonly nameFr?: string;
  readonly nameLocal?: string;
  readonly nameAscii: string;
  readonly type: string;
  readonly geometry?: GeoAreaGeometry;
  readonly bbox?: BoundingBox;
  readonly centroid?: Coordinates;
  readonly population?: number;
  readonly timezone?: string;
}

export interface City {
  readonly id: UUID;
  readonly adminDivisionId: UUID;
  readonly countryCode: string;
  readonly nameEn: string;
  readonly nameFr?: string;
  readonly nameLocal?: string;
  readonly nameAscii: string;
  readonly coordinates: Coordinates;
  readonly altitude?: number;
  readonly population?: number;
  readonly timezone: string;
  readonly featureClass?: string;
  readonly featureCode?: string;
  readonly isCapital: boolean;
  readonly isMajor: boolean;
}

export interface PostalCode {
  readonly id: UUID;
  readonly countryCode: string;
  readonly code: string;
  readonly cityId?: UUID;
  readonly adminDivisionId?: UUID;
  readonly coordinates?: Coordinates;
  readonly accuracy?: 1 | 2 | 3;
}
```

**Modifications `StructuredAddress` :**
```typescript
export interface StructuredAddress {
  // ... existants
  readonly cityId?: UUID;                    // NOUVEAU : FK ville normalisée
  readonly adminDivisionId?: UUID;           // NOUVEAU : FK division admin
  readonly countryId?: string;               // NOUVEAU : FK pays (ISO alpha-2)
  // localité, administrativeArea, countryCode gardés pour saisie libre / rétrocompat
}
```

### 6.2 Repository Ports (`src/application/ports/geon-ports.ts`)

**Nouvelles méthodes :**
```typescript
export interface CountryRepositoryPort {
  getCountry(code: string): Promise<Country | undefined>;
  listCountries(filters: { continent?: string; region?: string; activeOnly?: boolean }): Promise<Country[]>;
  findCountryByPoint(coordinates: Coordinates): Promise<Country | undefined>;  // Point-in-polygon
}

export interface AdminDivisionRepositoryPort {
  getDivision(id: UUID): Promise<AdminDivision | undefined>;
  getDivisionsByCountry(countryCode: string, level?: number): Promise<AdminDivision[]>;
  getDivisionsByParent(parentId: UUID): Promise<AdminDivision[]>;
  findDivisionByPoint(coordinates: Coordinates, level?: number): Promise<AdminDivision | undefined>;
  findContainingDivisions(coordinates: Coordinates): Promise<AdminDivision[]>;  // Tous niveaux
}

export interface CityRepositoryPort {
  getCity(id: UUID): Promise<City | undefined>;
  getCityByNameAscii(nameAscii: string, countryCode?: string): Promise<City[]>;
  searchCities(params: {
    query?: string;           // Trigram sur name_ascii
    countryCode?: string;
    adminDivisionId?: UUID;
    minPopulation?: number;
    limit?: number;
    offset?: number;
  }): Promise<{ cities: City[]; total: number }>;
  findCityByPoint(coordinates: Coordinates): Promise<City | undefined>;  // Centroïde + rayon
  getNearbyCities(center: Coordinates, radiusKm: number, limit?: number): Promise<City[]>;
}

export interface PostalCodeRepositoryPort {
  getPostalCode(countryCode: string, code: string): Promise<PostalCode | undefined>;
  getPostalCodesByCity(cityId: UUID): Promise<PostalCode[]>;
  getPostalCodesByAdminDivision(adminDivisionId: UUID): Promise<PostalCode[]>;
  findPostalCodeByPoint(coordinates: Coordinates): Promise<PostalCode | undefined>;
}
```

### 6.3 Service Applicatif (`src/application/geon.service.ts`)

**Nouvelles capabilities :**
```typescript
// Géocodage inverse enrichi
async reverseGeocodeEnriched(coordinates: Coordinates, options: { language?: string } = {}): Promise<{
  address: StructuredAddress;
  country?: Country;
  adminDivisions: AdminDivision[];    // Du pays à la commune
  city?: City;
  postalCode?: PostalCode;
  confidence: ConfidenceLevel;
}>

// Recherche villes
async searchCities(query: string, options: { countryCode?: string; limit?: number } = {}): Promise<City[]>
async getCity(id: UUID): Promise<City | undefined>
async getCitiesByCountry(countryCode: string, options: { minPopulation?: number; limit?: number } = {}): Promise<City[]>
async getNearbyCities(center: Coordinates, radiusKm: number, limit?: number): Promise<City[]>

// Infos pays
async getCountry(code: string): Promise<Country | undefined>
async listCountries(): Promise<Country[]>
async getCountryByPoint(coordinates: Coordinates): Promise<Country | undefined>

// Divisions admin
async getAdminDivisions(countryCode: string, level?: number): Promise<AdminDivision[]>
async getAdminDivisionTree(countryCode: string): Promise<AdminDivision[]>  // Hiérarchie complète
async findAdminDivisionsByPoint(coordinates: Coordinates): Promise<AdminDivision[]>

// Codes postaux
async getPostalCode(countryCode: string, code: string): Promise<PostalCode | undefined>
async validatePostalCode(countryCode: string, code: string, cityId?: UUID): Promise<boolean>
```

### 6.4 Schémas HTTP (`src/application/geon-schemas.ts`)

**Nouveaux endpoints (REST) :**
```
GET    /geon/v1/countries                    → Liste pays (filtres continent, region)
GET    /geon/v1/countries/:code              → Détail pays
GET    /geon/v1/countries/by-point           → Pays par coordonnées (query: lon, lat)

GET    /geon/v1/admin-divisions              → Divisions admin (filtres country, level, parent)
GET    /geon/v1/admin-divisions/:id          → Détail division
GET    /geon/v1/admin-divisions/tree/:countryCode  → Arbre complet
GET    /geon/v1/admin-divisions/by-point     → Divisions contenant un point

GET    /geon/v1/cities                       → Recherche villes (query, country, minPop)
GET    /geon/v1/cities/:id                   → Détail ville
GET    /geon/v1/cities/nearby                → Villes à proximité (lon, lat, radiusKm)
GET    /geon/v1/cities/by-point              → Ville la plus proche d'un point

GET    /geon/v1/postal-codes/:countryCode/:code  → Détail code postal
GET    /geon/v1/postal-codes/by-point            → Code postal par coordonnées
```

---

## 7. Migration Plan (Phasé)

| Phase | Description | Migrations | Livrables |
|-------|-------------|------------|-----------|
| **P1** | Tables de référence (Pays, Divisions, Villes, Codes postaux) + Seed Algérie/France | `v1.003_create_geon_reference_tables` | Tables + indexes + seed de base |
| **P2** | FK sur tables existantes (addresses, places, locations) | `v1.004_add_geon_reference_fks` | Colonnes `city_id`, `admin_division_id`, `country_id` + indexes |
| **P3** | Ports, Repository, Service, Schemas HTTP | Code changes | Capabilities `geon.countries.*`, `geon.cities.*`, `geon.admin.*`, `geon.postal.*` |
| **P4** | Géocodage inverse enrichi + Autocomplétion villes | Code changes | `geon.geocoding.reverseEnriched`, `geon.cities.suggest` |
| **P5** | (Optionnel) PostGIS + Index spatiaux GIST | `v1.005_enable_postgis` | Performance requêtes spatiales > 10k villes |

---

## 8. Estimations

| Élément | Effort | Risques |
|---------|--------|---------|
| Migration P1 (schéma + seed) | 2-3 jours | Qualité données GeoNames (doublons, noms) |
| Migration P2 (FK + backfill) | 1-2 jours | Backfill `city_id` depuis `locality` existant (matching flou) |
| Code P3 (ports/repo/service) | 3-4 jours | Alignement types domaine/ports/ORM |
| Code P4 (geocoding enrichi) | 2-3 jours | Algo point-in-polygon JSONB sans PostGIS (perf) |
| PostGIS (P5) | 1 jour | Dépendance extension PG, migrations données |

---

## 9. Recommandations Immédiates

1. **Créer la migration `v1.003`** avec les 5 tables de référence (pays, divisions admin, villes, noms alternatifs, codes postaux)
2. **Générer le seed initial** depuis `@mosaix/schemas/data/countries.json` (CLDR) + GeoNames `cities15000.txt` pour Algérie/France
3. **Ajouter `pg_trgm`** extension pour autocomplétion trigram sur `name_ascii`
4. **Reporter PostGIS** à P5 : le JSONB + bounding box + haversine suffit pour < 50k villes
5. **Backfill progressif** : `city_id` sur `geon_addresses` via job asynchrone (matching `locality` + `countryCode` → `geon_cities`)

---

## 10. Décision Requise

| Question | Options | Recommandation |
|----------|---------|----------------|
| Source villes mondiale ? | GeoNames (gratuit, CC BY) vs Geonames.org payant vs OSM | **GeoNames gratuit** (cities15000.txt = 15k villes > 15k hab) + complétion OSM pour Algérie |
| Niveau divisions admin ? | 3 niveaux (pays/région/ville) vs 5 niveaux (ISO) | **5 niveaux** (ISO 3166-2 + communes) pour flexibilité future |
| PostGIS dès maintenant ? | Oui / Non (P5) | **Non** — JSONB + bbox + haversine portable, PostGIS seulement si > 100k requêtes/jour |
| Fuseau horaire stocké où ? | Sur `geon_cities` + `geon_admin_divisions` (niveau 1) | **Les deux** : ville pour précision, région pour fallback |

---

*Rapport généré automatiquement — À valider par l'équipe Geon avant implémentation.*