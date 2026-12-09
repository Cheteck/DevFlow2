# Responsabilites - image-processing

| Champ | Valeur |
|---|---|
| Nom | `@mosaix/image-processing` |
| Version | `0.1.0` |
| Couche | Utility (capability transversale de traitement d'image) |

## Raison d'etre

Capacite transversale de traitement d'image pour MosaiX : redimensionnement,
conversion, miniatures, extraction de metadonnees et traitements composes
(galerie, avatar, couverture) via Sharp, derriere un port unique
(`ImageProcessingPort`) consomme par les applications sans connaitre la
bibliotheque d'imagerie.

## Responsabilites

- `ImageProcessingPort` (`src/image-processing.port.ts`) : contrat des sept
  operations (`getMetadata`, `resize`, `convert`, `generateThumbnail`,
  `processForGallery`, `processForAvatar`, `processForCover`) sur des types
  purs en buffers (`ImageInput` = Buffer + mimeType, `ProcessedImage` =
  Buffer + mimeType + dimensions + format) definis dans `src/types.ts`.
- `ImageProcessingService` (`src/image-processing.service.ts`) : orchestre le
  port et expose les options par defaut techniques exportees
  (`DEFAULT_GALLERY_OPTIONS` : vignette 300px, variantes lg 1200 / md 800 /
  sm 400 en webp q80 ; `DEFAULT_AVATAR_OPTIONS` : 200px webp q80 ;
  `DEFAULT_COVER_OPTIONS` : 1200x400 webp q80). Ce sont des valeurs
  techniques de depart exportees, pas des garanties metier : les
  consommateurs passent leurs propres options quand le besoin l'exige.
- `SharpAdapter` (`src/sharp-adapter.ts`) : implementation du port au-dessus
  de Sharp ; seul consommateur de la dependance `sharp` dans le depot
  (inventaire `PROVIDER_LIBS` de `tools/eslint/architecture-data.mjs` :
  proprieta `packages/image-processing/**`). Mapping mime <-> format
  centralise ici.
- Couvre par tests Vitest (`src/sharp-adapter.test.ts`), contre le moteur
  Sharp reel.

## Interactions

Dependances declarees (`package.json`) : `@mosaix/types` et `sharp`.
Consommateur connu au 2026-12-09 : `apps/portfolio`
(`src/application/media-management.service.ts`, branche dans
`src/composition-root.ts`) — traitement des images de vendables ; aucun
autre consommateur trouve par grep dans `apps/`, `packages/` ou `src/`
hors ce package.

## Frontieres

- **Aucune persistance, aucun stockage** : le package retourne des buffers
  (`ProcessedImage`) ; l'upload, la validation metier des fichiers, les
  quotas et le stockage (via `@mosaix/ports-storage` et ses adapters)
  relevent des couches consommatrices, jamais de ce package.
- **Aucune dependance applicative** : pas d'import d'`apps/*`, d'adapters ou
  de ports de persistance ; entree unique `src/index.ts`.
- **Pas d'orchestration HTTP** : aucun serveur, aucune route ; les
  consommateurs appellent le port directement.
