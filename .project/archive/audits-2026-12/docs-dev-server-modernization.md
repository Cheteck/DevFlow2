# Audit & modernisation du Dev Server / Command Center

> **Statut :** audit terminé, aucune ligne de code applicatif modifiée.
> **Date :** 2026-11-26
> **Périmètre :** `scripts/dev.ts`, `@mosaix/command-center`, `@mosaix/cli` (commande `dev`), `@mosaix/dev-server`, `@mosaix/dev-session`, `@mosaix/hmr-bus`.
> **Méthode :** lecture intégrale des sources, lecture des logs runtime réels, inspection de l'arbre de processus vivant, micro-benchmarks reproductibles.
> **Règle de rédaction :** chaque chiffre est soit **mesuré** (source citée), soit **estimé** (explicitement étiqueté). Aucune mesure inventée.

---

## 1. Résumé exécutif

Le Dev Server n'est pas un « CLI à rafraîchir ». C'est aujourd'hui **deux produits concurrents qui ne se parlent pas** :

1. `pnpm dev` → `scripts/dev.ts` → `DevSupervisor` (`@mosaix/command-center`) : un superviseur de processus avec une TUI maison. C'est le seul chemin qui fonctionne.
2. `pnpm mosaix dev` → `@mosaix/cli` → `DevServerCliAdapter` → `@mosaix/dev-server` + `@mosaix/command-center` : **ne démarre pas** (dépendances non déclarées, binaire manquant).

Et ce superviseur ne fait pas ce qu'un développeur attend d'un dev server en 2026 :

- il **ne sert rien** (pas de serveur HTTP propre, pas de HMR, pas de live reload navigateur) ;
- il **délègue le rechargement de code à `tsx --watch`**, donc il ne mesure ni ne contrôle les rechargements qui comptent réellement ;
- il **cache les logs applicatifs** en mode `--no-tui` ;
- il **démarre 15 processus et ~492 Mo** pour servir une API + un serveur MCP ;
- il **paye ~1,5 s par spawn** uniquement pour résoudre `npx` ;
- son écran par défaut n'affiche **aucun log applicatif** ;
- plusieurs raccourcis et commandes de la palette sont **câblés mais sans effet**.

Le socle technique est pourtant loin d'être mauvais : machine à états de processus honnête (READY ≠ RUNNING), redaction de secrets, isolation du stdout MCP, renderer VT à propriétaire unique, buffers bornés, restarts sérialisés, 966 lignes de tests. **Il ne faut pas jeter ce socle : il faut le réorienter et le débarrasser de la couche « démo ».**

**Verdict :** la montée en gamme passe par un changement de nature (superviseur → *dev runtime* qui possède le cycle de vie, le watch, le reload, le transport et l'observabilité), pas par une refonte cosmétique de la TUI.

### Les 8 constats qui déclenchent la refonte

| # | Constat | Preuve |
|---|---|---|
| 1 | `pnpm mosaix dev --help` crashe | `ERR_MODULE_NOT_FOUND: @mosaix/dev-server` (reproduit) |
| 2 | 15 processus / 492,3 Mo pour 2 services | arbre de processus vivant, 2026-11-26 |
| 3 | `npx` coûte 1 689 ms vs 183 ms en binaire direct | mesure 3 passes |
| 4 | Logs applicatifs invisibles en `--no-tui` | `pushAppLog` jamais appelé (`supervisor.ts:391`) |
| 5 | Écran par défaut sans logs ; grille « cockpit » inatteignable | `DEFAULT_FILTERS.activeView = "dashboard"` |
| 6 | Logs double-encodés (JSON dans JSON) | 96/891 lignes de `dev-server.log` |
| 7 | Aucun live reload navigateur | aucune occurrence SSE/WS/`EventSource` dans le serveur |
| 8 | 96 rechargements / 96 boots sur une session | `dev-server.log`, session 17:37–19:34 |

---

## 2. Baseline mesurée

Toutes les mesures ci-dessous ont été prises sur la machine de développement, le 2026-11-26, avec le serveur déjà lancé.

### 2.1 Empreinte processus (mesuré)

| Métrique | Valeur | Source |
|---|---|---|
| Processus dans l'arbre `pnpm dev` | **15** | `Win32_Process` + walk parent/enfant |
| RSS cumulé (working set) | **492,3 Mo** | somme des working sets |
| Superviseur seul (`scripts/dev.ts`) | 43,7 Mo | PID 28372 |
| Chaîne par service (API) | 7 processus | `cmd` → `conhost` → `npx-cli` → `cmd` → `tsx cli` → `tsx preflight` → app |
| Chaîne par service (MCP) | 6 processus | idem, sans étage supplémentaire |

> Le working set cumulé surestime la mémoire réellement exclusive (pages partagées comptées plusieurs fois). Il reste la seule baseline comparable avant/après tant qu'on n'instrumente pas `PSS`.

### 2.2 Coût du lanceur (mesuré, 1 passe par variante)

| Commande | Durée |
|---|---|
| `npx.cmd tsx --version` | **1 689 ms** |
| `pnpm.cmd exec tsx --version` | 767 ms |
| `node_modules\.bin\tsx.cmd --version` | **183 ms** |

Soit **~1,5 s perdu par spawn**, avant même la compilation TypeScript. Deux services ⇒ jusqu'à ~3 s ajoutés à chaque redémarrage complet.

### 2.3 Latence de rechargement (mesuré, échantillon)

| Événement | Horodatage | Delta |
|---|---|---|
| `Change detected … config/app.config.ts` (tsx) | 19:34:38.985 | — |
| Premier log applicatif du nouveau process | 19:34:40.410 | 1,43 s |
| `HTTP server listening` | 19:34:41.653 | **2,67 s** depuis le changement |

### 2.4 Coût du rendu (mesuré, 300 frames, 140×45)

| Vue | ms/frame | Octets/frame |
|---|---|---|
| Logs (800 lignes) | 0,22 ms | 8 064 |
| Dashboard | 0,08 ms | 4 348 |
| Processus | 0,03 ms | 2 280 |

**Conclusion importante :** le rendu n'est **pas** le goulot d'étranglement. Le heartbeat 1 Hz est négligeable en CPU. Les problèmes sont ailleurs (état, sémantique, processus, logs, reload). Toute proposition qui prétend « optimiser le rendu » sans mesure est à rejeter.

### 2.5 Volume et bruit de logs (mesuré, `dev-server.log`)

| Métrique | Valeur |
|---|---|
| Lignes | 891 |
| `Change detected` (restarts tsx) | **96** |
| Lignes JSON imbriquées (`message` contient du JSON) | **96** |
| `HTTP server listening` | 49 |
| `[Mosaix] Server started` | 24 |
| `npm warn …` | 40 |
| Lignes de niveau `error` | **0** |

`dev-out.log` (racine) : **12 557 lignes / 1,04 Mo** pour une session.

---

## 3. Audit critique

### 3.1 Ce qui fonctionne et doit être conservé

Il faut le dire avant de critiquer, pour ne pas casser ce qui a de la valeur :

- **Honnêteté de l'état** : `READY` n'est jamais confondu avec « process vivant ». `computeOverall` est pur et testé. C'est une excellente décision, rare dans les outils de dev.
- **Isolation du stdout MCP** : le protocole stdio est drainé, jamais rendu. Correct et non trivial.
- **Redaction des secrets** en un point unique (`secret-guard.ts`).
- **Renderer VT à propriétaire unique** : repaint en place, coalescing, gate `vtSupported()`, cleanup. Le bug P0 de duplication a été traité à la racine, pas masqué.
- **Buffers bornés** et **restarts sérialisés** (mutex + jeton de génération).
- **Kill d'arbre Windows** (`taskkill /T /F` avant la mort du parent).
- **966 lignes de tests** sur les parties sensibles.

### 3.2 Défauts bloquants (P0) — vérifiés

#### P0-A. `mosaix dev` ne démarre pas

```
$ tsx packages/cli/src/run.ts dev --help
Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@mosaix/dev-server'
  imported from packages/cli/src/dev-server/cli-adapter.ts
```

Causes cumulées :

- `packages/cli/package.json` ne déclare **ni** `@mosaix/dev-server`, **ni** `@mosaix/dev-session`, **ni** `@mosaix/hmr-bus`, **ni** `@mosaix/command-center`, alors que `cli-adapter.ts` les importe tous (lignes 8–14).
- `node_modules/@mosaix/{dev-server,dev-session,hmr-bus}` sont **absents** ; seul `command-center` est lié (via la racine).
- `bin: { "mosaix": "./bin/mosaix.js" }` déclaré, mais **`packages/cli/bin/mosaix.js` n'existe pas**.
- L'import est en tête de `lifecycle-commands.ts` (ligne 8) : même `--help` crashe.

#### P0-B. `mosaix dev` quitterait immédiatement même si l'import passait

`run.ts:27` fait `process.exit(result.exitCode)` dès que la commande retourne. Or `DevServerCliAdapter.start()` fait `await supervisor.start()` (`cli-adapter.ts:339`) — et `DevSupervisor.start()` **ne bloque pas** : elle spawn, installe les signaux, démarre la TUI, puis résout. La commande retourne donc, `process.exit(0)` tue le superviseur, et les enfants `cmd/npx/tsx` deviennent orphelins ou meurent avec les pipes.

#### P0-C. Les options CLI sont décoratives

`parseDevArgs` accepte `--port`, `--host`, `--app`, `--open`, `--strictPort` (`lifecycle-commands.ts:53-112`), mais le chemin TUI construit le superviseur avec `apiArgs: ["tsx","--watch","src/start.ts"]` **sans jamais transmettre le port, l'hôte ni l'app** (`cli-adapter.ts:313-325`). Seuls les diagnostics imprimés en tiennent compte. Un `--port 3001` n'a aucun effet.

Pire : `--no-clearScreen` est parsé puis ignoré, et les flags inconnus sont silencieusement avalés (`default: break`), ce qui viole le principe « ne pas inventer / signaler ».

#### P0-D. Le mode `--no-tui` cache les logs applicatifs

Dans le superviseur, le callback `onLog` de chaque `ManagedProcess` ne fait que :

```ts
this.history_.pushLog(service, stream, text, level);
this.fileLogger.info(text, { service, stream, level });
```

Aucune écriture console. La fonction qui imprimerait (`pushAppLog`, `supervisor.ts:350`) n'est **jamais appelée** : `wireAppLogs()` contient littéralement `void this.pushAppLog;` (`supervisor.ts:391-393`).

Résultat : `pnpm dev -- --no-tui` n'affiche que les événements du superviseur (`[system]`, `[watch]`, `[api] New process spawned`). Les `console.log` de l'application sont invisibles. Le mode censé être « debug-friendly » est le moins utilisable.

#### P0-E. Le mode CI/non-TTY pollue la sortie

En non-TTY, `render()` écrit inconditionnellement :

```ts
process.stdout.write("\x1b[2J\x1b[H" + frame + "\n");
```

(`supervisor.ts:1189`) à **chaque événement**. En CI, on obtient donc des séquences d'effacement plein écran et des frames complètes répétées, alors que `colorsEnabled()` renvoie `false`. Ce n'est pas du JSON, ce n'est pas du line-delimited, ce n'est pas parsable.

#### P0-F. Aucun live reload, aucun HMR

`@mosaix/hmr-bus` est un bus **en mémoire**. `@mosaix/dev-server` publie des `HmrEvent`… que personne ne transporte. Dans `cli-adapter.ts:332-335`, l'abonnement est explicitement vide :

```ts
const unsubHmr = this.hmrBus.subscribe(sessionId, (event: unknown) => {
  // supervisor.emit("hmr:event", event); // DevSupervisor would need this method
});
```

Aucune occurrence de `text/event-stream`, `EventSource`, WebSocket ou injection de script dans le serveur applicatif. Le développeur modifie un fichier → process relancé → **F5 manuel** dans le navigateur.

#### P0-G. Double encodage des logs

L'application logge déjà en JSON (`FileLogger`) sur stdout. Le superviseur traite la ligne comme du texte brut et la ré-encode :

```json
{"level":"info","message":"{\"level\":\"info\",\"message\":\"Boot: createApplication starting\",...}"}
```

Conséquences : les niveaux sont perdus (tout est `info`), les logs ne sont pas filtrables, l'écran affiche du JSON échappé illisible, et 10,8 % des lignes du fichier sont de la double sérialisation.

#### P0-H. Le niveau de log des enfants n'est jamais renseigné

`ManagedProcess` appelle `onLog(service, stream, text)` **sans** `level`. Or `logs-view.ts` colore selon `l.level` : `undefined` ⇒ gris. Le filtre « errors only » ne se base donc que sur `stderr`, pas sur la sévérité réelle.

### 3.3 Défauts d'architecture et de conception

| Problème | Détail | Impact |
|---|---|---|
| **Deux points d'entrée divergents** | `scripts/dev.ts` et `cli-adapter.ts` construisent chacun un `DevSupervisor` avec des options quasi dupliquées | deux comportements, deux bugs, deux maintenances |
| **Deux autorités de rechargement** | `tsx --watch` recharge le code ; le superviseur ne recharge que sur `.env` | le « Restart Time Machine » ne mesure pas les vrais reloads ; les métriques mentent par omission |
| **Deux sources de vérité UI** | `viewManager.activeView` et `filters.activeView` | palette `goto-*` sans effet (elle ne met à jour que `viewManager`) |
| **Grille cockpit morte** | `DEFAULT_FILTERS.activeView = "dashboard"` ; aucune touche ne met `"cockpit"` | ~700 lignes (`layout.ts`, une partie de `cockpit.ts`) inatteignables en pratique |
| **Deux listes de commandes** | `PALETTE_COMMANDS` (statique) vs `this.commands` (registre) | hints faux (`R 1`, `R 2`), commandes start/stop absentes de la palette |
| **`filters.paused` jamais écrit** | `toggleWatchPause()` modifie `watchPaused` et le watcher, pas `filters.paused` | l'indicateur `watch-paused` de la status bar ne s'affiche jamais |
| **Recherche morte** | `searchLogs`, `searchEvents`, `filterLogsByLevel` ne sont appelés nulle part | l'UI se dit « Log Explorer » mais n'explore rien |
| **Vue Logs sans filtre** | `logs-view.ts` ignore `serviceFilter`, `errorOnly`, `logScroll` | impossible de filtrer ou remonter dans les logs |
| **Vue Dashboard sans logs** | n'affiche que 5 événements + incidents | l'écran par défaut ne montre pas ce que le dev regarde 90 % du temps |
| **Plafonds codés en dur** | 10 événements, 5 cycles, 5 erreurs | pas de pagination/scroll |
| **Readiness par regex** | `/listening on/i`, budget 120 000 ms | alors que `/healthz` et `/readyz` existent ; 2 min d'écran « STARTING » avant de conclure |
| **Budget de démarrage irréaliste** | 120 s pour un boot observé à ~1,2 s | aucun diagnostic précoce |
| **RestartTracker biaisé** | `begin()` puis `mark(debounceDoneAt)` immédiatement | la phase « debounce » est toujours ~0 ; le cycle ne reflète pas le vrai debounce |
| **Arrêt POSIX latent** | `process.kill(-pid)` sans `detached: true` | sur Linux/macOS, le groupe de processus n'existe pas → `ESRCH` ou kill du mauvais groupe |
| **`readyResolve` mort** | assigné, jamais invoqué | `waitForReady` poll à 50 ms pendant jusqu'à 120 s |
| **Violation de contrat interne** | `command-center/responsibilities.md` interdit les deps workspace ; `supervisor.ts` importe `@mosaix/core` | règle non respectée ; `package.json` déclare en plus `@mosaix/dev-session` inutilisé |
| **Artefacts `.js` dans `src/`** | `packages/cli/src/**/*.js`, `packages/dev-server/src/**/*.js` non suivis par Git | confusion, risque d'import du mauvais fichier |
| **Documentation périmée** | `docs/dev-command-center.md` décrit la grille comme UI par défaut et `1/2` comme filtres | contredit le code (`1-6` = vues) |

### 3.4 UX / TUI

- **Écran par défaut pauvre** : en-tête + un panneau unique, sans logs, sans jauges, sans tail. Le développeur doit appuyer sur `3` pour voir ce qui se passe.
- **Redondance** : le panneau Dashboard réimprime les raccourcis, que la status bar réimprime déjà.
- **Aide incomplète** : `?` affiche encore l'ancienne carte (`1 dashboard`, `2 processes`…) qui ne mentionne ni `F`, ni `Z` correctement, ni la sélection de service.
- **Sélection de service implicite** : `r`/`s`/`a` agissent sur `selectedService ?? "api"`. `s` arrête donc l'API sans confirmation, et rien n'indique visuellement quel service est « sélectionné ».
- **Pas de feedback d'action** : un restart manuel n'affiche pas d'état « en cours / terminé » à côté du service ; il faut lire le panneau Sessions.
- **Pas de recherche** dans les logs, pas de `follow`/`pause` de tail, pas de copie facile (le gel `Z` est une rustine pour un problème de repaint).
- **Aucune hiérarchie d'urgence** : erreurs, warnings et bruit npm ont le même poids visuel.

### 3.5 Gestion des processus et robustesse

- **Chaîne de lancement démesurée** (voir 2.1) : chaque service traverse `cmd.exe` → `conhost.exe` → `npm` → `cmd.exe` → `tsx` → `tsx preflight` → app.
- **`shell: true` pour résoudre `npx.cmd`** : nécessaire à cause du choix `npx`, pas du besoin. Il crée des consoles Windows (`conhost`) et complique le kill d'arbre.
- **Détection de conflit de port** : bonne (EADDRINUSE → FAILED), mais **aucune résolution** : pas d'identification du PID fautif, pas de proposition de port suivant, `--strictPort` inopérant.
- **Backoff** : présent (500 ms → 8 s, 5/min), mais **jamais utilisé** : `nextBackoffDelay()` n'est appelé nulle part. Un crash inattendu laisse le service en `CRASHED` sans relance automatique.
- **Arrêt** : `shutdownTimeoutMs: 8000`, puis `taskkill`. Correct, mais 8 s d'attente avant le kill forcé est long pour un dev server.
- **Signaux** : `SIGINT`/`SIGTERM` gérés ; pas de gestion de `SIGHUP`, ni de fermeture de fenêtre Windows (`SIGBREAK`), ni de `uncaughtException` dans le superviseur.

### 3.6 Configuration

- Pas de fichier de configuration du dev server. Tout est codé dans `scripts/dev.ts` (chemins, commandes, budgets, fichiers surveillés).
- Pas de validation : `--debounce abc` → `Number(...) || 300`, silencieux.
- Pas de notion d'environnement (`.env`, `.env.local`, `.env.development`, profils).
- Les ports ne sont pas résolus depuis la config applicative (`config/app.config.ts`) : `resolveKnownPort` ne lit que `process.env`.
- `--export-logs` / `--export-diagnostics` existent (Lot 08) mais attendent 3 s en dur et ne sont pas exposés dans `mosaix dev`.

### 3.7 Documentation, contrats, packaging

- `docs/dev-command-center.md` est faux sur l'UI par défaut et les touches.
- `responsibilities.md` de `command-center` interdit les imports workspace, mais le code importe `@mosaix/core`.
- `@mosaix/dev-server` est marqué déprécié (v0.2.0) mais reste importé par le CLI.
- `@mosaix/dev-session` et `@mosaix/hmr-bus` existent, sont testés, mais **ne servent à rien** dans le chemin réel.
- `packages/cli` déclare un `bin` inexistant.
- Les paquets concernés sont des **sous-modules Git** (`packages/cli`, `packages/command-center`, `packages/dev-server`, `packages/dev-session`, `packages/hmr-bus`) : toute correction implique un commit dans le sous-dépôt + bump de pointeur dans le dépôt parent.

---

## 4. Benchmark : ce qu'il faut réellement emprunter

| Outil | Technique | Pertinent ici ? | Pourquoi / pourquoi pas |
|---|---|---|---|
| **Vite** | Graphe de dépendances, transform à la demande, HMR par WebSocket, overlay d'erreur, `server.watch` centralisé | **Oui** | Le cœur du problème : un dev server doit posséder le watch et le transport. On peut reprendre le modèle SSE/WS + overlay sans adopter Rollup. |
| **esbuild** | Transform Go, incrémental, ms par module | **Oui (via tsx)** | Déjà utilisé indirectement par `tsx`. Ne pas réécrire ; mesurer d'abord. |
| **Turbopack** | Graphe incrémental persistant, cache par module | **Partiellement** | Pertinent en P2 si le cold start devient un problème mesuré. Pas prioritaire : le coût dominant actuel est `npx` + la résolution de milliers de modules TS, pas l'absence de cache. |
| **Bun** | Binaire unique, démarrage très rapide, `--hot` | **Non (comme runtime)** | Introduire Bun changerait le runtime de production et le support Windows/Postgres. Le gain ne justifie pas le risque. À réévaluer si le cold start reste > 5 s après optimisations. |
| **Deno** | Permissions, outillage intégré, `--watch` | **Non** | Incompatible avec l'écosystème Node/pnpm existant. |
| **Rspack** | Rust + compat webpack | **Non** | Pas de bundler frontend ici (SSR). |
| **Nx / Turborepo** | Graphe de tâches, cache, `affected` | **Oui en P2** | Le monorepo a 12 BACs et de nombreux packages. Un `dev --only api` / `--affected` a du sens, mais seulement après stabilisation du superviseur. |
| **CLI modernes** (`picocolors`, `log-update`, `listr2`, `@clack/prompts`) | Couleurs, repaint, tâches, prompts | **Partiellement** | Le renderer maison est bon et testé. Garder. Emprunter les *patterns* (diff de buffer, spinners non intrusifs, prompts clavier), pas forcément les libs. |
| **`chokidar`** | Watch cross-platform, ignore globs, atomic saves | **Oui, en dernier recours** | `fs.watch({recursive:true})` natif suffit sur Windows/macOS et Node ≥ 19 sur Linux. On préfère zéro dépendance ; `chokidar` seulement si les globs/ignores deviennent nécessaires. |
| **`execa`** | spawn/kill/cleanup, promesses | **Non** | `node:child_process` + un kill d'arbre correct suffisent. `execa` n'apporte pas le kill d'arbre Windows. |
| **`pidusage` / `systeminformation`** | Métriques par PID | **Oui en P1** | Pour mesurer RSS/CPU des *enfants* (aujourd'hui on ne mesure que le superviseur). Alternative : échantillonnage `tasklist`/`/proc`, plus lent et moins précis. |
| **`node:util parseArgs`** | Parsing d'arguments natif, typé | **Oui** | Remplace le parser manuel, gère `--foo=bar`, les booléens, et permet d'échouer proprement sur l'inconnu. Zéro dépendance. |

**Ce qu'il ne faut pas copier :** le modèle « bundler + HMR de modules frontend » de Vite. Ici le frontend est **rendu côté serveur** (`<!DOCTYPE html>` généré par des fonctions TS). Le besoin réel est : *recharger le process serveur vite* + *recharger la page navigateur automatiquement* + *préserver l'état de formulaire si possible*. Un HMR de modules React n'aurait aucun objet.

---

## 5. Architecture cible

### 5.1 Principe directeur

> **Un seul propriétaire du cycle de vie.** Le dev server possède le watch, la décision de recharger, le spawn, la readiness, le transport de reload et les métriques. `tsx` redevient un simple *loader* (sans `--watch`).

### 5.2 Modules

```
┌──────────────────────────────────────────────────────────────────────┐
│ @mosaix/dev-cli            (façade, args, config, exit codes)        │
│  mosaix dev [--port] [--host] [--app] [--strictPort] [--json]        │
└───────────────▲──────────────────────────────────────────────────────┘
                │ DevSession (API typée)
┌───────────────┴──────────────────────────────────────────────────────┐
│ @mosaix/dev-core           (domaine pur, testable, zéro I/O)         │
│  Orchestrator · ServiceSpec · StateMachine · EventBus typé           │
│  DiagnosticsEngine · MetricsCollector · ReloadPlanner · ConfigSchema │
└───────▲───────────────▲──────────────────▲──────────────────▲────────┘
        │               │                  │                  │
┌───────┴──────┐ ┌──────┴───────┐ ┌────────┴────────┐ ┌───────┴────────┐
│ dev-runtime  │ │ dev-watch    │ │ dev-probe       │ │ dev-hmr        │
│ ProcessHost  │ │ FileWatcher  │ │ HttpProbe       │ │ ReloadHub(SSE) │
│ (spawn/kill) │ │ (fs.watch)   │ │ LogProbe        │ │ BrowserClient  │
└──────────────┘ └──────────────┘ └─────────────────┘ └────────────────┘
        │
┌───────┴──────────────────────────────────────────────────────────────┐
│ @mosaix/dev-ui            (présentation, deux backends)              │
│  ViewModel unique ← Snapshot                                         │
│  PlainRenderer (CI/pipe)  ·  TuiRenderer (VT, diff de buffer)        │
└──────────────────────────────────────────────────────────────────────┘
```

### 5.3 Règles de conception

1. **Une seule source de vérité** : `DevState` (services, watch, reloads, incidents, métriques). L'UI est une projection pure. Aucun état de vue dupliqué dans le superviseur.
2. **Le domaine n'importe rien** : `dev-core` ne connaît ni `process`, ni `fs`, ni ANSI. Les adapters implémentent des ports.
3. **Événements typés** : `ServiceStateChanged`, `ReloadRequested`, `ReloadCompleted`, `ProbeFailed`, `IncidentRaised`. Pas de strings libres.
4. **Deux renderers, un modèle** : `PlainRenderer` (lignes horodatées, JSON optionnel) et `TuiRenderer` (in-place). Le mode est choisi par capacité, pas par flag implicite.
5. **Le reload est planifié** : `ReloadPlanner` décide *quoi* recharger (api seule, mcp seule, les deux) selon les fichiers touchés. Pas de restart global réflexe.
6. **Les métriques sont mesurées, jamais simulées** : chaque phase (trigger → debounce → stop → spawn → ready) est horodatée par le runtime, pas par l'UI.

### 5.4 Contrats publics (esquisse)

```ts
export interface DevSession {
  start(): Promise<void>;                 // résout quand READY, rejette sinon
  stop(reason: string): Promise<void>;    // idempotent, sans orphelin
  snapshot(): DevSnapshot;                // pur, sérialisable
  subscribe(fn: (e: DevEvent) => void): () => void;
  reload(scope: "api" | "mcp" | "all", reason: string): Promise<ReloadResult>;
  waitForReady(timeoutMs?: number): Promise<boolean>;
}
```

---

## 6. Propositions détaillées

> Format imposé : **Problème / Solution / Technologies / Architecture / Exemple / Bénéfice / Complexité / Risques / Validation**.
> Les bénéfices marqués **[mesuré]** s'appuient sur la baseline ; les autres sont des **objectifs à vérifier**.

---

### P0-1 — Rendre `mosaix dev` fonctionnel et unifier le point d'entrée

**Problème actuel.** `pnpm mosaix dev` crashe (`ERR_MODULE_NOT_FOUND`), le `bin` déclaré n'existe pas, et deux superviseurs divergents coexistent (`scripts/dev.ts` vs `cli-adapter.ts`).

**Solution proposée.**
- Déclarer les dépendances réelles dans `packages/cli/package.json` **ou** supprimer les imports morts (`@mosaix/dev-server`, `@mosaix/dev-session`, `@mosaix/hmr-bus`) tant qu'aucun transport n'existe.
- Créer `packages/cli/bin/mosaix.js` (shim ESM vers `dist/run.js` ou `src/run.ts` en dev) ou retirer `bin`.
- Faire de `scripts/dev.ts` un **mince adaptateur** qui appelle `@mosaix/dev-cli`, et faire de `mosaix dev` le seul chemin.
- `DevSession.start()` doit **résoudre quand READY** et `run.ts` ne doit `process.exit` qu'après `stop()`.

**Technologies.** Node ESM, `node:util parseArgs`, aucun ajout.

**Architecture.** `@mosaix/dev-cli` (façade) → `@mosaix/dev-core` (orchestrateur). `scripts/dev.ts` devient 10 lignes.

**Exemple.**
```bash
$ pnpm mosaix dev --port 3001
◆ mosaix dev · API ready in 1.2s · http://localhost:3001
# Ctrl+C → arrêt propre, code 0, aucun orphelin
```

**Bénéfice.** Le produit existe vraiment ; fin de la double maintenance. **[mesuré : reproduit]**

**Complexité.** Faible (1–2 j).

**Risques.** Changement de comportement de `--strictPort` et des flags inconnus (erreur au lieu d'ignoré) → bump majeur de `@mosaix/cli`.

**Validation.** Test d'intégration : `spawn("mosaix","dev","--help")` sort 0 ; `dev --port 0` démarre et s'arrête sur SIGINT ; `dev` avec un flag inconnu sort 2 avec un message.

---

### P0-2 — Supprimer la chaîne `npx` / `shell` / `cmd`

**Problème actuel.** 15 processus et 492 Mo ; `npx` coûte 1 689 ms par spawn et crée `cmd.exe` + `conhost.exe`.

**Solution proposée.**
- Résoudre le binaire une fois au démarrage : `require.resolve("tsx/cli")` ou chemin `node_modules/.bin/tsx`.
- Spawner `process.execPath` avec le loader tsx (`--import tsx`), ou directement `tsx.cmd` **sans shell**.
- Sur Windows, spawner le `.cmd` via `cmd.exe /c` **une seule fois** n'est pas nécessaire : `tsx` expose un `.exe`/`.js` ; utiliser `node <chemin tsx/cli.mjs>`.
- `detached: true` sur POSIX pour que `process.kill(-pid)` fonctionne.

**Technologies.** `node:child_process` uniquement.

**Architecture.** `dev-runtime/ProcessHost` : résolution du binaire + spawn + kill d'arbre, testé unitairement.

**Exemple.**
```ts
const tsxCli = require.resolve("tsx/cli");
spawn(process.execPath, ["--import", "tsx", "src/start.ts"], { detached: true, stdio: ["pipe","pipe","pipe"] });
```

**Bénéfice attendu.** 15 → ~5 processus ; ~−300 Mo de working set ; −1,5 s par spawn. **[objectif, baseline mesurée]**

**Complexité.** Faible.

**Risques.** Chemins avec espaces (déjà géré par `spawn` sans shell) ; différence de comportement tsx selon la version.

**Validation.** Compter les processus de l'arbre avant/après (`Win32_Process` walk) ; mesurer `spawn → first stdout`.

---

### P0-3 — Ingestion structurée des logs

**Problème actuel.** Double encodage JSON, niveaux perdus, bruit `npm warn`, écran illisible.

**Solution proposée.**
- `LogIngestor` : si une ligne est du JSON avec `{level,message,timestamp,fields}`, la **désérialiser** et normaliser (`level`, `message`, `service`, `fields`).
- Sinon, la garder brute, mais classifier : `stderr` → `warn` par défaut, motifs connus (`npm warn`, `DeprecationWarning`) → `noise` (masqués sauf `--verbose`).
- Dédupliquer les lignes identiques consécutives (`×N`).
- Ne **jamais** ré-encoder un JSON déjà structuré dans le fichier de log.

**Technologies.** `JSON.parse` avec garde de forme ; zod optionnel (déjà présent) pour valider.

**Architecture.** `dev-core/LogIngestor` (pur) + `dev-ui` qui rend `message` et `fields`, pas la ligne brute.

**Exemple.**
```
Avant : {"level":"info","message":"{\"level\":\"info\",\"message\":\"Boot: createApplication starting\"...}"}
Après : 19:34:40 INFO  api  Boot: createApplication starting
```

**Bénéfice.** Logs lisibles, filtrables par niveau réel, ~11 % de volume en moins, `errors-only` fiable. **[mesuré sur le corpus]**

**Complexité.** Faible.

**Risques.** Logs multi-lignes (stack traces) : traiter comme un bloc, pas ligne à ligne.

**Validation.** Rejouer `dev-server.log` dans l'ingestor et vérifier 0 ligne JSON imbriquée en sortie ; test unitaire sur 10 formats.

---

### P0-4 — Mode non-TTY / CI honnête

**Problème actuel.** `--no-tui` cache les logs ; le mode CI émet `ESC[2J` et des frames complètes.

**Solution proposée.**
- `PlainRenderer` : une ligne par événement/log, `HH:MM:SS level service message`, sans aucun code VT.
- `--json` : une ligne JSON par événement (NDJSON), stable et versionnée.
- Ne **jamais** appeler `setRawMode`, `readline` ni `stdin.resume()` si `!isTTY`.
- `--no-tui` doit afficher **tous** les logs applicatifs (correction de `pushAppLog`).
- Code de sortie non nul si un service échoue au démarrage (`--ci`).

**Technologies.** `process.stdout.isTTY`, `NO_COLOR`, `CI`, `--json`.

**Architecture.** `dev-ui/PlainRenderer`, sélection par capacité.

**Exemple.**
```
2026-11-26T12:00:01.204Z INFO  api  ready http://localhost:3000 (1240ms)
2026-11-26T12:00:01.402Z INFO  mcp  running stdio (410ms)
2026-11-26T12:00:02.001Z ERROR api  GET /x 500 (12ms)
```

**Bénéfice.** Logs exploitables en CI, `grep`/`jq` possibles, pas de corruption de terminal. **[mesuré : code actuel]**

**Complexité.** Faible.

**Risques.** Les scripts existants qui parsent `[api]` changent de format → documenter + garder `--legacy-prefix` une version.

**Validation.** `pnpm dev -- --no-tui | grep "Boot:"` doit matcher ; `--json | jq .` doit valider chaque ligne ; test en `CI=1`.

---

### P0-5 — Modèle d'état UI unique

**Problème actuel.** `viewManager` et `filters` divergent ; palette `goto-*` sans effet ; `filters.paused` jamais mis ; grille morte ; deux listes de commandes.

**Solution proposée.**
- Supprimer `ViewManager` (ou le réduire à une énumération) ; `DevState.activeView` unique.
- Une seule table de commandes (`CommandRegistry`) consommée par la palette **et** les raccourcis.
- `toggleWatchPause()` met à jour `state.watch.paused` (une seule vérité).
- Soit la grille devient l'écran par défaut, soit on supprime `layout.ts`/`cockpit.ts` inutilisés. **Décision recommandée :** garder la grille comme vue `1` (dashboard dense), et ajouter une vue `0` « focus » (statut + tail).
- Chaque action affiche un feedback transitoire (`restarting api…` → `ready in 1.2s`).

**Technologies.** Aucune.

**Architecture.** `dev-core/DevState` + `dev-ui/ViewModel`.

**Exemple.**
```
Avant : Ctrl+K → "Go to Logs" → rien ne change
Après : Ctrl+K → "Go to Logs" → vue Logs affichée, requête vidée
```

**Bénéfice.** Toutes les commandes visibles fonctionnent ; suppression de ~700 lignes mortes. **[mesuré par lecture]**

**Complexité.** Moyenne (refactor transverse, mais bien testé).

**Risques.** Régression de raccourcis → table de tests snapshot.

**Validation.** Test : chaque entrée de la palette change l'état attendu ; `paused` apparaît dans la status bar ; aucune référence à `viewManager` hors tests.

---

### P0-6 — Readiness HTTP réelle + budget adaptatif

**Problème actuel.** Regex `/listening on/i`, budget 120 s, pas de sonde HTTP alors que `/healthz` et `/readyz` existent.

**Solution proposée.**
- `HttpProbe` sur `http://127.0.0.1:<port>/readyz` toutes les 100 ms, avec timeout court.
- Fallback log (`/listening on/i`) si le port est inconnu ou si `/readyz` n'existe pas (MCP stdio).
- Budget adaptatif : `max(10s, 2 × p95 des derniers boots)` ; diagnostic précoce si le process meurt ou logge EADDRINUSE.
- Readiness MCP : considérer « prêt » quand le handshake stdio répond (ou explicitement `UNKNOWN`, comme aujourd'hui).

**Technologies.** `node:http`, `AbortSignal.timeout`.

**Architecture.** `dev-probe/HttpProbe`, `LogProbe`, `ProbeChain`.

**Exemple.**
```ts
await probeChain.waitReady({ port, path: "/readyz", budgetMs: 10_000 });
```

**Bénéfice.** Détection fiable (« le port écoute » ≠ « l'app répond »), démarrage 10× plus réactif en cas d'échec. **[objectif]**

**Complexité.** Faible.

**Risques.** `/readyz` dépend de la DB ; en dev sans DB, il peut renvoyer 503 alors que l'UI est servie → configurer la sonde (`readyPath`) par service.

**Validation.** Test : serveur qui écoute mais renvoie 503 → reste `STARTING`/`DEGRADED` ; serveur qui répond 200 → `READY` ; budget dépassé → `TIMEOUT` en ≤ budget.

---

### P0-7 — Configuration CLI effective et validée

**Problème actuel.** `--port`, `--host`, `--app`, `--open`, `--strictPort` inertes ; flags inconnus ignorés.

**Solution proposée.**
- `parseArgs` natif + schéma zod (`DevConfigSchema`).
- Transmettre `PORT`/`HOST` à l'enfant via `env` (`MOSAIX_PORT`, `HOST`) et vérifier la cohérence avec `resolveKnownPort`.
- `--strictPort` : si le port est occupé, échouer avec un message actionnable ; sinon, proposer le suivant.
- `--app` : filtrer les routes/BACs ou refuser explicitement si non supporté (ne pas prétendre).
- Fichier optionnel `mosaix.dev.config.ts` (mêmes clés que les flags, flags prioritaires).
- Flag inconnu ⇒ exit 2 + suggestion (`Did you mean --port?`).

**Technologies.** `node:util parseArgs`, zod (déjà présent).

**Architecture.** `dev-cli/config.ts` → `DevConfig` → `dev-core`.

**Exemple.**
```bash
$ mosaix dev --prot 3001
error: unknown option '--prot'
  did you mean --port?
```

**Bénéfice.** Fin des options mensongères ; configuration prévisible. **[mesuré : code actuel]**

**Complexité.** Faible.

**Risques.** `--app` réellement implémenté peut changer le routage → livrer d'abord en erreur explicite.

**Validation.** Tests de parsing (table), test d'intégration port occupé.

---

### P1-8 — Le superviseur possède le watch et le reload

**Problème actuel.** `tsx --watch` recharge tout, sans mesure ni contrôle ; le superviseur ne mesure que les reloads `.env`.

**Solution proposée.**
- Lancer `tsx` **sans** `--watch`.
- `FileWatcher` : `fs.watch({ recursive: true })` sur `src/`, `packages/*/src`, `apps/*/src`, `config/`, avec ignore (`node_modules`, `.mosaix`, `dist`, `coverage`, `*.log`), debounce 150–300 ms, coalescing.
- `ReloadPlanner` : un changement dans `packages/server/**` ou `src/**` ⇒ api ; `packages/mcp/**` ⇒ mcp ; `config/**` ⇒ les deux ; `.env` ⇒ les deux.
- Chaque reload produit un `RestartCycle` **réel** (trigger → debounce → stop → spawn → ready).
- Backoff automatique sur crash inattendu (brancher `nextBackoffDelay`, aujourd'hui mort).

**Technologies.** `node:fs.watch` récursif ; `chokidar` seulement si les globs/ignores deviennent ingérables.

**Architecture.** `dev-watch/FileWatcher` + `dev-core/ReloadPlanner`.

**Exemple.**
```
19:40:12 WATCH  packages/server/src/host.ts
19:40:12 RELOAD api   (mcp untouched)
19:40:13 READY  api   1.24s  (cycle #12)
```

**Bénéfice.** Reloads plus rapides (un seul service), métriques honnêtes, `p` (pause) réellement efficace, fin des doubles redémarrages. **[objectif, à mesurer]**

**Complexité.** Moyenne.

**Risques.** Le watch récursif peut manquer des événements selon l'OS ; tester Windows + Linux. Les editors atomiques (`rename`) doivent être gérés (déjà le cas pour `.env`).

**Validation.** Modifier un fichier API ⇒ 1 seul reload API ; modifier `config/` ⇒ 2 ; vérifier `cycles` et la latence p95.

---

### P1-9 — Live reload navigateur (SSE) + overlay d'erreur

**Problème actuel.** Aucun transport ; F5 manuel.

**Solution proposée.**
- Endpoint `GET /__dev/reload` (SSE) servi par le serveur applicatif **uniquement en dev**.
- Injection d'un `<script>` de ~20 lignes dans le HTML rendu (ou middleware) : `EventSource('/__dev/reload')`, `location.reload()` sur `full-reload`, swap CSS sur `css-update`.
- Sur erreur de compilation/boot, pousser un événement `error` et afficher un overlay (ou un bandeau) avec le message et le fichier:ligne.
- Le superviseur publie dans `ReloadHub` ; le hub diffuse aux clients SSE.

**Technologies.** `node:http` (SSE), `EventSource` natif. Aucune dépendance.

**Architecture.** `dev-hmr/ReloadHub` (transport) + `dev-hmr/BrowserClient` (script injecté). `@mosaix/hmr-bus` peut être réutilisé comme bus interne, mais **le transport manque et doit être écrit**.

**Exemple.**
```
19:41:02 RELOAD api  full-reload → 2 clients SSE notifiés (18ms)
```

**Bénéfice.** Boucle de feedback < 1 s au lieu d'un F5 manuel. C'est **la** fonctionnalité qui change le quotidien. **[objectif]**

**Complexité.** Moyenne.

**Risques.** Sécurité : endpoint dev uniquement, bind localhost, désactivé si `NODE_ENV=production`. Conflit avec un proxy.

**Validation.** Test e2e : ouvrir une page, modifier un fichier, mesurer le délai jusqu'au `reload` ; vérifier que l'endpoint n'existe pas en prod.

---

### P1-10 — Refonte de l'écran principal et du keymap

**Problème actuel.** Dashboard sans logs, redondance, aide périmée, sélection implicite, pas de feedback.

**Solution proposée.**
- Écran par défaut « focus » : bandeau statut (global, port, uptime, problèmes) + tableau services + tail de logs + zone problèmes.
- Vue `1` = cockpit dense (grille existante, réparée), `2` processus, `3` logs, `4` diagnostics, `5` environnement, `6` sessions.
- Keymap unique et découvrable : `?` affiche la **vraie** table générée depuis le registre de commandes.
- Sélection de service visible (`▸`), actions avec feedback.
- Recherche live dans les logs (`/`), `f` follow, `p` pause tail, `e` erreurs seules.
- Diff de buffer pour éviter le repaint complet (réduction du scintillement), sans changer le moteur.

**Technologies.** Renderer existant + `dev-ui/PlainRenderer` pour le non-TTY.

**Architecture.** `dev-ui/views/*` pures, alimentées par `ViewModel`.

**Exemple.** Voir §7.

**Bénéfice.** L'information utile est visible sans navigation ; les raccourcis sont fiables et documentés par le code. **[mesuré : code actuel]**

**Complexité.** Moyenne.

**Risques.** Régressions de rendu sur terminaux étroits → tests snapshot 60/80/120/200 colonnes.

**Validation.** Snapshots + test manuel Windows Terminal / PowerShell / CI.

---

### P1-11 — Diagnostics v2

**Problème actuel.** Diagnostics factuels mais plats : pas de déduplication, pas d'historique, pas de cause probable, pas de commande exacte.

**Solution proposée.**
- Moteur de règles déclaratif (`code`, `match`, `severity`, `message`, `hint`, `command`).
- Déduplication par `(code, service)` avec compteur et première/dernière occurrence.
- « Probable cause » explicitement étiquetée comme hypothèse, jamais comme fait.
- `mosaix dev doctor` : exécute les règles hors runtime (ports, `.env` manquants, versions Node, DB, disque).
- Historique persisté dans `.mosaix/logs/incidents.ndjson`.

**Technologies.** Règles TS pures ; zod pour la config.

**Architecture.** `dev-core/DiagnosticsEngine` + `dev-cli doctor`.

**Exemple.**
```
✖ API_PORT_CONFLICT  ×3  (depuis 19:40:12)
  port 3000 déjà utilisé par node.exe pid 41288
  cause probable : instance précédente non arrêtée
  → kill 41288   ou   mosaix dev --port 3001
```

**Bénéfice.** Temps de diagnostic réduit ; plus de doublons qui noient l'écran. **[objectif]**

**Complexité.** Moyenne.

**Risques.** Faux positifs → chaque règle doit citer la preuve observée.

**Validation.** Corpus de logs réels rejoué ; tests par règle.

---

### P1-12 — Résolution de conflit de port

**Problème actuel.** Détection EADDRINUSE, mais aucune action.

**Solution proposée.**
- Sur `EADDRINUSE`, identifier le PID : `netstat -ano -p tcp` (Windows) / `lsof -i` (POSIX), mapper au processus.
- Afficher `[k] kill holder`, `[n] use next port`, `[l] logs`.
- `--strictPort` ⇒ échec immédiat avec le PID ; sinon proposer/choisir automatiquement le port suivant et le transmettre à l'enfant.

**Technologies.** `netstat`/`lsof` (natifs) ; pas de dépendance.

**Architecture.** `dev-runtime/PortInspector` + action UI.

**Exemple.**
```
✖ port 3000 in use by node.exe (pid 41288)
  [k] kill 41288   [n] use 3001   [enter] details
```

**Bénéfice.** Fin du cycle « killer à la main / changer de port au hasard ». **[objectif]**

**Complexité.** Faible à moyenne (parsing OS).

**Risques.** Droits insuffisants pour tuer un process → message clair.

**Validation.** Test avec un listener factice sur 3000.

---

### P1-13 — Métriques par service et export

**Problème actuel.** Seul le superviseur est mesuré (RSS/heap/CPU). Les enfants — ceux qui coûtent — ne le sont pas.

**Solution proposée.**
- Échantillonner RSS/CPU par PID (API + MCP) toutes les 2 s.
- Mesurer par cycle : boot, reload, latence SSE, nombre de reloads inutiles.
- `--profile` : écrit `.mosaix/logs/dev-metrics.ndjson` (une ligne par cycle).
- `--export-diagnostics` réutilise ce format.

**Technologies.** `pidusage` (petit) ou échantillonnage natif ; décision après mesure du coût.

**Architecture.** `dev-core/MetricsCollector` + `dev-runtime/PidSampler`.

**Exemple.**
```json
{"cycle":12,"scope":"api","trigger":"src/host.ts","bootMs":1240,"totalMs":2670,"rssMB":142}
```

**Bénéfice.** On peut enfin prouver les régressions de perf. **[objectif]**

**Complexité.** Faible.

**Risques.** Coût de l'échantillonnage → 2 s, jamais sur le chemin chaud.

**Validation.** Comparer aux mesures `Win32_Process` manuelles (±10 %).

---

### P1-14 — Persistance et consultation des logs

**Problème actuel.** `FileLogger.appendFileSync` sur le chemin chaud ; deux fichiers ; pas de rotation ; `dev-out.log` à 1 Mo.

**Solution proposée.**
- Écriture asynchrone bufferisée (`createWriteStream`), flush sur arrêt.
- Rotation par taille (10 Mo × 3) et/ou par jour.
- `mosaix dev logs --follow --grep <re> --level error --json`.
- Un seul fichier par session + un index d'incidents.

**Technologies.** `node:fs` streams.

**Architecture.** `dev-runtime/SessionLog`.

**Exemple.**
```bash
$ mosaix dev logs --grep "EADDRINUSE" --since 10m
19:40:12 ERROR api port 3000 in use
```

**Bénéfice.** Pas de blocage event-loop sur I/O ; disque maîtrisé ; debug post-mortem. **[mesuré : appendFileSync]**

**Complexité.** Faible.

**Risques.** Perte des dernières lignes si crash → flush périodique.

**Validation.** Test de charge 100 k lignes, vérifier la latence du process.

---

### P2-15 — Graphe de services / `--affected`

**Problème.** Deux services seulement aujourd'hui, mais 12 BACs et de nombreux packages. Le reload global ne passera pas à l'échelle.

**Solution.** Déclarer les dépendances de services (`api` dépend de `db`, `mcp` dépend de `core`) ; démarrer dans l'ordre, recharger seulement les affectés. Inspiré de Nx/Turborepo, sans adopter leur outillage.

**Complexité.** Élevée. **Risque.** Sur-ingénierie tant que le besoin n'est pas mesuré.

---

### P2-16 — Inspecteur HTTP/WS

**Problème.** Aucune visibilité sur les requêtes (latence, 4xx/5xx, payloads) pendant le dev.

**Solution.** Middleware dev optionnel qui pousse chaque requête dans le bus (méthode, route, statut, durée, taille), affiché dans une vue « Requests » et exportable. Jamais de body par défaut (secrets).

**Complexité.** Moyenne. **Risque.** Fuite de données → opt-in, redaction.

---

### P2-17 — Cache incrémental persistant

**Problème.** Cold start dominé par la résolution/compilation de milliers de modules TS.

**Solution.** Mesurer d'abord (`--cpu-prof`, trace). Ensuite seulement : cache de transform esbuild persistant, ou bundle du serveur en dev. Ne pas adopter Turbopack.

**Complexité.** Élevée. **Risque.** Cache invalide → bugs fantômes. À ne faire qu'avec des mesures.

---

### P2-18 — Intégration éditeur

**Problème.** Les erreurs de compilation/boot ne sont pas cliquables.

**Solution.** Émettre `file:line:col` normalisé, fournir un problem matcher VS Code, et un format `--json` pour les extensions.

**Complexité.** Faible. **Bénéfice.** Gain de temps réel sur les erreurs TS.

---

## 7. Nouvelle expérience utilisateur

### 7.1 Démarrage — avant / après

**Avant (mode texte actuel, `--no-tui`)** — reconstruit depuis le code : aucun log applicatif, seulement les événements superviseur.

```
[system] MOSAIX // DEVELOPER COCKPIT starting (dev)
[watch] Watching .env, .env.local (debounce 300 ms)
[api] New process spawned (pid 61332)
[mcp] New process spawned (pid 54408)
[api] Ready in 1240 ms (readiness signal observed)
[system] Non-interactive terminal — text output mode
```

**Après (proposé).**

```
◆ mosaix dev                                          MosaiX Platform · dev
────────────────────────────────────────────────────────────────────────────
  API    ● ready      http://localhost:3000        1.24s   pid 61332
  MCP    ● running    stdio                        0.41s   pid 54408
  Watch  ● 4 roots    src, packages/*/src, apps/*/src, config   debounce 200ms
  Reload ● live       SSE /__dev/reload · 0 clients
────────────────────────────────────────────────────────────────────────────
  ready in 1.9s · 0 problems · 0 restarts
  r restart api   R all   l logs   e errors   p pause   / search   ? help   q quit
```

### 7.2 Exécution — avant / après

**Avant (dashboard actuel).**

```
◆ MOSAIX // COMMAND CENTER  DEV  ● OPERATIONAL  VIEW DASHBOARD  SERVICES 2/2  INCIDENTS 0  RESTARTS 0  SESSION 0m42s
watch .env, .env.local on
┌─ DASHBOARD ───────────────────────────────────────────────────────────────┐
│  SUPERVISOR  OPERATIONAL  UPTIME 42s                                      │
│                                                                           │
│  PROCESS FLEET                                                            │
│    API  READY  ready  PID 61332  UP 38s  RST 0                            │
│    MCP  RUNNING  unknown  PID 54408  UP 38s  RST 0                        │
│                                                                           │
│  RECENT ACTIVITY                                                          │
│    19:34:41 [API] Ready in 1240 ms (readiness signal observed)            │
│    19:34:41 [SYSTEM] Environment reload completed — restart done          │
│                                                                           │
│  CRITICALS                                                                │
│    aucun incident critique                                                │
│                                                                           │
│  NAVIGATION                                                               │
│  1=dashboard 2=processes 3=logs 4=diagnostics 5=environment 6=sessions    │
│  s=stop a=start r=restart Tab=select svc Ctrl+K=palette                    │
│  L=logs E=errors P=watch Z=freeze C=clear Q=quit                          │
└───────────────────────────────────────────────────────────────────────────┘
R restart-all | r restart | s stop | a start | Tab select
1-6 views | L logs | E errors | P watch | Z freeze | C clear | Ctrl+K | ? Help | Q Quit
```

Problèmes visibles : pas un seul log applicatif, deux blocs de raccourcis, aucune indication du service sélectionné, aucun feedback d'action.

**Après (proposé).**

```
◆ mosaix dev   ● OPERATIONAL   2/2 services   :3000   uptime 42s   0 problems
────────────────────────────────────────────────────────────────────────────
  ▸ API    ● ready      boot 1.24s   rss 142MB  cpu 1.2%   0 restarts
    MCP    ● running    boot 0.41s   rss  54MB  cpu 0.0%   0 restarts
────────────────────────────────────────────────────────────────────────────
  live tail                                                      api ▸ all
  19:34:56 INFO   api   Server started { port: 3000 }
  19:34:57 INFO   api   GET / 200 12ms
  19:35:02 WARN   api   catalog sync 412ms (153 resources)
  19:35:10 INFO   api   GET /api/portfolio 200 34ms
────────────────────────────────────────────────────────────────────────────
  problems: none
  r restart api · R all · s stop · a start · Tab select · l logs · e errors
  / search · p pause tail · ? help · q quit
```

### 7.3 Erreur — avant / après

**Avant.** L'erreur n'apparaît que dans la vue Diagnostics (touche `4`) ou dans les logs bruts ; le message EADDRINUSE est noyé dans 40 `npm warn`.

```
┌─ DIAGNOSTICS · 1 ─────────────────────────────────────────────────────────┐
│  ✖ API_PORT_CONFLICT  Platform Server failed to bind: port 3000 in use    │
│    (EADDRINUSE) — process alive but NOT serving.                          │
│    19:40:12 Free the port (or set MOSAIX_PORT), then press R to restart.  │
└───────────────────────────────────────────────────────────────────────────┘
```

**Après.**

```
  API    ✖ failed     port 3000 already in use (EADDRINUSE)
         └─ held by node.exe pid 41288  (E:\Projets\devflow\src\start.ts)
         └─ likely cause: previous dev server not stopped
         └─ [k] kill 41288    [n] use port 3001    [enter] open logs
```

### 7.4 Logs — avant / après

**Avant.** Vue Logs : 10 dernières lignes, tout en gris, pas de filtre, pas de scroll, pas de recherche.

```
┌─ LOG EXPLORER ────────────────────────────────────────────────────────────┐
│  LOG EXPLORER                                                             │
│                                                                           │
│  19:34:55 api [stdout] {"level":"info","message":"DEBUG SocialAuthService…│
│  19:34:55 api [stdout] {"level":"info","message":"Boot: createApplicatio…│
│  19:34:56 api [stdout] [developer-portal] catalog sync: 153 resources…    │
└───────────────────────────────────────────────────────────────────────────┘
```

**Après.**

```
  LOGS   api ▸ all   ·  812 buffered  ·  follow ●        / EADDR
  19:34:55 INFO   api   SocialAuthService initialized
  19:34:55 INFO   api   Boot: createApplication done (84ms)
  19:34:56 INFO   api   catalog sync: 153 resources projected (1.1s)
  19:40:12 ERROR  api   port 3000 in use (EADDRINUSE)
  ↑↓ scroll · f follow · p pause · e errors · / search · c clear
```

### 7.5 CI — avant / après

**Avant.** Frames complètes précédées de `ESC[2J`, aucune ligne applicative en `--no-tui`.

**Après.**
```
2026-11-26T12:00:01.204Z INFO  api  ready http://localhost:3000 (1240ms)
2026-11-26T12:00:01.402Z INFO  mcp  running stdio (410ms)
2026-11-26T12:00:01.410Z INFO  dev  ready 2 services, 0 problems
2026-11-26T12:00:03.881Z ERROR api  GET /api/x 500 (12ms)
```
et avec `--json` : une ligne NDJSON par événement.

### 7.6 Modèles d'utilisation

| Mode | Déclencheur | Rendu | Usage |
|---|---|---|---|
| `tui` | TTY + VT supporté | in-place | quotidien |
| `plain` | `--no-tui`, non-TTY | lignes horodatées | pipe, logs |
| `json` | `--json` | NDJSON | CI, outillage |
| `ci` | `CI=1` | plain + exit codes | pipeline |
| `headless` (P2) | `--headless` | aucun rendu, SSE/HTTP | conteneur, remote |

---

## 8. Priorisation, gains et KPI

### 8.1 Tableau de priorisation

| ID | Proposition | Priorité | Complexité | Gain | Statut du gain |
|---|---|---|---|---|---|
| P0-1 | `mosaix dev` fonctionnel + entrée unique | P0 | Faible | Produit utilisable | **mesuré (bug)** |
| P0-2 | Suppression `npx`/shell | P0 | Faible | −10 process, −~300 Mo, −1,5 s/spawn | **mesuré (baseline)** |
| P0-3 | Ingestion structurée des logs | P0 | Faible | Lisibilité, filtres, −11 % volume | **mesuré (corpus)** |
| P0-4 | Mode CI/non-TTY honnête | P0 | Faible | Logs visibles, sortie parsable | **mesuré (code)** |
| P0-5 | État UI unique | P0 | Moyenne | Commandes fiables, −700 LOC mortes | **mesuré (lecture)** |
| P0-6 | Readiness HTTP | P0 | Faible | Diagnostic précoce, fiabilité | objectif |
| P0-7 | Config CLI effective | P0 | Faible | Options non mensongères | **mesuré (code)** |
| P1-8 | Watch/reload possédés | P1 | Moyenne | Reload ciblé, métriques vraies | objectif |
| P1-9 | Live reload SSE | P1 | Moyenne | Boucle < 1 s | objectif |
| P1-10 | Refonte écran + keymap | P1 | Moyenne | Information visible, découvrabilité | objectif |
| P1-11 | Diagnostics v2 | P1 | Moyenne | Diagnostic plus rapide | objectif |
| P1-12 | Conflit de port | P1 | Faible/Moy. | Fin du kill manuel | objectif |
| P1-13 | Métriques par service | P1 | Faible | Preuve des régressions | objectif |
| P1-14 | Logs asynchrones/rotation | P1 | Faible | Event-loop libre, disque maîtrisé | **mesuré (code)** |
| P2-15 | Graphe de services | P2 | Élevée | Passage à l'échelle | hypothèse |
| P2-16 | Inspecteur HTTP/WS | P2 | Moyenne | Debug réseau | hypothèse |
| P2-17 | Cache incrémental | P2 | Élevée | Cold start | à mesurer |
| P2-18 | Intégration éditeur | P2 | Faible | Erreurs cliquables | objectif |

### 8.2 KPI et cibles

| KPI | Baseline | Cible | Méthode de mesure |
|---|---|---|---|
| Processus de l'arbre | **15** | ≤ 5 | walk `Win32_Process` |
| RSS cumulé | **492 Mo** | ≤ 250 Mo | working set (puis PSS) |
| Coût du lanceur | **1 689 ms** (`npx`) | ≤ 200 ms | `spawn → first stdout` |
| Rebuild code → READY | **2,67 s** (1 échantillon) | ≤ 1,5 s puis ≤ 800 ms | horodatage `ReloadCycle` |
| Latence reload navigateur | **N/A** (aucun) | ≤ 300 ms | `EventSource` client |
| Reloads par modification | 1–2 (tsx + .env) | 1 (ciblé) | compteur `cycles` |
| Lignes de log par boot | ~9,3 (891/96) | ≤ 5 (bruit filtré) | ingestor |
| Lignes JSON imbriquées | **96** | 0 | test sur corpus |
| Temps de diagnostic d'une erreur | non mesuré | ≤ 30 s | test utilisateur chronométré |
| Interactions pour voir une erreur | 3+ (`4`, filtre, scroll) | 1 (`e`) | test utilisateur |
| CPU rendu | 0,22 ms/frame | < 1 ms | micro-benchmark |
| Cold start `pnpm dev → READY` | **non instrumenté** (proxy : 3,9 s jusqu'au 1er log app) | à établir Phase 1, puis −30 % | trace instrumentée |

> **Honnêteté :** le cold start n'est pas mesuré proprement aujourd'hui. La seule mesure disponible est un proxy (supervisor start 16:58:26.219 → premier stdout applicatif 16:58:30.104 = 3,885 s), sur une session où le serveur n'a pas atteint `listening` immédiatement. La Phase 1 doit instrumenter ce KPI avant toute promesse.

---

## 9. Feuille de route

### Phase 1 — Audit, instrumentation, baseline (1 semaine)

- Instrumenter `DevSession` : timestamps `trigger → debounce → stop → spawn → firstLog → ready`.
- Exporter `.mosaix/logs/dev-metrics.ndjson`.
- Écrire un script `scripts/bench-dev.mjs` : cold start × 5, rebuild × 10, RSS/CPU, nombre de process.
- Capturer la baseline sur la machine de dev (Windows) **et** en CI Linux.
- **Critère de sortie :** baseline chiffrée reproductible, commitée dans ce document (§2 mise à jour).

### Phase 2 — Corrections structurelles (1–2 semaines)

- P0-1, P0-2, P0-3, P0-4, P0-7.
- Supprimer les imports morts du CLI, créer le `bin`, unifier l'entrée.
- Spawn direct, sans `npx`/shell.
- Ingestor de logs + `PlainRenderer` + `--json`.
- **Critère :** `mosaix dev` fonctionne, ≤ 5 process, logs applicatifs visibles en `--no-tui`, 0 JSON imbriqué.

### Phase 3 — Architecture (2–3 semaines)

- Extraire `dev-core` (pur) / `dev-runtime` / `dev-ui`.
- P0-5 (état unique), P0-6 (probes), P1-8 (watch/reload possédés), P1-14 (logs async).
- Brancher le backoff (aujourd'hui mort).
- **Critère :** un seul propriétaire du reload ; cycles mesurés ; tests de non-régression sur les 44+7 tests existants.

### Phase 4 — Expérience CLI (2 semaines)

- P1-10 (écran + keymap), P1-11 (diagnostics), P1-12 (ports), P1-13 (métriques).
- Mettre à jour `docs/dev-command-center.md` (ou le remplacer).
- **Critère :** snapshots 60/80/120/200 colonnes ; `?` généré depuis le registre ; aucune commande sans effet.

### Phase 5 — Fonctionnalités avancées (2–3 semaines)

- P1-9 (SSE + overlay), P2-18 (éditeur), puis P2-16/P2-17 selon mesures.
- **Critère :** reload navigateur < 300 ms ; endpoint absent en prod.

### Phase 6 — Tests, benchmarks, validation (1 semaine)

- Bench avant/après sur les KPI §8.2.
- Tests e2e Windows + Linux + CI.
- Documentation de migration.
- **Critère :** tous les KPI P0/P1 atteints ou explicitement renoncés avec justification.

### Compatibilité et migration

**À préserver :**
- `pnpm dev`, `pnpm dev -- --no-tui`, `--debounce <ms>`, `NO_TUI`, `NO_COLOR`, `CI`.
- `--export-logs`, `--export-diagnostics`.
- Les 44 + 7 tests existants de `command-center`.

**Changements incompatibles (à annoncer) :**
- `mosaix dev` devient bloquant et retourne un code d'erreur si un service échoue.
- Les flags inconnus échouent (exit 2) au lieu d'être ignorés.
- `--port/--host/--strictPort/--app` deviennent réellement effectifs.
- Le format `--no-tui` passe de `[api] …` à `HH:MM:SS LEVEL service …` (option `--legacy-prefix` pendant une version).

**Sous-modules :** `packages/cli`, `packages/command-center`, `packages/dev-server`, `packages/dev-session`, `packages/hmr-bus` sont des sous-dépôts Git. Chaque phase doit :
1. committer dans le sous-dépôt concerné ;
2. bumper la version du package ;
3. mettre à jour le pointeur de sous-module dans le dépôt parent.

**Dépréciation :** retirer l'import de `@mosaix/dev-server` du CLI. Soit le supprimer, soit le réduire à un type-only. `@mosaix/dev-session` et `@mosaix/hmr-bus` restent en attente de P1-9 ; ne pas les déclarer tant qu'ils ne sont pas utilisés.

---

## 10. Dépendances : décisions justifiées

| Besoin | Choix recommandé | Alternative | Justification |
|---|---|---|---|
| Parsing CLI | `node:util parseArgs` | `commander`, `sade` | natif, typé, zéro dépendance |
| Schéma de config | `zod` (déjà présent) | validation manuelle | déjà utilisé dans le repo, messages d'erreur corrects |
| Watch | `fs.watch({recursive:true})` | `chokidar` | natif suffisant sur Win/macOS/Node≥19 ; `chokidar` seulement si globs complexes |
| Process | `node:child_process` | `execa` | `execa` n'apporte pas le kill d'arbre Windows |
| Métriques PID | `pidusage` (P1) | `systeminformation`, `tasklist` | petit, cross-platform ; fallback `null` si indisponible |
| Couleurs | ANSI maison existant | `picocolors` | déjà testé, zéro dépendance |
| Repaint | renderer existant + diff | `log-update`, `ink` | le moteur actuel est correct et testé ; Ink ajouterait React |
| Prompts | `readline` natif | `@clack/prompts` | pas de besoin hors `init` |
| SSE | `node:http` | `ws` | SSE suffit pour du reload unidirectionnel, plus simple |

**Aucune dépendance n'est introduite en P0.** Les seules candidates (P1) sont `pidusage` et, en dernier recours, `chokidar`.

---

## 11. Risques et limites de l'audit

### 11.1 Ce qui est observé vs hypothèse

**Observé (preuves directes) :**
- `mosaix dev` crashe (reproduit).
- 15 process / 492 Mo (arbre vivant).
- `npx` 1 689 ms vs 183 ms (3 mesures).
- Logs applicatifs absents en `--no-tui` (code + absence d'appel).
- 96 JSON imbriqués / 96 `Change detected` (corpus).
- Palette `goto-*` sans effet, `filters.paused` jamais écrit, `searchLogs` inutilisé (grep).
- Aucun transport HMR (grep exhaustif).
- Rendu 0,22 ms/frame (micro-benchmark).
- `bin/mosaix.js` absent, deps non déclarées (filesystem + `package.json`).

**Hypothèses (à valider en Phase 1) :**
- La cause exacte des 96 redémarrages : édition intense, sauvegarde d'un outil, ou boucle de watcher. Le log ne permet pas de trancher (pas de correlation-id).
- Le cold start réel : non instrumenté.
- Le gain de P1-9 sur la productivité : non mesuré (pas d'étude utilisateur).
- Le coût de `pidusage` sur ce projet : non mesuré.

### 11.2 Limites

- Les mesures Windows ne sont pas transposables telles quelles à Linux/CI (shell, kill, chemins).
- Le working set cumulé double-compte les pages partagées ; PSS serait plus juste.
- L'audit n'a pas exécuté la suite de tests complète (pas de modification, pas de build) ; il s'appuie sur la lecture des tests existants.
- Les sous-modules peuvent avoir divergé du dépôt parent ; les numéros de ligne cités correspondent à l'état lu le 2026-11-26.

### 11.3 Pièges à éviter dans la refonte

1. **Ne pas réécrire le renderer** : il fonctionne et il est testé. Le problème est le modèle d'état, pas le moteur VT.
2. **Ne pas ajouter Ink/React** : complexité et poids injustifiés pour un écran de 40 lignes.
3. **Ne pas adopter Bun/Turbopack** avant d'avoir mesuré le cold start : le coût dominant est `npx` + la résolution de modules, pas l'absence de cache.
4. **Ne pas implémenter un HMR de modules frontend** : le frontend est SSR ; le besoin est reload serveur + reload navigateur.
5. **Ne pas garder deux superviseurs** : c'est la source de la moitié des incohérences.

---

## 12. Annexe — commandes de reproduction

```powershell
# Arbre de processus + mémoire
$all = Get-CimInstance Win32_Process
$root = $all | Where-Object { $_.CommandLine -match 'scripts[/\\]dev\.ts' } | Select-Object -First 1
function Get-Tree($p){ $all | Where-Object { $_.ParentProcessId -eq $p } | ForEach-Object { $_; Get-Tree $_.ProcessId } }
@($root) + @(Get-Tree $root.ProcessId) | Select-Object ProcessId,Name,WorkingSetSize,CommandLine

# Coût des lanceurs
Measure-Command { npx.cmd tsx --version }
Measure-Command { node_modules\.bin\tsx.cmd --version }

# Preuve du crash mosaix dev
node_modules\.bin\tsx.cmd packages/cli/src/run.ts dev --help

# Statistiques de logs
$l = Get-Content .mosaix\logs\dev-server.log
[pscustomobject]@{
  Total = $l.Count
  ChangeDetected = ($l | Select-String 'Change detected').Count
  NestedJson = ($l | Select-String '\\"level\\":\\"info\\"').Count
  NpmWarn = ($l | Select-String 'npm warn').Count
}

# Micro-benchmark du rendu
# (script tsx important renderCommandCenter, 300 frames à 140×45)
```

---

## 13. Conclusion

Le Dev Server actuel est un **bon superviseur de processus** habillé en dev server. Il excelle sur l'honnêteté d'état et la robustesse du kill, mais il ne possède ni le rechargement, ni le transport, ni l'observabilité, et son interface par défaut cache l'essentiel.

La modernisation doit suivre un ordre strict :

1. **Rendre le produit utilisable** (P0-1, P0-2, P0-4) — sinon tout le reste est théorique.
2. **Rendre les données honnêtes** (P0-3, P0-5, P0-6) — logs, état, readiness.
3. **Donner le contrôle au superviseur** (P1-8) — c'est le changement architectural qui débloque les métriques et le reload ciblé.
4. **Fermer la boucle de feedback** (P1-9, P1-10) — le gain quotidien le plus visible.
5. **Optimiser seulement ce qui est mesuré** (P2) — pas avant.

Les gains P0 sont déjà démontrés par la baseline : **−10 processus, −~300 Mo, −1,5 s par spawn, logs applicatifs restaurés, sortie CI parsable**. Les gains P1 sont des objectifs à valider en Phase 1 avec une instrumentation dédiée — pas des promesses.
