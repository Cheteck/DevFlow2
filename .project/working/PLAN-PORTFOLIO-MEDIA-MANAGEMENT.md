# Plan de mise en œuvre — Gestion des images et médias des vendables

> **Périmètre** : BAC `@ijideals/portfolio` + briques transverses `@mosaix/image-processing`, `@mosaix/filesystem`, `@mosaix/ports-storage`, `@mosaix/static-assets`.
> **Date** : 2026-12-01, instantané à 19:25 (le working tree était en cours de modification par un autre chantier au moment de la rédaction — voir §3.0).
> **Statut** : plan d'exécution. Aucune action destructive n'est incluse sans confirmation.
> **Documents liés** : `.project/reports/portfolio-vendables-analysis-2026-12-01.md` (analyse du socle vendable).

---

## 1. Décision d'architecture

Trois responsabilités séparées, chacune derrière un port existant :

| Responsabilité | Composant | Emplacement | État |
|---|---|---|---|
| **Stocker** des octets | `StoragePort` → `Filesystem` | `packages/ports/storage`, `packages/filesystem`, `packages/adapters/storage-local`, `packages/adapters/storage-s3` | **existe**, testé |
| **Transformer** une image | `ImageProcessingPort` → `SharpAdapter` / `ImageProcessingService` | `packages/image-processing` | **existe**, 10 tests verts |
| **Gérer** les médias d'un vendable | `MediaManagementService` + `MediaUrlResolver` | `apps/portfolio/src/domain/` | **partiel, non opérationnel** |
| **Signer** une URL CDN | `PortfolioMediaManager` (HMAC, TTL) | `apps/portfolio/src/domain/portfolio-bulk-media.ts` | **existe, jamais appelé** |
| **Servir** les fichiers | `@mosaix/static-assets` | `packages/static-assets` | **existe, non utilisé par le shell** |

Règles non négociables (PIM) :

1. un média est **descriptif** : aucune clé commerciale (`price`, `stock`, `availability`, `seller`, `order`…) dans `metadata` — le contrôle `validateDomainInvariants` s'applique aussi aux métadonnées média ;
2. `MediaItem.url` exposée à l'extérieur doit être une **URL http(s) absolue** ; les chemins de stockage internes (`storageKey`) ne sortent jamais du serveur ;
3. la publication reste **Draft d'abord**, puis `PortfolioService.publishVendable` (garde de complétude serveur).

---

## 2. Cible fonctionnelle (MVP)

1. **Upload** multi-fichiers (multipart) d'un opérateur catalogue, avec limites de taille/type.
2. **Traitement** : original re-encodé WebP + vignette + variantes `lg`/`md`/`sm`, dimensions et format mesurés par Sharp (jamais déclarés par le client).
3. **Persistance** ordonnée, avec rôle `primary`/`gallery` explicite et `alt` localisé.
4. **Réordonnancement** par glisser-déposer, stable après redémarrage.
5. **Suppression** qui nettoie base **et** stockage (original + vignette + variantes).
6. **Re-hébergement** des images déjà importées : plus aucune dépendance à `m-cdn.phonearena.com` / `fdn2.gsmarena.com`.
7. **Galerie admin** : vignettes, upload, réordonnancement, suppression, sélecteur de variante.
8. **URL signées** pour un stockage privé (S3), via `PortfolioMediaManager`.

Hors périmètre MVP : transcodage vidéo, génération d'`alt` par IA, watermarking, file d'attente distribuée, upload ZIP.

---

## 3. État réel vérifié

### 3.0 Avertissement de concurrence

Au moment de l'instantané, `apps/portfolio/src/composition-root.ts` (19:19), `apps/portfolio/src/domain/media-management.service.ts` (19:20) et `portfolio-controller.ts` (19:15) venaient d'être modifiés et **ne sont pas commités** (le service et `admin-pages.ts` sont même *untracked*). Ce plan décrit l'état observé ; avant d'éditer ces fichiers, vérifier qu'aucun autre chantier ne les tient ouverts.

### 3.1 Briques disponibles

| Brique | Preuve |
|---|---|
| `@mosaix/image-processing` : `SharpAdapter`, `ImageProcessingService`, `processForGallery`/`processForAvatar`/`processForCover` | `packages/image-processing/src/*`, `pnpm --filter @mosaix/image-processing test` → **10/10** |
| `@mosaix/filesystem` : `put/get/getAsBuffer/delete/exists`, multi-disques | `packages/filesystem/src/filesystem.ts` |
| Adaptateurs local et S3 | `packages/adapters/storage-local`, `packages/adapters/storage-s3` |
| `PortfolioMediaManager.generateSignedUrl(path, {width,height,format,expiresInSeconds})` | `portfolio-bulk-media.ts:198` — **0 appelant** |
| `@mosaix/static-assets` avec `Cache-Control` + `immutable` | `packages/static-assets/src/static-assets.ts:18-25,197` |
| `MediaManagementService.upload/delete/reorder` | `apps/portfolio/src/domain/media-management.service.ts` (untracked, 221 lignes) |
| Routes contrôleur `uploadMedia`/`deleteMedia`/`reorderMedia` | `portfolio-controller.ts:624-706`, montées `:760-763` |

### 3.2 Données en base (vérifié)

| Métrique | Valeur |
|---|---:|
| Médias | **2 032** |
| dont fichiers locaux `localhost:3000/public/portfolio/xiaomi/…` | **1 593** (75,3 Mo) |
| dont hotlinks `m-cdn.phonearena.com` | **436** |
| dont repli `fdn2.gsmarena.com` | **3** |
| Fiches à une seule image | **67** |
| Médias par fiche (min/moy/max) | **1 / 5,7 / 29** |

`portfolio.media_assets` : `(id, vendableId, type, url, metadata jsonb, createdAt)`, index `idx_portfolio_media_vendable ("vendableId")` uniquement.

### 3.3 Défauts constatés (bloquants ou structurants)

| # | Défaut | Preuve / conséquence |
|---|---|---|
| D1 | **Routes média non montées par le shell** : `mountPortfolioRoutes` n'est appelé nulle part dans `src/` ; seul `createPortfolioWiredDescriptor` est câblé (`src/server/bac-wiring.ts:85`). | Les endpoints `POST/DELETE/PATCH …/media` existent dans le BAC mais sont inatteignables en HTTP. |
| D2 | **Parseur multipart non binaire** : `body.toString('utf8')`, puis `Buffer.from(content, 'binary')`, puis `.trim()`. | Un JPEG est corrompu (remplacement UTF-8, octets de fin rognés) ; aucune limite de taille → saturation mémoire. |
| D3 | **URL non résolvable** : `MediaManagementService` écrit dans `storage/portfolio/…`, mais stocke `url = "vendables/{id}/{mediaId}.webp"` (relatif). | Le handler statique ne sert que `/public/` et `/apps/` (`http-pipeline.ts:668-703`) → l'URL renvoyée à l'admin répond 404. |
| D4 | **Repli incohérent** : si Sharp échoue, le buffer brut est écrit en `.jpg`/`.png`, mais `url` pointe toujours sur `.webp`. | Image perdue silencieusement (fichier écrit, URL morte). |
| D5 | **Métadonnées non contraintes** : `positionIndex`, `role`, `variants`, `width` restent dans `metadata jsonb` ; rien ne les valide ni ne les indexe. | Lecture correcte seulement parce que `PostgresVendableRepository.assemble()` trie en JS (`postgres-vendable-repository.ts:847-851`) ; l'adaptateur ORM n'offre pas cette garantie. |
| D6 | **Médias de variante non persistés** : le domaine expose `VariantItem.media`, `portfolio.variants` n'a pas de lien média. | Perte de données silencieuse pour tout client qui en envoie. |
| D7 | **Adaptateur ORM cassé sur PostgreSQL** : requêtes brutes non quotées (`vendable-repository-orm.ts:426-428` en écriture, `assemble()` en lecture). | `column "shortdescription" does not exist` : `findAll()` échoue → page Portfolio vide (l'erreur est avalée par `createPortfolioView`). Corrigé : `createVendableRepositoryFor(db)` renvoie `PostgresVendableRepository` sur PostgreSQL, l'ORM ailleurs. |
| D8 | **Permission fantôme** : `portfolio:vendable:write:global` utilisé par 3 routes média et 2 contributions admin, absent du `MANIFEST` (`apps/portfolio/src/index.ts:43-48`) et d'aucun seed. | Risque de 403 systématique (ou dépendance à un wildcard implicite) et écart MANIFEST/politique. |
| D9 | **Pas de `Cache-Control`** sur `/public/*` : le handler inline de `http-pipeline.ts` n'en pose aucun, alors que `@mosaix/static-assets` sait le faire. | 75 Mo re-téléchargés à chaque navigation, pas d'`immutable`. |
| D10 | **Aucun re-hébergement** : 439 URL dépendent de tiers. | Coupure ou anti-hotlink = vitrine cassée sans alerte. |
| D11 | **Aucune garde média à la publication** : `media.length ≥ 1` suffit, sans test d'accessibilité/format. | Une fiche peut être publiée avec une URL morte. |
| D12 | **`alt` absent** : aucune colonne, aucun champ normalisé. | Accessibilité/SEO dégradés. |

---

## 4. Cible technique

### 4.1 Schéma — migration `portfolio.catalog.v1.012_media_hardening`

Non destructive, idempotente, Postgres et SQLite :

```sql
ALTER TABLE portfolio.media_assets
  ADD COLUMN IF NOT EXISTS position     integer      NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "storageKey" text,
  ADD COLUMN IF NOT EXISTS "mimeType"   varchar(100),
  ADD COLUMN IF NOT EXISTS width        integer,
  ADD COLUMN IF NOT EXISTS height       integer,
  ADD COLUMN IF NOT EXISTS "sizeBytes"  bigint,
  ADD COLUMN IF NOT EXISTS checksum     varchar(64),
  ADD COLUMN IF NOT EXISTS alt          jsonb        NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS variants     jsonb        NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_portfolio_media_vendable_position
  ON portfolio.media_assets ("vendableId", position);
```

Backfill : `position = COALESCE((metadata->>'positionIndex')::int, 0)`, `checksum` calculé hors SQL (job d'ingestion). `metadata` est conservé pour compatibilité de lecture, mais devient **dérivé** : la vérité est dans les colonnes.

`portfolio.variant_media_assets` (si les médias de variante entrent dans le périmètre) :

```sql
CREATE TABLE portfolio.variant_media_assets (
  "variantId" varchar(255) NOT NULL REFERENCES portfolio.variants(id) ON DELETE CASCADE,
  "mediaId"   varchar(255) NOT NULL REFERENCES portfolio.media_assets(id) ON DELETE CASCADE,
  position    integer      NOT NULL DEFAULT 0,
  PRIMARY KEY ("variantId", "mediaId")
);
```

### 4.2 Résolution d'URL — `MediaUrlResolver`

Un seul endroit décide de l'URL publique :

```
storageKey (interne)  ──►  base publique  ──►  URL http(s)
  vendables/42/abc.webp      MOSAIX_PUBLIC_BASE_URL   https://…/media/portfolio/vendables/42/abc.webp
```

- disque local : `base = ${MOSAIX_PUBLIC_BASE_URL}/public/media/portfolio` et les fichiers vont dans `public/media/portfolio/…` ;
- disque S3 privé : `MediaUrlResolver` délègue à `PortfolioMediaManager.generateSignedUrl(storageKey, {format:"webp", width})` ;
- jamais d'URL relative dans `media_assets.url` : le domaine exige http(s), le MCP et le rendu client aussi.

### 4.3 Contrat API (permissions existantes ou explicitement ajoutées)

| Méthode | Route | Permission | Réponse |
|---|---|---|---|
| `POST` | `/portfolio/vendables/{id}/media` | `portfolio:vendable:write:global` (**à ajouter au MANIFEST**) | `201 { media: MediaItem[] }` |
| `DELETE` | `/portfolio/vendables/{id}/media/{mediaId}` | idem | `204` |
| `PATCH` | `/portfolio/vendables/{id}/media/reorder` | idem | `200 { media }` |
| `GET` | `/portfolio/vendables/{id}/media/{mediaId}/signed-url` | `portfolio:vendable:read:global` | `200 { url, expiresAt }` |

Décision à trancher (§7) : ajouter `write:global` au MANIFEST, ou réutiliser `create:platform`. Recommandation : **ajouter `portfolio:vendable:write:global`** — il est déjà utilisé par l'UI et par les routes existantes (`portfolio-controller.ts:34`), donc l'ajouter aligne le MANIFEST sur la réalité plutôt que de renommer 5 usages.

### 4.4 Traitement d'un upload (séquence)

```
multipart (bytes) ─► limites (taille, nombre) ─► sniff MIME réel (Sharp metadata)
      ─► ImageProcessingService.processForGallery()
      ─► Filesystem.put(original, thumb, lg, md, sm)
      ─► MediaItem{ storageKey, url=résolue, width, height, mimeType, checksum, alt }
      ─► PortfolioService.updateVendable({ media: [...existing, ...new] })
```

Règles :

- MIME décidé par **contenu** (Sharp), pas par l'en-tête client ;
- taille max 10 Mo/image, 20 fichiers/appel, refus explicite `413`/`415` ;
- écriture stockage **avant** persistance ; en cas d'échec de persistance, nettoyage des fichiers écrits ;
- pas de repli silencieux : si le traitement échoue, `422` avec la raison (D4).

---

## 5. Lots d'exécution

> Règle : un lot = une PR = un gate vert. Aucun lot ne commence sans le gate précédent.

### L0 — Rendre la voie média atteignable (0,5 j)

- [ ] Monter les routes du contrôleur dans la composition shell (`mountPortfolioRoutes`) **ou** exposer le contrôleur via le descripteur, en conservant l'authentification existante.
- [ ] Rétablir un dépôt fiable en PostgreSQL : `PostgresVendableRepository` pour `dialect === "postgres"`, `OrmVendableRepository` ailleurs (ou réparer le quoting de l'ORM — décision §7).
- [ ] Ajouter `portfolio:vendable:write:global` au `MANIFEST` (ou remplacer les 5 usages).
- [ ] `pnpm --filter @ijideals/portfolio exec tsc --noEmit` **et** `pnpm --filter @ijideals/portfolio test` verts.
- **Gate** : `POST /portfolio/vendables/{id}/media` renvoie `201` avec un fichier texte, `403` sans permission, `404` sur un id inconnu.

### L1 — Upload binaire correct et URL servie (1 j)

- [ ] Remplacer `parseMultipartFiles` par un parseur binaire (buffer brut, séparateur `\r\n`, aucune conversion UTF-8, pas de `.trim()`), ou une dépendance dédiée.
- [ ] Plafonner le corps de requête au niveau du dispatcher (rejet `413` avant bufferisation complète).
- [ ] Écrire dans `public/media/portfolio/…` (local) et stocker `storageKey` + URL absolue via `MediaUrlResolver`.
- [ ] Supprimer le repli incohérent : échec Sharp ⇒ `422`, aucun fichier orphelin.
- [ ] Ajouter `Cache-Control: public, max-age=31536000, immutable` pour `/public/media/` en réutilisant `@mosaix/static-assets` (remplacer le handler inline de `http-pipeline.ts`).

- **Gate** : upload d'un JPEG de 3 Mo → 5 fichiers écrits (original + vignette + lg/md/sm), `200` sur l'URL renvoyée, `Content-Type: image/webp`, `Cache-Control` présent ; upload d'un `.exe` renommé → `415` ; upload de 30 Mo → `413`.

### L2 — Schéma, ordre et suppression propres (1 j)

- [ ] Migration `portfolio.catalog.v1.012_media_hardening` (checksums, câblage `bac-migrations.ts`, `pnpm mosaix migrate`).
- [ ] Écriture/lecture par `position` (SQL `ORDER BY position, "createdAt"`) dans les deux adaptateurs.
- [ ] `reorder` transactionnel : refuser les ids étrangers, conserver les ids existants, normaliser `primary`.
- [ ] `delete` : suppression stockage (original + vignette + variantes) puis base, avec test d'idempotence.
- [ ] `alt` localisé validé (fr/en/ar, longueur bornée).

- **Gate** : après `reorder` + redémarrage du serveur, l'ordre est identique ; `delete` laisse `0` fichier orphelin sur le disque de test ; aucun id de média n'est régénéré.

### L3 — Re-hébergement des 2 032 médias existants (1,5 j)

- [ ] Job d'ingestion idempotent (script CLI, pas une route publique) : pour chaque `media_assets.url` locale, calculer `width/height/checksum`, générer les dérivés, remplir `position`/`mimeType`/`sizeBytes` ; ne retraiter que ce qui manque.
- [ ] Téléchargement des **439 hotlinks** (436 phonearena + 3 gsmarena) avec :
  - liste blanche de domaines, timeout, taille max, `User-Agent` identifiable ;
  - conservation de la provenance (`metadata.sourceUrl`, date) ;
  - échec par fiche ⇒ fiche signalée, **pas** de suppression de l'URL d'origine avant succès.
- [ ] Contrôle final : `select count(*) from media_assets where url not like 'http%'` = 0 ; échantillon aléatoire de 50 URLs répond `200` avec un `Content-Type` image.

- **Gate** : 0 URL externe en base (ou liste blanche documentée et assumée) ; rapport d'ingestion (`ok`, `skipped`, `failed`) archivé dans `.project/reports/`.

### L4 — Galerie admin (1,5 j)

- [ ] Contribution `portfolio.media` dans `presentation/admin-pages.ts` (`route: "/portfolio?view=media&vendableId={id}"`).
- [ ] Vignettes (via `variants.thumb`), badge « principale », upload par glisser-déposer, réordonnancement, suppression avec confirmation, sélecteur de variante.
- [ ] Lien depuis la fiche catalogue.
- **Gate** : parcours E2E — upload 2 images, réordonner, supprimer, recharger : l'état est conservé et les 3 actions passent par les routes L1/L2 (aucune écriture directe en base).

### L5 — Garde de publication et observabilité (0,5 j)

- [ ] Étendre `VendableWorkflow.validatePublishable` : média **résolvable** (URL http(s) + `HEAD`/`GET Range` avec timeout court). Démarrer en **avertissement** (champ `mediaWarnings`) pendant un lot, puis bloquant.
- [ ] Métriques : 404 média, octets stockés, médias sans dérivés, hotlinks restants.
- [ ] Documentation : ajouter `MEDIA_*` et `MOSAIX_PUBLIC_BASE_URL` à `.env.example`, section « médias » dans le README du BAC.

---

## 6. Critères d'acceptation (fin de plan)

- [ ] `pnpm --filter @ijideals/portfolio test` et `tsc --noEmit` verts.
- [ ] Un opérateur upload/supprime/réordonne depuis l'admin sans toucher à une URL.
- [ ] Aucune image servie depuis un domaine tiers.
- [ ] Toutes les fiches publiées ont au moins un média résolvable et un `alt` en `fr`/`en`.
- [ ] `Cache-Control` immutable sur les médias.
- [ ] Aucune régression sur les 352 vendables existants (dont 222 Xiaomi).

---

## 7. Décisions ouvertes (à trancher avant L0/L2)

1. **`OrmVendableRepository`** : réparer le quoting PostgreSQL, ou le réserver à SQLite/MySQL et garder `PostgresVendableRepository` en production ? *(Impact : tout le catalogue admin.)*
2. **Permission média** : ajouter `portfolio:vendable:write:global` au MANIFEST, ou réutiliser `create:platform` ? *(Recommandation : ajouter.)*
3. **Stockage** : local servi sous `public/media/portfolio` (dev/MVP) ou S3 privé + URLs signées dès le départ ? *(Recommandation : local maintenant, S3 derrière `StoragePort` ensuite.)*
4. **Médias de variante** : dans le MVP (table dédiée) ou traités en L6 ? *(Recommandation : L6, mais documenter la perte actuelle dans le contrat.)*
5. **Garde média à la publication** : avertissement puis blocage, ou blocage immédiat ? *(Recommandation : avertissement 1 lot, puis blocage.)*

---

## 8. Écarts avec le brouillon `IMPLEMENTATION_PLAN_VENDABLE_MEDIA.md` (racine)

Le brouillon racine est antérieur à l'implémentation ; quatre points sont à corriger :

| Brouillon | Réalité vérifiée |
|---|---|
| « Créer `@mosaix/image-processing` (Phase 0, semaine 1) » | Le paquet existe déjà, avec `SharpAdapter`, `ImageProcessingService` et 10 tests verts. |
| « Aucune migration nécessaire » | L'ordre et les métadonnées d'image ne peuvent pas être fiables sans colonnes/index (`position`, `width`, `height`, `checksum`). |
| Permission `portfolio:vendable:write:global` utilisée sans mention | Cette permission n'est pas déclarée dans le MANIFEST : décision §7.2. |
| `Filesystem` + `storage-local` supposés prêts à l'emploi | Le chemin de stockage n'est **pas servi** (`storage/portfolio`). L'import utilisait `@mosaix/storage-local`, nom qui n'existe que dans `tsconfig.paths` (paquet réel : `@mosaix/adapter-storage-local`) ; corrigé pendant la rédaction (import aligné, alias retiré, dépendance ajoutée). |

---

## Annexe — vérifications

```powershell
# tests des briques
pnpm --filter @mosaix/image-processing test
pnpm --filter @ijideals/portfolio test
pnpm --filter @ijideals/portfolio exec tsc --noEmit

# migrations
pnpm check:migration-checksums
pnpm mosaix migrate
```

```sql
-- ordre et intégrité
select count(*) from portfolio.media_assets where "storageKey" is null;   -- après L3
select split_part(url, '/', 3) host, count(*) from portfolio.media_assets group by 1;
select v.reference, count(*) filter (where m.id is null) as sans_media
from portfolio.vendables v left join portfolio.media_assets m on m."vendableId" = v.id
group by v.reference having count(*) filter (where m.id is null) > 0;
```
