# Responsabilités — app geon

| Champ          | Valeur                          |
|----------------|---------------------------------|
| Nom            | `geon`                          |
| Version        | `voir package.json`             |
| Couche         | Application BAC (Layer 7) — Geospatial & Location Intelligence |

## Raison d'être

BAC transversal fournissant l'infrastructure géographique commune à l'écosystème IJIDeals.
Gère les primitives géographiques (Place, Address, GeoLocation, GeoArea) et expose des capacités
réutilisables : CRUD lieux/adresses, géocodage, recherche spatiale, calcul de distance, routage, zones.

## Responsabilités

- **Places & Addresses** : cycle de vie des lieux identifiables et adresses postales structurées
- **Locations & Areas** : coordonnées, géométries, zones (cercles, polygones, zones administratives)
- **Spatial Discovery** : recherche par proximité, dans un rayon, dans une zone, tri par distance
- **Geocoding** : géocodage direct (adresse → coordonnées) et inverse (coordonnées → adresse) via adaptateurs
- **Routing & Distance** : distance géodésique, distance routière, durée estimée, itinéraires
- **Contrats d'abord** : capacités exposées via contrats MosaiX explicites, permissions versionnées
- **Fournisseurs interchangeables** : adaptateurs pour OpenStreetMap/Nominatim, OSRM/Valhalla, fournisseurs commerciaux
- **Confidentialité par conception** : distinction lieu public / lieu privé / position personnelle / position temporaire / zone métier
- **Événements de domaine** : `geon.place.created`, `geon.place.updated`, `geon.place.archived`, `geon.address.verified`, `geon.area.created`, `geon.area.updated`

## Interactions

- Monte sur `RuntimeKernel` via conteneur enfant par tenant (pattern `createBoundedAppBootstrap`)
- Communique inter-apps uniquement par capabilities/événements (aucun import direct inter-apps)
- Infra via ports/adapters (`DatabasePort` pour persistance, adaptateurs fournisseurs géocodage/routage)
- BACs consommateurs : Spaces, Commerce, Booking, Solara, Beam, Solidarity, Article, Inventory, Shifty

## Frontières

- **Geon possède** : primitives géographiques génériques, opérations spatiales, adaptateurs fournisseurs
- **Geon ne possède PAS** : entités métier des autres BACs (catalogue, horaires, stock, règles commerciales, disponibilités, publications, conversations, paiements)
- Aucun import depuis une autre app
- Aucun accès infra direct hors ports
- Aucune route sans autorisation (`Guard.authorize`)

## Non-responsabilités

- Ne réimplémente pas le kernel, le gateway, ni les adapters
- N'expose pas de secret
- Ne gère pas l'authentification, l'autorisation (délégué à Citadelle/Access-Control)
- Ne gère pas la facturation/paiement (délégué à Subscription)
- Ne gère pas les notifications (délégué à Notification BAC le cas échéant)

## Critères de santé

- [x] Conforme à `pnpm check:conformance` + `check:manifests`
- [x] Tests de domaine verts (`*.test.ts`)
- [ ] OpenAPI généré sans erreur
- [ ] Couverture Algérie validée pour le fournisseur de géocodage initial

## Consigne (ADR-0016) — obligatoire pour tout nouveau BAC

- Déclarer : **données possédées** (source de vérité, tables/modèles), **références externes** (IDs, jamais de jointure ni de table étrangère en écriture), **capabilities** (toute opération exposée = capability versionnée), **événements** (faits passés, jamais d'appel déguisé)
- Interdits : accès direct aux tables d'un autre BAC ; absorption paiement/facturation/notification (BACs transverses dédiés) ; rôle métier émis par Citadelle ; logique métier dans Imperia
- Tout écart entre cette fiche et le code devient une tâche backlog priorisée

## Données possédées (Phase 1 — Socle opérationnel)

| Entité        | Table (PostgreSQL)                  | Description                                    |
|---------------|-------------------------------------|------------------------------------------------|
| `Place`       | `geon_places`                       | Lieu identifiable et relativement durable      |
| `Address`     | `geon_addresses`                    | Adresse postale structurée et normalisée       |
| `GeoLocation` | `geon_locations`                    | Position géographique ponctuelle               |
| `GeoArea`     | `geon_areas`                        | Zone ou géométrie géographique (cercle, polygone, multipolygone) |
| `PlaceType`   | `geon_place_types`                  | Catalogue de classification (clé naturelle `code`) |
| `ExternalRef` | `geon_external_references`          | Référence vers une entité métier ou source externe |
| `TerritorialEntity` | `geon_territorial_entities`    | Entité territoriale hiérarchique (pays, wilaya, commune, ville, quartier…) — distincte d'un `Place` |
| `TerritorialKind` | `geon_territorial_kinds`       | Catalogue des types territoriaux (clé naturelle `code`, FK depuis les entités) |
| `TerritorialName` | `geon_territorial_names`       | Noms alternatifs/localisés/historiques d'une entité territoriale |
| `PostalCode` | `geon_postal_codes`            | Code postal rattaché optionnellement à une entité territoriale |

## Références externes

| BAC source      | Type de référence | Utilisation                                    |
|-----------------|-------------------|------------------------------------------------|
| Spaces          | `spaceId`         | Établissements d'un Space                      |
| Commerce        | `commerceId`      | Points de vente, livraison, retrait            |
| Booking         | `bookingId`       | Lieux de rendez-vous, itinéraires              |
| Solara          | `publicationId`   | Lieux associés à un contenu                    |
| Solidarity      | `initiativeId`    | Points de collecte, zones d'intervention       |
| Article         | `articleId`       | Lieux associés à un contenu éditorial          |
| Inventory       | `warehouseId`     | Lieux d'entreposage                            |

## Capabilities (toutes versionnées 1.0.0)

- `geon.places.create` — créer un lieu
- `geon.places.get` — consulter un lieu
- `geon.places.update` — modifier un lieu
- `geon.places.archive` — archiver un lieu
- `geon.places.list` — lister les lieux (avec filtres)
- `geon.addresses.create` — créer une adresse
- `geon.addresses.get` — consulter une adresse
- `geon.addresses.update` — modifier une adresse
- `geon.addresses.normalize` — normaliser une adresse
- `geon.locations.create` — créer une position
- `geon.locations.get` — consulter une position
- `geon.locations.searchNearby` — recherche de positions à proximité
- `geon.areas.create` — créer une zone
- `geon.areas.get` — consulter une zone
- `geon.areas.contains` — tester l'appartenance à une zone
- `geon.geocoding.forward` — géocodage direct (adresse → coordonnées)
- `geon.geocoding.reverse` — géocodage inverse (coordonnées → adresse)
- `geon.distance.calculate` — calculer une distance (géodésique ou routière)
- `geon.routing.getRoute` — obtenir un itinéraire
- `geon.territorial.create` — créer une entité territoriale (`geon:territorial:manage:platform`)
- `geon.territorial.get` / `list` / `search` — consulter/lister/rechercher (préfixe `nameAscii`)
- `geon.territorial.ancestors` — chaîne d'ancêtres (racine → parent)
- `geon.territorial.byPoint` — entités contenant un point (via leurs géométries liées)
- `geon.territorial.listKinds` — catalogue des types territoriaux
- `geon.postalCodes.create` / `geon.postalCodes.get` — codes postaux
- `geon.geocoding.reverseEnriched` — géocodage inverse enrichi : entités territoriales contenantes + pays déduit + code postal le plus proche, complété par le fournisseur si câblé (résultat local complet sans fournisseur)

## Événements publiés

| Événement                 | Payload principal                          |
|---------------------------|--------------------------------------------|
| `geon.place.created`      | `{ placeId, spaceId?, externalRefs[] }`    |
| `geon.place.updated`      | `{ placeId, changes, spaceId? }`           |
| `geon.place.archived`     | `{ placeId, spaceId? }`                    |
| `geon.address.verified`   | `{ addressId, placeId?, confidence, provider }` |
| `geon.area.created`       | `{ areaId, spaceId?, externalRef? }`       |
| `geon.area.updated`       | `{ areaId, changes, spaceId? }`            |

## Permissions (granularité par ressource et contexte Space)

| Permission                    | Description                              |
|-------------------------------|------------------------------------------|
| `geon:place:create:tenant`    | Créer un lieu dans le tenant             |
| `geon:place:read:tenant`      | Lire un lieu (selon visibilité)          |
| `geon:place:update:tenant`    | Modifier un lieu                         |
| `geon:place:archive:tenant`   | Archiver un lieu                         |
| `geon:place:manage`           | Gérer les données géographiques (écriture) |
| `geon:place:manage:tenant`    | Gérer les données géographiques dans le tenant |
| `geon:address:create:tenant`  | Créer une adresse                        |
| `geon:address:read:tenant`    | Lire une adresse                         |
| `geon:address:update:tenant`  | Modifier une adresse                     |
| `geon:location:create:tenant` | Créer une position                       |
| `geon:location:read:tenant`   | Lire une position                        |
| `geon:location:share:tenant`  | Partager une position (consentement)     |
| `geon:area:create:tenant`     | Créer une zone                           |
| `geon:area:read:tenant`       | Lire une zone                            |
| `geon:area:update:tenant`     | Modifier une zone                        |
| `geon:geocoding:use:tenant`   | Utiliser le géocodage                    |
| `geon:routing:use:tenant`     | Utiliser le routage                      |
| `geon:territorial:read:tenant` | Lire le référentiel territorial (consommation tenant) |
| `geon:territorial:manage:platform` | Administrer le référentiel territorial global (scope plateforme, ADR-0043) |

## Modèle conceptuel (extrait)

```
Place 1 ── * Address
Place 1 ── * GeoLocation
Place * ── 1 PlaceType
Place * ── * ExternalReference (vers entité métier)
GeoArea 1 ── * ExternalReference (vers Space ou entité métier)
GeoLocation (temporaire) peut exister sans Place
TerritorialEntity 1 ── * TerritorialEntity (parentId, rattachement courant)
TerritorialEntity 1 ── * TerritorialName / * PostalCode
TerritorialEntity * ── * GeoArea (limites datées, jointure territorial_areas)
TerritorialEntity 1 ── * Place / * Address (territorialEntityId nullable)
TerritorialKind 1 ── * TerritorialEntity (kind, FK catalogue)
```

## Fournisseurs (adaptateurs interchangeables)

- **Cartographie / Géocodage** : adaptateur Nominatim livré (`infrastructure/providers/nominatim-geocoding-provider.ts`), prouvé en réel — instance publique par défaut (`nominatim.openstreetmap.org`), surchargeable par `GEON_NOMINATIM_BASE_URL` (+ `GEON_GEOCODING_USER_AGENT`) ; en production, instance auto-hébergée requise (politique d'usage Nominatim)
- **Routage** : adaptateur OSRM livré (`infrastructure/providers/osrm-routing-provider.ts`), prouvé en réel — serveur public par défaut (`router.project-osrm.org`, driving seul), surchargeable par `GEON_OSRM_BASE_URL` (instance adaptée pour foot/bike)
- **Principe** : aucun fournisseur ne devient dépendance métier directe ; quotas, coûts, licences, cache maîtrisés ; timeouts, limites débit, observabilité, repli

## Stockage

- PostgreSQL : coordonnées en colonnes `longitude`/`latitude` (`REAL`), géométries de zone en `JSONB`
- Référentiel territorial (migration `geon.schema.v1.003`, appliquée en dev) : table unique auto-référencée `geon_territorial_entities` (FK `kind` → catalogue), noms en `geon_territorial_names`, limites via `geon_territorial_areas` → `geon_areas` datées ; rattachement `territorialEntityId` nullable sur places/adresses/références externes. Conception et arbitrage : `.project/reports/GEON-TARGET-ARCHITECTURE-2026-12-13.md` §§12-14. Seed Algérie appliqué en dev (source Admin : data-dz / GeoAlgeria, script `seed-territorial-data-dz.mts` idempotent) : 1 pays + 69 wilayas (loi 26-06 du 4 avril 2026) + 551 daïras + 1 541 communes + 1 540 codes postaux. Licence source mixte : compilation administrative MIT importée ; phase géométries (ODbL, attribution © OpenStreetMap contributors dans les métadonnées des zones) : 69 polygones wilayas + 1 541 polygones communes importés via `--geometries` et liés (`geon_territorial_areas`), vérifiés par reverse enrichi réel.
- Recherche proximité : distance de haversine calculée en SQL (portable, sans extension) ; appartenance/intersection de zones testées sur les géométries JSON
- PostGIS reste une option d'accélération future (index spatiaux à grande échelle), pas une dépendance du socle
- Convention échange : WGS 84 (EPSG:4326)
- Validation plages lat/lon, unités explicites, géométries invalides, stratégie migration, séparation données durables/temporaires, cache selon licence/provenance

## Permissions des capabilities (alignement `manage`, lots 8.3–8.4)

- Le kernel vérifie avant l'exécuteur que le principal détient **chaque**
  permission déclarée au manifeste (mode `all` par défaut) ; le handler
  injecte ces permissions déclarées dans le contexte remis au service
  (`withManifestPermissions`, garde-fou mode `any` : aucune injection).
- `canManageInSpace` (domaine) exige `geon:place:manage:tenant` : le
  manifeste la déclare donc sur `places.create/update/archive`,
  `addresses.create`, `locations.create`, `areas.create` — exactement les
  capabilities dont le service atteint ce garde-fou (test de
  caractérisation dans `authorization-context.test.ts`). Compromis :
  admission kernel plus stricte sur les creates conditionnels (spaceId/
  placeId seulement côté service).
- Frontières HTTP : `req.principal` du dispatcher fait foi (jamais de
  tenant de repli) ; body/query parsés par `geon-schemas.ts` avant le
  service. Cible C (arbitrage ChatGPT Q3) : `GrantPrincipal` enrichi des
  permissions accordées + provenance, chantier core séparé.

## Roadmap (Progressive Complexity)

- **Phase 0** — Fondations : cas d'usage prioritaires, frontières validées, inventaire MosaiX, contrats/permissions, stockage/adaptateur initial
- **Phase 1** — Socle opérationnel : CRUD lieux, adresses structurées, coordonnées, association lieu↔entité métier, géocodage via adaptateur, recherche proximité, permissions/contexte Space/audit
- **Phase 2** — Capacités spatiales métier : zones cercles/polygones, recherche dans zone, calcul distance, zones livraison/intervention, itinéraires, intégration Commerce/Booking
- **Phase 3** — Capacités avancées : géorepérage, matrice distances, optimisation tournées, analyses territoriales, heatmaps, intelligence géographique