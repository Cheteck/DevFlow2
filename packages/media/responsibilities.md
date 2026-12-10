# Responsabilites — media

| Champ | Valeur |
|---|---|
| Nom | `@mosaix/media` |
| Version | `0.1.0` |
| Couche | Capacité / service (P2.2 Media-2 lot 1, ADR-0055) |

## Raison d'etre

Service applicatif média générique au-dessus des briques existantes (`@mosaix/image-processing` pour les transforms, `@mosaix/ports-storage` et ses adapters pour les octets) : ingestion validée par politique, métadonnées + provenance, génération de variantes, quotas propriétaire+tenant et cycle de vie avec tombstone — sans aucune connaissance métier (ni vendables, ni posts). Aucun consommateur branché dans ce lot (Portfolio/Solara intacts, lots ultérieurs séparés).

## Responsabilites

- `upload(input, actor, policy?)` : politique **absente = refus fail-closed** (jamais d'upload illimité implicite) ; `allowedMimes` non vide exigé ; quotas vérifiés avant écriture via le store de métadonnées (`maxBytesPerAsset`, `maxAssetsPerOwner`, `maxTotalBytesPerOwner` sur les assets non supprimés du propriétaire dans le tenant) ; génération **synchrone** des variantes des rôles demandés ; blobs persistés puis métadonnées en dernier — échec intermédiaire = nettoyage des blobs écrits, jamais d'asset visible à moitié.
- Rôles fermés `gallery`/`avatar`/`cover` produits par les opérations réelles du port image-processing (`processForGallery` → variantes `gallery`, `gallery-thumbnail`, `gallery-<suffix>` ; `processForAvatar` ; `processForCover`). Rôle `custom` uniquement si la politique le déclare borné à une opération exacte (`resize`/`convert`/`generateThumbnail`) avec ses seules options — l'appelant ne transmet jamais d'options de transform. Rôle `original` réservé à l'octet source, toujours stocké, refusé s'il est demandé.
- `delete(assetId, actor, tenantId)` : autorisation propriétaire+tenant stricte ; tombstone `deletedAt` (point de commit, provenance conservée) puis suppression des blobs/variantes ; les URLs déjà persistées chez les consommateurs deviennent pendantes (`resolveUrl` → `null`), documenté, jamais de réécriture silencieuse. Réappelable sur asset tombstoné pour achever un nettoyage interrompu.
- `resolveUrl(assetId, variantRole, requester?)` : `public` → URL servie ; `private` → propriétaire du même tenant uniquement (contexte acteur explicite), sinon refus typé `MediaServiceError` ; asset absent/tombstoné ou variante absente → `null`.
- `getAsset` / `listByOwner` : tombstones exclus par défaut, `includeDeleted: true` pour les exposer. Lecture interne par l'appelant de confiance — la porte de sortie d'URL autorisée est `resolveUrl`.
- Adapters mémoire explicites opt-in (`createInMemoryMediaService`, `createInMemoryMediaMetadataStore`, `createInMemoryMediaBlobStore` ; fabriques primaires `createMedia*Store` sur le patron `@mosaix/trust`) : tests/dev sans DB, jamais sélectionnés implicitement.

## Interactions

- Ports propres au package (`src/media-ports.ts`), lus sur le réel : `@mosaix/ports-storage` n'expose que `StoragePort` (`write`/`read`/`readString`/`delete`/`exists`) — aucune interface BlobStore/MetadataStore n'y existe. `MediaBlobStore` (`put`/`get|null`/`delete`) s'y adosse via `createStoragePortMediaBlobStore` sur la forme structurelle `MediaStoragePortLike` : les adapters réels (`LocalStorageAdapter`, `S3StorageAdapter`) y satisfont à l'injection par le composition root, comme le `FilesystemPort` minimal de Portfolio. Tranche : pas de dépendance package `@mosaix/ports-storage` (import type évité, forme structurelle seule).
- Transforms : interface locale structurelle `MediaImageProcessingPort` alignée signature pour signature sur les six opérations utilisées du `ImageProcessingPort` réel (`src/image-processing.port.ts` + `src/types.ts` d'`@mosaix/image-processing`) ; `SharpAdapter`/`ImageProcessingService` y sont assignables sans conversion. Tranche : pas de dépendance package `@mosaix/image-processing` — le service ne lie ni `sharp` ni les exports `src` de ce package à son build. **Aucun transform dupliqué** : seules des options techniques par défaut (valeurs alignées sur `DEFAULT_*_OPTIONS` publiques) sont déclarées ici et passées au port.
- Seules dépendances déclarées : `@mosaix/contracts` (`ActorReference`, ADR-0046) + `node:crypto`/`Buffer` natifs. `now` et `idGenerator` injectables (défauts `Date`/`randomUUID` natifs).
- `visibility` absente à l'upload vaut `private` (défaut sûr).

## Frontieres

- Aucune connaissance métier : ni vendables (Portfolio), ni posts/pièces jointes (Solara), ni URLs métier — seules des URLs de variantes (`<urlBase>/<tenant>/<namespace>/<type>/<owner>/<asset>/<rôle>.<format>`) produites par le service.
- Aucune autorisation devinée : sujet `space` couvert uniquement par preuve d'appartenance explicite du contexte acteur (`spaceMembership`, rôle `member|admin|owner`, sujet du space) que le composition root ne remplit qu'après vérification serveur ; le service ne résout jamais l'appartenance lui-même.
- Aucun serving HTTP, aucune route, aucune file : le traitement est synchrone dans ce lot.

## Non-responsabilites

- Pas de file asynchrone : le port `MediaJobQueue` est un point d'extension **différé** (ADR-0055 §5), introduit seulement sur preuve mesurée (volume/latence) — ni défini ni stubé ici.
- Ne persiste pas durablement par lui-même : les adapters fournis sont mémoire opt-in ; un store persistant implémentera les mêmes ports `MediaMetadataStore`/`MediaBlobStore` (via `StoragePort` pour les blobs). Le contrôle de quota check-then-put n'est pas atomique cross-adapters : un adapter persistant multi-processus devra l'y renforcer.
- Ne réécrit aucune référence consommateur après suppression (URLs pendantes assumées, ADR-0055 §3).

## Criteres de sante

- [ ] `src/media-types.ts`, `src/media-ports.ts`, `src/media-store.ts`, `src/media-service.ts` stables et documentés.
- [ ] `src/index.ts` réexporte l'API publique.
- [ ] Tests verts (`vitest run`) : upload complet + variantes via faux port enregistrant les appels, refus sans politique, quotas count/bytes, custom non borné, delete tombstone + blobs absents, `resolveUrl` public/privé (mauvais tenant refusé), owner mismatch sur delete/resolve, échec transform sans asset visible et blobs nettoyés.
- [ ] Aucune dépendance interdite par la gouvernance ESLint (`@mosaix/contracts` seul ; classification `capability` dans `tools/eslint/architecture-data.mjs`).
- [ ] `rootDir: "./src"` dans `tsconfig.json` (build isolé, `tsc --build`).
- [ ] Exports déclaratifs dans `package.json` (`.` + `./media`).
