# Règles MosaiX — section 4

> Extrait de `AGENTS.md` (index). Toute modification doit être répercutée dans le changelog de l'index.

## 4. Organisation du code

### Rangement par défaut
- `pages/` — un fichier par écran.
- `components/` — composants utilisés sur plus d'un écran.
- `data/` — accès aux données.
- `lib/` — fonctions pures sans dépendance UI.
- `types/` — types partagés.

### Règles structurelles
- Un fichier = un job.
- **Aucun fichier > 300 lignes et une seule responsabilité par fichier (SRP).**  <!-- ajouté: 2026-11-10 · statut: stable · dernier-signal: 2026-11-21 -->
- Aucune logique métier dans les composants UI.
- Aucun accès direct aux données depuis un écran.
- Réutiliser avant de créer : chercher dans `components/`, `lib/`, `data/` avant toute création.

### Nommage
- Fichiers logique : `kebab-case.ts`. Composants : `PascalCase.tsx`.
- Variables/fonctions : `camelCase` en anglais, sauf termes du glossaire.
- BACs : Tous les BACs utilisent le namespace `@ijideals/*` et vivent dans `apps/<nom>/`. Le namespace `@apps/*` est obsolète. Aucune permission n'inclut le namespace (grammaire 4-parties : `domain:resource:action:scope`).
  <!-- ajouté: 2026-11-20 · statut: stable · dernier-signal: 2026-11-20 -->
