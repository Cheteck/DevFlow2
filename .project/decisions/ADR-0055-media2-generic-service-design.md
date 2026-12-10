# ADR-0055 — Media-2 (P2.2) : service média générique `@mosaix/media`

**Statut** : CONCEPTION VALIDÉE — arbitrage ChatGPT le 2026-12-10 (GO design uniquement ;
aucun code dans ce lot). Les lots d'implémentation (package, adaptateur Portfolio,
consommateur Solara) sont des décisions ultérieures séparées.
**Date** : 2026-12-10
**Liée à** : roadmap §P2.2 (lignes 512-522) ; ADR-0054 (Media-1 : chaîne Portfolio
montée en production, service Portfolio-couplé) ; `@mosaix/image-processing` (transforms
purs sur buffers, clos) ; ports `@mosaix/ports-storage`.
**Ne pas confondre** : `@mosaix/media` (ce design) ≠ `@mosaix/image-processing`
(transforms) ≠ `MediaManagementService` Portfolio (consommateur n°1, sémantique galerie).

---

## Contexte

`[VÉRIFIÉ]` Media-1 (ADR-0054) a monté en production la chaîne Portfolio existante,
mais le service reste couplé au domaine Portfolio (repository de vendables, sémantique
de galerie). La roadmap P2.2 exige une capacité transversale (ingestion/validation,
métadonnées+provenance, transformations+variantes, stockage abstrait, accès/quotas/cycle
de vie, async si nécessaire) — et interdit un package neuf si l'existant suffit :
l'extension naturelle est un service applicatif générique **au-dessus** des briques
existantes, pas un nouveau moteur de transforms.

## Décision (conception)

### 1. Formes (futur contrat du package, aucun code dans ce lot)

- `MediaAsset` : `{ id, ownerSubject: ActorReference (ADR-0046, typée), tenantId,
  mime, sizeBytes, variants: MediaVariant[], provenance: { source, uploadedBy, at },
  visibility: "public" | "private", deletedAt? }`.
- `MediaVariant` : `{ role, url, width?, height?, format }` — rôles **fermés** :
  `gallery | avatar | cover` (produits du service) ; un rôle `custom` n'existe que
  s'il est déclaré par la politique du consommateur avec des transformations bornées
  aux opérations du port image-processing (resize/convert/thumbnail) — jamais de
  transformation arbitraire par l'appelant.
- `ownerSubject` + `tenantId` forment l'identité propriétaire complète : toute
  opération (upload, suppression, résolution) est autorisée par **propriétaire ET
  tenant** depuis le contexte serveur, jamais depuis le payload seul.

### 2. Frontières

- `@mosaix/image-processing` reste seul responsable des transforms purs (buffers).
- `@mosaix/media` porte le cycle de vie applicatif et dépend de **deux ports distincts** :
  `MediaMetadataStore` (assets, Métadonnées — persistance des faits) et
  `MediaBlobStore` (octets — stockage des blobs/variantes). Aucune connaissance métier
  (ni vendables, ni posts) dans le service générique.
- Portfolio devient consommateur n°1 via un adaptateur mince
  (`vendableId` + ordre de galerie ↔ `ownerSubject`/ordre d'assets) qui **préserve les
  URLs persistées existantes** (compatibilité ascendante vérifiée en Media-1 :
  relatives `vendables/...`, absolues `/public/portfolio/...`, externes).
- Solara devient consommateur n°2 : pièce jointe du composer = upload réel produisant
  des `mediaUrls` servies, en remplacement des URLs saisies librement.

### 3. Cycle de vie et suppression

- Upload : validation (taille/MIME par politique) → génération synchrone des variantes
  déclarées → persistance métadonnées + blobs (métadonnées écrites en dernier).
- **Suppression** : tombstone métadonnée (`deletedAt`) + suppression des blobs et
  variantes ; les références métier déjà persistées (URLs dans des vendables/posts)
  deviennent **pendantes** (404 au serving) — conséquence documentée, jamais de
  réécriture silencieuse des références ; l'historique de provenance est conservé.

### 4. Quotas et accès

- Politique injectée par l'hôte : `{ maxAssetsPerOwner?, maxBytesPerAsset?,
  maxTotalBytesPerOwner? }` par tenant/propriétaire. **Indisponibilité de la politique
  = refus d'upload** (fail-closed, jamais d'upload illimité implicite).
- Visibilité : `public` servi en lecture seule confinée (patron Media-1) ;
  `private` servi uniquement via résolution autorisée (propriétaire+tenant vérifiés) —
  jamais par URL devinable seule.
- Upload/suppression/résolution privée exigent l'autorisation propriétaire+tenant
  dérivée du contexte serveur (même discipline que les routes Trust/Solara).

### 5. Asynchronisme

Le traitement est **synchrone** dans les lots initiaux (comme le service Portfolio
actuel). Un port `MediaJobQueue` est prévu comme point d'extension différé : il ne sera
introduit que sur preuve (volume/latence mesurés), jamais par anticipation.

### 6. Critère de clôture

P2.2 est clos quand **deux consommateurs réels** (Portfolio en adaptateur + Solara
upload) passent par le même service `@mosaix/media` avec leurs URLs historiques
préservées, quotas appliqués et suppression cohérente — sans que le service générique
connaisse ni les vendables ni les posts.

## Conséquences

- Aucun package, code ou migration dans ce lot (document seul).
- Media-1 reste la chaîne de production jusqu'à la bascule de l'adaptateur Portfolio
  (lot d'implémentation séparé, avec preuve de non-régression des URLs servies).

## Critère de réouverture

L'implémentation du service générique requiert une décision datée distincte (lots :
package+ports → adaptateur Portfolio → consommateur Solara), chacune avec ses preuves ;
la file de traitement asynchrone ne s'ouvre que sur mesures (volumes, temps de
traitement réels au-delà des seuils synchrones acceptables).
