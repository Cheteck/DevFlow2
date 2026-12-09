# Audit architectural Mosaix & gouvernance ESLint — rapport final

> Mission : cartographier l'architecture réelle de Mosaix, auditer la
> configuration ESLint existante, puis la remplacer par un mécanisme
> d'application des frontières fondé sur **l'identité des packages**
> (plugin interne `@mosaix/eslint-plugin`, `tools/eslint/`).
>
> L'arbre de travail a évolué pendant l'audit (travail concurrent dans
> plusieurs submodules, ex. suppression du QueryBuilder de
> `@mosaix/ports-database`). Les chiffres ci-dessous sont un instantané
> daté de la passe finale ; les mécanismes, eux, sont indépendants de
> l'instantané.

## 1. Cartographie architecturale réelle

150 packages workspace (58 top-level + 46 adapters + 26 ports + 14 apps BAC
+ 6 plugins), **0 cycle** dans les dépendances déclarées
(`package.json`), 0 dépendance déclarée orpheline.

| Couche réelle | Packages | Responsabilité établie (manifestes + barrels) |
|---|---|---|
| **foundation** | `types` (41 consommateurs), `schemas`, `infrastructure-contracts`, `setup-contracts`, `support` (13) | Primitives TS, schémas Zod, vocabulaire de composition, garde runtime `InMemoryGuard`. Zéro dépendance interne (hors `zod`). |
| **contracts** | `contracts` (40), `navigation` | Contrats domaine canoniques (BAC, capabilities, experiences, themes). Dépend de `types` + exception type-only → `ports-logging`. |
| **port** | 26 × `packages/ports/*` | Interfaces pures par capacité (database, cache, identity-store…). 22 sans dépendance ; 4 ports auth → `contracts`. |
| **utility** | `static-assets`, `http-security`, `cache`, `filesystem`, `image-processing`, `ui-runtime`, `ui` (`@ijideals/ui`) | Façades/utilitaires (serving statique, headers OWASP, CacheService sur port, Sharp, design system). |
| **capability** | `otp`, `intelligence`, `access-control`, `analytics`, `feed-engine`, `mobile-bridge`, `payments` | Services à capacité définissant leurs **propres ports internes** (d'où des adapters qui en dépendent sans violer l'esprit port/adapter). |
| **primitive** | 24 packages dont `core`, `container`, `config`, `database`, `orm`, `http`, `events`, `migrations`, `plugin-engine`, `auth`, `security`, `theme`, `experience-engine`, `mcp`, `api-runtime`, `bac-runtime`, `foundation`, `shell-renderer`… | Runtime framework. Recouvrements internes assumés : `core` contient aussi config-loader, event-bus, database-resolver parallèles aux packages dédiés. |
| **adapter** | 46 × `packages/adapters/*` | Implémentent le port visé (+ext. propre : `pg`, `ioredis`, `@aws-sdk/*`…). **Aucun** ne dépend d'une primitive (sauf exceptions documentées §5). |
| **runtime-entry** | `packages/server` (`@mosaix/server`, exports `dist`) | Moteur HTTP du framework : compose `createServerKernel`, `api-runtime`, `ShellModule` fourni par le projet. Ne connaît jamais `src/shell` (vérifié). |
| **dev-tooling** | `cli`, `dev-server`, `dev-session`, `conformance`, `command-center`, `hmr-bus`, `reload-planner`, `scaffolding`, `setup-engine`, `setup-core`, `create-mosaix-platform` | Outils et composition roots d'outillage (le CLI déclare 20 dépendances internes, dont les adapters database). |
| **sdk** | `sdk` | Façade applicative des BAC : ré-exporte `Container`, HTTP, **ORM** (`Model`, traits, `Seeder`, `Factory`, `hasMany` — instantané d'audit), `WorkflowEngine`. *Erratum en cours de session : un refactor concurrent a depuis retiré ces ré-exports ORM du SDK (commit submodule `4746fc3`) ; la politique `restrictedImports` reste en place si la façade réapparaît.* |
| **project-shell** | `src/shell/**` (97 fichiers), `bootstrap/**`, `src/start.ts` | **Vrai composition root du projet** : branche les adapters DB/identity/featureflags/auth/secrets, SSR, migrations registry. `bootstrap/app.ts` est un second composition root (ordre env→security→db→migrations). |
| **server (projet)** | `src/server/**` (65 fichiers) | Wiring historique : `bac-wiring`, `api-dispatcher`, routes. Consomme les contrats publics BAC. **Cycle bidirectionnel réel avec `src/shell`** (49 imports server→shell, shell→server dans `http-pipeline`) : un seul graphe projet, frontière constitutionnelle non matérialisée dans le code. |
| **apps BAC** (14) | `apps/<bac>/src/{domain,application,infrastructure,presentation,composition-root.ts,index.ts}` | Bounded contexts `@ijideals/*`. `experience-manager` n'a pas de `package.json`. `subscription` n'a ni `sdk` ni `http` (anomalie de pattern). |
| **plugins** (6) | `plugins/*` (`@mosaix-plugin/*`) | Packages autonomes consommés par leur BAC hôte (commerce ×5, solara ×1), zéro import `@mosaix/*` aujourd'hui. |
| **legacy** | `bacs/payment-processing` (+ 4 bacs de test) | Hors workspace pnpm ; structure propre (routes/, src/infrastructure). |
| **exempté** | `scripts/**`, `tests/**`, `tools/**` | Outillage dev et tests : imports profonds légitimes, hors matrice (toujours soumis aux règles drivers/InMemory). |

Persistance (point d'attention de la mission, ADR-0006) :
`DatabasePort.query/execute(sql)` **est** le contrat public officiel ;
`@mosaix/orm` (QueryBuilder+Repository) et les QueryBuilders de
`ports-database` y délèguent en SQL string. Les seuls drivers réels sont
`pg` (uniquement `adapter-database-postgres`) et `node:sqlite`
(uniquement `adapter-database-sqlite`) en code TS de production.
Quatre systèmes de génération SQL coexistent historiquement (ORM maison,
builders du port — supprimés pendant l'audit —, AST `database/sql` ADR-0042
sans consommateur prod, grammars migrations).

## 2. Matrice des dépendances (appliquée par `mosaix/element-types`)

Source de vérité exécutable : `tools/eslint/architecture-data.mjs`
(`MATRIX`, `PACKAGE_TYPES`, `EXCEPTIONS`). Résumé (→ autorisé ; même
package et même BAC toujours libres ; le même type est toujours autorisé) :

| De ↓ / Vers → | Autorisé |
|---|---|
| foundation | foundation |
| contracts | foundation, contracts (+ exception type-only → ports-logging) |
| port | foundation, contracts, port |
| utility | foundation, contracts, port, utility |
| capability | foundation, contracts, port, utility, capability (+ exception intelligence→primitive) |
| primitive | foundation, contracts, port, utility, capability, primitive |
| adapter | foundation, contracts, port, adapter, capability (+ exceptions migrations ciblées) |
| sdk | foundation, contracts, port, primitive |
| runtime-entry | foundation, contracts, port, utility, capability, primitive |
| dev-tooling | tout le framework (foundation…runtime-entry, adapter, sdk) — **jamais** les zones projet (`src/shell`, `src/server`, `bootstrap`) |
| server (`src/server`) | tout le framework + `app-public` (composition-root/index) + `project-shell` (cycle documenté) |
| project-shell (`src/shell`, `bootstrap`) | tout le framework + `app-public` + `server` (cycle documenté) |
| app-domain | foundation, contracts, **port** (DIP entrante), sdk, utility, capability |
| app-application | idem + app-domain (même BAC) |
| app-infrastructure | app-domain/application (même BAC), foundation, contracts, port, utility, capability, primitive, adapter, sdk, plugin |
| app-public (composition-root.ts, index.ts) | tout le framework + app-* (même BAC) |
| app-general | framework courant + sdk/plugin + app-general/app-public (même BAC) |
| plugin | foundation, contracts, sdk |
| legacy-bac (`bacs/**`) | tout le framework |

Règles transverses, indépendantes de la matrice :

- **Import profond interdit** : sous-chemin bare non déclaré dans les
  `exports` du package cible, ou relatif sortant du package propriétaire
  vers l'intérieur d'un autre package (hors entrées publiques
  `composition-root`/`index` depuis les zones projet).
- **Inter-BAC interdit** : tout import d'un BAC vers un autre BAC
  (y compris son entrée publique) — via Kernel/capacités/événements.
- **Façade SDK encadrée** : les noms ORM ré-exportés par `@mosaix/sdk`
  (`Model`, `SoftDeleteTrait`, `TimestampableTrait`, `applyTraits`,
  `Seeder`, `Factory`, `hasMany`) sont interdits en
  domain/application (`restrictedImports`) : importer l'ORM en domaine
  reste interdit directement (`@mosaix/orm` = primitive) comme via la façade.
- **Package workspace inconnu** (`@mosaix/*` absent de l'index :
  dépendance fantôme ou submodule non initialisé) = erreur explicite,
  jamais silence.

## 3. Rapport d'audit — configuration ESLint initiale

| # | Constat | Preuve |
|---|---|---|
| 1 | `boundaries/element-types` **fonctionnellement inerte** : visitor limité à `ImportDeclaration` (ni dynamique, ni `require()`, ni ré-export), resolver par défaut incapable de résoudre les relatifs `.js`→`.ts` (convention NodeNext du repo) ni les bare `@mosaix/*` (exports `src/*.ts` ou `node_modules/dist` externe ; en CI le lint précède le build). | Sondes parquet : 0 erreur sur violations volontaires ; lint complet baseline : **0 violation boundaries / 1677 fichiers** ; appels directs au resolver : `undefined` partout. |
| 2 | 28 packages top-level + `src/shell`, `bootstrap`, `scripts`, `tests`, `bacs` **sans type** → invisibles comme source et comme cible. | Debug plugin : `type: null` (`src/shell/bac-migrations.ts` passe avec 35 imports profonds). |
| 3 | 4 patterns morts (`traits`, `gateway` — submodule non initialisé, `watcher`, `testing`) ; pattern `app-composition-root` **mort-né** (mode dossier par défaut : les composition roots étaient typés `app-general`). | Debug plugin sur `apps/citadelle/src/composition-root.ts`. |
| 4 | Aucune capture d'identité : frontière inter-BAC inexprimable (même type des deux côtés). | Lecture config + debug (`capturedValues: null`). |
| 5 | Seul garde-fou réel : le bloc chaînes `src/server` — profondeurs énumérées (≥4 segments = échappatoire), couches incomplètes (`routes/` non listé, déjà exercé par `api-dispatcher.ts`), dynamique via variable/`new URL` invisible, `.tsx` hors périmètre. | Lint ciblé sur `api-dispatcher.ts` (2 erreurs sans rapport, 0 frontière). |
| 6 | `src/shell/**` contraint par **rien** (commentaire assumé l.267-268). | `bac-migrations.ts` : 0 erreur avec ~35 imports `apps/*/src/infrastructure/migrations*`. |
| 7 | InMemory : réel mais syntaxique. 27 instanciations prod, 25 avec `eslint-disable` motivé, **2 violations non documentées** (`apps/solara/src/application/social.service.ts:90,92` — toujours présentes). Contournements déjà en prod : nommage `Memory*` (`MemoryFeatureFlagsAdapter` shell, provider cache-memory), `.tsx` non couvert, `.js/.mjs/.cjs` ignorés globalement (60 fichiers). | Lint baseline : exactement 2 `no-restricted-syntax`. |
| 8 | Piège flat-config : le bloc serveur **écrasait** `no-restricted-syntax` du bloc InMemory (compensé par duplication manuelle fragile). | `--print-config` sur fichiers serveur. |
| 9 | Hors ESLint : `mosaix check:architecture` ne lit **aucun import** (répond `directAppDependencies: 0` en dur) ; le scan `integrity` de `@mosaix/conformance` n'est branché ni en CI ni dans `pnpm check` ; la CI GitHub exécute `pnpm lint` mais pas `check:capability-contract`/`check:archi
...[truncated 8521 chars]
## 4. Limites connues (revue du lot G, 2026-12-09)

Consignées lors de l'arbitrage du lot d'intégration G — ce ne sont pas des risques résolus. Un lot de durcissement séparé les traite (priorités R1/R2/R4).

| # | Limite |
|---|---|
| R1 |
esolveSpecifier classe la cible bare via src/index.ts du package : un sous-chemin exporté vers un fichier interne n'est pas contrôlé à sa cible réelle ; exceptions évaluées avant les contrôles deepImport. (Traité E4c : cibles d'exports réelles résolues — conditions simples import>default, wildcards instanciés avec rejet du traversal ; conditions imbriquées non résolues. L'ordre exceptions-avant-deepImport est le mécanisme volontaire des exceptions documentées.) |
| R2 | lement-types : traçage des constantes locales par nom sans scopes (shadowing) ;
ew URL(...) permissif (tous littéraux chemins candidats) ;
equire non qualifié (shadow) ; checkRestricted limité aux ImportSpecifier statiques ; dépassement DYNAMIC_LIMIT silencieux. |
| R3 | guards : détection syntaxique par nom (alias de process/Container/Memory non détectés, masquage possible) — garde-fous, pas garanties sémantiques. |
| R4 |
o-bypass-orm : frames SQL par fonction sans isolation par bloc ni suivi des AssignmentExpression (faux positifs possibles) ; destructuration non suivie ; txCast étroit ; require/import() non-littéraux échappent. |
| R5 | Données : exceptions toType primitive larges = dettes actives ; PROVIDER_LIBS sharp propriétaire hors adapters/ ; ignores inter-blocs hétérogènes (état existant documenté, harmonisation hors lot G) ; entrée infrastructure-runtime à retirer lors de sa suppression physique distincte. |
