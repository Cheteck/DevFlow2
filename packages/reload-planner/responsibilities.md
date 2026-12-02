# Responsabilites — reload-planner

| Champ | Valeur |
|---|---|
| Nom | `@mosaix/reload-planner` |
| Version | `0.1.0` |
| Couche | Outillage DX / HMR |

## Raison d'etre

Analyseur de changements de fichiers et planificateur de rechargements ciblés pour le dev-server HMR. Remplace `tsx --watch` par une logique de rechargement intelligente qui exclut les fichiers non pertinents et coordonne les redémarrages sérialisés.

## Responsabilites

- Analyse des changements de fichiers (fs watcher events)
- Exclusion de `node_modules`, `.git`, `.mosaix`, logs, fichiers temporaires
- Décision de rechargement ciblé : `update` (HMR), `reload` (soft reload), `full-reload` (hard restart)
- Configuration extensible (patterns d'exclusion, actions par extension, fichiers/répertoires critiques)
- Coordination de redémarrage sérialisé (mutex + file d'attente) pour éviter les restarts concurrents
- Tests Vitest couvrants (exclusions, actions, sérialisation)

## Interactions

- Consomme `@mosaix/core` (type `Result`, utilitaires)
- Consommé par `@mosaix/command-center` (remplace `tsx --watch`)
- Consommé par `@mosaix/dev-server` (planification HMR ciblée)
- Intégré dans le script `scripts/dev.ts` comme remplacement de `tsx --watch`

## Frontieres

- Jamais en production.
- Ne contient **aucune** logique de TUI, process management, ou diagnostics (cf. `@mosaix/command-center`).
- Ne gère pas les processus enfants (spawn, restart, env watching) — voit `@mosaix/command-center`.
- Ne rend pas de UI (TUI, dashboard) — voit `@mosaix/command-center`.
- Ne lit pas le contenu des fichiers (secrets restent sur disque).

## Non-responsabilites

- Ne porte aucune logique métier d'application concrète.
- Ne gère pas les processus enfants.
- Ne rend pas de UI.

## Criteres de sante

- [ ] `src/reload-planner.ts` stable et documenté (exporte `ReloadPlanner`, types).
- [ ] `src/index.ts` reexporte l'API publique.
- [ ] Tests verts (`vitest run`) — couverture > 90% branches.
- [ ] Aucune dépendance interdite par `eslint-plugin-boundaries`.
- [ ] `rootDir: "./src"` dans `tsconfig.json` (build isolé).
- [ ] Exports déclaratifs dans `package.json` (`.` + `./reload-planner`).