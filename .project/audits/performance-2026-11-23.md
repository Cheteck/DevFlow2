# Audit de performance — MosaiX / IJIDeals

- **Date** : 2026-11-23
- **Périmètre** : runtime HTTP/SSR (`src/`), couche thème, Portfolio, base PostgreSQL
- **Environnement mesuré** : serveur réel PID 5400 (`tsx src/start.ts`, port 3000), PostgreSQL 16 (`mosaix-db-1`, base `mosaix_dev`), Redis 7, Node v26.12.1, `MOSAIX_ENV=development`
- **Statut** : audit lecture seule — aucun fichier de code modifié
- **Nature des preuves** : code lu (`fichier:ligne`), mesures HTTP réelles, `EXPLAIN`/`pg_stat_*`, micro-benchmarks `tsx` sur les modules réels

> Les chiffres proviennent du runtime de **développement** (`tsx`). Un build de production (bundle) doit être re-mesuré : les ordres de grandeur et les défauts de code restent identiques.

---

## 1. Résumé exécutif

Le chemin de requête est correct sur le plan fonctionnel nominal, mais **il exécute deux fois le pipeline** : le `return` des handlers API et des pages d'authentification ne sort que de la callback `runWithThemeContext`, pas de `handleRequest`. Cette double exécution explique **78,6 % des lignes de log** (`ERR_HTTP_HEADERS_SENT`) et **~4 ms de CPU par requête API/login**.

| Indicateur | Mesure réelle |
|---|---|
| `/login` | 10,7 ms CPU/req · 86 934 o · sans compression |
| `/commerce` | 10,6 ms CPU/req · 88 481 o · sans compression |
| `/api/theme` (JSON trivial) | 5,5 ms CPU/req (asset statique = 1,4 ms) |
| `/favicon.svg` (statique) | 1,4 ms CPU/req · 647 o · sans `ETag`/`Cache-Control` |
| Logs serveur | **3 395 `ERR_HTTP_HEADERS_SENT` / 4 321 lignes (78,6 %)** |
| `PortfolioService.search()` | 196 vendables → **1 961 requêtes SQL**, 857–906 ms |
| `renderThemeStyleTag()` | **552,4 µs/appel**, 13 856 o, recompilé à chaque requête |
| Fuite mémoire | **aucune fuite active** sur 5 000 requêtes (RSS 149 → 229 → 217 → 159 Mo) |

**Conclusion** : pas de fuite mémoire active. Trois défauts P0/P1 à fort rendement (double pipeline, thème non caché, absence de compression/cache HTTP) et un N+1 massif sur Portfolio. Le reste relève de la robustesse (pool PG, logs synchrones, rétention).

---

## 2. Chemin critique d'une requête

```
http.createServer                    ← 1 process, 1 thread (src/start.ts:1175)
 └─ rate-limit /api/*                ← borné, sweep OK
 └─ assets statiques                 ← existsSync + statSync synchrones, sans cache
 └─ buildSsrAuthContext()            ← 1–2 requêtes SQL si session
 └─ getActiveSpaceProfile()          ← cache 60 s
 └─ resolveTheme()                   ← catalogue en cache + watcher dev
 └─ await runWithThemeContext(async () => {
        applyThemeMode()             ← compile du thème (fallback non caché)
        getSharedStyles()            ← ~12 Ko reconstruits par requête
        maintenance gate
        dispatchApiRequest()         → res.end() + return (DE LA CALLBACK)
        pages /login /register       → res.end() + return (DE LA CALLBACK)
    })
 └─ ⚠️ LE PIPELINE CONTINUE ICI (start.ts:898-1152)
        routage BAC / BAC par défaut / rendu home
        → res.writeHead() → ERR_HTTP_HEADERS_SENT
```

---

## 3. Problèmes majeurs

### P0-1 — Double exécution du pipeline après `runWithThemeContext`

- **Fichiers** : `src/start.ts:809-896` (closure), `:898-1152` (suite inconditionnelle), `:1153-1172` (catch).
- **Cause** : les `return` internes (`:843`, `:861`, `:870`, `:877`, `:894`) sortent de la callback. `await runWithThemeContext(...)` résout, puis l'exécution reprend au routage BAC.
- **Preuve** : 3 395 erreurs `Cannot write headers after they are sent` dans `.mosaix/logs/server.log` ; delta CPU **+4 ms/req** sur `/api/theme` vs asset statique.
- **Impact** :
  - chaque requête API, `/login` et `/register` déclenche **en plus** `platformSettingsService.getSettings()`, `bacOrchestrator.resolveDefaultBac()` et un rendu/redirect du BAC par défaut dont la réponse est jetée ;
  - une erreur loguée par requête → 2 `JSON.stringify` + 1 `appendFileSync` bloquant ;
  - sous charge, le second rendu retient une connexion du pool et gonfle la p95.
- **Solution** : faire retourner un booléen « handled » par la closure et court-circuiter le parent.

  ```ts
  const handled = await runWithThemeContext(async (): Promise<boolean> => { … return true/false; });
  if (handled) return;
  ```

  Variante plus propre (hors périmètre immédiat) : déplacer tout le rendu (routage BAC + fallback) **à l'intérieur** du contexte ALS, sinon `getState()` est `null` au second passage.
- **Complexité** : faible (~2 h).
- **Validation** : 0 `ERR_HTTP_HEADERS_SENT` sur 500 requêtes mixtes + `grep -c` du log.

---

### P0-2 — Thème recompilé à chaque requête, `theme_assignments` jamais chargé

- **Fichiers** : `src/shell/theme/theme-bridge.ts:264-422` (`renderThemeStyleTag`), `:147-195` (`applyThemeMode`), `packages/theme/src/postgres-theme-assignments-store.ts:55-63` (`init()`), `packages/theme/src/theme-runtime.ts:161-187` (cache `apply`).
- **Faits mesurés** :
  - `renderThemeStyleTag()` = **552,4 µs**, sortie **13 856 o**, **ignore `_mode`** (compile toujours light **et** dark) ;
  - `getResolvedTheme()` (compile) = **103–146 µs** ; `generateUnifiedThemeCssVariables()` = **65,7 µs** ; `getTailwindThemeColors()` = 29 µs ;
  - `PostgresThemeAssignmentsStore.init()` **n'est jamais appelé** dans le shell (`theme-bridge.ts:90-102`) → `store.get()` renvoie toujours `undefined` → `runtime.apply()` sort tôt → le fallback `compile()` **sans cache** est toujours pris.
- **Impact** : ~0,8 ms CPU/requête pour le thème ; cache `theme-runtime.ts:168` inutilisé ; **les assignations de thème persistées en base sont ignorées** (bug fonctionnel silencieux).
- **Solution** :
  1. `store.init()` au boot (ou écouteur d'assignations) ;
  2. cache `Map<"themeId:mode", css>` du CSS compilé, invalidé par `clearThemeCatalogueCache()` ;
  3. `renderThemeStyleTag(mode)` n'émet que le bloc du mode demandé (+ `prefers-color-scheme`).
- **Complexité** : moyenne (~1 j).
- **Validation** : < 10 µs/appel après warm-up ; test d'assignation DB visible au rendu.

---

### P0-3 — `getSharedStyles()` reconstruit ~12 Ko par requête

- **Fichiers** : `src/start.ts:363-690` (bloc de 11 939 caractères) + `src/shell/theme/theme-bridge.ts:229-237`.
- **Cause** : template littéral interpolé avec `generateUnifiedThemeCssVariables(getResolvedTheme(mode))` à chaque requête.
- **Impact** : ~12 Ko alloués + 65,7 µs ; **duplication** des variables de thème avec `<style id="mosaix-compiled-theme">`.
- **Solution** : mémoïser par `(themeId, mode)`, invalidation via la version du catalogue.
- **Complexité** : faible.

---

### P1-4 — N+1 massif sur Portfolio

- **Fichiers** : `apps/portfolio/src/infrastructure/postgres-vendable-repository.ts:241-246` (`findAll` = `SELECT id`), `:686-698` (`loadMany` **séquentiel**), `:700-751` (`assemble` = **9 requêtes**/vendable) ; `apps/portfolio/src/domain/portfolio-service.ts:410-478` (`search` charge tout, filtre, calcule la complétude de tous avant `slice`).
- **Mesures** : 196 vendables → **1 961 requêtes**, **857–906 ms** (SQL cumulé 3,8–4,0 s), 10 requêtes/vendable. `findById` = 4 ms / 10 requêtes.
- **Impact** : la vitrine demande `limit: 48` mais paie le chargement complet + qualité de tous les items ; sous concurrence, sature le pool (max 10).
- **Solution** :
  - requêtes batch `WHERE "vendableId" = ANY($1)` (9 requêtes au total) ;
  - pagination **SQL** (`LIMIT/OFFSET`) + `COUNT(*)` séparé ;
  - `calculateCompleteness` uniquement sur la page retournée ;
  - index `vendables(status)`, `vendables(type)` (les index `vendable_features` et `translations` sont bons).
- **Complexité** : moyenne (~1–2 j).
- **Validation** : `EXPLAIN (ANALYZE, BUFFERS)` + objectif < 100 ms et < 20 requêtes sur 196 items.

---

### P1-5 — Aucune compression, aucun cache HTTP

- **Fichiers** : `src/start.ts:752-759` (statique), `:892`, `:1024`, `:1151` (HTML).
- **Mesures** : `/login` **86 934 o**, `/commerce` **88 481 o**, **aucun `Content-Encoding` même avec `Accept-Encoding: br`**, **aucun `Cache-Control` ni `ETag`**, y compris pour `/favicon.svg`.
- **Détail `/login`** : 3 blocs `<style>` = 28,7 Ko, 6 blocs `<script>` = 40,7 Ko (dont 25,2 Ko de runtime client inline).
- **Impact** : ~6× la bande passante nécessaire ; assets re-téléchargés ; FCP/LCP dégradés sur mobile.
- **Solution** : gzip/brotli sur `text/html` et assets ; réutiliser `packages/http/src/static-file-handler.ts` (gère déjà `ETag`/`max-age`/`immutable`) ; extraire le JS client en fichier hashé caché.
- **Complexité** : faible.
- **Validation** : `curl -H "Accept-Encoding: br"` → `content-encoding: br`, taille < 20 Ko.

---

### P1-6 — Pool PostgreSQL non configuré + timeout orphelin

- **Fichiers** : `packages/adapters/database-postgres/src/index.ts:319-340` (`new Pool({connectionString})`), `:87-124` (retries), `src/start.ts:1182-1193` (`Promise.race`).
- **Faits** : `max` = 10 par défaut, `connectionTimeoutMillis` = 0 (infini), `statement_timeout` = **0** (vérifié en base), pas d'`application_name`. Les retries rejouent l'opération **même pour des `INSERT`** (non idempotents). `Promise.race` laisse la promesse orpheline courir après 30 s en retenant sa connexion.
- **Solution** : `Pool({ max: N, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000, statement_timeout: 15000, application_name: "mosaix-shell" })` ; retry uniquement avant exécution ; annulation réelle au timeout.
- **Complexité** : faible-moyenne.

---

### P2-7 — Logging synchrone doublé

- **Fichiers** : `src/start.ts:107-140` (chaque log part vers `ConsoleLogger` **et** `FileLogger`), `packages/core/src/file-logger.ts:105-112` (`fs.appendFileSync` par ligne).
- **Impact** : 3 395 écritures bloquantes dans le log actuel ; chaque log sérialise l'event loop.
- **Solution** : `fs.createWriteStream` + buffer, niveau `warn` en prod, et surtout supprimer la source (P0-1).

---

### P2-8 — Config Tailwind régénérée par requête

- **Fichier** : `src/shell/theme/tailwind-config.ts:76-97` — objet de 34 clés + `JSON.stringify` à chaque appel.
- **Mesure** : **36,9 µs/appel**, 4 069 o. **Solution** : constante module (contenu 100 % statique).
- **Note** : `getShellClientScripts()` = 25,2 Ko mais **0,20 µs** (template sans interpolation, constant-folded) — aucun coût CPU, seulement du poids réseau.

---

### P2-9 — Caches non bornés / rétentions manquantes (latents)

| Élément | Fichier | État |
|---|---|---|
| `MemoryCacheAdapter` | `packages/adapters/cache-memory/src/index.ts:8-27` | `Map` sans limite, expiration à la lecture seule. Aucun consommateur dans `src/` → latent. |
| `EventStore` | `packages/events/src/event-bus.ts:92-134` | Journal append-only **sans purge** + `find` linéaire O(n). Aucun publisher sur le chemin requête → latent ; s'active avec P0-2. |
| Table `sessions` | `packages/adapters/session-store-postgres/src/index.ts:52-70` | 120 lignes, seule PK, aucun index `expires_at`, aucun job de purge → croissance DB illimitée. |
| `favicon.ico` | `public/` | Absent → les navigateurs le demandent et tombent dans le SSR complet (double pipeline + rendu BAC + erreur). |
| `fs.watch` `themes/` | `src/themes/theme-catalogue-cache.ts:66-85` | Démarre en dev ; tout fichier temporaire invalide les caches → recompilations. |

---

## 4. Fuites mémoire — ce qui fuit et ce qui ne fuit pas

**Mesuré** (5 000 requêtes `/commerce`, 8 sockets) : RSS 149 → 229 → 217 → **158,9 Mo**. La croissance initiale est du heap V8 transitoire ; la RSS redescend → **pas de fuite active**.

**Vérifié sain** :
- `FragmentCache` (`src/shell/ssr-cache.ts`) : borné (500 entrées, TTL, LRU correcte) ;
- `DistributedEventBackplane` : `subscribe` renvoie un unsubscribe, `registerSseClient` supprimé au `req.close` ;
- `RateLimiter` : sweep par `setInterval` ;
- catalogue de thèmes : immutable après boot ;
- pool PG : handle unique partagé (pas de connexion par requête).

**Latent (à traiter avant activation)** : `EventStore` append-only, `MemoryCacheAdapter`, table `sessions` sans rétention, `stateSessions` OAuth.

---

## 5. CPU / GC

- Coût CPU par requête (200 req, 8 sockets) : statique **1,41 ms**, `/api/theme` **5,47 ms**, `/login` **10,7 ms**, `/commerce` **10,6 ms**.
- Débit mono-process : **~117 req/s** (`/login`), **~83 req/s** (`/commerce`) sur un seul cœur.
- **Un seul thread** (`src/start.ts:1175`) : tout travail synchrone (compilation thème, `JSON.stringify` de logs, `appendFileSync`, `statSync`) bloque toutes les connexions.
- **Non mesuré** : distribution des pauses GC et volume d'allocations/requête → nécessite `--trace-gc`/`--cpu-prof` (§8). Hypothèse à valider : allocation de 86 Ko HTML + 28 Ko CSS + 40 Ko JS par page → pression young-gen.

---

## 6. Front-end / réseau

- **Tailwind CDN JIT** (`src/shell/ssr-engine.ts:112`) sur chaque page : compilation CSS dans le navigateur → FCP/LCP/CLS dégradés.
- **2 feuilles Google Fonts + Material Symbols** bloquantes.
- **25,2 Ko de runtime client inline** sur toutes les pages, non caché, non minifié.
- **29 `onclick=` inline** sur `/commerce` → incompatible avec une CSP stricte sans nonce.
- `sharedStyles` + `themeStyleTag` **dupliquent** les variables de thème.
- Assets statiques **sans `ETag`/`Cache-Control`** alors que `@mosaix/http` fournit l'implémentation.

---

## 7. Dépendances

- Surface externe saine : 1 dépendance runtime hors workspace (`zod`), plus `pg` porté par l'adaptateur. Aucune bibliothèque lourde à remplacer.
- **Aucune recommandation de substitution** : le problème est le code de rendu et le pipeline.
- Hygiène : adaptateurs nommés `SQLite*` utilisés sur PostgreSQL (`src/start.ts:233-236`) — dette de nommage, pas de perf.

---

## 8. Plan de tests & profiling

```bash
# CPU + heap profile (redémarrage requis)
node --cpu-prof --cpu-prof-dir=.mosaix/prof --heap-prof --trace-gc --import tsx src/start.ts
npx clinic flame -- node --import tsx src/start.ts

# Charge
npx autocannon -c 50 -d 20 http://127.0.0.1:3000/login
npx autocannon -c 50 -d 20 http://127.0.0.1:3000/commerce

# Mémoire
node --inspect --import tsx src/start.ts   # heap snapshots avant/après 10k req
```

```sql
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;   -- absent actuellement
EXPLAIN (ANALYZE, BUFFERS) SELECT id FROM portfolio.vendables;
SELECT calls, mean_exec_time, rows, query
FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 20;
```

**Critères de succès après correctifs**

| Métrique | Actuel | Cible |
|---|---|---|
| `ERR_HTTP_HEADERS_SENT` / 500 req | ~500 | **0** |
| CPU `/api/theme` | 5,47 ms | **< 1,5 ms** |
| CPU `/login` | 10,7 ms | **< 4 ms** |
| `renderThemeStyleTag()` | 552,4 µs | **< 10 µs** (cache) |
| HTML `/login` transféré | 86,9 Ko | **< 20 Ko** (brotli) |
| Portfolio 196 items | 857–906 ms / 1 961 req | **< 100 ms / < 20 req** |
| Assets statiques | sans cache | **`ETag` + `Cache-Control`** |

---

## 9. Priorisation

| # | Action | Gain attendu | Effort | Risque |
|---|---|---|---|---|
| 1 | **P0-1** corriger le double pipeline | −4 ms CPU/req, −78 % logs, supprime les erreurs | 2 h | faible |
| 2 | **P0-2** cache thème + `store.init()` | −0,8 ms/req, répare les assignations DB | 1 j | moyen |
| 3 | **P1-5** brotli + cache statique | −80 % octets, FCP/LCP | 0,5 j | faible |
| 4 | **P1-4** requêtes batch Portfolio | 900 ms → < 100 ms | 1–2 j | moyen |
| 5 | **P1-6** config pool + `statement_timeout` | robustesse sous charge | 0,5 j | faible |
| 6 | **P0-3** cache `getSharedStyles` | −66 µs, −12 Ko | 0,5 j | faible |
| 7 | **P2-7/8/9** logger async, Tailwind constant, `favicon.ico`, purge sessions | hygiène + robustesse | 1 j | faible |
| 8 | **P3** multi-process / workers | scalabilité multi-cœur | 2–3 j | moyen |

---

## 10. Hypothèses à profiler (non affirmées)

1. Pauses GC et allocations/requête (`--trace-gc`/`--cpu-prof`).
2. Comportement du pool au-delà de 8 connexions concurrentes (10 max).
3. Chiffres en **build de production** (bundle) vs `tsx`.
4. Coût réel du second pipeline sur les routes BAC authentifiées (non mesurées faute de session).
5. Croissance de l'`EventStore` une fois les assignations de thème réparées.

---

## 11. Annexe — mesures brutes

### Micro-benchmarks des modules réels (`tsx`, Node v26.12.1, warm)

| Appel | Temps | Taille produite |
|---|---|---|
| `renderThemeStyleTag("dark")` | **552,4 µs** | 13 856 o |
| `getResolvedTheme(mode)` (compile) | 103,1–146,2 µs | — |
| `generateUnifiedThemeCssVariables(compiled)` | 65,7 µs | 3 078 o |
| `buildTailwindConfigScript()` | 36,9 µs | 4 069 o |
| `getTailwindThemeColors("dark")` | 29,0 µs | — |
| `getShellClientScripts()` | 0,20 µs | 25 203 o |

### CPU et débit serveur (200 requêtes, 8 sockets, keep-alive)

| Route | CPU total | CPU/req | Mur |
|---|---|---|---|
| `/favicon.svg` | 0,281 s | 1,41 ms | 145 ms |
| `/api/theme` | 1,094 s | 5,47 ms | 891 ms |
| `/login` | 2,140 s | 10,70 ms | 1 699 ms |
| `/commerce` | 2,125 s | 10,62 ms | 2 421 ms |

### Réponses HTTP (aucune compression, aucun cache)

| Route | Statut | Octets | `Content-Encoding` | `Cache-Control` | `ETag` |
|---|---|---|---|---|---|
| `/login` | 200 | 86 934 | — | — | — |
| `/commerce` | 200 | 88 481 | — | — | — |
| `/favicon.svg` | 200 | 647 | — | — | — |

Même avec `Accept-Encoding: gzip, br`, la réponse reste non compressée.

### Décomposition de `/login` (86 934 o)

- 3 blocs `<style>` : 28 745 o
- 6 blocs `<script>` : 40 659 o (dont 25 203 o de runtime client inline)
- 4 ressources externes bloquantes (2 Google Fonts, Material Symbols, CDN Tailwind)

### Portfolio (`mosaix_dev`, 196 vendables)

| Mesure | Valeur |
|---|---|
| `PostgresVendableRepository.findAll()` | 1 961 requêtes SQL, 857–906 ms |
| Requêtes par vendable | 10 (1 head + 9 `assemble`) |
| SQL cumulé | 3,8–4,0 s (parallélisme par document) |
| `findById` | 10 requêtes, ~4 ms |
| `vendables` seq_scan (cumul) | 46 256 |
| `features` seq_scan (cumul) | 82 653 |

### Mémoire (5 000 requêtes `/commerce`)

| Étape | RSS |
|---|---|
| démarrage | 149,0 Mo |
| après 500 req | 229,1 Mo |
| après 2 000 req | 217,4 Mo |
| après 5 000 req | 158,9 Mo |

→ croissance transitoire puis retour sous le pic : **pas de fuite active**.

### Logs et base

- `.mosaix/logs/server.log` : 4 321 lignes, dont **3 395 `ERR_HTTP_HEADERS_SENT`** (78,6 %), 0 timeout.
- `pg_stat_activity` : 1 connexion active au repos ; `statement_timeout = 0` ; `idle_in_transaction_session_timeout = 0`.
- `sessions` : 120 lignes, index `sessions_pkey` uniquement.
- `theme_assignments` et `platform_settings` : vides.
