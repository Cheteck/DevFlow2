# Analyse — Gestion des vendables Portfolio (2026-12-01)

> **Périmètre** : BAC `@ijideals/portfolio` (domaine, persistance, surfaces HTTP/MCP, UI admin) + état réel de la base `mosaix_dev` après l'import des 222 modèles Xiaomi.
> **Méthode** : lecture du code (chemins cités), requêtes SQL en lecture seule sur `portfolio.*`, exécution réelle des outils MCP.
> **Statut** : document d'analyse — aucune décision destructive n'y est prise.

---

## 1. Résumé exécutif

Le socle « vendable » est **fonctionnel et cohérent** : modèle PIM typé, cycle de vie à 8 états, moteur de complétude serveur, garde de publication, deux adaptateurs de persistance, surface HTTP complète et surface MCP opérationnelle (recherche, lecture, proposition, options, import et publication en lot).

Les faiblesses ne sont pas dans le domaine mais **aux frontières** :

1. **La persistance n'est pas symétrique** : l'adaptateur ORM est cassé sur PostgreSQL (identifiants camelCase non quotés) ; l'adaptateur PostgreSQL est le seul réellement exploitable — mais il **perd** les traductions de variantes autres que `name` et **toutes les images de variante**.
2. **Le modèle média est pauvre** : `media_assets` ne stocke que `(id, vendableId, type, url, metadata jsonb)`. Pas de largeur/hauteur, pas d'empreinte, pas d'`alt` localisé, pas de colonne d'ordre ni d'index dédié. L'ordre n'est correct que parce que `PostgresVendableRepository.assemble()` trie en mémoire sur `metadata.positionIndex` (`:847-851`) : aucune garantie au niveau SQL, aucune contrainte, et l'adaptateur ORM ne reproduit pas ce tri.
3. **La gestion d'images est embryonnaire, pas absente** : un `MediaManagementService` et trois routes (`uploadMedia`/`deleteMedia`/`reorderMedia`) existent dans le *working tree* (non commités) mais **ne sont pas montés par le shell** ; le stockage écrit dans `storage/portfolio/` que rien ne sert, l'URL persistée est relative, et le parseur multipart est textuel (corruption binaire). `PortfolioMediaManager` (URL signées HMAC) existe mais **n'est appelé nulle part** ; les adaptateurs `@mosaix/adapter-storage-local` / `-s3` existent mais **aucun BAC ne les utilise**. 436 médias pointent encore vers `m-cdn.phonearena.com`, 3 vers `fdn2.gsmarena.com`. Détail et plan : `.project/working/PLAN-PORTFOLIO-MEDIA-MANAGEMENT.md`.
4. **Deux migrations destructives sont écrites mais non câblées** : `portfolio.catalog.v1.009_no_tenant_id` et `v1.010_drop_proposals` existent en fichiers, ne sont importées par aucun provider et ne sont donc jamais appliquées. `portfolio.vendables.tenant_id` est toujours `NOT NULL` sans défaut en base.

L'import Xiaomi a lui-même révélé **trois défauts réels du socle**, tous corrigés pendant la session (voir §7).

---

## 2. Modèle de domaine

Source : `apps/portfolio/src/domain/vendable.ts`.

```
Vendable
├─ identity   : { id, reference, type, status }        // type ∈ Product|Service|DigitalProduct|Experience
├─ content    : Record<lang, {name, shortDescription?, description?, keywords?}>
├─ characteristics : { attributes: Record<string, unknown>, specifications? }
├─ classification  : { categories?, tags?, collections? }
├─ media      : MediaItem[]   // { id, type: image|video|pdf|document, url, metadata? }
├─ variants   : VariantItem[] // { id, reference(SKU), content?, characteristics?, media? }
├─ relations  : { targetId, type, metadata? }[]
├─ seo?       : { slug, metaTitle?, metaDesc? }
└─ quality?   : { completeness, missingFields }   // calculé, jamais saisi
```

Points structurants :

- **Référence** = identifiant métier stable (`REFERENCE_PATTERN = /^[A-Za-z0-9-_]+$/`), unique.
- **Contenu localisé** : aucune langue imposée par le type, mais la complétude cible `fr`/`en`/`ar` (§3).
- **Attributs libres** (EAV) : pas de schéma par catégorie — c'est à la fois la force (import rapide) et la faiblesse (aucune validation de type/valeur, cf. §8).
- **Média = URL** : le domaine ne connaît ni binaire, ni stockage, ni variantes dérivées.
- **Variantes** : descriptives uniquement (SKU + attributs), sans prix/stock — conforme au PIM.

---

## 3. Cycle de vie, qualité et garde de publication

### 3.1 États

`WorkflowStatus` : `Draft`, `In Review`, `NeedsApproval`, `Scheduled`, `Validated`, `Published`, `Expired`, `Archived`.
Transitions contrôlées par `PortfolioService.validateWorkflowTransition` (`ALLOWED_WORKFLOW_TRANSITIONS`), et **refus des transitions identiques** sauf cas explicite.

### 3.2 Score de complétude (100 points)

`PortfolioService.calculateCompleteness` (`apps/portfolio/src/domain/portfolio-service.ts:566`) :

| Bloc | Points | Règle |
|---|---:|---|
| `name` | 20 | au moins une langue renseignée |
| `description` | 20 | au moins une langue renseignée |
| `categories` | 20 | ≥ 1 catégorie |
| `media` | 15 | ≥ 1 média |
| `attributes` | 15 | ≥ 1 attribut |
| `tags` | 10 | ≥ 1 tag |
| type `Product` | −5 | `material` **ou** `weight` obligatoire |
| type `Service` | −5 | `duration` |
| type `Experience` | −5 | `requirements` |
| type `DigitalProduct` | −5 | `fileSize` **ou** `format` |
| `fr`, `en`, `ar` | −5 chacun | nom **et** description présents |

### 3.3 Garde de publication

`VendableWorkflow.validatePublishable` (`apps/portfolio/src/vendable-workflow.ts:35`) :

- recalcule la complétude **côté serveur** (jamais un flag fourni par l'appelant) ;
- exige `completeness ≥ 70` **et** `missingFields.length === 0`.

C'est une garde **stricte mais grossière** : `media ≥ 1` suffit. Une fiche avec **une seule image hotlinkée morte** est publiable. La publication ne vérifie ni l'accessibilité, ni le type MIME, ni la résolution, ni les droits.

La publication effective passe par `PortfolioService.publishVendable` (ajouté cette session) ou par `PortfolioController.publishVendable` — les deux délèguent au même moteur, la publication MCP ne peut pas être contournée.

### 3.4 Interdits commerciaux

`PortfolioService.validateDomainInvariants` refuse (`OperationalKeyForbiddenError`) : `price`, `pricing`, `stock`, `inventory`, `reorder`, `seller`, `available/availability`, `booking`, `order`, … sur les attributs, spécifications, métadonnées média, variantes et relations. Le contrôle est **tokenisé sur les clés**, donc insensible aux variantes `unit_price` / `stockQty`.

---

## 4. Persistance

### 4.1 Deux adaptateurs, un seul utilisable

| Adaptateur | Fichier | État constaté |
|---|---|---|
| `PostgresVendableRepository` (SQL natif) | `apps/portfolio/src/infrastructure/postgres-vendable-repository.ts` | **OK** — utilisé par le MCP et l'import ; 354 fiches écrites/relues |
| `OrmVendableRepository` | `…/vendable-repository-orm.ts` | **KO sur PostgreSQL** : requêtes brutes avec colonnes camelCase non quotées → `column "shortdescription" does not exist` en lecture **et** en écriture. Fonctionne sur MySQL/SQLite. Plus câblé sur PostgreSQL depuis le 2026-12-01 (`createVendableRepositoryFor`). |

`apps/portfolio/src/index.ts` n'exportait que l'adaptateur ORM : c'est la cause racine pour laquelle le MCP ne voyait **aucun** outil Portfolio avant cette session (le câblage exige `PostgresVendableRepository`).

### 4.2 Cartographie des tables (`portfolio.*`)

`vendables` (tête) → `translations`, `translation_keywords`, `vendable_categories`/`categories`, `vendable_tags`/`tags`, `media_assets`, `variants`, `relations`.
Attributs/spécifications normalisés en EAV : `feature_groups`, `features`, `feature_variants`, `vendable_features`, `variant_features`, `variation_groups`, `variation_group_features`.

Conséquences pratiques :

- une fiche = 1 ligne `vendables` + 3 traductions + N médias + M variantes + ~37–50 lignes `vendable_features` ;
- l'écriture est **delete-all-then-insert** par fiche (`deleteChildren` → `insertChildren`) dans une transaction ;
- la lecture fait **une requête par table et par fiche** (`assemble`, sans `ORDER BY` sur les médias ni jointure groupée) → coût en N+1 sur les listings.

### 4.3 Pertes de données documentées par l'adaptateur

`PostgresVendableRepository` (en-tête du fichier) :

- variantes : seul `name` est conservé (i18n perdue) ;
- médias de variante : **non persistés** (`portfolio.variants` n'a pas de lien média) ;
- métadonnées de relation : sans foyer normalisé (ADR-0018).

Le type de domaine autorise pourtant `VariantItem.media` et `VariantItem.content` multilingue : **le contrat promet plus que la persistance ne tient**.

### 4.4 Schéma média actuel

```sql
portfolio.media_assets (
  id varchar(255) PK, vendableId varchar(255) FK ON DELETE CASCADE,
  type varchar(255) CHECK (image|video|pdf|document),
  url text NOT NULL, metadata jsonb, "createdAt" timestamptz
)
```

- Aucune colonne `position`, `alt`, `width`, `height`, `mime`, `size`, `checksum`, `storageKey`.
- L'ordre et le rôle vivent dans `metadata` : `{ "role": "primary"|"gallery", "positionIndex": n }` — **non contraints**, non indexés, non triés à la lecture.
- `url` est un `text` libre : hotlink externe, chemin local, URL signée sont indiscernables.

### 4.5 Fiche `valueText` : 255 → text (correction de cette session)

`portfolio.vendable_features.valueText` était `varchar(255)`. Trois fiches Xiaomi (13 Ultra, Mi 10 Pro 5G, Mi 10 Ultra) ont des blocs photo de 263–341 caractères → **échec total de l'import de la fiche** (`value too long for type character varying(255)`), car une spécification longue suffit à annuler la transaction.

Corrigé par la migration `portfolio.catalog.v1.011_wide_feature_value` (`apps/portfolio/src/infrastructure/migrations/20261203000000_wide_feature_value.ts`, câblée dans `src/shell/bac-migrations.ts`), appliquée via `pnpm mosaix migrate` et **enregistrée** dans `public.mosaix_migrations` (id `portfolio.catalog.v1.011_wide_feature_value`, `applied_at` 2026-12-01T18:21:05Z). Le rollback est volontairement absent (un retour à 255 casserait des données légitimes).

### 4.6 Migrations destructives dormantes

`portfolio.catalog.v1.009_no_tenant_id` et `v1.010_drop_proposals` sont **commitées mais importées par aucun provider** : elles ne s'exécuteront jamais tant que `bac-migrations.ts` ne les référence pas. En base :

- `portfolio.vendables.tenant_id` existe toujours (`NOT NULL`, **sans défaut**) ;
- la table `portfolio.proposals` existe toujours et le contrôleur expose encore `/portfolio/proposals/*`.

L'adaptateur PostgreSQL a été rendu **tolérant au schéma** : il détecte une fois la présence de `tenant_id` et adapte l'INSERT (`hasTenantColumn`). Il fonctionne donc avant **et** après l'application de v1.009, sans rejouer la migration.

> **Décision requise (utilisateur)** : câbler puis appliquer v1.009/v1.010 — cela supprime `tenant_id` et la table `proposals` (impact sur les routes `/portfolio/proposals/*` et sur l'écran admin « Propositions en attente »).

---

## 5. Surfaces

### 5.1 HTTP (`apps/portfolio/src/infrastructure/portfolio-controller.ts`)

`GET /portfolio/catalog`, `GET|POST /portfolio/vendables`, `PUT|DELETE /portfolio/vendables/{id}`, `POST /portfolio/vendables/publish`, `POST /portfolio/vendables/search`, `GET /portfolio/vendables/export`, `POST /portfolio/vendables/import` (CSV), wizard `/portfolio/wizard/sessions*`, propositions `/portfolio/proposals*`, `GET /portfolio/analytics` + OpenAPI généré.

Constat : le contrôleur **déclare** trois routes média (`uploadMedia` `:624`, `deleteMedia` `:657`, `reorderMedia` `:681`, montées `:760-763`), mais `mountPortfolioRoutes` n'est appelé nulle part dans `src/` : seul `createPortfolioWiredDescriptor` est câblé (`src/server/bac-wiring.ts:85`). **Les endpoints média sont donc inatteignables en HTTP.** Le seul chemin média réellement opérationnel reste le corps JSON de `POST/PUT /portfolio/vendables` (tableau `media`), ou le CSV (qui ne porte pas de média).

### 5.2 MCP (`packages/mcp/src/providers/portfolio.ts`)

| Outil | Permission | Rôle |
|---|---|---|
| `portfolio_vendable_search` | `portfolio:vendable:read:platform` | recherche paginée |
| `portfolio_vendable_read` | `portfolio:vendable:read:platform` | lecture par id/référence |
| `portfolio_vendable_propose` | `portfolio:vendable:create:platform` | création Draft (traductions, specs, médias, variantes) |
| `portfolio_vendable_options_set` | `portfolio:vendable:create:platform` | groupes d'options (couleur, stockage, RAM) |
| `portfolio_vendable_bulk_import` | `portfolio:vendable:create:platform` | **nouveau** — creation/révision ≤ 50 fiches, résultat par fiche |
| `portfolio_vendable_bulk_publish` | `portfolio:vendable:publish:platform` | **nouveau** — publication ≤ 50, garde de complétude côté BAC |
| `portfolio_listing_quality_brief` | (prompt) | brief de complétude PIM |

Garde-fous de la passerelle (état WIP du dépôt, constaté en exécution) :

- **confirmation en deux temps** pour toute mutation (`_meta.confirmationToken` retourné par l'appel refusé) ;
- **rate limit** 100 appels/min par couple `(agentId, tool)` → d'où les outils *bulk* ;
- permissions vérifiées avant exécution, scope `tenant` sur les outils portfolio.

### 5.3 UI

- `apps/portfolio/src/presentation/admin-pages.ts` : 3 contributions (`dashboard`, `vendables`, `catégories`). La page catalogue n'affiche **ni colonne média, ni vignette, ni action média**.
- `portfolio-view.ts` : vue client, onglets + KPI.

---

## 6. État de la base après import (preuves)

| Métrique | Valeur |
|---|---:|
| Vendables (total) | **354** |
| — `Published` | **350** |
| — `Draft` | **4** (fiches historiques, hors dossiers) |
| Fiches issues des 222 dossiers Xiaomi | **222** — **222 publiées** |
| Variantes | **683** |
| Médias | **2032** |
| — `localhost:3000/public/portfolio/xiaomi/…` | **1593** |
| — `m-cdn.phonearena.com` (hotlink) | **436** |
| — `fdn2.gsmarena.com` (repli) | **3** |
| Traductions (`fr`,`en`,`ar`) | **1062** |
| `vendable_features` | **17 515** |
| `variation_groups` | **651** |
| Médias/fiche | min **1**, moyenne **5,7**, max **29** |
| Fiches à **une seule** image | **67** |

Les 222 modèles importés sont **tous publiés** (vérifié : `222 | Published` sur l'ensemble des références des dossiers). Les 4 brouillons restants sont antérieurs à l'import et ne sont pas publics :

| Brouillon | Face à la fiche publiée | Données uniques du brouillon |
|---|---|---|
| `xiaomi-redmi-note-13-5g` | `xiaomi-redmi-note-13` (4 variantes, 4 médias, 43 attributs) | 52 codes d'attributs, 5 médias |
| `xiaomi-redmi-note-13-pro-5g` | `xiaomi-redmi-note-13-pro` (3 variantes, 5 médias, 44 attributs) | 52 codes d'attributs, 5 médias |
| `xiaomi-redmi-note-13-pro-plus-5g` | `xiaomi-redmi-note-13-pro-plus` (3 variantes, 6 médias, 44 attributs) | 49 codes d'attributs, 5 médias |
| `xiaomi-15-ultra` | *aucune fiche importée* | brouillon isolé (modèle absent des dossiers) |

Comparaison faite par script en lecture seule (traductions, médias, variantes, attributs). Les brouillons utilisent une **nomenclature d'attributs plus ancienne** (`battery`, `camera.front`, `5g_bands`…) que les fiches importées (`battery.type`, `camera.main_camera`…) ; leurs 5 images hotlinkées contiennent des visuels d'autres modèles (ex. « Redmi Note 15 Pro » dans le brouillon du 13 Pro). **Décision (utilisateur, 2026-12-01) : les conserver** — aucune suppression tant que la double nomenclature n'est pas tranchée.

---

## 7. Ce que l'import a corrigé dans le socle

| # | Défaut révélé | Correction |
|---|---|---|
| 1 | `apps/portfolio/src/index.ts` n'exportait pas `PostgresVendableRepository` → **0 outil Portfolio au MCP** | ré-export ajouté ; le câblage MCP (stdio + HTTP) résout désormais la source avant `dist` |
| 2 | Le MCP ne savait **pas publier** ni importer en lot (1 fiche/appel, rate limit 100/min) | `PortfolioService.publishVendable` + `upsertVendable` ; outils `portfolio_vendable_bulk_import` / `bulk_publish` (≤ 50, verdict par fiche) |
| 3 | `buildProposeDraft` n'acceptait **qu'une langue** → impossible d'atteindre la complétude `fr`/`en`/`ar` en un appel | champ `translations` (map locale → `{name, shortDescription?, description?}`), rétrocompatible |
| 4 | `updateVendable` **supprimait `seo`** silencieusement | `seo` préservé (et modifiable) |
| 5 | Plafond média à **10** dans le MCP | porté à **30** (un dossier Xiaomi va jusqu'à 29) |
| 6 | `vendable_features.valueText` en `varchar(255)` | migration `v1.011` → `text` |
| 7 | `tenant_id NOT NULL` sans défaut → **insertion impossible** avec l'adaptateur PostgreSQL | colonne détectée au runtime, injectée uniquement si présente (compatible v1.009) |

Résultat : import et publication des 222 fiches **via le MCP**, sans script parallèle ni accès SQL direct pour l'écriture métier.

---

## 8. Risques et dette, par priorité

### P0 — fiabilité des données

1. **Adaptateur ORM cassé sur PostgreSQL — la page Portfolio restait vide** : `createPortfolioWiredDescriptor` (`src/server/bac-wiring.ts:85`) construisait `new OrmVendableRepository(db)`. Or ses requêtes brutes ne quotent pas les identifiants camelCase : `findAll()` échoue sur `column "shortdescription" does not exist` (vérifié en exécutant `findAll` contre la base de dev), et les `INSERT` échouent de la même façon (`vendable-repository-orm.ts:426-428`). `createPortfolioView` avale l'erreur (`catch { /* empty catalog fallback */ }`) : la page affichait donc « 0 vendable » sans aucune trace. Corrigé le 2026-12-01 : `createVendableRepositoryFor(db)` sélectionne `PostgresVendableRepository` quand le dialecte est `postgres`, `OrmVendableRepository` sinon (SQLite/MySQL). Reste à faire : réparer le quoting de l'ORM, ou le supprimer.
2. **Médias de variante perdus** : le domaine les accepte, la base ne les stocke pas. Un client qui en envoie croit les avoir persistés.
3. **Ordre de galerie fragile** : correct aujourd'hui uniquement grâce au tri JS de `PostgresVendableRepository.assemble()` sur `metadata.positionIndex` (`:847-851`) ; aucune colonne, aucun index, aucune contrainte, et l'adaptateur ORM ne trie pas. Un changement d'adaptateur ou une lecture SQL directe casse l'ordre.
4. **Garde de publication aveugle au média** : une URL morte, un `type` incohérent ou un hotlink bloqué passent la validation.
5. **Upload média non opérationnel** : routes déclarées mais non montées, parseur multipart textuel (corruption binaire), URL relative non servie, repli Sharp incohérent (fichier `.jpg` écrit, URL `.webp` persistée).

### P1 — exploitation

6. **Aucun re-hébergement** : 436 URLs dépendent d'un CDN tiers (`phonearena`). Toute coupure/anti-hotlink casse la vitrine sans alerte.
7. **Pas de dérivés** (vignette, WebP/AVIF, srcset) sur les 1 593 images importées : on sert des JPEG d'origine (jusqu'à ~1,5 Mo), sans `Cache-Control` (le handler statique inline de `http-pipeline.ts` n'en pose pas, alors que `@mosaix/static-assets` sait le faire).
8. **Pas d'`alt` localisé** : accessibilité et SEO dégradés ; le modèle `metadata` pourrait le porter mais rien ne le normalise.
9. **Doublons de catalogue** : 132 fiches Xiaomi historiques coexistent avec les 222 importées, dont 4 brouillons quasi homonymes. Pas de contrainte de déduplication (référence unique, mais pas de clé « même appareil »).

### P2 — qualité de code

10. **`calculateCompleteness` est globish** : `name` compté une fois même si `en` manque ; les pénalités par langue ne disent pas *quelle* langue manque au niveau du bloc.
11. **Migrations dormantes** (v1.009/v1.010) : intention commitée, effet nul → illusion de sécurité.
12. **Test `permission-alignment.test.ts` obsolète** : sa liste codée en dur ignore les permissions réelles du MANIFEST (`read:global`, `create:platform`, `publish:platform`, `search:platform`) ; il échoue aujourd'hui sur des permissions **légitimes** (dont `portfolio:vendable:read:platform`, antérieure à cette session). Il ne signale pas non plus `portfolio:vendable:write:global`, utilisé par le contrôleur et l'UI mais absent du MANIFEST.
13. **N+1 en lecture** : `search()` charge chaque fiche par `assemble()` (≈ 10 requêtes/fiche).
14. **`upsertVendable` réécrit toute la fiche** : `deleteChildren` + réinsertion. Les identifiants de médias sont conservés si l'appelant les renvoie (cas de `MediaManagementService`), mais l'import en lot régénère un `media.id` à chaque passage — d'où des URLs d'images stables mais des identifiants instables.

---

## 9. Recommandations à court terme

1. **Trancher le sort des migrations v1.009/v1.010** (les câbler + appliquer, ou les supprimer). Tant qu'elles dorment, la base et le code divergent.
2. **Ajouter une contrainte d'ordre média** : colonne `position int` + index `(vendableId, position)` et `ORDER BY` à la lecture (lot L1 du plan média).
3. **Brouillons historiques** : conservés (décision du 2026-12-01) — la comparaison montre ~50 codes d'attributs uniques par brouillon. Prochain chantier : trancher la double nomenclature d'attributs avant tout nettoyage.
4. **Réparer ou retirer l'adaptateur ORM sur PostgreSQL** (une seule source de vérité de persistance évite les « ça marche chez moi »).
5. **Aligner `permission-alignment.test.ts`** sur le MANIFEST (source de vérité) plutôt que sur une liste figée.
6. **Traiter la gestion des images** selon le plan dédié : `.project/working/PLAN-PORTFOLIO-MEDIA-MANAGEMENT.md`.

---

## Annexe — vérifications reproductibles

```sql
-- Complétude par statut
select status, count(*) from portfolio.vendables group by status;

-- Provenance des médias
select split_part(url, '/', 3) host, count(*)
from portfolio.media_assets group by 1 order by 2 desc;

-- Galerie : distribution
select min(c), round(avg(c),1), max(c)
from (select "vendableId", count(*) c from portfolio.media_assets group by 1) t;

-- Fiches sans média publiées (doit être 0)
select count(*) from portfolio.vendables v
where v.status = 'Published'
  and not exists (select 1 from portfolio.media_assets m where m."vendableId" = v.id);
```

```powershell
# Tests du BAC
pnpm --filter @ijideals/portfolio test      # 71/71 OK
```

> Note d'environnement : le serveur de dev écoute sur `:3000` ; `/public/portfolio/xiaomi/xiaomi-11t/1.jpg` répond `200 image/jpeg` (41 766 octets) et `/api/mcp` répond `200`. La migration v1.011 étant désormais câblée, le boot la considère comme obligatoire : elle a été appliquée via `pnpm mosaix migrate` et son id est enregistré dans `public.mosaix_migrations` (`applied_at` 2026-12-01T18:21:05Z).
