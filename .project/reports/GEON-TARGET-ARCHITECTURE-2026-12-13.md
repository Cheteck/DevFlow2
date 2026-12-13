# Geon — Conception architecturale et structure de données cible

| Champ | Valeur |
|---|---|
| Date | 2026-12-13 |
| Périmètre | BAC `@ijideals/geon` — modèle cible « entités territoriales, villes, pays, coordonnées » |
| Statut | **Conception uniquement — aucune implémentation** (mission §1/§10 : pas de code, migration ou commit sans validation explicite de l'Admin) · Arbitrage ChatGPT intégré en §12 (3 rounds, 2026-12-13) |
| Sources | Discussion ChatGPT `6b1dfb66…` (récupérée par import bridge, 6 messages) · Code `apps/geon` lu intégralement · ADR-0042, ADR-0046 · Étude `GEON-LOCATION-WORKFLOWS-2026-12-11.md` · Audit schéma du même jour `GEON-DATABASE-SCHEMA-AUDIT-2026-12-13.md` |

> **Écart assumé avec l'audit du même jour** : ce document remplace la proposition « tables séparées `geon_countries` / `geon_admin_divisions` / `geon_cities` » de l'audit par **une table territoriale unifiée auto-référencée** (décision D1 ci-dessous), conformément au concept `TerritorialEntity` de la discussion cible. L'audit reste valide pour l'analyse de l'existant (§2 y est repris en faits).

---

## 0. Faits vérifiés / Hypothèses / Propositions / Décisions à valider

### FAITS vérifiés (preuves dans le dépôt)

| # | Fait | Preuve |
|---|---|---|
| F1 | Schéma actuel v1.002 : 9 tables (`geon_places`, `geon_addresses`, `geon_locations`, `geon_areas`, `geon_external_references`, 3 jointures, `geon_place_types`), IDs `string` préfixés (`place-…`, `addr-…`), coordonnées `REAL longitude/latitude`, géométries de zone en JSON, aucun `tenantId` | `migrations/20261212183000_alter_geon_id_columns.ts`, `responsibilities.md:158-164` |
| F2 | Adresse = xAL/UPU S42 en **texte libre** (`locality`, `administrativeArea`, `countryCode`…) ; aucune table ville/pays/région, aucun référentiel wilaya/commune seedé | `domain/types.ts:288-306`, migration v1.002 |
| F3 | Aucun contrat géographique dans `@mosaix/contracts` ; seul `ActorReference {namespace, type, id}` (ADR-0046), dont le commentaire cite déjà `"geon"` comme namespace possible | `packages/contracts/src/actor/actor-contract.ts:17-25` |
| F4 | **PostGIS explicitement rejeté** par ADR-0042 : haversine SQL portable sur `latitude`/`longitude` dans les deux grammaires ; réouverture future uniquement via une capacité `spatialExtension` sans changer l'AST | `.project/decisions/ADR-0042…md:288,792` ; `packages/database/src/sql/grammar.ts:728` (« No PostGIS, no extension ») |
| F5 | Le DSL de migration **rejette `rawSql`** (validator + compiler tests) : ni `CREATE EXTENSION` (PostGIS, `pg_trgm`), ni type `geometry` natif ne sont exprimables aujourd'hui dans une migration Geon ; le SchemaBuilder offre `string/text/integer/bigInteger/real/boolean/json/timestamp/enum`, FK, index uniques (dont partiels via `createIndex(..., {unique, where})`, patron commerce v1.007) | `packages/migrations/src/{migration,schema-builder,validator.test,compiler.test}.ts` |
| F6 | Capacités géospatiales existantes et testées : haversine SQL paramétré, pré-filtre bbox, point-in-polygon/plolyline en mémoire, `ExternalReference` générique (`entityType` libre) comme mécanisme de lien inter-BAC ; confidentialité G1 et résolution entité→lieux G2 livrées depuis l'étude du 2026-12-11 | `postgres-repository.ts`, `geon.service.ts` |
| F7 | **Aucun consommateur territorial existant** : grep `territorial|geonPlace` dans `apps/solara` = 0 ; Booking/Avenza/Spaces portent leurs représentations texte libre incompatibles (étude 2026-12-11 §4) | grep + étude précitée |
| F8 | Geon est **dormant** (non inscrit `config/bacs.json`), composition root G5 livré mais activation = décision séparée non prise | `composition-root.ts:9-11`, étude 2026-12-11 §1 |

### HYPOTHÈSES (non vérifiées dans le dépôt)

- H1 — Le référentiel cible prioritaire est l'Algérie (58 wilayas ONS) puis la France, le reste du monde en seed ISO minimal. *(À confirmer par l'Admin — voir D8.)*
- H2 — Les volumes restent ceux d'un référentiel seedé (< ~150 k entités territoriales, < ~1 M codes postaux) et les requêtes spatiales restent des lectures peu fréquentes, compatibles haversine + pré-filtre.
- H3 — Solara créera un jour un profil social territorial ; aucun code Solara ne le fait aujourd'hui (F7).

### PROPOSITIONS

Toutes les sections 1–9 ci-dessous. Elles ne sont **pas** des fonctionnalités existantes.

### DÉCISIONS À VALIDER PAR L'ADMIN (bloquantes avant implémentation)

| # | Décision | Recommandation |
|---|---|---|
| V1 | Permissions du référentiel territorial (données globales, non scopées Space) | Nouvelles `geon:territorial:read:tenant` + `geon:territorial:manage:platform` — arbitrage ChatGPT §12, correctif grammaire 4 segments ADR-0043 (D7) |
| V2 | Source officielle du seed Algérie (codes ONS wilaya/commune) vs GeoNames | ONS pour codes/libellés, GeoNames/OSM pour géométries (D8) |
| V3 | Mapper ou non les entités territoriales sur `ActorReference` ADR-0046 (`namespace:"geon"`) pour Solara | Oui en tranche Solara, plus tard ; **pas de dépendance Citadelle** (D6) |
| V4 | `kind` = vocabulaire fermé validé applicativement vs chaîne libre | Catalogue en base `geon_territorial_kinds` + FK — arbitrage ChatGPT §12 (D3) |
| V5 | Activation du BAC Geon | **NO-GO maintenu** dans cette tranche (critères 2026-12-11 inchangés) |

---

## 1. Architecture conceptuelle (livrable 1)

### 1.1 Rôle cible

Geon devient le **référentiel géographique transversal** de MosaiX : il possède l'identité géographique canonique des territoires, lieux, adresses, positions et zones. Il ne devient ni réseau social, ni propriétaire des données métier des autres BACs, ni façade d'un fournisseur cartographique.

### 1.2 Domaines fonctionnels et frontières

| Domaine | Geon **possède** | Geon **ne possède pas** |
|---|---|---|
| Territoires | Entités territoriales hiérarchiques (pays → wilaya/région → … → quartier), noms multilingues, codes naturels, population, fuseau horaire, centroïde, limites (via zones) | Autorité administrative réelle ; profils sociaux |
| Lieux | `Place` (POI, établissements), types classifiés par catalogue | Catalogue commerce, horaires, stock, disponibilités |
| Adresses | Adresse structurée normalisée + rattachement territorial optionnel | Adresse de facturation d'un autre BAC (référencée, pas dupliquée) |
| Positions | `GeoLocation` ponctuelle, précision, provenance, confidentialité | Trajectoires temps réel des autres BACs |
| Zones | `GeoArea` (cercles, polygones, couverture) | Règles métier de couverture (livraison, intervention) |
| Géocodage/routage | Ports + adaptateurs interchangeables | Dépendance à un fournisseur ; cache au-delà des licences |
| Référencement | `GeographicReference` stable + `ExternalReference` | Données métier des BACs référencés |

### 1.3 Invariant central

> **Une entité territoriale existe dans Geon indépendamment de tout profil social ou commercial. Un profil Solara la référence ; il ne la crée jamais.**

---

## 2. Modèle conceptuel de données (livrable 2)

### 2.1 Concepts et distinction cardinale

| Concept | Nature | Exemple | Ne pas confondre avec |
|---|---|---|---|
| **TerritorialEntity** | Unité administrative **ou** de peuplement, référentiel partagé, hiérarchie par `parentId` | Pays DZ, wilaya de Mila (43), commune de Mila, ville/ZI de Mila, quartier… | `Place` (lieu identifiable), `GeoArea` (géométrie), profil social |
| **Place** | Lieu identifiable et relativement durable, situé *dans* une entité territoriale | Hôpital de Mila, école, gare | L'entité territoriale qui le contient |
| **GeoLocation** | Position ponctuelle observée (point + précision + validité) | Entrée principale d'un établissement | Adresse administrative |
| **GeoArea** | Géométrie surfacique/linéaire datée | Limite de la wilaya, zone de couverture | L'entité territoriale dont elle peut être la limite |
| **Address** | Adresse structurée d'un lieu | … | Le rattachement territorial (référence, pas le texte) |
| **PostalCode** | Code postal rattaché (optionnellement) à une entité | 16000 → Alger | L'entité elle-même |
| **ExternalReference** | Lien typé Geon → entité externe (ou inverse conceptuel) | Mila → profil Solara `solara_profile:…` | Copie de données externes |
| **Profil territorial social** | **Hors Geon** (Solara) : présence officielle ou communautaire | Page « Ville de Mila » sur Solara | L'entité territoriale |

### 2.2 Définitions ville / commune / localité / quartier (réponse Q2)

Ces termes décrivent des **natures différentes**, pas des rangs fixes — d'où un `kind` extensible plutôt qu'un enum de niveaux :

- **Commune / municipality** : unité **administrative** locale (peut exister sans ville dense ; ex. commune rurale algérienne).
- **Ville / city** : **peuplement** dense et continu, centre démographique — peut coïncider avec une commune (`kind=city` et `kind=commune` distincts, souvent même nom, centroïdes proches) ou en être une partie.
- **Localité / locality** : lieu habité nommé de rang inférieur (village, douar) sans statut administratif propre.
- **Quartier / neighborhood, district** : subdivision **interne** d'une ville, sans administration autonome (sauf districts administratifs étrangers).

Conséquence : aucune validation « kind enfant autorisé sous kind parent » **inter-kinds** n'est imposée (les hiérarchies mondiales diffèrent). Seuls invariants structurels : `parentId` acyclique, `countryCode` hérité cohérent, une racine par pays (`kind=country`, `parentId=null`).

### 2.3 Entités, relations, cardinalités, invariants

```
TerritorialEntity 1 ── * TerritorialEntity        (parentId, auto-référence)
TerritorialEntity 1 ── * TerritorialName
TerritorialEntity 1 ── 0..* PostalCode            (via postal_codes.territorialEntityId)
TerritorialEntity * ── * GeoArea                  (jointure territorial_areas, géométries historique datées)
TerritorialEntity 1 ── * Place                    (places.territorialEntityId, nullable)
TerritorialEntity 1 ── * Address                  (addresses.territorialEntityId, nullable)
TerritorialEntity 1 ── * ExternalReference        (external_references.territorialEntityId, nullable)
TerritorialEntity 0..1 ── 1 GeoArea « principale »(isPrimary dans la jointure, pas de FK directe)
Country(racine) 1 ── * TerritorialEntity          (countryCode dénormalisé, hérité)
```

Invariants :

1. **Identité stable** : `id` (`terr-<uuid>`) immuable, jamais réutilisé ; un code naturel peut changer (réorganisation administrative) sans changer l'id.
2. **Cycle de vie non destructif** : pas de DELETE sur le référentiel ; `status ∈ {active, historical, merged}`, `validFrom/validUntil`, `mergedIntoTerritorialEntityId` — une entité fusionnée reste résoluble à vie (les `Place`/`Address` historiques pointent toujours). Une entité `historical` accepte les corrections **descriptives** (nom, noms, métadonnées) mais pas les mutations structurelles (`parentId`, `kind`, `countryCode`) — §12. **`parentId` = rattachement courant uniquement** : l'historique des rattachements est hors T1, aucune reconstruction « quel parent en 2010 ? » n'est promise.
3. **Provenance obligatoire à la création importée** : `provenance` + `providerId` + `providerEntityId` ; une donnée importée n'est **jamais** `verifiedBy` d'office (statut de vérification de l'adresse/position déjà modélisé F6, même discipline ici).
4. **Pays = entité racine**, pas une table parallèle (D1) : ses attributs ISO vivent en colonnes nullables sur l'entité `kind=country`.
5. **Texte libre conservé** : `locality`/`administrativeArea` des adresses restent pour les saisies non résolues ; `territorialEntityId` est la forme canonique quand elle est résolue. Aucun backfill agressif.

---

## 3. Modèle relationnel (livrable 3)

Conventions respectées : camelCase physique, IDs `string` préfixés, `json` pour les métadonnées, timestamps applicatifs, aucun SQL brut (F5), jointures sur le patron existant `geon_place_*`.

### 3.1 Tables indispensables (tranche cible T1)

#### `geon_territorial_entities` — **nouvelle, cœur du modèle**

| Colonne | Type DSL | Null | Rôle |
|---|---|---|---|
| `id` | string PK | — | `terr-<uuid>` |
| `parentId` | string FK → self | ✓ | Hiérarchie ; null uniquement pour `kind=country` |
| `countryCode` | string(2) | ✓ | ISO alpha-2 dénormalisé, **hérité du parent par le service** (jamais fourni par le client en création enfant) ; null uniquement pour racines transfrontalières/contestées (§12) |
| `kind` | string | — | `country\|continent\|region\|state\|province\|department\|wilaya\|daira\|commune\|municipality\|city\|locality\|district\|neighborhood\|custom` |

| `code` | string | ✓ | Code naturel : ISO 3166-2, code ONS (wilaya `43`, commune), code pays ISO |
| `codeAuthority` | string | ✓ | Autorité émettrice du code (ONS, ISO3166…) ; **obligatoire si `code` présent** (§12) |
| `name` | string | — | Nom canonique unique ; **toutes** les variantes (locale/FR/EN/historique) vivent en `geon_territorial_names` (§12) |
| `nameAscii` | string | — | Sans diacritiques, pour recherche préfixe/sous-chaîne portable |
| `slug` | string | — | Slug URL (même génération que `toPlaceSlug`) |
| `status` | string def `active` | — | `active\|historical\|merged` |
| `mergedIntoId` | string FK → self | ✓ | Si `status=merged` |
| `population` | bigInteger | ✓ | + `populationYear` integer ✓ (année d'observation ; source via provenance) |
| `timezone` | string | ✓ | IANA (`Africa/Algiers`) — requis pour `kind=city` seedées |
| `centroidLongitude`, `centroidLatitude` | real | ✓ | Pré-filtre proximité + distance ville→ville |
| `bbox` | json | ✓ | `{minLon,minLat,maxLon,maxLat}` précalculé (si géométrie seedée) |
| `iso3166Alpha3`, `iso3166Numeric` | string / string | ✓ | **Pays uniquement** (null sinon) ; numeric en **chaîne** (zéros initiaux, §12) |
| `capitalName`, `phoneCode`, `currencyCode`, `tld`, `flagEmoji` | string | ✓ | **Pays uniquement** ; `languages` json (liste ISO 639) |
| `continentCode` | string(2) | ✓ | **Pays uniquement** (AF/EU/…) |
| `provenance`, `providerId`, `providerEntityId` | string | ✓ | Import (GeoNames/OSM/ONS…) |
| `confidence` | real | ✓ | 0–1, même discipline que `Address` |
| `verifiedAt`, `verifiedBy` | timestamp / string | ✓ | Vérification humaine explicite uniquement |
| `validFrom`, `validUntil` | timestamp | ✓ | Bornes administratives |
| `metadata` | json def `{}` | — | Extensible sans migration |
| `createdAt`, `updatedAt` | timestamp | — | |

Index : `(countryCode, kind)`, `(parentId)`, `(countryCode, codeAuthority, kind, code)` **unique partiel** `WHERE code IS NOT NULL` (patron commerce v1.007), `(providerId, providerEntityId)` unique partiel, `(nameAscii)` b-tree (recherche préfixe uniquement — sous-chaîne non garantie, trigram différé, D4), `(centroidLongitude, centroidLatitude)`, et unicité d'**une entité canonique `kind=country` par `countryCode`** (index unique partiel `WHERE kind='country'`, ou applicatif transactionnel documenté si le DSL ne l'exprime pas — §12).

#### `geon_territorial_kinds` — **nouvelle** (catalogue des types, patron `geon_place_types`)

`code` string PK · `label` string · `category` string (`administrative|settlement|geographic|custom`) · `isSystem` bool · `isActive` bool def true · `metadata` json · `createdAt`. `geon_territorial_entities.kind` porte une **FK vers `geon_territorial_kinds.code`** + contrôle applicatif `isActive` à la création ; types système seedés, types personnalisés administrés en `manage:platform` ; un kind utilisé se **désactive**, ne se supprime jamais (§12, remplace `customKind`).

#### `geon_territorial_names` — **nouvelle**

`id` PK string · `territorialEntityId` FK · `language` string (ISO 639) · `script` string ✓ · `name` · `nameAscii` · `nameType` def `alternate` (`official|alternate|historic|short|colloquial`) · `isPreferred` bool · `createdAt`. Index `(territorialEntityId)`, `(nameAscii)`, `(language)`.

#### `geon_territorial_areas` — **nouvelle** (patron `geon_place_areas`)

`territorialEntityId`, `areaId`, `isPrimary` bool, `createdAt` ; PK composite. Répond à Q3 : plusieurs géométries/limites historiques = plusieurs `geon_areas` datées (`validFrom/validUntil` existent déjà), une seule `isPrimary` à un instant donné (invariance applicative, pas de contrainte partielle en T1).

#### `geon_postal_codes` — **nouvelle**

`id` PK string · `countryCode` string(2) · `code` string · `territorialEntityId` FK ✓ · `label` string ✓ (localité servie, si ≠ entité) · `latitude`, `longitude` real ✓ · `accuracy` integer ✓ · `provenance`, `providerId` ✓ · `metadata` json · `createdAt`. Index `(countryCode, code)`, `(territorialEntityId)`. **Pas d'unicité globale** : un même code peut servir plusieurs localités (GeoNames le fait) ; unicité applicative à l'import seulement.

#### Colonnes additives sur tables existantes (additives, nullables, aucun backfill)

| Table | Colonne | Rôle |
|---|---|---|
| `geon_places` | `territorialEntityId` string FK ✓ + index | Lieu situé dans l'entité (la plus spécifique résolue : ville, sinon commune…) |
| `geon_addresses` | `territorialEntityId` string FK ✓ + index | Forme canonique du rattachement ; textes libres conservés |
| `geon_external_references` | `territorialEntityId` string FK ✓ + index | Lien entité territoriale → référence externe (ex. profil Solara) |

Seed pays dans la même migration ou la suivante : liste ISO 3166-1 (alpha-2/3, numérique, noms EN/FR, capitale, indicatif, devise, langues, drapeau) — source CLDR statique, `DZ` et `FR` garantis, monde entier en seed minimal (sans géométrie).

### 3.2 Tables différées (explicitement hors T1)

| Élément | Raison du report |
|---|---|
| Géométries limites seedées (polygones wilayas/pays) | Données, pas schéma : tranche seed séparée (V2) ; le schéma les accueille via `geon_areas` + jointure |
| `geon_place_relations` / `Place.parentPlaceId` (multisite, entrées multiples) | Q4 : les `GeoLocation` multiples (`entrance/access`, F6) couvrent entrées/positions ; parent-enfant d'établissements = tranche T2+ si consommateur réel |
| Index trigram, PostGIS `geometry`/GiST | Non exprimables en DSL actuel (F5) + ADR-0042 (F4) → D4/D5 |
| Audit trail complet (SCD2) | `validFrom/Until` + `historical/merged` + provenance suffisent en T1 ; événements domaine existants pour les faits |
| Table `geon_continents` etc. | `kind=continent/region` dans la table unifiée suffit |

---

## 4. Diagramme ERD (livrable 4)

```mermaid
erDiagram
    geon_territorial_entities {
        string id PK "terr-<uuid>"
        string parentId FK "null si kind=country"
        string countryCode "ISO alpha-2 dénormalisé"
        string kind "country|wilaya|commune|city|..."
        string code "ISO 3166-2 / ONS, nullable"
        string name
        string nameAscii
        string status "active|historical|merged"
        string mergedIntoId FK
        string timezone
        float centroidLongitude
        float centroidLatitude
        json bbox
    }
    geon_territorial_names {
        string id PK
        string territorialEntityId FK
        string language
        string name
        string nameType "official|alternate|historic|short|colloquial"
    }
    geon_territorial_areas {
        string territorialEntityId PK,FK
        string areaId PK,FK
        boolean isPrimary
    }
    geon_postal_codes {
        string id PK
        string countryCode
        string code
        string territorialEntityId FK
        float latitude
        float longitude
    }
    geon_places {
        string id PK
        string territorialEntityId FK "nullable"
    }
    geon_addresses {
        string id PK
        string territorialEntityId FK "nullable"
        string locality "texte libre conservé"
        string countryCode "texte libre conservé"
    }
    geon_areas {
        string id PK
        json geometryCoordinates
        timestamp validFrom
        timestamp validUntil
    }
    geon_external_references {
        string id PK
        string territorialEntityId FK "nullable"
        string entityType "ex solara_profile"
        string entityId
        string relationship
    }
    geon_territorial_entities ||--o{ geon_territorial_entities : "parentId (hiérarchie)"
    geon_territorial_entities ||--o{ geon_territorial_names : "noms"
    geon_territorial_entities ||--o{ geon_postal_codes : "desservis"
    geon_territorial_entities ||--o{ geon_territorial_areas : "limites datées"
    geon_areas ||--o{ geon_territorial_areas : "géométries"
    geon_territorial_entities ||--o{ geon_places : "situés dans"
    geon_territorial_entities ||--o{ geon_addresses : "rattachées à"
    geon_territorial_entities ||--o{ geon_external_references : "référencée vers"
```

---

## 5. Contrats TypeScript (livrable 5) — propositions, pas du code livré

Alignés sur les conventions du dépôt (types domaine purs, ports applicatifs, schémas zod `geon-schemas.ts`, grammaire de capabilities `geon.<domaine>.<action>` à 3 segments).

```ts
// domain/types.ts (proposition)
export const TERRITORIAL_KINDS = ["country","continent","region","state","province",
  "department","wilaya","daira","commune","municipality","city","locality",
  "district","neighborhood","custom"] as const;
export type TerritorialKind = (typeof TERRITORIAL_KINDS)[number];

export interface TerritorialEntity {
  readonly id: UUID;                       // "terr-…"
  readonly parentId?: UUID;
  readonly countryCode: string;            // ISO 3166-1 alpha-2
  readonly kind: TerritorialKind;
  // kind validé contre le catalogue geon_territorial_kinds (§12), pas de customKind
  readonly code?: string;                  // ISO 3166-2 / ONS…
  readonly name: string; // canonique ; variantes en TerritorialName (§12)
  readonly nameAscii: string;
  readonly slug: string;
  readonly status: "active" | "historical" | "merged";
  readonly mergedIntoId?: UUID;
  readonly population?: number;
  readonly timezone?: string;
  readonly centroid?: Coordinates;
  readonly bbox?: BoundingBox;
  readonly provenance?: GeoProvenance;
  readonly providerId?: string; readonly providerEntityId?: string;
  readonly confidence?: ConfidenceLevel;
  readonly verifiedAt?: string; readonly verifiedBy?: UUID;
  readonly validFrom?: string; readonly validUntil?: string;
  readonly metadata?: Record<string, unknown>;
  readonly createdAt: string; readonly updatedAt: string;
}
// Pays : mêmes champs + iso3166Alpha3/iso3166Numeric/capitalName/phoneCode/
// currencyCode/tld/flagEmoji/languages/continentCode (nullables, kind=country).

export interface TerritorialName { /* id, territorialEntityId, language, script?,
  name, nameAscii, type, isPreferred, createdAt */ }

export interface PostalCode { /* id, countryCode, code, territorialEntityId?,
  label?, coordinates?, accuracy?, provenance?, providerId?, metadata?, createdAt */ }

/** Référence géographique stable — LA forme d'échange inter-BAC (D6). */
export interface GeographicReference {
  readonly territorialEntityId?: UUID;
  readonly placeId?: UUID;
  readonly locationId?: UUID;
  readonly areaId?: UUID;
}
```

Extensions additives aux types existants : `Place.territorialEntityId?`, `StructuredAddress.territorialEntityId?` (donc `Address`), `ExternalReference.territorialEntityId?` (relation `references`/`custom` inchangée ; pas de nouvel enum social). Ports proposés (ISP, patron existant) : `TerritorialEntityRepositoryPort` (create/get/list/searchByNameAscii/getAncestors/findContainingByPoint via zones), `PostalCodeRepositoryPort` (getByCountryAndCode/listByTerritorialEntity). Capabilities proposées : `geon.territorial.create|get|list|search|ancestors|byPoint`, `geon.postal.get|listByTerritorial` — permissions V1. Aucune capability Solara dans Geon.

---

## 6. Stratégie d'interopérabilité (livrable 6) — réponses Q6–Q9

**Mécanisme unique** : `GeographicReference` (id territorial / place / location / area) stocké **chez le consommateur**, jamais de FK SQL inter-BAC (ADR-0016, `responsibilities.md:59-60`). Geon expose la résolution ; le consommateur possède la relation et son contexte métier (arbitrage 2026-12-11 : résolution à la lecture, snapshot minimal à l'engagement).

| Question | Réponse de conception |
|---|---|
| Q6 Identité stable | `terr-<uuid>` immuable ; codes naturels modifiables sans changer l'id ; `merged`+`mergedIntoId` pour absorptions |
| Q7 Profil Solara sans posséder l'entité | Solara stocke `territorialEntityId` dans **son** profil ; Geon enregistre au plus une `ExternalReference {territorialEntityId, entityType:"solara_profile", entityId, relationship:"references"}` si le lien inverse est utile. Créer un profil ne crée jamais une entité |
| Q8 Officiel vs communautaire | **Côté Solara uniquement** : `profileType: official\|community` + `verificationStatus` + autorité vérifiée par le resolver propriétaire (ADR-0046). Geon ne porte ni le type ni la vérification sociale — seulement la référence |
| Q9 Plusieurs BACs, même entité | Oui par construction : chaque BAC stocke la même `GeographicReference` ; aucun enum/contrat par consommateur |
| Q12 Frontière des données | Geon : identité géographique, hiérarchie, géométries, adresses canoniques, provenance. Consommateurs : sémantique métier du lien (publier pour, livrer dans, intervenir dans…), snapshots d'engagement, profils sociaux, règles de couverture |

**Citadelle** : aucune dépendance introduite (décision Admin de la discussion). Si un mapping acteur est validé plus tard (V3), il passe par le contrat ADR-0046 déjà en place (`ActorReference{namespace:"geon", type:kind, id:terrId}` + `OwnerActorResolver` implémenté par Geon) — ce chemin ne requiert pas Citadelle.

---

## 7. Architecture géospatiale (livrable 7)

**Décision : pas de PostGIS en T1 — NO-GO motivé, pas un oubli.**

1. **ADR-0042 l'a déjà tranché** (F4) : haversine portable PG/SQLite, réouverture uniquement via capacité `spatialExtension` sans changer l'AST. Rediscuter PostGIS maintenant contredirait une ADR acceptée sans métrique nouvelle.
2. **Non exprimable proprement aujourd'hui** : le validateur rejette `rawSql` (F5) → `CREATE EXTENSION postgis`, colonnes `geometry`, index GiST et `pg_trgm` exigeraient d'abord une évolution du moteur de migrations (chantier `@mosaix/migrations`, hors périmètre Geon).
3. **Adéquation au besoin** : le référentiel T1 sert la résolution d'identité (parente, nom, code) et le rattachement — pas du calcul spatial lourd. Le point-in-polygon mémoire après pré-filtre (bbox + centroïde) est le patron déjà en production dans `findContainingAreas` (F6).

Conception retenue : `centroidLongitude/Latitude` réels indexés, `bbox` json précalculé, géométries en `geon_areas` JSONB datées (SRID 4326 implicite, convention existante), haversine SQL pour proximité. **Déclencheurs de réouverture PostGIS** (à mesurer, pas à supposer) : p95 de `byPoint`/proximité dégradé sur volume seedé réel ; besoin de prédicats SQL `intersects/contains` sur >100 k géométries ; ou livraison de la capacité `spatialExtension` ADR-0042. La recherche textuelle démarre en b-tree `nameAscii` (préfixe) ; le trigram suit le même chemin d'extension.

---

## 8. Réponses aux questions architecturales restantes (mission §8)

| # | Question | Réponse |
|---|---|---|
| Q1 | Ville distincte d'un `Place` ? | **Oui** (D2) : entité territoriale `kind=city` vs lieu identifiable ; un `Place` est *situé dans* une entité |
| Q3 | Plusieurs géométries historiques ? | **Oui** : jointure `geon_territorial_areas` vers des `GeoArea` datées, `isPrimary` courant |
| Q4 | Établissement multisite / plusieurs bâtiments ? | Positions multiples `GeoLocation` (`purpose=entrance/access/…`) dès aujourd'hui ; `Place` parent/enfants différé (§3.2) faute de consommateur |
| Q5 | Doublons import vs natif ? | Clés naturelles uniques partielles `(countryCode,kind,code)` et `(providerId,providerEntityId)` + `nameAscii`+parent en matching d'import ; jamais de fusion silencieuse d'une entité native (statuts `verified/disputed` déjà modélisés côté adresses) |
| Q10 | Changements administratifs ? | `historical`/`merged`/`validUntil`, noms `historic`, géométries datées, ids jamais réutilisés ni supprimés |
| Q11 | Pays aux structures différentes ? | `kind` = catalogue en base extensible, seul `parentId` structurel ; aucune hiérarchie algérienne imposée |

---

## 9. Roadmap en phases indépendantes et vérifiables (livrable 8)

| Phase | Contenu | Vérification de sortie |
|---|---|---|
| **T0 — Arbitrage** | Ce document + décisions V1–V5 | Validation Admin explicite (condition de toute implémentation) |
| **T1 — Schéma + seed pays** | Migration additive (§3.1) + seed ISO pays ; checksum/outils du dépôt | Migration appliquée sur base de test, `downMigration` rejouée, seed idempotent |
| **T2 — Domaine → HTTP** | Types, ports, repository, service, schémas, capabilities, routes (§5) ; `territorialEntityId` validé à la création place/address | Tests repository/service/schemas existants verts + nouveaux tests ciblés ; conformance manifestes |
| **T3 — Reverse enrichi** | `byPoint` : entités contenantes (via zones) + ancêtres + code postal | Test point-dans-polygon sur géométries seedées de test |
| **T4 — Seed territorial DZ** *(données)* | Wilayas/communes/villes ONS+GeoNames (V2), géométries simplifiées | Comptages source vs base, échantillonnage coordonnées |
| **T5 — Solara territorial** *(BAC Solara, séparé)* | Profil social référençant `TerritorialEntity` (§6) | Décision V3 ; aucun changement Geon requis sauf référence |
| **T6 — PostGIS conditionnel** | Uniquement sur déclencheurs §7 mesurés + capacité `spatialExtension` | Métriques avant/après |

Activation du BAC : hors roadmap — critères de sortie du dormant (étude 2026-12-11 §4) inchangés.

---

## 10. Registre des décisions (livrable 9)

| # | Décision proposée | Justification | Alternative rejetée | Risques | Impact autres BACs |
|---|---|---|---|---|---|
| D1 | Table territoriale **unique** auto-référencée (pays inclus) | Une seule identité/hiérarchie ; évite les référentiels concurrents dénoncés en 2026-12-11 §4 | Tables `countries`+`admin_divisions`+`cities` séparées (audit du jour) : double identité pays/ville | Colonnes pays nullables hors pays | Aucun : grep F7 |
| D2 | `TerritorialEntity` distincte de `Place`/`GeoArea` | Q1 ; évite de confondre peuplement et POI | Ville = `Place` de type `administrative` : écrase la sémantique des deux côtés | Deux concepts à éduquer chez les consommateurs | Solara/Spaces clarifiés |
| D3 | `kind` = catalogue en base + FK, pas de validation inter-kinds | Q11 international ; patron `geon_place_types` ; §2.2, §12 | Enum TS fermé + `customKind` (devient un contournement permanent) | Gouvernance du catalogue (qui ajoute un kind) | Aucun |
| D4 | Recherche nom en b-tree `nameAscii` portable | `pg_trgm` non exprimable (F5) | Trigramme immédiat : exige évolution migrations | Recherche floue plus faible en T1 | Autocomplétion différée |
| D5 | **Pas de PostGIS** en T1 (§7) | ADR-0042 + F5 + volumes H2 | PostGIS immédiat : contourne ADR et DSL | Perf `byPoint` à surveiller (déclencheurs §7) | Aucun |
| D6 | Référence stable `GeographicReference` ; profil social hébergé par Solara ; zéro Citadelle | Discussion cible + ADR-0016/0046 | Acteur territorial dans Citadelle d'emblée | Mapping acteur à décider (V3) | Solara T5 séparée |
| D7 | Permissions référentiel dédiées `geon:territorial:*` (V1) | Données globales ≠ `geon:place:*:tenant` scopées Space | Réutiliser `place:manage` : confond référentiel et lieux d'espace | Nouvelles permissions au manifeste | Kernel inchangé |
| D8 | Seed : codes/libellés officiels (ONS/CLDR), géométries GeoNames/OSM simplifiées | Autorité des codes vs couverture géo (V2) | Tout-GeoNames : codes non officiels DZ | Licences/vérification des sources | Aucun |
| D9 | FK additives nullables, textes libres conservés, pas de backfill | Migration sûre sur base dormante ; saisie libre reste possible | Backfill `locality`→entité : matching flou destructif | Double représentation transitoire assumée | Consommateurs migrent progressivement |
| D10 | Cycle de vie non destructif (`historical/merged`, `validUntil`) | Q10 ; les références historiques restent résolubles | DELETE + recréation | Croissance lente du référentiel | Snapshots consommateurs préservés |

---

## 11. Recommandation GO / NO-GO

- **GO — conception cible** : table territoriale unifiée distincte de `Place`, référence stable unique, profil social chez Solara, hors Citadelle, sans PostGIS. Le modèle répond aux 12 questions de la mission avec les mécanismes existants du dépôt.
- **NO-GO — implémentation immédiate** : V1–V5 ont été **délégués à ChatGPT par l'Admin** sous condition de respect de la vision Geon/MosaiX — registre opposable en §13. Restent réservées à l'Admin : activation, lancement d'implémentation/migration, choix de source de seed, premier consommateur BAC, nouvelles dépendances. Aucune migration n'a été écrite dans le cadre de ce document.
- **NO-GO maintenu — activation de Geon** : décision distincte (critères 2026-12-11), inchangée par cette conception.

## 12. Arbitrage ChatGPT intégré (3 rounds, 2026-12-13)

Discussion autonome avec ChatGPT (conversation `6b1dfb66…`, bridge chatgpt-web) : revue critique des décisions D1–D10 et des points V1–V5, réponses vérifiées contre le dépôt avant intégration.

### 12.1 Verdicts par décision

| Décision | Verdict ChatGPT | Amendement intégré |
|---|---|---|
| D1 table unique | Accord amendé | `parentId` = parent administratif **principal** seulement ; `kind=continent` sans lien parent vers les pays (pays = racine propre) ; relations secondaires seulement sur cas réel |
| D2 entité distincte | Accord | — |
| D3 kinds | Accord amendé | Catalogue en base `geon_territorial_kinds` + FK (voir §3.1) au lieu de l'enum fermé + `customKind` ; distinction type fonctionnel / catégorie / rôle hiérarchique |
| D4 recherche | Accord amendé | B-tree = préfixe/égalité uniquement |
| D5 sans PostGIS | Accord | ADR-0042 prime ; bbox/centroïde = champs **dérivés** de la géométrie source, jamais éditables indépendamment |
| D6 référence inter-BAC | Accord amendé (round 2 : GO) | `GeographicReference` **discriminée** (`kind`) ; les champs complémentaires sont du contexte documenté, pas une seconde cible ; type cantonné au domaine Geon jusqu'au 2ᵉ consommateur réel |
| D7 permissions | Accord amendé | `geon:territorial:manage:platform` + `geon:territorial:read:tenant` (grammaire 4 segments ADR-0043 vérifiée : `MOSAIX-BAC-CONVENTIONS.md:698-699`) |
| D8 seed | Accord amendé | Clé naturelle composée `(countryCode, codeAuthority, kind, code)` ; GeoNames/OSM = références externes, jamais identité ; géométrie absente = NULL jamais inventée |
| D9 FK additives | Accord amendé | Invariants précisés §12.2 ; aucun backfill automatique |
| D10 cycle de vie | Accord amendé | `mergedIntoId` réservé à la fusion ; renommage = nom + variante `historic` ; scission = nouvelles entités datées ; rattachement = courant uniquement (réserve explicite) |

### 12.2 Mécanismes d'intégrité T1 (fermeture des trous du round 2)

1. **Acyclicité** : toute mutation territoriale dans une transaction (`transactionWith` existant) ; verrouillage de la racine de l'arbre par UPDATE no-op de sa ligne en tête de transaction (sérialise les mutations du même arbre) ; relecture complète de la chaîne d'ancêtres avec visited-set, sans troncature — profondeur 32 = erreur de corruption explicite. *Vérification d'implémentation : roots verrouillées dans un ordre déterministe (tri par id) pour les déplacements inter-arbres.*
2. **Codes** : normalisation unique (trim+uppercase, même fonction seeds/imports/saisie) ; `code` ⇒ `codeAuthority` obligatoire ; cohérence autorité↔pays applicative ; réutilisation d'un code existant (même `historical`) interdite en T1 par l'index unique partiel.
3. **Pays canoniques** : une seule entité `kind=country` par alpha-2 (index unique partiel visé, repli applicatif transactionnel documenté + tests de concurrence).
4. **`countryCode`** : hérité du parent par le service à la création, jamais fourni par le client ; null seulement pour racines transfrontalières/contestées explicites.
5. **Noms** : `name` canonique unique sur l'entité ; toutes les variantes en `geon_territorial_names`. `nameAscii` produit par **une seule** fonction de normalisation domaine.
6. **`isPrimary`** : unicité temporelle vérifiée dans la même transaction verrouillée (lecture+contrôle+écriture) ; test de concurrence explicite exigé en T1.
7. **Cycle de vie** : `active→historical|merged` ; `historical` = corrections descriptives seulement ; chaîne `mergedIntoId` acyclique vérifiée comme `parentId`.
8. **Dérivés** : `centroid*`/`bbox` calculés depuis la géométrie source par le service/seed, hors patch API.

### 12.3 Verdict final ChatGPT

```
Conception territoriale   GO
Structure relationnelle   GO conditionnel (mécanismes §12.2)
Migration T1              Après arbitrage Admin (V1–V5)
Implémentation            Sous réserve des 3 vérifications T1 ci-dessus
Activation Geon           NO-GO maintenu
Profil Solara (T5)        NO-GO maintenant (besoin consommateur réel requis)
```

Risques ajoutés par l'arbitrage et intégrés : imports **idempotents** (clé `(providerId, providerEntityId)`), territoires contestés sans vérité géopolitique imposée, fuseau = fuseau **principal indicatif** seulement, `population` datée (`populationYear`), licences/attributions des sources (ONS, GeoNames, OSM) à vérifier en T4.

## 13. Décisions déléguées par l'Admin (registre ChatGPT, opposable)

> L'Admin a délégué les arbitrages de conception V1–V5 (et amendements D) à ChatGPT, **sous condition de respect de la vision Geon et MosaiX** (propriété Geon des entités territoriales ; profil social chez Solara ; pas de Citadelle ni de système d'identité prématuré ; ADR-0016/0042/0043/0046 ; pas de SQL brut ni de contournement de `@mosaix/orm`). Registre produit par ChatGPT (round 4, 2026-12-13), intégré ici. **Portée : décisions de conception uniquement — ni autorisation d'implémentation, ni d'activation.**

| # | Décision déléguée | Alternative écartée | Réouverture |
|---|---|---|---|
| V1 | `geon:territorial:manage:platform` + `geon:territorial:read:tenant` | Permissions par wilaya/scopes territoriaux (hors grammaire ADR-0043) | Évolution formelle du modèle de permissions |
| V2 | IDs internes `terr-…` canoniques ; ONS/ISO/GeoNames/OSM en références externes ; géométrie absente = null | GeoNames/OSM comme PK (propriété fournisseur) | Besoin démontré de résolution/migration d'identifiants externes |
| V3 | `ActorReference` ADR-0046 (`namespace:"geon"`) comme mécanisme, sans intégration Solara en T1, sans Citadelle | Nouveau système d'identité / contrat transversal prématuré | 2ᵉ consommateur réel ou flux acteur concret |
| V4 | Catalogue `geon_territorial_kinds` + FK + contrôle `isActive` ; désactivation sans suppression | Enum TypeScript comme source de vérité | Complexité disproportionnée prouvée |
| V5 | NO-GO PostGIS T1 ; NO-GO activation Geon | Extension spatiale / activation anticipée | Limites mesurées du portable, ou décision explicite d'activation |
| D1 | Table unique auto-référencée, `parentId` = parent administratif principal courant ; racines pays/géographiques autonomes ; transfrontalier `countryCode=null` possible | Tables par niveau/pays ; relations secondaires généralisées en T1 | Cas concret non représentable par un parent principal |
| D2 | Séparation `TerritorialEntity` / `Place` / `Location` / `Area` | Modèle unique « lieu » | Duplication prouvée dans les usages |
| D3 | Ne jamais déduire statut administratif ni hiérarchie du seul `kind` | Hiérarchie universelle pays→wilaya→daïra→commune | Modèle de relations formel exigé par plusieurs pays |
| D4 | B-tree égalité/préfixe ; pas de sous-chaîne arbitraire en T1 | Trigrammes/full-text par extension non validée | Insuffisance fonctionnelle mesurée |
| D5 | Géométries documentées/versionnées/validées ; bbox+centroïde **dérivés**, jamais indépendants | Colonnes spatiales natives + `CREATE EXTENSION` | Limites mesurées + évolution explicite de l'architecture spatiale |
| D6 | `GeographicReference` discriminée, domaine Geon ; champ complémentaire = contexte, pas cible | Promotion immédiate `@mosaix/contracts` | 2ᵉ consommateur réel |
| D7 | Permissions V1 séparées des permissions `Place` | `geon:manage:*` générique ou par-territoire | Besoin d'autorisation fine démontré |
| D8 | IDs stables, codes officiels externes, provenance conservée, import **jamais vérifié par défaut**, géométries nulles plutôt qu'inventées | Seed opaque / auto-validation | Sélection de source après audit licence/attribution/qualité/couverture |
| D9 | FK additives nullables, textes conservés, zéro backfill ; consommateurs par références/capacités (ADR-0016), jamais par SQL direct | Remplacement immédiat des champs ; FK inter-BAC | Données/consommateurs réels permettant une migration vérifiable |
| D10 | `active\|historical\|merged`, `mergedIntoId` = fusion seulement ; pas de suppression/réutilisation d'IDs ; noms historiques en table dédiée ; `parentId` = rattachement courant | `mergedIntoId` universel ; historisation complète dès T1 | Besoin métier démontré d'historique temporel |

Règles d'intégrité obligatoires (complètent §12.2) : héritage `countryCode` par le service ; `iso3166Numeric` chaîne ; normalisation des codes trim+uppercase centralisée ; verrouillage des racines en **ordre déterministe** (anti-deadlock) ; profondeur 32 = garde corruption, jamais limite fonctionnelle.

**Décisions que ChatGPT refuse de prendre malgré la délégation** (validation Admin toujours requise) : activation de Geon · lancement migration/implémentation · choix et import d'une source de seed (licences) · intégration d'un premier consommateur BAC · ajout de dépendances/extension spatiale · évolution de la politique de permissions.

**Clôture ChatGPT** : *« La conception cible Geon est suffisamment verrouillée pour que DevFlow prépare la tranche T1 (schéma et tests d'intégrité/concurrence) dès que l'Admin lève explicitement la condition interdisant toute implémentation ; cette préparation ne vaut ni autorisation de migration, ni activation de Geon. »* Aucune décision ne contredit les verdicts antérieurs (GO conception T1, NO-GO PostGIS T1, NO-GO activation).

## 14. Décision seed territorial (déléguée, round 5 — 2026-12-13)

> **Correction factuelle vérifiée (sources officielles JORADP/APS, re-vérifiées par recherche web le 2026-12-13)** : le passage à **69 wilayas** relève de la **loi n° 26-06 du 4 avril 2026** (JO n° 25, 5 avril 2026), avec **1 541 communes** — et non 2025. Codes 59–69 : 59 Aflou, 60 Barika, 61 El Kantara, 62 Bir El Ater, 63 El Aricha, 64 Ksar Chellala, 65 Aïn Ouessara, 66 Messaad, 67 Ksar El Boukhari, 68 Bou Saâda, 69 El Abiodh Sidi Cheikh. Toutes les mentions « 58 wilayas » des rapports antérieurs (étude 2026-12-11) sont caduques sur ce point.

**Décision ChatGPT (recommandation ferme, à valider par l'Admin avant import)** : hybride **référentiel officiel (ONS/JO) comme source de vérité administrative + GeoNames (CC-BY) en enrichissement** ; OSM différé (phase géométries ultérieure, audit ODbL requis). Aucun seed ne se justifie plus de différer par principe — le déclencheur d'import reste la validation Admin après rapport de couverture/rapprochement et conformité licences.

Traitement des 69 wilayas dans le modèle (inchangé, D10) : 11 nouvelles entités avec `validFrom` juridique 2026 ; communes conservées (jamais recréées lors d'un transfert), `parentId` mis à jour, anciens codes conservés en références historiques non réutilisables comme codes courants ; pas de `mergedIntoId` universel.

Plan d'import idempotent (ordre) : pays DZ (ISO) → wilayas (ONS) → communes (ONS, 1 541) → villes/localités (GeoNames rapprochées par code officiel puis `(provider, providerEntityId)`, noms alternatifs en `geon_territorial_names`) → codes postaux (associations non univoques). Nuls en phase 1 : géométries polygonales non vérifiées, bbox/centroïdes sans source fiable, population/année absentes, fuseaux non établis. Jamais `verifiedBy` à l'import.

Non décidé par ChatGPT malgré délégation : redistribution d'un jeu ONS sans clarification de ses conditions, adoption OSM sans audit ODbL, transformation automatique GeoNames→villes, écrasement sans rapport de rapprochement, lancement de l'import/migration/activation.

*Fin du document de conception — décisions déléguées intégrées ; implémentation toujours subordonnée à la levée explicite de l'interdiction par l'Admin.*
