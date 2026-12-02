# Changelog

Toutes les modifications notables de `@ijideals/ui` sont documentées ici.
Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versionnement [SemVer](https://semver.org/lang/fr/).

## [Non publié]

### Ajout

- Tokens de design complets (`baseTokens`, `flattenTokens`, `tokensToCssVars`) et résolveur de thèmes MosaiX / iJideals avec modes clair, sombre et `system`.
- `ThemeProvider` / `useTheme` / `useFocusTrap` : variables CSS injectées, identité visuelle par variant, piège de focus.
- 16 composants fondamentaux typés et accessibles : `Button`, `IconButton`, `Input`, `Textarea`, `Select`, `Checkbox`, `Switch`, `FormField`, `Container`, `Card`, `Modal`, `Alert`, `Spinner`, `Badge`, `Progress`, `Label`.
- Feuilles de styles `forms.css`, `surfaces.css`, `feedback.css` (mode sombre et `prefers-reduced-motion`).
- 75 tests Vitest : comportement/ARIA, contraste WCAG, contrat de styles et 4 snapshots de régression visuelle.

## [0.1.0] — scaffold initial

### Ajout

- Structure du paquet `packages/ui/` (tokens, themes, lib, hooks, components × 9 catégories, styles).
- Configuration TypeScript stricte (`tsconfig.json`) et de build ESM (`tsconfig.build.json`) avec déclarations et source maps.
- `exports` map avec sous-chemins et jokers `./components/*`, `./styles/*`, sans condition `require`.
- Marquage `sideEffects` limité aux feuilles CSS pour le tree-shaking.
- Scripts de build, nettoyage, copie des styles, vérification des exports, versionnement et publication.
- Workflows CI (vérification sur PR) et publication (tag `ui-v*`) dans `.github/workflows/`.

### À venir

- Implémentation des tokens étendus, des thèmes MosaiX / iJideals et des 52 composants spécifiés.
- Tests unitaires, d'accessibilité (axe-core) et visuels.
