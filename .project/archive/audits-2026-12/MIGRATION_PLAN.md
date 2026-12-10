# Plan de Migration — Architecture Cible MosaiX

> **Objectif** : Éliminer `src/server/`, `bootstrap/`, `src/start.ts`, `src/shell/boot.ts` et transférer toutes les responsabilités serveur vers `@mosaix/server`, `@mosaix/api-runtime`, `@mosaix/bac-runtime` avec conventions de découverte BAC.

---

## Phase 0 — Préparation & Validation (CURRENT)

- [x] Inventaire complet de l'existant
- [x] Analyse SOLID et architecture cible
- [x] Proposition architecture validée par l'utilisateur
- [ ] Création de ce plan en markdown
- [ ] Validation finale du plan avant exécution

---

## Phase 1 — Enrichir les packages framework existants

### 1.1 `@mosaix/contracts` — Nouveaux contrats transversaux

| Fichier | Contenu |
|---|---|
| `packages/contracts/src/bac/bac-contract.ts` | `BacManifest`, `BacDescriptor`, `BacIntegrationPoint`, `BacInitContext` |
| `packages/contracts/src/bac/route-contract.ts` | `RouteRegistration`, `HttpMethod` |
| `packages/contracts/src/bac/middleware-contract.ts` | `MiddlewarePhase`, `MiddlewareRegistration` |
| `packages/contracts/src/bac/index.ts` | Barrel exports |

**Critères** : `pnpm exec tsc -b packages/contracts` → exit 0, ESLint clean.

---

### 1.2 `@mosaix/bac-runtime` — Cycle de vie BAC complet

| Fichier | Modifications |
|---|---|
| `packages/bac-runtime/src/bac-runtime.ts` | Ajouter `BacManifest`, `BacDescriptor`, `getLoadOrder()`, `loadAll()`, `validateConfig()` |
| `packages/bac-runtime/src/loader.ts` (nouveau) | `createBacLoader(id: string)` → import dynamique `bacs/<id>/loader.ts` |
| `packages/bac-runtime/src/index.ts` | Exports nouveaux types et fonctions |

**Critères** : Build OK, tests unitaires `getLoadOrder` (tri topologique), `loadAll` (mock loader).

---

### 1.3 `@mosaix/api-runtime` — Pipeline middlewares & helpers enregistrement

| Fichier | Contenu |
|---|---|
| `packages/api-runtime/src/middleware-pipeline.ts` | `MiddlewarePipeline` : `use(handler, phase)`, `execute(context, next)`, phases `request` / `response` |
| `packages/api-runtime/src/route-registration.ts` | `registerRoutes(registry, routes[])`, `registerMiddlewares(pipeline, middlewares[])` |
| `packages/api-runtime/src/api-context.ts` | Alléger `ApiDispatcherContext` → champs minimaux seulement |
| `packages/api-runtime/src/index.ts` | Exports nouveaux modules |

**Critères** : Build OK, `dispatchApiRequest` utilise `MiddlewarePipeline`.

---

### 1.4 `@mosaix/server` — Point d'entrée unique `startMosaix()`

| Fichier | Contenu |
|---|---|
| `packages/server/src/start-mosaix.ts` (nouveau) | `startMosaix(options)` : charge config, init kernel, api-runtime, découvre/active BACs, init shell, branche pipeline, start kernel |
| `packages/server/src/config-loader.ts` (nouveau) | Charge `app.config.ts`, `shell.config.json`, `bacs.json` |
| `packages/server/src/bac-discovery.ts` (nouveau) | `discoverAndLoadBacs()`, `activateBacs()` |
| `packages/server/src/shell-loader.ts` (nouveau) | `loadShellModule()` : import dynamique `src/shell/shell.ts` |
| `packages/server/src/create-server.ts` | Adapter pour utiliser `ApiRuntime` au lieu de `dispatchApiRequest` direct |
| `packages/server/src/index.ts` | Exporter `startMosaix`, `createServer`, types |

**Critères** : Build OK, `startMosaix()` démarre un serveur fonctionnel sur port test.

---

## Phase 2 — Créer structure BACs & migrer un par un

### 2.1 Structure de base `bacs/`

```
bacs/
├── commerce/
│   ├── bac.manifest.json
│   ├── loader.ts
│   ├── routes/
│   │   ├── catalog.get.ts
│   │   └── orders.post.ts
│   └── middlewares/
│       └── auth.required.ts
├── spaces/
├── portfolio/
├── ...
```

### 2.2 Ordre de migration suggéré (dépendances)

1. **`maintenance`** — routes système, pas de déps (déjà dans api-runtime)
2. **`theme`** — theme-routes, theme-palette, platform-theme, space-theme
3. **`profile`** — profile-routes, user-routes
4. **`composition`** — composition-routes
5. **`feature-flags`** — feature-flag-routes
6. **`feed`** — feed-routes
6. **`auth`** — auth-routes (dépend auth-composition)
7. **`spaces`** — spaces-routes, proposal-services
8. **`compliance`** — compliance-routes
9. **`metrics`** — metrics-route
10. **`mobile`** — mobile-routes
11. **`intelligence`** — intelligence-routes
12. **`mcp`** — mcp-routes

**Pour chaque BAC** :
- [ ] Créer `bacs/<id>/bac.manifest.json` avec routes, middlewares, deps, integrationPoints
- [ ] Créer `bacs/<id>/loader.ts` exportant `BacDescriptor`
- [ ] Déplacer handlers depuis `src/server/routes/` vers `bacs/<id>/routes/`
- [ ] Déplacer middlewares métier vers `bacs/<id>/middlewares/`
- [ ] Adapter imports : `../../shell/*` → `@mosaix/contracts` + `@mosaix/shell-renderer` + `@mosaix/navigation` + `@mosaix/ports-*`
- [ ] Supprimer de `src/server/routes/`
- [ ] Tests : `pnpm test` passe

---

### 2.3 Middlewares techniques → `@mosaix/http`

| Actuel | Destination |
|---|---|
| `src/server/middleware/health-check.middleware.ts` | `@mosaix/http` (route système `/healthz` déjà gérée) |
| `src/server/middleware/maintenance-gate.ts` | `@mosaix/server` (route système `/maintenance` + `@mosaix/core`) |
| `src/server/middleware/auth-guard.ts` | `@mosaix/auth` → `createAuthMiddleware()` |
| `src/server/middleware/space-resolution.ts` | `@mosaix/navigation` ou BAC `spaces` |
| `src/server/utils/safe-body-parser.ts` | `@mosaix/http` body parser config |
| `src/server/context/render-context.ts` | `src/shell/` (responsabilité Shell) |
| `src/server/services/theme-resolution.service.ts` | `@mosaix/theme` |

---

## Phase 3 — Nettoyage projet

### 3.1 Supprimer code obsolète

- [ ] `src/server/` (entier)
- [ ] `bootstrap/` (entier)
- [ ] `src/start.ts` → remplacer par 5 lignes
- [ ] `src/shell/boot.ts` → fusionner dans `src/shell/shell.ts` (`ShellModule.initialize`)
- [ ] `src/shell/profiles.ts` — garder seulement types/ViewModels purs (pas `USER_PROFILES`)

### 3.2 Nouveau `src/start.ts`

```ts
import { startMosaix } from "@mosaix/server";

await startMosaix();
```

### 3.3 Config déclarative

- [ ] `config/app.config.ts` — ports, timeouts, features
- [ ] `config/shell.config.json` — branding, nav, layouts, workspaces (existant)
- [ ] `config/bacs.json` — BACs activés + config projet

---

## Phase 4 — Validation & Tests

### 4.1 Build complet

```bash
pnpm exec tsc -b  # tous packages
pnpm run build    # build projet
```

### 4.2 Tests

```bash
pnpm test                    # unit + integration
pnpm test:e2e               # démarrage serveur + requêtes
```

### 4.3 Vérifications manuelles

- [ ] `GET /healthz` → 200 `{status:"ok"}`
- [ ] `GET /` → HTML Shell (branding, sidebar, auth buttons)
- [ ] `GET /api/catalog` → JSON (BAC commerce)
- [ ] `POST /api/orders` → 201 (auth required)
- [ ] `GET /maintenance` → page maintenance (si activée)
- [ ] Arrêt propre `SIGINT` → `shell.shutdown()` + `bac.shutdown()` + `kernel.stop()`

---

## Phase 5 — Git & Submodules

- [ ] Commit atomique par package modifié (`packages/contracts`, `packages/bac-runtime`, `packages/api-runtime`, `packages/server`)
- [ ] Commit atomique projet parent (suppression `src/server`, `bootstrap`, nouveau `start.ts`, configs)
- [ ] Enregistrer `packages/server` comme submodule dans `.gitmodules`
- [ ] Push avec tags de version

---

## Règles d'exécution

1. **Une phase à la fois** — validation complète avant suivant
2. **Tests passent** à chaque étape
3. **Build TypeScript** (`tsc -b`) exit 0 avant commit
4. **ESLint clean** sur fichiers modifiés
5. **Pas de nouveaux packages** — réutiliser existants uniquement
6. **Documentation** : mettre à jour `responsibilities.md` de chaque package touché

---

## Estimation effort

| Phase | Fichiers modifiés | Jours estimés |
|---|---|---|
| 1. Framework packages | ~15 | 2-3 |
| 2. Migration BACs (12) | ~50 | 5-7 |
| 3. Nettoyage projet | ~10 | 1 |
| 4. Validation | — | 1 |
| 5. Git | — | 0.5 |
| **Total** | **~75** | **10-12** |

---

## Points de décision restants

1. **Format manifest** : JSON (proposé) vs TypeScript (type-safe) ?
2. **Loader BAC** : `export default` vs named export `createBacDescriptor` ?
3. **Config BAC** : fusion `bacs.json` + `bac.manifest.json` vs séparation stricte ?
4. **Hot-reload dev** : file watcher sur `bacs/*/` + `src/shell/` dans `startMosaix` option `watch: true` ?

---

*Plan créé le 2026-11-26. Exécution séquentielle à partir de Phase 1.*