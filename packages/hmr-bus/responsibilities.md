# Responsabilites — hmr-bus

| Champ | Valeur |
|---|---|
| Nom | `@mosaix/hmr-bus` |
| Version | `0.1.0` |
| Couche | Outillage DX / Infrastructure |

## Raison d'etre

Event bus typé, versionné et borné pour la communication HMR (Hot Module Replacement) entre le dev-server et les clients (éditeurs, navigateurs, CLI).

## Responsabilites

- Publication/souscription d'événements HMR typés (`HmrEvent` v1 depuis `@mosaix/contracts`)
- Historique borné par session (configurable, défaut 100 événements)
- Isolation stricte entre sessions (pas de fuite cross-session)
- Nettoyage automatique des sessions sans listeners ni historique
- API synchrone, sans I/O, testable sans mocks

## Interactions

- Consomme `@mosaix/contracts` (types `HmrEvent`, `createHmrEvent`, `isHmrEvent`)
- Consomme `@mosaix/core` (utilitaires internes)
- Fourni à `@mosaix/dev-server` via injection de dépendance
- Utilisable standalone par tout consommateur HMR (WebSocket server, SSE endpoint, IPC)

## Frontieres

- Jamais en production.
- Pas de logique de filesystem watching, compilation, ou bundling.
- Pas de transport réseau (WebSocket, SSE, HTTP) — implémenté en amont par consommateurs.

## Non-responsabilites

- Ne gère pas le cycle de vie des sessions dev (voir `DevSessionStore`).
- Ne valide pas le contenu des modules invalidés (responsabilité de l'émetteur).
- Ne persiste pas les événements (mémoire vive uniquement).

## Criteres de sante

- [ ] `src/index.ts` stable (réexporte `HmrEventBus`, `defaultHmrBus`, types).
- [ ] Tests verts (`vitest run`) — couverture 100% branches.
- [ ] Aucune dépendance interdite par `eslint-plugin-boundaries`.
- [ ] `rootDir: "."` dans `tsconfig.json`.
- [ ] Zéro dépendance runtime hors `@mosaix/contracts` + `@mosaix/core`.