# Responsabilites — media

| Champ | Valeur |
|---|---|
| Nom | `@mosaix/media` |
| Version | `0.1.0` |
| Couche | Capacité / service (P2.2 Media-2 lot 1, ADR-0055) |

## Raison d'etre

Service applicatif média générique au-dessus des briques existantes (`@mosaix/image-processing` pour les transforms, `@mosaix/ports-storage` et ses adapters pour les octets) : ingestion validée par politique, métadonnées + provenance, génération de variantes, quotas propriétaire+tenant et cycle de vie avec tombstone — sans aucune connaissance métier (ni vendables, ni posts). Aucun consommateur branché dans ce lot (Portfolio/Solara intacts, lots ultérieurs séparés).

## Responsabilites

- `upload(input, actor, policy?)` : politique **absente = refus fail-closed** (jamais d'upload illimité implicite) ; `allowedMimes` non vide exigé ; quotas vérifiés avant écriture via le store de métadonnées (`maxBytesPerAsset`, `maxAssetsPerOwner`, `maxTotalBytesPerOwner` sur les assets non supprimés du propriétaire dans le tenant) ; génération **synchrone** des variantes des rôles demandés ; blobs persistés puis métadonnées en dernier — échec intermédiaire = nettoyage des blobs écrits, jamais d'asset visible à moitié. Uploads concurrents du même propriétaire dans le même tenant **sérialisés par le service** (verrou mémoire par instance) : les quotas ne sont jamais dépassés en agrégé dans une même instance.
- `storageKey` explicite (Media-2 lot 2) : chemin relatif complet du blob principal, validé AVANT toute écriture (segments `[A-Za-z0-9._-]+`, refus `..`/`.`/segments vides/backslash/tête `/`) et contraint aux `allowedKeyPrefixes` de construction (config de confiance, frontière `/` ; absent = aucun `storageKey` accepté, fail-closed). Variantes dérivées sous la même racine de clé (`gallery-thumbnail` → `thumbs/…`, `gallery-<suffix>` → `variants/…`), revalidées avant écriture ; écritures dédupliquées par clé (dernière valeur gagnante pour le blob principal `original`/`gallery`). Absent = clé générée interne inchangée (lot 1).
- Rôles fermés `gallery`/`avatar`/`cover` produits par les opérations réelles du port image-processing (`processForGallery` → variantes `gallery`, `gallery-thumbnail`, `gallery-<suffix>` ; `processForAvatar` ; `processForCover`). Rôle `custom` uniquement si la politique le déclare borné à une opération exacte (`resize`/`convert`/`generateThumbnail`) avec ses seules options — l'appelant ne transmet jamais d'options de transform. Rôle `original` réservé à l'octet source, toujours stocké, refusé s'il est demandé.
- `delete(assetId, actor, tenantId)` : autorisation propriétaire+tenant stricte ; tombstone `deletedAt` (point de commit, provenance conservée) puis suppression des blobs/variantes ; les URLs déjà persistées chez les consommateurs deviennent pendantes (`resolveUrl` → `null`), documenté, jamais de réécriture silencieuse. Réappelable sur asset tombstoné pour achever un nettoyage interrompu.
- `resolveUrl(assetId, variantRole, requester?)` : `public` → URL servie ; `private` → propriétaire du même tenant uniquement (contexte acteur explicite), sinon refus typé `MediaServiceError` ; asset absent/tombstoné ou variante absente → `null`.
- `getAsset` / `listByOwner` : tombstones exclus par défaut, `includeDeleted: true` pour les exposer. Lecture interne par l'appelant de confiance — la porte de sortie d'URL autorisée est `resolveUrl`.
- Adapters mémoire explicites opt-in (`createInMemoryMediaService`, `createInMemoryMediaMetadataStore`, `createInMemoryMediaBlobStore` ; fabriques primaires `createMedia*Store` sur le patron `@mosaix/trust`) : tests/dev sans DB, jamais sélectionnés implicitement.
- Persistance PostgreSQL des métadonnées (lot 3B) : `PostgresMediaMetadataStore` (`src/infrastructure/`) implémente le même port via `@mosaix/orm` — `put` en une transaction sous verrou advisory par propriétaire (`hashtext(media:<tenant>:<owner…>)`) avec recomptage autoritaire des quotas de la politique injectée au constructeur (refus sans écriture), `tombstone` sous verrou par asset (première date conservée, sémantique mémoire), `variants`/`provenance` JSONB reconstruits champ à champ. Migration `media.assets.v1.001_create_media_tables` (schéma dédié `media`, provider `MediaPostgresMigrationProvider`) enregistrée au composition root des migrations (`src/server/bac-migrations.ts`, même rank que les BAC). Le wiring prod (`src/server/media-api-wiring.ts`) compose ce store avec la politique Solara historique — aucun fallback mémoire silencieux.

## Interactions

- Ports propres au package (`src/media-ports.ts`), lus sur le réel et réutilisant les signatures réelles : `@mosaix/ports-storage` n'expose que `StoragePort` (`write`/`read`/`readString`/`delete`/`exists`) — aucune interface BlobStore/MetadataStore n'y existe, d'où le port propre `MediaBlobStore` (`put`/`get|null`/`delete`) adossé via `createStoragePortMediaBlobStore(storage: StoragePort)` (alias `MediaStoragePortLike = StoragePort`) : les adapters réels (`LocalStorageAdapter`, `S3StorageAdapter`) s'injectent au composition root sans conversion.
- Transforms : `MediaImageProcessingPort` = `Pick<ImageProcessingPort, resize|convert|generateThumbnail|processForGallery|processForAvatar|processForCover>` (import **type uniquement** d'`@mosaix/image-processing` : aucune liaison runtime à `sharp`, dont seul `SharpAdapter` dépend) ; les formes `Media*Options`/`MediaProcessedImage` sont des alias directs des types réels (`src/types.ts`) — **aucun transform ni aucune forme dupliqués**. Seules des options techniques par défaut (valeurs alignées sur `DEFAULT_*_OPTIONS` publiques, non importées en valeur pour ne pas lier `sharp` au chargement) sont déclarées ici et passées au port injecté.
- Dépendances déclarées (`workspace:*`) : `@mosaix/contracts` (`ActorReference`, ADR-0046), `@mosaix/ports-storage`, `@mosaix/image-processing` (types), `@mosaix/orm` + `@mosaix/ports-database` + `@mosaix/migrations` (adapter PG + migration, confinés à `src/infrastructure/` — exception gouvernance documentée comme celle de trust) + `node:crypto`/`Buffer` natifs. Horloge : **aucune horloge interne** — `now: Date` est injecté par opération via `MediaActor.now` (discipline Trust ADR-0051 ; `correlationId` optionnel sur `MediaActor`, tranche documentée dans `media-types.ts` : ce lot n'émet aucun journal) ; `idGenerator` injectable, défaut `crypto.randomUUID` natif.
- `visibility` absente à l'upload vaut `private` (défaut sûr).

## Frontieres

- Aucune connaissance métier : ni vendables (Portfolio), ni posts/pièces jointes (Solara), ni URLs métier — seules des URLs de variantes (`<urlBase>/<tenant>/<namespace>/<type>/<owner>/<asset>/<rôle>.<format>`) produites par le service.
- Aucune autorisation devinée : sujet `space` couvert uniquement par preuve d'appartenance explicite du contexte acteur (`spaceMembership`, rôle `member|admin|owner`, sujet du space) que le composition root ne remplit qu'après vérification serveur ; le service ne résout jamais l'appartenance lui-même.
- Aucun serving HTTP, aucune route, aucune file : le traitement est synchrone dans ce lot.

## Non-responsabilites

- Pas de file asynchrone : le port `MediaJobQueue` est un point d'extension **différé** (ADR-0055 §5), introduit seulement sur preuve mesurée (volume/latence) — ni défini ni stubé ici.
- Persistance des blobs toujours déléguée au port (`StoragePort` via `createStoragePortMediaBlobStore`) ; les métadonnées ont leur store PG durable (lot 3B) à côté des adapters mémoire opt-in. Quotas : le service sérialise par instance (verrou mémoire) et le store PG fait autorité inter-instances/multi-processus (`pg_advisory_xact_lock` par propriétaire dans la transaction du `put`) ; avec le store mémoire, seule la garantie par instance du service s'applique — documenté, jamais confondu.
- Ne réécrit aucune référence consommateur après suppression (URLs pendantes assumées, ADR-0055 §3).

## Criteres de sante

- [ ] `src/media-types.ts`, `src/media-ports.ts`, `src/media-store.ts`, `src/media-service.ts`, `src/infrastructure/postgres-media-metadata-store.ts` stables et documentés.
- [ ] `src/index.ts` réexporte l'API publique.
- [ ] Tests verts (`vitest run`) : upload complet + variantes via faux port enregistrant les appels, refus sans politique, quotas count/bytes/total, custom non borné et custom borné, delete tombstone + blobs absents, `resolveUrl` public/privé (mauvais tenant refusé), owner mismatch sur delete/resolve, échec transform sans asset visible et blobs nettoyés, refus sans `actor.now`, uploads concurrents sérialisés (quota agrégé respecté), storageKey valide/préfixe refusé/segments refusés/sans storageKey clé générée, delete partiel injecté puis retry idempotent réussi ; store PG sur faux port (reconstruction, doublon/quota refusés, tombstone, verrou première instruction), migration compilée (blueprint PG), intégration PG réelle env-gatée (deux instances concurrentes quota tenu, survie/tombstone persistants, 0 résiduel).
- [ ] Aucune dépendance interdite par la gouvernance ESLint (classification `capability` dans `tools/eslint/architecture-data.mjs` ; `@mosaix/orm`/`@mosaix/migrations` confinés à `src/infrastructure/` sous exception documentée comme celle de trust ; seul SQL littéral = verrou advisory, baseline ratchet `RAW_SQL_BASELINE`).
- [ ] `rootDir: "./src"` dans `tsconfig.json` (build isolé, `tsc --build`).
- [ ] Exports déclaratifs dans `package.json` (`.` + `./media`).
