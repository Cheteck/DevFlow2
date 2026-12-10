# Audit — scripts, dépendances et configuration de dev

**Tâche** : `t_1981acb5` · **Date** : 2026-11-27 · **Périmètre** : racine `E:\Projets\devflow`, `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tsconfig*.json`, `vitest.config.ts`, `eslint.config.mjs`, `.env`/`.env.example`, `scripts/*`, `packages/{cli,command-center,server,core}/src`.

**Méthode** : lecture seule des fichiers + commandes de diagnostic non destructives. **Aucun fichier source du dépôt n'a été modifié** (les seuls fichiers écrits sont des sondes dans le scratch Hermes, hors dépôt). Les valeurs secrètes de `.env` ne sont jamais reproduites ici.

**Environnement observé** : Windows 10, Node `v26.12.1`, pnpm `9.15.4`, `packageManager: pnpm@9.15.4` (`package.json:7`), **aucun champ `engines`**. PostgreSQL (5432) et Redis (6379) écoutent localement au moment de l'audit.

---

## 1. Synthèse — chaîne de blocage de `pnpm dev`

| # | Statut | Gravité | Cause racine | Preuve |
|---|---|---|---|---|
| C1 | **[FAIT]** | Critique | `spawn EINVAL` : le superviseur lance un `.cmd` absolu sans shell | `.mosaix/logs/repro-plain-stdout.log:29-30`, sonde `spawn` reproduite |
| C2 | **[FAIT]** | Critique | `ServiceNotInstalledError` au boot serveur, avant même l'écoute HTTP | log de sonde `src/start.ts` (sortie ci-dessous) |
| C3 | **[FAIT]** | Critique | `pnpm mosaix migrate` (remède indiqué par le boot) échoue : `@mosaix/dev-server` non déclaré | sortie de `pnpm mosaix migrate --help` |
| C4 | **[FAIT]** | Majeure | Historique de migrations en attente / dérive de checksum dans `dev-out.log` | `dev-out.log:19, 131-157` |
| C5 | **[FAIT]** | Majeure | `SATIM_WEBHOOK_SECRET` documenté mais absent du schéma (check:env échoue en mode strict) | `pnpm check:env` → WARN |
| C6 | **[FAIT]** | Majeure | Contradiction de driver DB : commentaire `sqlite` par défaut, `.env.example` force PostgreSQL | `.env.example:51, 57-63` |
| C7 | **[FAIT]** | Mineure | Alias Vitest `@mosaix/workbench` écrit comme chaîne regex → jamais appliqué | `vitest.config.ts:75` |
| C8 | **[FAIT]** | Mineure | Double définition des workspaces (`package.json` vs `pnpm-workspace.yaml`) | `package.json:8-15`, `pnpm-workspace.yaml:1-8` |
| C9 | **[FAIT]** | Mineure | `start.js` syntaxiquement invalide et orphelin | `start.js:1` |
| C10 | **[FAIT]** | Mineure | Scripts `release:*` non portables / tag vide | `package.json:59-61` |
| R1 | **[RISQUE]** | Majeure | `@eslint/js@10` (peer `eslint ^10`) face à `eslint@9` installé | `pnpm-lock.yaml:2999-3006` |
| R2 | **[RISQUE]** | Majeure | Override global `tinypool: ^2.1.2` force 2.2.0 dans Vitest 1/2/3 | `package.json:128-131`, `pnpm-lock.yaml:8, 6961, 6994, 7032` |
| R3 | **[RISQUE]** | Mineure | `@types/node ^22` alors que le runtime est Node 26 ; pas de garde `engines` | `package.json:68`, absence de `engines` |

**Ordre de correction recommandé** : C1 → C2 → C3 → C4 → C5/C6 → C7… (ne pas empiler les correctifs : rejouer le loop après chacun).

---

## 2. Causes racines détaillées

### C1 — `spawn EINVAL` sur API et MCP **[FAIT, critique]**

Extrait du log de reproduction du superviseur (`.mosaix/logs/repro-plain-stdout.log:28-30`) :

```
[watch] Watching .env, .env.local (debounce 300 ms)
[api] Process spawn failed: spawn EINVAL
[mcp] Process spawn failed: spawn EINVAL
```

`.mosaix/logs/repro-export-diagnostics.json:17,32` confirme `lastError: "spawn EINVAL"` pour les deux services, état `CRASHED`, `pid: null`, `restarts: 0`.

Origine — `scripts/dev.ts:45-46` :

```ts
const tsxBin = path.join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
```

`packages/command-center/src/process-manager.ts:253-260` décide d'utiliser un shell **uniquement si la commande ne contient aucun séparateur de chemin** :

```ts
const needsShell =
  process.platform === "win32" &&
  !/[/\\]/.test(this.opts.command) &&
  !/\.exe$/i.test(this.opts.command);
```

Or `tsxBin` est un chemin absolu se terminant par `.cmd` : `needsShell = false`, `spawn()` est appelé directement (`process-manager.ts:269-275`) avec `shell: false`. Node ne peut pas exécuter un `.cmd` sans shell sur Windows.

**Vérification indépendante** : sonde `spawn('E:\Projets\devflow\node_modules\.bin\tsx.cmd', ['--version'])` → `Error: spawn EINVAL` (reproduit exactement le symptôme, hors dépôt).

**Correctif recommandé** (deux options, une seule à retenir) :
1. **Préféré (DIP)** — dans `scripts/dev.ts`, supprimer la dépendance au `.cmd` : `apiCommand: process.execPath`, `apiArgs: [path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs"), "src/start.ts"]` (de même pour MCP avec `packages/mcp/src/stdio-server.ts`). Le binaire `tsx` déclare bien `bin: ./dist/cli.mjs` (`node_modules/tsx/package.json:25`).
2. **Alternatif** — étendre `needsShell` dans `process-manager.ts`_aux extensions `.cmd`/`.bat`, en citant la commande lors de la concaténation (`"E:\path with space\tsx.cmd" "src/start.ts"`).

### C2 — `ServiceNotInstalledError` au démarrage du serveur **[FAIT, critique, masqué par C1]**

Commande : `pnpm exec tsx src/start.ts` → code de sortie 1. Sortie (`C:\Users\HP\AppData\Local\hermes\cache\scratch\start-probe.log:33-54`) :

```
ServiceNotInstalledError: installation incomplete — missing canonical services:
events, eventStore, eventSchemas, permissions, authorization, capabilities
    at KernelContext.getService (packages/core/src/kernel-module.ts:148:15)
    at createMinimalKernelContext (packages/server/src/start-mosaix.ts:36:32)
    at startMosaix (packages/server/src/start-mosaix.ts:158:25)
    at async <anonymous> (src/start.ts:5:16)
```

`packages/server/src/start-mosaix.ts:35-42` :

```ts
const permissionRegistry = new PermissionRegistry();
const eventStore = context.getService("eventStore") ?? new EventStore();
```

`packages/core/src/kernel-module.ts:143-151` : `getService()` lève une exception dès qu'un nom canonique est demandé alors qu'**aucun** service canonique n'est enregistré. Le `?? new EventStore()` n'est donc jamais atteint. De plus, `EventSchemaRegistry` est importé en `start-mosaix.ts:19` mais le service `eventSchemas` n'est jamais enregistré — la liste des manquants le confirme.

**Correctif recommandé** : ne pas appeler `getService()` avant enregistrement ; utiliser directement `const eventStore = new EventStore();` puis `context.setService("eventSchemas", new EventSchemaRegistry());` avant `setService("events", …)`. Vérifier ensuite `pnpm exec tsx src/start.ts` jusqu'à l'écoute sur le port.

### C3 — CLI `mosaix` cassé : dépendance workspace manquante **[FAIT, critique]**

Commande : `pnpm mosaix migrate --help` →

```
Error [ERR_MODULE_NOT_FOUND]: Cannot find package '@mosaix/dev-server'
  imported from E:\Projets\devflow\packages\cli\src\dev-server\cli-adapter.ts
  at resolveTsPathsSync (…/tsx/dist/register-…mjs)
```

- Import : `packages/cli/src/dev-server/cli-adapter.ts:323` (`tsxBin` + `@mosaix/dev-server`).
- `packages/cli/package.json:17-34` ne déclare **pas** `@mosaix/dev-server` (présents : adapters, conformance, config, contracts, core, database, mcp, migrations, ports-database, schemas, types, setup-*, open).
- `pnpm-lock.yaml` ne contient aucune entrée `'@mosaix/dev-server'` dans l'importateur `packages/cli` ; `node_modules/@mosaix/dev-server` n'existe pas à la racine.
- Le paquet existe pourtant : `packages/dev-server/package.json:2` → `"name": "@mosaix/dev-server"`, `dist/index.js` présent.

**Impact** : le boot demande explicitement `pnpm mosaix migrate` (cf. C4), mais cette commande est inutilisable. C'est une dépendance manquante prouvée, pas un simple avertissement.

**Correctif recommandé** : ajouter `"@mosaix/dev-server": "workspace:*"` aux `dependencies` de `packages/cli/package.json`, puis régénérer le lockfile avec `pnpm install` (ou `pnpm install --lockfile-only`) et rejouer `pnpm mosaix migrate --help`.

### C4 — Migrations et checksums : état historique **[FAIT (historique), à re-vérifier après C3]**

`dev-out.log` (octobre, ancien chemin `D:\Téléchargements\devflow`) montre trois familles d'erreurs :

- `dev-out.log:19` — `[boot] database not migrated (1 pending: portfolio.catalog.v1.004_harden_data_integrity). Run "pnpm mosaix migrate" first`
- `dev-out.log:69, 86, 120` — 8 puis 2 puis 1 migrations en attente (beam, spaces, commerce).
- `dev-out.log:131-157` — `MigrationChecksumError: Migration "commerce.shop.v1.003_harden_commerce" was modified after being applied`.

PostgreSQL et Redis répondent désormais, mais l'état réel des migrations n'a **pas pu être vérifié** car C3 bloque le CLI. À traiter après C3 : `pnpm mosaix migrate`, puis, seulement si la dérive de checksum est confirmée et voulue, `pnpm migration:checksums` (script qui réécrit les fichiers — à valider avant exécution). Ne pas corriger les checksums à l'aveugle.

Ancien log `dev-smoke-err.log:5` (`ERR_MODULE_NOT_FOUND: @mosaix/command-center`, chemin `D:\Téléchargements\devflow`) : **résolu** dans l'environnement courant (`node_modules/@mosaix/command-center` → `packages/command-center`) ; cité pour éviter un faux positif.

### C5 — Variable d'environnement documentée mais absente du schéma **[FAIT, majeur]**

`pnpm check:env` renvoie :

```
[check:env] WARN stale keys in .env.example (not in schema): SATIM_WEBHOOK_SECRET
[check:env] OK — 53 schema keys documented in .env.example.
```

- `.env.example:85` : `SATIM_WEBHOOK_SECRET=dev_satim_webhook_01`
- `.env` : la clé est bien présente (valeur non reproduite ici).
- `packages/core/src/env/env.schema.ts:115-120` : `PSP_WEBHOOK_SECRET`, `SATIM_GATEWAY_URL`, `SATIM_TERMINAL_ID`, `MOSAIX_PUBLIC_BASE_URL`, `MOSAIX_CDN_SECRET`, `MOSAIX_CDN_BASE_URL` — **pas** de `SATIM_WEBHOOK_SECRET`.
- `scripts/check-env.ts:38-47` : simple `console.warn` pour les clés obsolètes ; la dérive peut donc passer en CI si le warning est ignoré. Le schéma utilise `.passthrough()` (`env.schema.ts:141`) : la clé est silencieusement acceptée à l'exécution.

**Correctif recommandé** : ajouter `SATIM_WEBHOOK_SECRET: emptyAsUnset(z.string().min(16).optional())` au schéma si la clé est réellement consommée, sinon la retirer de `.env.example` et de `.env`. Rendre `check:env` strict sur les clés obsolètes si la synchronisation doit être garantie.

### C6 — Contradiction de configuration DB **[FAIT, majeur]**

`.env.example:57-63` annonce :

```
# ... Defaults to `sqlite` when unset.
#DB_CONNECTION=sqlite
#DB_DATABASE=data/mosaix.sqlite
```

Mais `.env.example:51` et le `.env` actif définissent `MOSAIX_DATABASE_URL=postgresql://…`, et aucun `DB_CONNECTION` n'est positionné. `packages/core/src/env/env.schema.ts:228-237` déduit le driver de l'URL : `resolvedDbConnection = "pgsql"`. Résultat : un `pnpm dev` « local » utilisateur démarre en PostgreSQL et exige Docker + migrations, contrairement au commentaire.

**Correctif recommandé** : expliciter `DB_CONNECTION` dans `.env.example` (soit `sqlite` avec URL commentée pour un démarrage sans Docker, soit `pgsql` avec prérequis Docker documentés), et aligner le commentaire sur le comportement réel du schéma.

### C7 — Alias Vitest inopérant **[FAIT, mineur]**

`vitest.config.ts:74-75` :

```ts
{ find: /^@mosaix\/workbench\/(.+)$/, replacement: path.resolve(__dirname, "./src/workbench/$1") },
{ find: "^@mosaix/workbench$", replacement: path.resolve(__dirname, "./src/workbench/index.ts") },
```

Dans `resolve.alias` de Vite/Vitest, une chaîne est comparée littéralement ; la regex littérale `^…$` ne correspondra jamais. L'import nu `@mosaix/workbench` n'est donc pas résolu par Vitest (les sous-imports, eux, fonctionnent via la RegExp).

**Correctif** : `{ find: /^@mosaix\/workbench$/, replacement: … }`.

### C8 — Workspaces définis deux fois **[FAIT, mineur]**

`package.json:8-15` contient un champ `workspaces` (terminologie npm/yarn) avec 6 motifs, tandis que `pnpm-workspace.yaml:1-8` en contient 7 — `src/workbench` n'existe que dans le YAML. pnpm lit le YAML et ignore le champ JSON, donc l'effet est nul aujourd'hui, mais la source de vérité est ambiguë et un outil npm/yarn verrait une appartenance différente. **Correctif** : supprimer le champ `workspaces` de `package.json` (pnpm est le gestionnaire déclaré) ou générer les deux depuis une seule source.

### C9 — `start.js` invalide et orphelin **[FAIT, mineur]**

`start.js:1` contient des échappements `\ ` à la place de guillemets :

```js
var http = require(\ http\); var PORT = process.env.PORT || 3000; …
```

Aucun script de `package.json` ne référence ce fichier (`start` et `serve` utilisent `tsx src/start.ts`). tout `node start.js` échoue immédiatement. **Correctif** : supprimer le fichier (suppression à valider explicitement, cf. constitution §1.4) ou le remplacer par un simple `import("./src/start.ts")` — sans duplication de logique de serveur.

### C10 — Scripts de release non portables **[FAIT, mineur]**

- `package.json:60` — `release:verdaccio:start` pointe sur `L:/Dev-Setup/PackMan-Infra/scripts/start-verdaccio.ps1` : chemin absolu propre à une machine, indisponible ailleurs.
- `package.json:59` — `release:publish:tag` : `node scripts/release-on-tag.mjs --tag=` (valeur vide). À vérifier contre `scripts/release-on-tag.mjs` avant publication.

**Correctif** : chemin relatif au dépôt ou variable d'environnement ; valeur de tag explicite (`--tag=<version>`).

---

## 3. Dépendances et versions

### R1 — `@eslint/js` 10 vs `eslint` 9 **[RISQUE, majeur]**

`package.json:66` → `"@eslint/js": "^10.0.1"`, `package.json:72` → `"eslint": "^9.0.0"`. Installés : `@eslint/js 10.0.1`, `eslint 9.39.5`. Le lockfile (`pnpm-lock.yaml:2999-3006`) déclare `peerDependencies: eslint: ^10.0.0`, marqué **optional** — l'installation ne casse donc pas, mais `eslint.config.mjs:1` importe `js` depuis `@eslint/js` et une montée de version majeure peut introduire des règles inconnues d'ESLint 9. Vérification partielle : `pnpm exec eslint scripts/dev.ts` passe sans erreur → risque, pas échec prouvé.

**Correctif** : aligner sur `"@eslint/js": "^9.39.5"` (ou migrer ESLint vers 10 en bloc, avec `typescript-eslint` déjà compatible `^8 || ^9 || ^10`).

### R2 — Override `tinypool` global **[RISQUE, majeur]**

`package.json:128-131` :

```json
"pnpm": { "overrides": { "tinypool": "^2.1.2" } }
```

Le lockfile résout `tinypool: 2.2.0` aussi bien pour `vitest@1.6.1` (`pnpm-lock.yaml:6961`) et `vitest@2.1.9` (`6994`) que pour les trois variantes de `vitest@3.2.7` (`7032, 7073, 7114`). Vitest 1 et 2 attendaient une version majeure antérieure de `tinypool` : l'API du pool de workers a changé. Le `pnpm test` principal (Vitest 3) n'a pas été rejoué ici ; aucune erreur n'est donc prouvée, mais le risque d'instabilité des suites anciennes est réel.

**Correctif** : supprimer l'override global (laisser chaque Vitest résoudre sa version), ou le limiter à `vitest@3` via une clé d'override ciblée ; parallèlement uniformiser les `vitest` des paquets à `^3.2.7` pour réduire les 3 versions présentes dans le lockfile.

### R3 — Node 26 sans garde **[RISQUE, mineur]**

Aucun `engines` dans `package.json`, alors que : `@types/node ^22` (`package.json:68`), `@eslint/js@10` exige `^20.19 || ^22.13 || >=24`, `rimraf@6` exige `20 || >=22`, et le runtime observé est Node `26.12.1`. Les types `@types/node` ne décrivent pas les API Node 26 utilisées éventuellement.

**Correctif** : ajouter `"engines": { "node": ">=20.19.0 <27" }` et soit piner Node 22 en CI, soit relever `@types/node` vers la version correspondant au Node cible.

### Vérifications négatives (pas de défaut trouvé)

- **150 `package.json` analysés** : tous les fichiers cibles de scripts locaux existent. Les trois « misses » initiaux étaient des artefacts de regex (`tsconfig.build.json` coupé en `tsconfig.build.js`) et un glob `tests/**/*.test.mjs`.
- **Dépendances workspace** : tous les `workspace:*` de la racine correspondent à des lien(s) présents dans `pnpm-lock.yaml` (ex. `packages/adapters/*`, `packages/ports/*`) et à des liens effectifs dans `node_modules`.
- **`.env`** : toutes les clés attendues par `.env.example` y sont présentes et non vides. Aucune valeur secrète n'est reproduite dans ce rapport.
- **`check:env`** : 53 clés du schéma documentées (hors la clé obsolète C5).

---

## 4. Principes SOLID — lecture des causes racines

| Principe | Verdict | Détail |
|---|---|---|
| **SRP** | **[RISQUE]** | `scripts/dev.ts` cumule supervision, configuration des logs, parsing des flags et export diagnostics (128 lignes). acceptable pour un point d'entrée, mais candidat à une extraction si les exports grandissent. |
| **OCP** | **[FAIT]** | `process-manager.ts:253-256` encode une heuristique d'extension (`!/.exe$/`). Ajouter `.cmd`/`.bat` (ou tout futur lanceur Windows) exige de modifier le cœur du gestionnaire au lieu d'étendre une stratégie de lancement. |
| **LSP** | Non applicable | Aucun contrat de type/substitution en jeu dans ces causes racines ; aucune violation prouvée. |
| **ISP** | Non applicable | Aucune interface surchargée mise en cause ; aucune violation prouvée. |
| **DIP** | **[FAIT]** | Deux dépendances concrètes directives : `scripts/dev.ts:46` sur `node_modules/.bin/tsx.cmd` au lieu d'une commande injectée (`process.execPath` + CLI tsx) ; `packages/server/src/start-mosaix.ts:36` appelle `getService("eventStore")` sur un conteneur encore vide, couplant l'ordre d'enregistrement au code d'appel au lieu de passer l'instance construite. |

---

## 5. Preuves reproductibles

```bash
# versions
node --version                       # v26.12.1
pnpm --version                       # 9.15.4

# reproduction du blocage principal (sortie témoin dans .mosaix/logs/)
pnpm dev                             # [api]/[mcp] Process spawn failed: spawn EINVAL

# sonde isolée du même défaut (hors dépôt)
node C:/Users/HP/AppData/Local/hermes/cache/scratch/spawn-probe.cjs   # spawn EINVAL

# deuxième blocker, masqué par le premier
pnpm exec tsx src/start.ts           # exit 1, ServiceNotInstalledError (eventStore)

# troisième blocker
pnpm mosaix migrate --help           # ERR_MODULE_NOT_FOUND @mosaix/dev-server

# convergence env
pnpm check:env                       # WARN SATIM_WEBHOOK_SECRET

# ports locaux
netstat -ano | grep -E ':5432|:6379' # LISTENING
```

---

## 6. Pistes de travail pour la carte de correction (non appliquées ici)

1. `scripts/dev.ts` / `packages/command-center/src/process-manager.ts` — supprimer le `.cmd` direct (C1), ajouter un test de régression `spawn` sur Windows.
2. `packages/server/src/start-mosaix.ts:35-42` — enregistrer `eventStore` sans `getService()` et ajouter `eventSchemas` (C2).
3. `packages/cli/package.json` — déclarer `@mosaix/dev-server: workspace:*` + lockfile (C3).
4. Après 1-3 : `pnpm mosaix migrate` puis `pnpm dev`, vérifier `[api] RUNNING` et `curl localhost:3000` (C4).
5. Alignements env/versions (C5, C6, R1, R2, R3) et nettoyages config (C7-C10).
