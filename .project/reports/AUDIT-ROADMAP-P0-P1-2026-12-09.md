# Audit roadmap P0/P1 — M-001 → M-008 (2026-12-09)

> **Nature :** audit lecture seule, 3 volets parallèles recoupés par l'agent principal.
> **Référence :** `IJIDEALS-MOSAIX-IMPLEMENTATION-ROADMAP.md` (fichier joint, non encore versé au dépôt).
> **Base :** HEAD racine `581bc86` (`docs(reports): Lot 4 addendum…`), working tree (WT) très sale :
> plusieurs centaines d'entrées (M/D/??) et de nombreux sous-modules dont le pointeur parent est
> en retard sur le checkout. **HEAD commité et WT sont distingués partout ci-dessous** — les confondre
> est la cause n°1 des écarts roadmap/réel.
> **Tests rejoués pendant l'audit :** ciblés uniquement — migrations 127/127 verts (WT),
> Experience/bootstrap 11/11 verts (WT), checker cohérence 0 erreur / 76 warnings (WT).
> Aucun `pnpm check` complet rejoué ; d'après l'addendum LOT4 commité, il échoue avant le build à HEAD.
> **Aucun statut RÉALISÉ** au sens roadmap §1.1 (code + tests + intégration vérifiés sur arbre propre)
> n'est attribué ci-dessous.

## Verdict global

| ID | Chantier | Roadmap | Réel vérifié | Statut proposé |
|---|---|---|---|---|
| M-001 | Clôture lots P0 | EN COURS / À AUDITER | Lots 0–4 largement commités, mais intégrations 1C/1D non intégrées, `pnpm check` rouge à HEAD | **EN COURS** |
| M-002 | Découplage ORM/DatabasePort | EN COURS / À AUDITER | ORM lui-même conforme ; consommateurs migrés à HEAD ; contournement `insertRow` CLI commité ; refontes WT divergentes non commitées | **EN COURS** |
| M-003 | Contrats et dépendances | EN COURS / À AUDITER | Doublon PasswordHasher WT, doubles exports, `infrastructure-contracts`/`-runtime` entièrement non commités mais consommés en WT | **EN COURS / À AUDITER** |
| M-004 | Migrations sécurisées | EN COURS / À AUDITER | Correctifs Phase 05 implémentés, 127 tests verts ; **atomicité PG non démontrée** (store écrit hors `tx`) | **EN COURS** |
| M-005 | Standardisation tests | EN COURS / À AUDITER | 111/147 `package.json` avec script `test` (WT) ; commande racine présente, preuve verte complète absente | **EN COURS** |
| M-006 | Runtime/bootstrap prod | À AUDITER | Chemin réel cartographié ; `RuntimeKernel`/`ApplicationManifest` v2/`DomainEventBus` **hors chemin de production** ; double bootstrap BAC | **À AUDITER** |
| M-007 | Experience Engine | EN COURS | Injection + registre + contributions commités ; **consommation par le Shell projet non démontrée** (`handleHttp` ignore le contexte) ; migration Imperia WT-only | **EN COURS** |
| M-008 | Authorization transversal | EN COURS / À AUDITER | Moteur central réel (core, pilote Portfolio) ; 4 mécanismes parallèles actifs ; correctifs structurants WT-only | **EN COURS / À AUDITER** |

## Constat transversal (bloquant pour toutes les clôtures)

À HEAD, l'arbre propre ne contient **pas** l'intégration complète décrite par plusieurs rapports WT :
grants Solara/Spaces (2 grants à HEAD vs 18 en WT), migration Imperia→Experience Engine, suppression
de `CapabilityRegistry.execute`, `container` injecté dans `src/start.ts`, `pnpm check` vert,
packages `infrastructure-*`. Toute clôture exige donc d'abord : **stabiliser/commit ter le WT par lots
validés**, bumper les pointeurs de sous-modules, puis rejouer les preuves sur arbre propre.

---

## M-001 — Clôture des lots techniques P0 : EN COURS

- **HEAD réel :** Lot 1B (`77790f4`, `9e354f1`), 1C partiel (`7870790`, cookie via helpers — pas le
  contrôle d'origine), 2A (`a8a0682`/`537b3c0`), 2B (`28397be`), 2C/2D docs (`baf9b1e`),
  Lot 3 ADR-0048…0052 **acceptées** (`791f96f`), Lot 4 (`1d892b9`, `6361a03`, addendum `581bc86`).
  Lot 0 = 2 fichiers docs seulement (`d21e400`).
- **Écart :** l'addendum LOT4 §6 statue que `pnpm check` échoue (conformance, capability-contract,
  contracts, artifacts) et que build/lint/typecheck/tests complets n'ont pas été rejoués.
  Restent non intégrées : enforcement d'origine 1C, unité hasher 1D, copies Citadelle.
- **Contradiction :** « Programme fondations Lots 0-4 clos » n'existe que dans AGENTS.md **WT non
  commité** ; `IJIDEALS-IMPLEMENTATION-STATUS.md` (« Appliqué », `??`) parle des lots Experience du
  2026-11-30 — homonymie, ne clôt rien.
- **Manque pour clôture :** `pnpm check` complet vert sur arbre propre ; intégration 1C/1D ;
  bumps de pointeurs ; rapport de clôture commité avec réserves datées/propriétaires.

## M-002 — Découplage ORM / DatabasePort : EN COURS

- **ORM conforme :** `packages/orm/package.json:28-31` = `@mosaix/ports-database` + `@mosaix/types`
  uniquement ; aucun import driver/adapter/BAC dans `src/` ; `DatabasePort` type-only.
  Réserve : WT ORM 15 commits en avance du pointeur parent, non commité côté racine.
- **Consommateurs migrés à HEAD :** geon (`4918f72`), shifty + seeder shell (`596d70f`),
  payment-processing (`1f76e2b`), dialecte dérivé du port (`49571ee`).
- **Contournement résiduel commité :** `packages/cli/.../admin-commands.ts:178,187` utilise
  `insertRow()` de `@mosaix/database` — second chemin de persistance concurrent de `Repository`
  (paramétré/validé, mais à migrer vers l'ORM ou justifier par ADR datée).
- **WT divergent :** refontes geon/shifty/payment-processing non commitées et massives ; les versions
  HEAD migrées ne décrivent plus le WT. La claim WT « baseline VIDE — migration exhaustive terminée »
  (fichier non commité) est contredite par (ci-dessus).
- **Manque :** sort du `insertRow` CLI, stabilisation+tests PG/SQLite réels des refontes WT,
  ratchet ESLint commité et vert, bump pointeur ORM.

## M-003 — Contrats et dépendances packages : EN COURS / À AUDITER

- **Doublon PasswordHasher :** export HEAD depuis `auth/provider` vs nouveau `@mosaix/contracts`
  (`password-hasher.ts`) **WT-only** (chantier 1D non intégré, LOT4 §5.2 le dit).
- **Barrel contracts WT :** double `export * from "./payment/index.js"` (l. 160 et 191) ;
  dépendance type-only à `ports-logging` (`bac-contract.ts:13`) en tension avec « contracts → types ».
- **Types :** le WT contient du **runtime** (`parsePermission`, logique grants/wildcard), pas que des
  types ; symboles définis dans types et ré-exportés par contracts = double chemin public.
- **Fait majeur :** `packages/infrastructure-contracts/` et `infrastructure-runtime/` sont entièrement
  `??` (0 fichier tracké à HEAD) mais consommés en WT (adapters storage/logger/cache) et référencés
  par `pnpm-lock.yaml`/`vitest.config.ts` WT. Le premier exporte du runtime (`LifecycleError`,
  `startWithRollback`) sans aucun test. LOT2D commité les traite comme existants : **contradiction HEAD**.
- **Frontières :** checker committé = 0 erreur d'import non déclaré (top-level seulement), 76 warnings,
  **aucune détection de cycle** ; le régime ESLint renforcé est WT-only non commité.
- **Manque :** committer ou retirer `infrastructure-*` et leurs consommateurs ; chemin unique
  types↔contracts par symbole ; résoudre PasswordHasher ; cycle-check automatisé au `pnpm check`.

## M-004 — Migrations sécurisées : EN COURS

- **Correctifs réels (package propre, pointeur = WT `806ee09`) :** INSERT strict +
  `MigrationAlreadyAppliedError` (`sql-store.ts:95-125`), `remove()` vérifie l'existence,
  transaction par migration (`runner.ts:146-155`), lock libéré en `finally`, verrous adapter
  PG `pg_advisory_lock` / SQLite `BEGIN EXCLUSIVE`. **127/127 tests ciblés verts.**
- **Écart bloquant vérifié personnellement :** `runner.ts:146-155` promet les statements et le ledger
  « both inside the same transaction », mais `store.save()/remove()` écrivent via `this.db`
  (`sql-store.ts:102,115,134`), **pas le `tx`**. Sur le wiring PG de production (pool, checkout dédié),
  le ledger part en autocommit sur un autre backend → atomicité non garantie. Même famille :
  `pg_advisory_lock` émis via `pool.query` (connexion non épinglée entre lock/unlock).
- **Preuves de concurrence insuffisantes :** le test e2e concurrence est un **mock** mémoire
  (`transaction = fn(this)`) ; aucun processus PG/SQLite réel concurrent, aucun test crash mid-migration.
- **Manque :** store conscient de `tx`, connexion épinglée pour le verrou PG, tests concurrence/crash
  réels multi-processus PG et SQLite.

## M-005 — Standardisation tests monorepo : EN COURS

- **Comptage WT :** 147 `package.json`, 111 avec script `test`, 36 sans — dont **5 avec des fichiers
  de test mais aucun script** (booking, otp-database/delivery/rate-limiter, intelligence-typesafe) ;
  12 packages avec script mais 0 fichier de test (checker W3), 15 sans `responsibilities.md` (W1).
- **HEAD vs WT :** aux pointeurs HEAD, contracts/types n'avaient aucun script test ; les scripts Lot 4B
  existent dans les HEAD internes des sous-modules, non intégrés au superprojet.
- **Racine :** `pnpm test` = `vitest run` (aliases src) ; `pnpm check` chaîne tout — mais à HEAD la
  chaîne casse avant le build (addendum LOT4 §6). La commande standard existe, sa preuve verte non.
- **Manque :** scripts pour les 5 packages, politique documentée pour les ports sans test,
  intégration des pointeurs, `pnpm check` complet vert sur arbre propre.

## M-006 — Runtime et bootstrap de production : À AUDITER

- **Chemin réel :** `src/start.ts` → `startMosaix()` → config → kernel HTTP (`createServerKernel`)
  → pipeline → plugins (contexte minimal) → `discoverAndLoadBacs` → `activateBacs` → Shell →
  `initializeBacs` → `kernel.onRequest`.
- **`RuntimeKernel` jamais instancié en production** par `startMosaix` (serveur = kernel HTTP) ;
  aucun fournisseur trouvé pour le token `"kernel"` que les `boot()` BAC résolvent — chemin exercé
  seulement en tests unitaires.
- **`createBoundedAppBootstrap`** (sdk) non atteint en prod : pour les `apps/<id>/mosaix.json`,
  `bac-discovery.ts:90-99` fabrique un loader **no-op** ; le `boot()` BAC n'est jamais appelé.
  **Double bootstrap parallèle** (BacRuntime no-op vs montage réel par le Shell) — le critère roadmap
  « pas de bootstrap parallèle » n'est pas satisfait. Validation config BAC = TODO explicite.
- **`ApplicationManifest` v2 hors chemin prod :** validé seulement dans `RuntimeKernel.register()` ;
  `startMosaix`/`BacRuntime` manipulent `BacManifest`. Un manifest invalide ne peut pas être rejeté au boot réel.
- **`DomainEventBus` :** tests core solides, mais `startMosaix` ne l'expose qu'à l'adaptateur plugins ;
  aucune preuve d'intégration events BAC → bus serveur.
- **Test boot :** `start-mosaix-boot.test.ts` passe (WT) mais est **non commité**, sur doubles mockés,
  sans `experienceResolver` ni vrai BAC. Le `container` injecté dans `src/start.ts` est WT-only.
- **Manque :** boot réel non mocké commité ; test manifest invalide rejeté sur le chemin `startMosaix` ;
  test d'isolation/arrêt avec un vrai BAC bootstrapé.

## M-007 — Intégration Experience Engine : EN COURS (avancé)

Points §4.1, dans l'ordre :

1. **Injection `experienceResolver` — LEVÉE côté injection, OUVERTE côté consommation.**
   Commitée à HEAD (`src/start.ts:8,27`, vérifié `git show HEAD:`) ; chaîne serveur complète
   (`start-mosaix.ts:121,268-290` → `kernel-request.ts:72` → `ShellRequestContext.experience`).
   **Mais** le Shell projet ne lit jamais ce champ : `src/shell/shell.ts:20-32` (vérifié personnellement)
   délègue `handleHttp`/`handleRequest` à `handleHostRequest(...)` sans contexte ;
   grep `src/shell` = 0 occurrence de `experienceResolver`/`activeContributions`.
   Test committé = résolution directe en appel unitaire, pas de bout en bout HTTP.
2. **Instance `ContributionRegistry` — RÉSOLU.** Singleton du package
   (`experience-engine/src/index.ts:54`), propriétaire runtime = composition root projet
   (`src/server/experience-bootstrap.ts:16-21`, commité) qui enregistre les contributions et construit
   le résolveur canonique. Nuance : consommation surtout par **lecture directe du singleton**
   (secondary-nav, Imperia WT, Spaces), pas via le resolver injecté. Un **second** `experienceResolver`
   homonyme existe en WT non commité (`src/server/experience/engine.ts:26`) — à clarifier.
3. **Contributions Booking — substantiellement intégrées.** Déclarées/exportées au pointeur commité,
   enregistrées au boot (`experience-contributions.ts:123`), idempotence + résolution prouvées en test.
   Reste : résolution pendant une vraie requête de production (voir point 1).
4. **Composition Imperia — migration correcte mais WT-only.** Le WT compose via port injecté +
   `resolveContributions(registry, {kind:"page"})` ; aucun `getAllAdminPages()` restant en WT.
   Mais les fichiers sont `??`/`M` dans le sous-module imperia : **au pointeur parent, Imperia compose
   encore localement**, et la route `/imperia/governance-slots` n'existe pas à HEAD.
5. **`AdminPageContribution` — chemin complet présent et commité** (contrat
   `contracts/.../admin-page-contract.ts:39-66`, déclarations dans 4 BACs, conversion par adapter,
   lecture via registre) — hors consommation Imperia (point 4). Tension assumée : `render: () => string`
   dans un contrat déclaratif (INV-EXP-010), jamais exécuté par le moteur.
6. **Space Dashboard v2 — composition Experience Engine réelle, commitée au pointeur racine**
   (`dashboard-composition.ts` : `resolveContributions` sur le registre) — mais court-circuite le
   resolver injecté du Shell (même remarque que point 1).
- **Interdictions respectées :** aucun `DashboardWidgetContribution` ; `SlotRegistry` supprimée de
  `ui-runtime` (mentions restantes = commentaires/docs historiques).
- **Manque pour clôture :** test de production A→Z (requête HTTP → `resolve()` → contributions rendues) ;
  committer la migration Imperia ; clarifier l'homonymie du second resolver WT.

## M-008 — Authorization transversal : EN COURS / À AUDITER

- **Moteur central réel et commité :** `@mosaix/core` — `RuntimeKernel.executeCapability`
  (`kernel.ts:530-593`, fail-closed, principal jamais déduit de l'input) + `PermissionRegistry`
  (`permission.ts:39-172`, RBAC par sujets `app:/user:/role:`). Pas de « CapabilityKernel » : ce sont
  des helpers de wiring. Surface HTTP capability câblée en prod, échec → surfaces démontées.
  **Pilote commité = Portfolio seul** : à HEAD, `config/capability-grants.json` = **2 grants**
  (vérifié personnellement) ; les 16 grants Solara/Spaces et leurs wirings sont WT-only (18 au total en WT).
- **ABAC : pas de moteur central** — éclaté entre scope fail-closed du kernel, `Policy`/`Guard`
  de `@mosaix/security` (fail-closed correct, tests présents), et moteur local Spaces
  (`SpaceRolePolicyEngine`, non branché sur `PermissionRegistry`).
- **Mécanismes parallèles actifs :** controllers BAC via `Guard` sur `principal.permissions`
  (deux sources de vérité pour les mêmes chaînes), moteur Spaces maison, bypass rôle implicite Geon
  (**WT-only**, `?? apps/geon/src/domain/authorization.ts:25-30` — contredit « rôle seul ≠ droit »),
  checks inline `role === "admin"` dans les routes Shell racine, MCP prod toujours en scopes signés
  legacy (non-go ADR-0043 G2 assumé, `permissionChecker` non câblé).
- **Contournement kernel :** au pin commité, `CapabilityRegistry.execute()` ignore caller/tenant et
  exécute sans permission ; sa suppression n'existe qu'en WT dirty du sous-module core.
- **Packages :** `access-control` = projection d'affichage seulement (« Shell must NEVER be the access
  authority »), **aucun import prod, aucun test** ; la copie vivante divergente est
  `src/shell/bac-access.ts` — double autorité à trancher. `security` = moteur de policies réutilisable,
  sain. `auth` = authentification (pas autorisation), `ScryptPasswordHasher` WT-only.
- **Gouvernance :** ADR-0043 original commité (Accepted rev.2) ; son **addendum frontière est
  `??` non ratifié** alors qu'il définit la matrice security/access-control/core et exige la suppression
  du contournement ci-dessus. Rapport Lot 1B commité mais partiellement périmé (F2 reload et F1
  corrigés à HEAD).
- **Citadelle/TOTP (P2.1, lien seul) :** MFA commité au pin et au HEAD du sous-module ; restructuration
  WT massive non commitée ; **aucun câblage `MfaService` dans `src/server/*`** ; `OtpRepositoryPort`
  exigé mais « aucun OrmOtpRepository n'existe encore » ; branche défensive login : session déjà
  authentifiée en amont quand MFA détecté, invalidation non visible.
- **Manque pour clôture :** ratifier+committer l'addendum ADR-0043 ; committer/pinner suppression de
  `CapabilityRegistry.execute` et grants/wirings Solara/Spaces avec tests rejoués ; trancher la double
  copie `bac-access` ; matrice de convergence des 4 mécanismes ; garde centralisé des routes Shell
  mutatives hors capability-surface ; preuve E2E login→MFA→session sur tree commité.

---

## Réserves et contradictions inter-documents

1. « Lots 0-4 clos » : WT-only, contredit par l'addendum LOT4 §6 commité (`pnpm check` rouge).
2. Homonymie « lots » : Experience (2026-11-30, non tracké) ≠ fondations.
3. `infrastructure-contracts` décrit comme existant (LOT2D commité) mais absent de HEAD.
4. Rapports migrations 2026-11-09 (upsert, verrou absent) supplantés par le code, non mis à jour —
   mais atomicité/verrou PG réels toujours à prouver (M-004).
5. « Migration exhaustive terminée » (outil WT non commité) vs `insertRow` CLI commité.
6. Rapport LOT3 (« ADR PROPOSÉE ») dépassé par `791f96f` (ADR acceptées).
7. La roadmap §4.1 est elle-même partiellement caduque : injection et instance réelle (points 1–2)
   sont commités ; le verrou réel a bougé vers la **consommation** par le Shell projet.

## Chemin critique proposé (inchangé dans son ordre, précisé par l'audit)

1. **Stabiliser le WT par lots commités et validés** (condition préalable à toute clôture) :
   grants/wirings M-008, migration Imperia M-007, suppression `CapabilityRegistry.execute`,
   `infrastructure-*` ou retrait, pointeurs de sous-modules bumpés.
2. **M-007-(1) consommation Shell :** faire passer `ShellRequestContext.experience` dans le chemin
   `handleHttp`/`handleHostRequest` (ou documenter l'autorité réelle = lecture directe du registre),
   + test E2E de production.
3. **M-004 atomicité PG :** store conscient de `tx` + tests concurrence/crash réels.
4. **M-006 unification bootstrap :** décider le chemin unique (RuntimeKernel/BacRuntime/Shell),
   manifest v2 validé au boot réel, test boot commité sur doubles puis sur vrai BAC.
5. **M-002/M-003 :** sortir `insertRow` CLI, chemin unique types↔contracts, doublon PasswordHasher.
6. **`pnpm check` complet vert sur arbre propre** = preuve de clôture P0 (M-001/M-005).

**Réserve de méthode :** audits sur WT sale — les conclusions « WT-only » datent du 2026-12-09 et
devront être revérifiées après chaque commit de stabilisation. Aucun test complet rejoué.

---

## Journal d'implémentation autonome (arbitrage ChatGPT, conversation `ef8bc58a`)

### Tranche 1 — M-004 T1 : ledger transactionnel du runner ✅ intégrée

- **Arbitrage ChatGPT :** GO conditionnel, design « store cloné par transaction » (`withDatabase(tx)`),
  rejet du paramètre optionnel `save(m, tx?)`.
- **Fichiers (sous-module `@mosaix/migrations`, propre avant/après) :**
  `src/store.ts` (nouveau `TransactionalMigrationStore`), `src/sql-store.ts` (clone lié à la connexion tx,
  dialecte conservé du port racine car `DatabaseConnection` n'a pas `capabilities`),
  `src/runner.ts` (`storeFor(tx)` dans `applyUp`/`applyDown`, repli racine si le store n'est pas
  transactionnel), `src/index.ts` (export type), `src/runner-transactional-store.test.ts` (nouveau).
- **Preuves :** fake port distinguant canal racine autocommit vs canal tx (staging/commit/rollback) —
  insertion ledger `$1` uniquement sur le canal tx ; rollback conjoint statements+ledger sur échec ;
  `down` supprime la ligne via tx ; fallback `InMemoryMigrationStore` inchangé.
  Suite package : **129/129 verts** (125 existants + 4 nouveaux) ; `tsc --build` OK ;
  consommateur adapter-sqlite : **7/7 verts**.
- **Commits :** sous-module `fd9d20b`, pointeur parent `9abe0bb` (1 fichier).
- **Hors tranche (M-004 reste EN COURS) :** verrou PG sur connexion épinglée (M-004.2),
  tests PG réels concurrence/crash (M-004.3).
- **Carte de propreté au 2026-12-09 :** propres = `packages/migrations` (fait), `packages/experience-engine` ;
  dirty = `database-postgres`, `cli`, `core`, `contracts`, `src/shell/http-pipeline.ts`,
  `packages/server/src/kernel-request.ts` → M-007 et M-004.2 exigent d'abord la stabilisation du WT
  ou un commit scopé acceptant le travail concurrent des fichiers touchés.

### Tranche 2 — M-005 : scripts `test` manquants (4/5 intégrés)

Arbitrage ChatGPT : Option C, un package = une sous-tranche validée, aucun commit global.
Protocole tenu : édition du seul `package.json` (propre avant), exécution réelle, commit scopé
`-- package.json` dans le sous-module (README/tests concurrents WT **exclus**), bump pointeur scopé au parent.
Script seul `"test": "vitest run"` (vitest résolu via le workspace racine — nécessité d'un devDep
non démontrée, lockfile non touché).

| Sous-tranche | Package | Tests | Sous-module | Parent |
|---|---|---|---|---|
| 2.1 | adapter-otp-delivery | 4/4 | `35a7701` | `aeaa886` |
| 2.2 | adapter-otp-rate-limiter | 4/4 | `df3265e` | `7ca1253` |
| 2.3 | adapter-intelligence-typesafe | 2/2 | `e619962` | `4975793` |
| 2.4 | `@ijideals/booking` | 14/14 | `c9912c8` | `f8f8630` |
| — | adapter-otp-database | **différé** | — | — |

**Réserve otp-database :** son `package.json` WT ajoute concurremment la dépendance `@mosaix/orm`
(refonte ORM WT `src/index.ts` +212 l.) — committer le fichier embarquerait ce travail non relu.
À traiter après stabilisation de sa refonte (ajouter alors le script par-dessus, en relisant le diff).

**Réserve devDep :** aligner `vitest` en devDependency de ces packages quand le lockfile parent
sera stabilisé (il est WT-dirty ; la résolution racine suffit en monorepo).

### Tranche 3 étape 1 — M-007 : relecture WT (aucune édition)

Arbitrage ChatGPT : GO Option B, commits séparés (WT relu d'abord, impl ensuite), preuves avant édition.

- **`kernel-request.ts` (WT : +19/−34)** : suppression de la double exécution des handlers API
  (test sur réponse jetable puis ré-exécution) au profit d'une sélection `entry.match` puis exécution
  unique (ADR-0040), via le nouvel `apiRouteRegistry.getEntries()`.
  **Dépendance bloquante vérifiée :** `getEntries`/`entry.match` n'existent qu'en WT du sous-module
  `api-runtime` (3 fichiers M : `api-route-registry.ts`, `index.ts`, `route-registration.ts` ;
  pointeur parent `bae2bef` ≠ checkout `fe12c50` dirty). À HEAD seul, ce fichier ne compile pas.
  Intention claire, périmètre petit, couplage propre à isoler.
- **`http-pipeline.ts` (WT : +113/−35)** : bundle multi-lots, pas un fichier isolé —
  preuve d'origine cookie Lot 1C (`evaluateCookieMutationOrigin` @mosaix/http, sous-module http propre) ;
  `ScryptPasswordHasher` @mosaix/auth (**WT-only**, sous-module auth dirty : `M index.ts`, `?? scrypt-*`) ;
  identité SSR via QueryBuilder ORM ; contexte Space S2 Lot 7 (`space-context.ts` ??, `profiles.ts` M) ;
  tenant résolu par requête (`resolveTenantId`) remplaçant `"default"` en dur ×2 ;
  wirings `citadelle-api-wiring.ts`/`imperia-api-wiring.ts` (??) branchés au dispatcher ;
  `GLASS_CARD_CSS` (`theme/glass-styles.ts` ??) ; retraits (`REQUEST_TIMEOUT_MS`, `generateRequestId`,
  `appConfig`/`PORT` morts). Committable seulement avec sa clôture de dépendances.
- **Tests WT actuels :** `start-mosaix.test.ts` + `start-mosaix-boot.test.ts` (??) +
  `experience-bootstrap.test.ts` = **11/11 verts** sur l'état WT (le test server exerce
  `handleKernelRequest` WT avec l'api-runtime WT via alias src).
- **Contrat :** `ShellModule.handleHttp(request, response, requestId)` sans aucun contexte ;
  le diff WT de `shell-module.ts` (contracts) est un commentaire de 5 lignes (ordre d'init) — propre à absorber.
- **Consommation candidate :** `buildExperienceSecondaryNav` (`experience-secondary-nav.ts`, propre)
  accepte déjà `options.contributionRegistry` mais retombe sur le singleton ;
  le resolver injecté produit un `ResolvedExperience` (contributions actives filtrées permissions/tenant),
  pas un registre — l'adaptation se fera côté pipeline/nav, pas dans le moteur.
- **Design proposé (soumis à validation) :** paramètre optionnel rétrocompatible sur `handleHttp`
  (contexte `{experience?, composition?}`) → `kernel-request` le passe → `shell.ts` (propre) le forward
  à `handleHostRequest` (paramètre optionnel) → pipeline résout via le resolver injecté pour la nav
  secondaire, repli singleton documenté si absent. Séquence de commits révisée en 4 temps
  (api-runtime → kernel-request → clôture http-pipeline → impl M-007) soumise à ChatGPT.

**Arbitrage ChatGPT : GO conditionnel C1→C5** — préfère transmettre le `ResolvedExperience` déjà résolu
plutôt que résoudre deux fois dans le pipeline ; C4 par sous-lots validés avant chaque commit
(ordre : auth → http-errors → space/tenant → wirings → glass → http-pipeline).

- **C1 ✅** sous-module api-runtime `74ce8e3` (3 fichiers relus, compat `register/getHandlers` préservée,
  prédicat `match` pur ; réserve consignée : zéro test propre au package → M-005).
- **C2 ✅** parent `ca40c60` (pointeur seul, inclut l'ancêtre Lot 4A `fe12c50` déjà dans le sous-module).
- **C3 ✅** parent `c673e4c` (`kernel-request.ts` seul) ; build `@mosaix/server` OK contre le nouveau
  pointeur ; tests consommateurs 10/10.
- **C4.1a ✅** contracts `1581613` : ajout du seul `src/password-hasher.ts` — découverte : le barrel
  commité ré-exportait ce module absent de tous les commits (checkout propre cassé) ; parent `727c1c6`.
  Contracts build OK, 30/30 tests.
- **C4.1b ✅** auth `794813e` (4 fichiers : `ScryptPasswordHasher` + test, export, références tsconfig
  alignées) ; parent `0e07333` ; auth 65/65 contre le pointeur contracts actualisé.
  Réserve : export/implémentation seulement — câblage production avec la clôture http-pipeline.
- **C4.2 ✅** bumps pointeurs seuls (sous-modules déjà commités en interne, propres) :
  http `1c36a09` (396094e→b5ceca6, Lot 1C origine/cookie + doc RouteOptions ; 23/23 tests, build OK),
  support `9dda305` (e97a076→701df0c, primitives cookies Lot 1C dont `hasCookie` absent du pointeur ;
  16/16 tests). `http-errors.ts` déjà tracké propre — aucun lot requis.
- **C4.3 préparé (en cours)** : `profiles.ts` M (+85/−59), `space-context.ts` ?? (4,5 Ko),
  `active-space.test.ts`/`space-context.test.ts` ?? ; `tenant-context.ts` déjà tracké propre.
  Relecture intégrale + tests avant soumission à ChatGPT.
- **Programme Citadelle (GO ChatGPT B) — Lot 0 ✅** contracts `2b30ab8` (contrat Actor types purs,
  index scopé par patch `--cached` : les exports capability WT restent en diff, intacts) ;
  parent `8f4b14a`. Build contracts OK, test Actor 1/1 (réserve découverte package → M-005).
- **Lot 1a ✅** citadelle `3da3412` (5 fichiers application : ports ×3, UserService fidèle à l'ancien
  domain + update/delete extraits d'admin-routes, RegisterUserUseCase transactionnel) ;
  parent `cb5bdc7` ; 60/60 tests post-commit. Réserves : double classe temporaire (suppression domain
  au lot consommateurs), `MfaState` importé par le port depuis le service (inversion → 1b),
  build citadelle rouge préexistant TS6059 (rootDir otp).
- **Lot 1b ✅** citadelle `f914a24` (MFA + wizard déplacés fidèlement — diffs intégraux relus :
  OtpServicePort, cause chaînée ; inversion corrigée : `MfaState/MfaFactor/RecoveryCode` définis dans
  le port, ré-exportés par le service) ; parent `ad5c6b5` ; 60/60 tests. Suppressions domain reportées.
- **C2.0 ✅** parent `c96b418` : bump pointeur orm 61187d4→0067a7b (v1.1.0) après vérification API
  additive (signatures pinnées préservées, Model déplacé ré-exporté) et rejeu consommateurs
  geon/shifty/payment 49/49 avant/après ; réserve doc : tests via aliases src WT.
- **Lot 2a ✅** citadelle `68665fa` (6 fichiers infra relus : repositories sur les ports,
  `runInTransaction` ORM transactionnel à façade fermée aux imbrications, `incrementFailedAttempts`
  en UPDATE atomique unique via QueryBuilder paramétré, adaptateur OTP) ; parent `8b8d56f` ; 60/60.
- **Lot 2b ✅** citadelle `a3ffb91` (middleware seul, répointage imports) ; parent `d90cb27`.
  Migrations OTP reportées au lot composition/enregistrement (copies octet-identiques vérifiées,
  ids/checksums préservés, mais non enregistrées dans le provider — arbitrage ChatGPT).
- **Lot 3a ✅** citadelle `5c44a40` (controllers http déplacés : mfa imports seuls ; identity +
  injection optionnelle RegisterUserUseCase avec repli historique verbatim) ; parent `ac214b4` ; 60/60.
  Vigilance Lot 4 : vérifier que le boot câble le use case (pas le repli en production).
- **Lot 3b ✅** citadelle `163178e` (admin-routes sans backdoor repo via updateUser/deleteUser,
  console sécurité sur endpoints réels, fixes dialogs/apostrophes, permission alignée) ;
  parent `10365f6` ; ciblés 25/25, suite 60/60. Réserve R1 : endpoints sessions shell non encore
  au pointeur parent (dégradation explicite, lot pipeline).
- **C4.0 ✅** database `11b447f` (ADR-0044 persistence-context fail-fast + specialized-persistence
  SQL à identifiants validés, 23/23 tests ciblés) ; parent `66dab86`. Réserve hors lot :
  `grammar.test` geodesic SQLite en échec au pointeur (src/sql intouché).
- **C4.1 ✅ arbitrage (aucun commit)** : garde MFA globale pinnée = code mort prouvé (créée, jamais
  appliquée) — sa suppression WT ne régresse rien ; couverture MFA réelle (/profile seul) préexistante
  → réserve M-008. Fail-fast OTP/Social ADR-0044 accepté (boot autonome sans adapters = échec explicite ;
  shell prod hors chemin du provider). Réserves tracées C4-R1 (adapter OTP boot autonome),
  C4-R2 (OrmSocialAccountRepository), C4-R3 (enregistrement migrations OTP).
- **C4.2 ✅** citadelle `52389d1` (migrations OTP octet-identiques enregistrées au provider +
  test unicité/ledger 2/2) ; parent `a1625cf` ; suite 62/62. Réserve : comportement PG réel à revalider.
- **C4.3 ✅ Programme Citadelle clos** : citadelle `0ebf8c5` (composition/boot final : hasher +
  use-case câblés, fail-fast ADR-0044, suppressions domain/infra sans consommateurs résiduels —
  16 fichiers concordants status/staged) ; parent `03e01a6` ; sous-module **propre**, suite 62/62.
  Réserves ouvertes : M-008 (couverture MFA /profile seul, préexistante), boot autonome sans adapters
  explicites (C4-R1), OrmSocialAccountRepository absent (C4-R2), PG réel migrations (C4-R3),
  build TS6059 préexistant, grammar.test Database 59/60.
- **Spaces S0 ✅** contracts `a8c8295` (ActingAsScope/Declaration types purs) ; parent `feb5b2e`.
- **Spaces S1 ✅** spaces `d2fc795` (application complète + domain intermédiaire extraction +
  legacy SpaceService temporaire sans délégation) ; parent `94731b7` ; 115/115 tests.
  Suppression legacy + acting-as-space au lot S4 après grep.
- **Spaces S2 ✅** spaces `91a717b` (repositories PG transactionnels verrouillés, acting-as
  grant+audit atomiques sur table historique v1.001/v1.003, provider repointé, migration
  acting_as_grants présente non enregistrée) ; parent `2376ca8` ; 115/115.
- **S3 (confirmation mainteneur)** : les 2 changements d'API (retrait actAsSpace sans consommateur
  interne — réserve consommateurs externes ; createSpace 401 aligné sur le chemin Shell existant)
  sont confirmés par le mandat autonome explicite du mainteneur du 2026-12-09 (« mode autonome
  jusqu'à finalisation », arbitrage ChatGPT favorable) et consignés ici.
- **Spaces S3 ✅** spaces `79c401c` (presentation/http durcie S9, dashboard async, permissions
  scopées) ; parent `a4f7f93` ; 115/115.
- **Spaces S4 ✅ Programme Spaces clos** : spaces `e22b106` (composition/boot final capabilities
  ADR-0047, legacy S1 et anciens controllers supprimés après grep) ; parent `8872033` ;
  sous-module **propre**, 115/115. Réserve build TS6059 (dépendances) maintenue.
- **Imperia I1 ✅** imperia `e33d12f` (application : 11 services déplacés + 2 composants governance
  + 14 ports étroits ; fallback topology corrigé en fail-closed avant commit sur arbitrage ChatGPT ;
  permission[0] = sémantique historique préservée, limite tracée) ; parent `6353d96` ; 25/25.
- **Imperia I2 ✅** imperia `401cff8` (7 fichiers adaptateurs infrastructure délégations pures) ;
  parent `9bc041e` ; 25/25.
- **Imperia I3 ✅** imperia `5bb0807` (controller HTTP délégant, consoles réelles extraites) ;
  parent `1db1c48` ; 25/25. Tests view/boundary différés à I4 avec composition-root.
- **Solara SL1+SL2 ✅** solara `5c50cea` (domain découpé par agrégats + application promue,
  barrel Phase 2 + shim temporaire documenté) ; parent `aa4eb53` ; 153 verts + 3 todo documentés.
- **Solara SL3 ✅** solara `0375992` (namespace actor resolver fail-closed, pool sponsorisé infra,
  migration social_profiles enregistrée, provider sans montage HTTP) ; parent `8839d72` ; 153 verts.
- **Solara SL4 ✅** solara `7492714` (presentation/http principal-vérifié, vue injectée) ;
  parent `f1f1557` ; 153 verts + 3 todo.
- **C4.6 P2c ✅** parent `973c8b2` (actor/anonymization/solara-capability wirings +
  orchestrateur fail-closed + tokenStore additif) ; 25/25 post-commit. Réserve : refresh
  tokens non révoqués sans tokenStore câblé (suivi P4).
- **C4.6 P4b ✅** parent `c9514d8` (bac-wiring complet, start container, config port/host,
  enregistrement migration documentation) ; 23/23. **Grants M-008 ✅** parent `9158399`
  (activation Solara/Spaces, matrice 18 entrées vérifiée, 32/32).
- **C4.6 P4a ✅** parent `3d76f9b` (routes conformité/mcp/profil/space-theme +
  enregistrement acting-as seul par patch --cached, hunk Developer-Portal exclu) ;
  36/36 post-commit.
- **Programme Subscription ✅** subscription `e7408d8` (service applicatif fail-fast ADR-0044,
  PlanNotFoundError typée 400 / internes 500, controller POST) ; parent `0cbe72e` ; 17/17.
- **Developer-Portal DP1 ✅** developer-portal `5e084e3` (domaine documentaire pur + validateur,
  service catalogue déplacé) ; parent `bd89a28` ; 21/21 ciblés. Déduplication types appliquée
  en WT (commit en DP1b).
- **Developer-Portal DP1b ✅** developer-portal `906cc66` (ports documentaires + ingestion/
  query services, dédup Validation*/DocumentVersion incluse) ; parent `df1d343` ; 74/74.
  Réserves : renderMarkdown calculé puis ignoré (read model P0) ; visibilité related/findById
  à vérifier en DP3.
- **Developer-Portal DP2 ✅** developer-portal `830669c` (markdown infra échappe-tout,
  index QueryBuilder paramétré, visibilité absente→private / invalide→refus validateur) ;
  parent `85437aa` ; 76/76.
- **Developer-Portal fix visibilité ✅** developer-portal `5155f6c` (lecture publique fail-closed :
  non-public jamais rendu, relations filtrées) ; parent `a543569` ; dédiés 4/4, suite 80/80.
- **Developer-Portal DP3 ✅** developer-portal `04c454c` (presentation/http + vues docs) ;
  parent `cd0e132` ; 80/80.
- **Developer-Portal DP4 ✅ Programme clos (code suivi)** : developer-portal `3360057`
  (voir entrée DP4 ci-dessous pour le détail conservé)
  (composition/boot, suppressions legacy, access manifest retiré sans consommateur) ;
  parent `36aa7a1` ; 80/80. Restent non trackés (lot contenu séparé) : Vision.md, content/,
  docs/, schemas/.
- **C4.6 P4b ✅** parent `c9514d8` (bac-wiring complet : port Space installé, anonymisation,
  actorResolver Solara, surfaces capability fail-closed ; start container ; config port/host ;
  enregistrement migration documentation) ; tests boot/config/dispatcher/routes 23/23.
- **Solara SL5 ✅ Programme Solara clos** : solara `afbcafc` (composition/boot ADR-0047,
  shim supprimé, legacy supprimées) ; parent `2b2a5bb` ; 153 verts + 3 todo documentés.
- **Imperia I4 ✅ Programme Imperia clos** : imperia `9b466be` (composition/boot, provider
  relocalisé, 13 suppressions legacy après grep) ; parent `4cb92e1` ; 25/25.
  Restes : `.pnpm-cache` (artefact) ; routes governance-slots/plugins non dispatchées côté Shell
  (réserve lot pipeline) ; montage Shell prouvé (dispatcher→wiring→composition-root→routes).
- **C4.5 ✅** parent `72f0e03` (glass-styles définition unique + test 4/4).
- **C4.6 P1 ✅** parent `0f61561` (contexte Space Shell fail-closed, 5 fichiers concordants
  status/hash/staged) ; tests 10/10. Câblage bac-wiring différé P2/P3.
- **C4.6 P2a ✅** parent `7d3094a` (citadelle/imperia-api-wiring, imports tsx vérifiés).
- **M-007 C5 ✅** parent `d2c51d3` (expérience résolue transmise au Shell, état discriminé
  resolved/failed/absent, nav sur contributions filtrées exclusives) + contrat `e77125e` ;
  rattrapage tests C3 `6e66a80` ; 45/45 ciblés post-commit. Réserve : rendu SSR bout-en-bout (boot réel).
- **Checks M-001 ✅ partiel** : conformance/contracts/capability-contract verts après F1
  (inventory manifest tableaux vides, `fe29054`+`d2254b6`) et F2 (capability spaces.space.read
  déclarée, spaces `241fabb`+parent `577bb2f`). Restent : build/lint/typecheck/tests complets.
- **C4.6 P2b ✅** parent `b5c6cbb` (surface Spaces capability fail-closed sur grant explicite,
  route formulaire toggle testée 8 cas, pilote Portfolio ORM-unique) ; 29/29 post-commit.
  Grants config toujours WT non commitée (montage inerte sans elle).
- **C4.6 P3a ✅** parent `96d1c71` (theme-persistence SQL→ORM, tests existants 8/8) ;
  réserve PG réel (unicité/conflits) tracée.
- **C4.6 P3b ✅** parent `d17cdf8` (http-pipeline sur lots stabilisés + 8 scripts seed/verify
  repointés application) ; ciblés 47/47 ; typecheck : plus d'erreur pipeline/SpaceService
  (restent portfolio/mcp préexistants).
- **C4.6 P3c ✅** parent `2b75c20` (dispatcher Citadelle/Imperia/Spaces + routes santé/experience
  absorbées + 11 tests dispatcher dédiés fail-closed) ; 30/30 post-commit.
- **C4.3 DIFFÉRÉ (arbitrage ChatGPT, nouvelle conversation `aacd3eb7` après panne de la zone de saisie
  de l'onglet initial)** : le bloc Space n'est pas isolable — resolver absent du pointeur spaces commité,
  `composition-root.ts` bundle (application/, acting-as, actor Lot 1), `bac-wiring.ts` bundle
  (anonymisation, capability wirings M-008, actor). Décision : lot programme Spaces dédié, dans l'ordre
  réel (application → composition root → resolver → wiring → Shell → tests) ; en attendant
  `hasSpaceContextPort()=false` préserve le comportement fail-closed. Aucun commit C4.3.
- **Commerce C1 ✅** commerce `63d9135` (Option A arbitrée par ChatGPT : services promus en
  `application/`, types extraits en `domain/auction.model.ts`, helpers offer déplacés hors domaine,
  `CheckoutWorkflowPort` injecté avec repli legacy, événement `commerce.inventory.reserved`,
  shims temporaires `domain/*.service.ts` ré-exportant l'application) ; 31 fichiers scopés
  (patch vérifié par SHA256 avant commit), 24/24 ciblés, suite 62/62. Parent non bumpé à ce stade.
- **Commerce C2 ✅** commerce `0ed64e5` (`PostgresOrderRepository` en composition
  `Repository<OrderRow>` — supprime les TS2416 — + verrou auction `lockForUpdate` ORM dans la
  transaction) ; parent `1ff80b6` (bump différé après C2, GO ChatGPT ; la plage interne
  1709b8e→7844ef3 de 8 commits absorbée et inventoriée). Commerce : tsc 0 erreur, 62/62.
  Reste programme Commerce : C3 présentation (http controller, view, artefacts .bak),
  C4 composition/boot (index ADR-0044, suppressions shims/legacy, README/manifest/package).
- **Spaces UI profil ✅ (demande directe mainteneur, vérifiée visuellement)** : barre d'en-tête
  Spaces Hub retirée (déjà journalisé via 7d5a835/952d0d7), puis sidebar du profil adaptée aux
  modules du Space : surface `spaces.profile` + contributions de navigation filtrées par
  `requiredCapabilities` (spaces `9e63c1b`), résolution id-ou-slug des Spaces, exception profil
  public dans le filtre strict S2 du pipeline (parent `405cbef`). Spaces 117/117, ciblés shell
  23/23. Réserve données démo : espaces seedés jijel-dz / owners symboliques (tenant + principal
  non résolus côté viewer — contourné uniquement pour la surface profil publique, parité anonyme).
- **Commerce C3 ✅** commerce `22fa965` (controller en `presentation/http`, mapping d’erreurs par
  code whitelist équivalent, vue allégée import `@ijideals/ui` mort + permission `:space`, artefacts
  `.bak`×5 supprimés) ; 62/62, tsc 0. Bump parent différé à C4.
- **UI contexte user/space ✅ (demandes directes mainteneur)** : descripteur dashboard aligné sur
  `context.spaceId` (spaces `0a45032`) ; pipeline candidat cookie pour `surfaceSpaceId` (filtre S2
  inchangé en gestion) ; propagation `?space=` aux liens du même pathname ; liens Compte/tiroir →
  profil public du Space agi (parent `dbea89d`, staging partiel hunks-only). Vérifié visuellement.
- **MCP ✅** mcp `9ef7bfa` (seam Beam typé `BeamModuleLike` — TS2344 résolus sans any/InstanceType —
  opt-in InMemory explicite stdio spaces) ; parent `7100eed`. 61/61, tsc 0, runtime Beam vérifié.
  **`pnpm build` global : SUCCEEDED** (commerce+mcp verts). Reste M-001 : lint/typecheck/tests
  complets (`pnpm check`) à diagnostiquer.
- **M-002 ✅** cli `6057e18` (admin:create stabilisé sur les helpers SQL spécialisés
  `@mosaix/database` du lot C4.0 — Option A arbitrée : pas de modèles ORM auth dupliqués dans le
  CLI ; test rollback ajouté, note de justification dans responsibilities) ; parent `f135364`.
  15/15 ciblés. Baseline distincte : 4 échecs préexistants tests/cli.test.ts (migrate*, comptage).
- **Commerce C4 ✅ Programme Commerce clos (code suivi)** : commerce `099a539` (composition
  ADR-0044 persistentBinding ×3, CheckoutWorkflow injecté ×3, manifest `:space`/`:reserved`
  aligné, exports repointés application, 7 shims supprimés, tests fail-closed persistence) ;
  parent `73eca91`. 62/62, tsc 0, exports runtime vérifiés. Réserves : README WT inexact
  (lot doc séparé), build TS6059 préexistant (chaîne theme/types), PG réel.
- **M-005 ✅** otp-database `82edb66` (refonte ORM stabilisée : modèles otp/otp_totp_steps,
  composition, consumeTotpStep DO NOTHING vérifié, façade txPort, fallback dialecte retiré en
  fail-fast capabilities arbitré) ; parent `75c4f23`. 13/13, consommateur Citadelle 62/62.
  Réserve PG réel (upsert/conflits) tracée.
- **Portfolio P3 ✅** portfolio `e0b2a5b` (controller en presentation/http, mapping erreurs par
  nom, vues dashboard sur snapshot, composition minimale) ; 105/105. **P4 ✅ Programme Portfolio
  clos** : portfolio `0a464d4` (composition finale ADR-0044, capability publish validante +
  tests contrat dédiés 3/3, exports application, 8 shims supprimés) ; parent `61d2735` ;
  consommateurs MCP migrés (`6b58f2c`/`17a9fbe`/`ca73dce`). 108/108 ; conformance/contracts/
  capability-contract/build globaux verts. Réserves : N+1, MySQL abandonné, groupe variant, PG réel.
- **Portfolio P1 ✅** portfolio `f579d6c` (services en application, extractions domaine
  invariants/complétude verbatim, 5 méthodes ex-controller incluses sans dépendance HTTP,
  shims temporaires) ; 100/100. **P2 ✅** portfolio `8ccb0df` (dépôts ORM remplaçant
  PG/MySQL, correctifs enum-colonne + sonde tenant_id, tests SQLite réel + sonde PG simulée) ;
  105/105, tsc 0. Réserves : N+1 assemblage, abandon MySQL, groupe variant pré-existant,
  PG réel non rejoué. Bump parent différé à P4.
- **Beam B1 ✅** beam `694c86e` (façade application + 6 use cases + règles domaine extraites
  verbatim, repository requis, lectures sync supprimées sans consommateur, fallbacks Map
  supprimés, contrôle participant ajouté ; repointages minimaux composition/index/provider) ;
  14/14, tsc 0. Bump parent différé à B4.
- **Solidarity S1 ✅** `83a98ed` · **S2 ✅** `a83901f` · **S3 ✅** `10898a6` · **S4 ✅ Programme
  Solidarity clos** `4c2a244` ; parent `c37e266`. 41/41, conformance/capability/build verts.
  Réserve README. P3 BACs tous clos (Commerce, Portfolio, Beam, Inventory, Booking, Solidarity).
- **M-003 lot A ✅** infrastructure-contracts intégré au dépôt parent `8b556e1` (package +
  tests lifecycle/secrets/provider 12/12 + responsibilities bornant contracts/ports/runtime) ;
  infrastructure-runtime reste non tracké (retrait en opération séparée arbitrée).
- **M-006 B1 ✅** server `45c846d` (validation fail-closed des manifests v2 à la découverte,
  divergence d'id rejetée, skip historique préservé si absent) ; 4/4 tests discovery, balayage
  14 manifests OK, build vert. 2 échecs préexistants suite server consignés (capability-grants
  baseline, capability-http-surface spy) — vérifiés identiques sans le lot.
- **M-004.2 ✅** database-postgres `b3b8d00` (verrou advisory sur connexion épinglée checkout —
  plus de session pool aléatoire — + classification d'erreurs transientes WT intégrée) ;
  parent `b293d7b`. Adapter 25/25, migrations 129/129, build vert.
- **Booking BK1 ✅** `c04c19e` (service applicatif + erreurs typées + compensation hold) ·
  **BK2 ✅** `6fbf7e5` (controller http, await corrigés, provider racine) · **BK3 ✅ Programme
  Booking clos** `01c7832` (repo ORM sans SQL littéral, shims supprimés) ; parent `e622b03`.
  16/16, conformance/build verts. Réserves : expressions JSON PG-only, README.
- **Beam B2 ✅** `f8538a2` · **B3 ✅** `34c166a` · **B4 ✅ Programme Beam clos** `c68a789` ;
  parent `9bdebbe`. 17/17, conformance/capability/build verts. Réserve README.
- **Inventory ✅** `452d216` (bibliothèque dormante : déclarations BAC fictives retirées,
  API bibliothèque conservée) ; parent `e08b249`. 3/3, discovery Shell préservée.
- **Beam B2 ✅** `f8538a2` (adaptateur SDK feature flags + test). **B3 ✅** `34c166a` (controller
  http, lecture messages autorisée participant 403 fail-closed, vue service requis).
  **B4 ✅ Programme Beam clos** : `c68a789` (provider racine, composition explicite, manifest
  aligné) ; parent `9bdebbe`. 17/17, conformance/capability/build verts. Réserve README.
- **M-004.2 ✅** database-postgres `b3b8d00` (verrou advisory sur connexion épinglée) ;
  parent `b293d7b`. **M-004.3 ✅** migrations `3648dda` (tests PG réels env-gated :
  exclusion mutuelle, runners concurrents convergents après re-check ledger sous verrou
  dans la transaction, rollback DDL+ledger, rejeu vide) ; parent `125de22`. Réel 3/3 sur
  PG Docker, 129 passed + 3 skipped sans env ; crash processus non couvert (documenté).
- **Lint groupe A1 ✅** cli `3a0db24` + parent `a0e365b` (registre migrations déplacé
  shell→server, callback postgres-only, CLI rebranchée) ; registre 3/3. Résidu tracé :
  35 violations element-types sur imports migrations profonds — reclassification
  migrations→app-public implémentée en WT mais tools/eslint non tracké (lot gouvernance séparé).
- **Lint groupes B+C+D ✅** B parent `31b52d5` (imports @mosaix/mobile-bridge par spécifieur
  package + paths tsconfig) ; C parent `6acf244` (conteneurs MCP créés au composition root,
  isolation par client préservée) ; D1 parent `bbb2c54` (instance BacOrchestrator partagée en
  module feuille, plus de singleton container) ; D2 parent `fcea917` (theme-bridge : lookup
  container supprimé — tokens enregistrés par bootstrap/app.ts sur le chemin boot complet
  (correction 2026-12-09 : mon grep initial manquait bootstrap/ ; les branches PG restaient
  inaptes — schéma incompatible et init() jamais appelé) — store shell-local
  DbThemeAssignmentsStore sur schéma réel theme_assignments, hydraté au boot ; le
  PostgresThemeAssignmentsStore générique est incompatible avec le schéma shell (version/
  updated_by/id), jamais testé hors mock : tracé backlog non utilisable). 14/14 theme,
  build racine vert. Résidus tracés : plugin tools/eslint non tracké (35 violations
  element-types latentes côté tracker), infrastructure-runtime non intégré à retirer.
- **Lint mécanique ✅** parent `0f324b2` (21 corrections : unused-vars/prefer-as-const/
  useless-catch/any-types + alias vitest @mosaix/mobile-bridge corrigeant la collecte cassée
  par le lot B ; 53/53 ciblés). Résidus src tracés : 28 no-process-env (lot config séparé),
  6 unused renderer.ts (WT-dirty), 1 no-memory-store feature-flags (architectural séparé).
- **Lint gouvernance G ✅** parent `9b86ca1` (plugin ESLint interne + config + audit doc
  intégrés ; réserves R1-R5 consignées §4 audit comme non résolues — lot durcissement séparé
  planifié ; 65/65 plugin, bac-migrations 0, lint 432 vs 491 baseline). Retrait physique
  infrastructure-runtime : opération distincte suivante.
- **Retrait infrastructure-runtime ✅** parent `43483ae` (répertoire non tracké supprimé
  physiquement après confirmation de contenu ; entrée PACKAGE_TYPES retirée ; 65/65 plugin).
- **M-001 E3/E2 ✅** E3 parent `0486b41` (.tmp-debug supprimé, exemption self-hosting ciblée
  allowlist.ts) + `7e67377` (baseline introspection Portfolio max:2) ; probes sqlite/geon
  conservés (réserve — couverture exécution + bug géodésique préexistant distinct).
  E2-clean : featureflags-postgres `41453fc`/`dd1fafa`, otp-database `3758e23`/`976a4ef`,
  theme `7cb2f3d`/`c0561a3` (fakes typés sans cast ; cas otp = vrai port dégradé).
  Différés WT-dirty : credential/session/token casts.
- **Correctif boot migrations ✅ (régression A1)** parent `d93e15d` :
  getPendingMigrationIds/runShellMigrations injectent registerBacMigrations — le vérificateur
  boot (bootstrap/app.ts, manqué par mon grep A1) crashait sur ledger PG réel
  (MigrationMissingError beam.messaging.v1.002). Vérifié contre la DB dev réelle :
  dialecte postgres, 0 pending. Test registre réel ajouté (id exact du crash).
- **M-001 E1 ✅** a cli `131d413`/`f4c9965` (spécifieur @mosaix/migrations) ; b parent
  `2ad4f62` (11 exceptions CLI/setup-core ciblées) ; c mcp `0af77a7`/`e7393b9` (adapter bare
  spécifié + dépendance déclarée ; lockfile racine à régénérer tracé) + parent `6808f8f`
  (2 exceptions MCP ; featureAsync→primitive = lot séparé tracé).
- **Anomalie géodésique ✅** database `6077e9f` + parent `ced44f1` (bindShared par occurrence
  dans renderDistance ; suite database 60/60, exécution SQLite réelle verte via sonde).
- **M-001 zones mécaniques ✅** api-runtime `ac459c9`/`fee1eb8` (typages sans Function/any),
  M-server parent `c9aaea1`, setup-core `e361dec`/`f104649` (imports morts ; migration
  process.env→env() = lot config séparé arbitré). Casts credential/session/token différés
  (total, arbitrage : staging scopé possible mais mocks inertes transitoires).
- **P2 Shifty ✅** parent `2f00a6b` (restructuration hexagonale stabilisée, 35/35, eslint/tsc 0 ;
  réserve : aucune validation PostgreSQL réelle dans le lot — persistance financière non prouvée).
- **P2 Geon ✅** parent `d67b054` (restructuration hexagonale stabilisée, 30/30, eslint/tsc 0 ;
  réserve : routes HTTP sans test dédié, PG réel uniquement via sonde conservée).
  Trust : rien à stabiliser (attendre). Media : code commité, responsibilities.md manquant (lot doc).
- **Feature-flags shell fail-fast ✅** `4443ab1` (+ tests contrat) puis proxy sync dégradé
  `b8f7c13` (régression guest-surfaces corrigée : absent->défaut appelant, tout le reste strict) ;
  icône mobile dupliquée supprimée `c49fb50` (vérifié navigateur live /spaces).
- **M-001 singles ✅** G1 command-center `743b01e`, G2 (migrations/http-sec/static/dev-portal +
  alias server `0111f96`, bumps `266ec9d`), otp/LEVEL_ORDER/commerce `3689108`, Dropdown
  hybride `4d415bf`, OIDC mocks types `07b1040`, db-backup partiel `3f92e05` (WT checkpoint
  préservé unstaged), racine `38d27c2`, bumps cli/core/auth/container/http `d51aecb`.
  Lint frais : 68 erreurs (était 166 problèmes) — résiduel = WT-différés (subscription 12,
  renderer 6, bac-access-rules 2), casts ORM différés (3), probes gardées (4), webauthn +
  security-boundaries (fabriques typées à faire), supervisor watcher any.
- **Solara commentaires/UI-UX/stories ✅** (agent dédié, arbitrages ChatGPT séquentiels) :
  commentaires `481fa85`+bump `8fecc1f` (GET + panneau aria/textContent, stories <24h
  dérivées du feed, onglets -> contextualSidebarHtml) ; lecture anonyme bornée au feed
  filtré `2022e02`+bump ; auteurs résolus+avatars `6a3a598` ; export mount `8727664` ;
  filtre sécurité à la source capability `30f20ed` ; audit navigateur (B1 viewer, composer
  réel, focus visible, états visuels, auteurs tous types) + sponsorisé honnête (plus de
  compteurs fictifs) `c9f6470`, bumps `552f04a`. Colonne droite suggestions/tendances : agent en cours.
- **Shell wiring Solara ✅** `ec2adbf` : routes /api/solara/* montées (factory OCP +
  traduction SDK, principal strictement authentifié+tenant, enrichissement grants
  gouvernés fail-closed) + grants feed/comment/reaction (baseline 30) + config
  « Solara Social » et modes groupés. Vérifié navigateur : commentaires 200 (invité
  visiteur.app et authentifié owner/superadmin), sidebar conforme.
- **Sidebar actions non groupées ✅** `9b17fa6` : les actions hors groupes étaient
  perdues dès qu'un groupe existait (badge 7 trompeur) — rendues en liens plats,
  CTA non doublé, vérifié navigateur.
- **Spaces section Publications ✅** : port consommateur + capability solara.feed.read
  filtrée (sécurité à la source), adapter shell fail-closed, `f1954c2`/`bc289c6`/`913899d`.
  Réserve : noms d'auteurs tiers en repli court (resolver self-only), grant tenant default.
- **Media-2 clos** : package générique (`0613251`+correctifs `27c688e`, quotas fail-closed sérialisés,
  horloge injectée), adaptateur Portfolio préservant les URLs (`159e9f3` via commit mixte programme `6808fc2` conservé,
  bump `c3384ca`), consommateur Solara + persistance PG des métadonnées (`c4ddbab`, `ec63c8e`, bump `3a7c376`).
- **M-006 lot C clos** : CLI dev réel en json/ci/app (preuve Windows port transmis + stdout JSON propre),
  stub `start` supprimé, `createServer` déprécié (`9edd9cb`, `db1eda9`, `ec1cef5`) ; convergence bootstrap = ADR-0056 (décision Admin du 2026-12-10 : option 1 découverte génératrice, amendement `1bdfc67` ; implémentation bloquée sur l'atterrissage du programme Shell).
- **Trust P2.1 clos (code)** : contrats purs (`bb3c3db`), service/async (`532527e`), Postgres atomique (`1704d18`),
  surface gardée 4a (`6121653`+`0a85e36`, preuves estampillées serveur), démonstrateurs 4b Solara+Spaces
  (`a22cc13`/`85425b5`/`a9aa981`, bumps `2c66281`) — critère ≥2 consommateurs sur les mêmes contrats atteint,
  badges prouvés en réel puis retirés après contestation. Média-1 clos (`fc893d7`, `6987c0d`) ; M-006 lot C clos (`9edd9cb`).
- **Registres Phase 2a ✅** caractérisation tests-only (api-runtime `d2a029f`, server `0d5fe11`) ;
  **Phase 2b ✅** adaptateur sémantique api-runtime + contrat rejet explicite + mode
  d'invocation explicite (arité rejetée par arbitrage) + handlers Shifty 401/400 et exclusion
  webhook exacte (contracts `e5de293`+`6455565`, api-runtime `1aa68ad`, parent `99cf49d`) ;
  **Phase 2c ✅** matching `:param` compilé par segments + params injectés (`afc7db5`, bump `5ce856a`).
  Dette tracée : payment false nu → 403 fallback (programme WT), cast fixture pipeline documenté.
- **Suggestions multi-types ✅** capability `spaces.space.read` scopée tenant (fail-closed),
  reader shell sur kernel Spaces (grant app:@ijideals/solara), colonne droite Solara
  (Spaces/Personnes résolues/Produits persistés, Tendances hashtags) — spaces `419bc6d`,
  solara `7735657`, shell `0ee8801`. Correctif en cours (agent) : suggestions filtrées sur
  les Spaces à profil social public réellement suivables (404 « Actor profile not found »
  constaté navigateur sur Bouchemal Informatique sans profil Solara).
- **Métriques finales 2026-12-10** : suite complète **3769 passed / 7 failed** (adminOnly×5 WT + Invariant1 timeout sous charge + capability-http-surface ADR-0047 différé) ;
  les 3 échecs transitoires de la relance (bac-access boot timeout, dev-server diagnostics, media libvips) repassent en isolé séquentiel (12/12, 12/12, 14/14) — flakes de charge/churn concurrent, pas des régressions ;
  lint frais **31 erreurs** toutes en fichiers WT de programmes concurrents (subscription 12, renderer 6, db-backup WT 4,
  bac-access-rules 2, token-store 2, espaces-solidarity 2, casts ORM différés 3, portfolio-views 1) ;
  format : 63 fichiers WT en écart style (passe --write toujours bloquée par stabilisation WT) ;
  build/typecheck racine : verts sur le périmètre commité, bloqués uniquement par le WIP concurrent
  bac-page/home-page (signature renderUserMenuDrawer, HEAD cohérent vérifié) ; conformance/contracts/capability verts.
  Audit M-006/Trust/Media en cours (agent lecture seule) pour les designs restants.
- **Qualité UI Solara (retours utilisateur, arbitrés)** : libellé « · Communauté » codé en dur du
  composer remplacé par le contexte réel (`contextLabel` = nom résolu du Space, absent sinon —
  `2a51184`/bump `e1432b5`) ; bannière d'espace du feed au nom résolu, jamais l'UUID brut
  (`5c719ac`/bump `6794d20`) ; identifiants bruts résiduels supprimés des stories, de la boîte
  abonnés et de la carte sponsorisée (« · Campagne \<id\> » visible retiré, id conservé en télémétrie
  seule) et repli `actorFallbackLabel` neutralisé en « Membre » sans fragment d'UUID — la convention
  « Membre \<8 car.\> » héritée de Spaces n'était pas validée Admin, HOLD arbitré puis GO
  (`967d113`/bump `70fabab`, suite Solara 223/223). Alignement Spaces en lot séparé arbitré :
  publications + annuaire au repli neutre, title UUID neutralisé (handles lisibles inchangés,
  `76d3833`/bump `aac3e11`, suite Spaces 134/134).
- **Atterrissages des programmes concurrents (arbitrés, post-bilan)** : signature
  `renderUserMenuDrawer` complétée côté callee (3e param `availableSpaces`, `?? SPACES_LIST`,
  liste vide explicite autoritaire — `c480ca4`, tsc racine et build débloqués) ; dérivation
  déclarative adminOnly alignée sur `platform:admin:access:platform` (production scopée +
  catalog, staging partiel excluant les hunks voisins — `b1f8f5d`) ; core ADR-0047 atterri
  (contexte d'exécution `(input, context)`, scopes acting-as, outcome `not_found` structuré —
  sous-module `afcfb10`, bump `fd12d51`, http-surface aligné 5/5) ; payment-processing
  restructuration atterrie (`cf9d200`, 20/20) puis inclusion Phase 2b (`73687f7` : invocation
  explicite, rejets typés 400/403 sur handlers réels, `x-idempotency-key` obligatoire —
  rupture assumée après audit zéro consommateur, fallback `order:amount` supprimé) ;
  résiduels séparés clos : legacy T1.4 par source unique `buildBacAccessRule` dans registry
  (`d7c6bf4`, catalog 44/44) et lint renderer (6 morts retirés, eslint 0 — `5871eaf`) ;
  correctif boot discovery (`5125f8f`) : retrait des `configSchema` JSON des manifestes payment
  et shifty (seuls 2 manifestes JSON concernés ; le contrat attend un ZodSchema, les loaders
  gardent leur zod — unification = convergence M-006), boot prouvé (healthz 200,
  bac-access 12/12).
- **Métriques finales bis 2026-12-10 (post-atterrissages)** : suite complète **3879 passed /
  0 failed** (15 skipped, 3 todo, exit 0 — première relance intégralement verte ; les chiffres
  3769/7 ci-dessus restent la mesure historique pré-atterrissages) ; build racine vert ;
  tsc racine 0 sur l'arbre stagé/commité vérifié ; lint **32 erreurs** toutes en fichiers de
  programmes concurrents encore en WT (subscription-payment 12, db-backup WT 4, solidarity/
  commerce 7, access-control rules 2, casts ORM différés token/credential/session, vues 1) —
  renderer soldé. Réserves restantes : format (b)/(c) attente mainteneur, implémentation
  M-006 bloquée par le programme Shell WT sur http-pipeline, unification schémas discovery.
- **Sidebar secondaire — groupes d'abord (retour utilisateur navigateur, arbitré)** :
  `renderSecondaryNavFromViewModel` compose les groupes contextuels (`<details>`) avant les
  actions plates ; header/compteur inchangés, branche Imperia intacte (`395b468`, DOM réel
  prouvé : Filtres du flux avant Activité/Mon Profil).
- **M-006 convergence implémentée (lots 1-3, ADR-0056 option 1 génératrice)** :
  lot 1 `initializeShell()` explicite — les 16 effets top-level du pipeline (createApplication,
  thème, config, access rules, stores auth, feature flags, settings, wirings, thème persisté)
  déplacés dans une initialisation à promesse partagée (concurrence mutualisée, échec
  réessayable) appelée par `start.ts` avant `startMosaix` ; import du module sans bootstrap
  prouvé par test sous-processus (`98796d0`, staging partiel excluant les 3 lignes booking WT
  du programme Shell, toujours préservées) ;
  lot 2 configuration unique bornée — appel `loadConfig` jeté du pipeline supprimé (validation
  par `createApplication` après dotenv), `shell.config.json` chargé une fois (normalisé) et
  transmis à `startMosaix` via option optionnelle (sans override : chemin historique inchangé,
  prouvé par tests) ; audit exhaustif `config.shell` en réponse au HOLD arbitré (seuls lecteurs :
  payment/shifty sur des champs absents avant comme après ; `navigation.primary`/`layouts`/
  `workspaces`/`branding.logo` sans lecteur hors tests) (`e77b712`) ;
  lot 3 découverte génératrice — `BacDescriptorWiringContext` en contracts (`5205704`),
  alias `createWiredDescriptor(db, ctx)` déléguant aux factories historiques inchangées dans les
  12 composition-roots (11 sous-modules commités séquentiellement + shifty parent, stagings
  partiels excluant les hunks programme des mêmes fichiers), génération depuis les ids activés
  (`bacs.json`) avec recoupement strict activés == générés ∪ {inventory, payment-processing},
  factory absente ou import/exécution en échec = erreur de boot nommée (fail-closed arbitré,
  plus de fallback silencieux pour les 12 câblés) (`005d929` + alignement test relocalisation
  shifty `2722787`). Réserves documentées : double lecture résiduelle de `bacs.json`
  (initializeShell puis startMosaix), `descriptor.id` des factories non revalidé,
  unification discovery JSON/Zod hors périmètre (correctif boot `5125f8f` conservé).
- **Métriques finales ter 2026-12-10 (post-convergence M-006)** : suite complète **3941 passed /
  1 failed** — l'unique échec est le flake libvips déjà classé
  (`media-management.service.test.ts` recovery, vert en isolé 14/14 à chaque relance, échoue
  uniquement sous charge de suite complète) ; build racine vert ; tsc racine 0 ; lint
  **32 erreurs / 69 warnings** toutes en fichiers de programmes concurrents encore WT
  (subscription-payment 12, db-backup 4, solidarity/commerce, access-control rules, casts ORM).
  Boot réel prouvé à chaque lot (healthz 200, bac-access 12/12 via le nouveau chemin).
  Réserves restantes : format (b)/(c) attente mainteneur ; lint 32E des programmes WT ;
  dettes M-006 documentées ci-dessus.
- **Format (b) exécuté + toggle à chaud T1 (arbitrés)** : triage des 143 non-suivis —
  suppressions autorisées exécutées (sondes `.tmp-*`, `cookies.txt`, `nul`, `test-insert`,
  puis après investigations HOLD : 5 patches savepoint intégrés/supersédés prouvés,
  seed v1+fix supersédés par v2 trackée, ps1 one-shot consommés ; zips conservés car
  non équivalents aux prototypes) ; 136 artéfacts compilés supprimés (`check:artifacts`
  vert) ; checkers artifacts/docs intégrés (`check:docs` rouge-par-conception : dette
  documentaire ~30 packages inventoriée) ; `/prototypes/` gitignoré ; programmes actifs
  et docs décisionnelles intacts (`c873ec4`). Étape (c) `--write` toujours NO-GO
  (stabilisation WT requise).
- **Dédup `bacs.json` corrigée** (`20c531b`) : la `BacConfig` COMPLEÈTE lue une fois est
  transmise telle quelle (conservation des champs `config`, désactivées et extensions
  prouvée bout-en-bout — HOLD initial sur la reconstruction ids-only levé) +
  revalidation `descriptor.id` fail-closed dans la génération.
- **M-006 T1 — activation/désactivation à chaud depuis un seul endroit** :
  autorité d'état `platform_settings.metadata.activatedBacs` seedée une fois depuis
  `bacs.json` (jamais de réactivation automatique), service transactionnel à acteur
  requis (lots A+C `07b085b` core + `9e1957a` parent : coupure SSR par kind `disabled`
  explicite 404, nav filtrée, défaut résolu) ; gate dispatcher à table curatée par BAC
  (segment complet) avec exemptions webhook PSP exactes et warn structuré, serving média
  gaté (lot B `d31a2bf`) ; endpoint toggle natif Shell en route système gardé
  `isPlatformAdmin` + permission gouvernée `platform:admin:access:platform`
  (tenant `default` uniquement, fail-closed hors contexte — portée confirmée à
  l'arbitrage), grants admin/superadmin ajoutés (baseline 40→42 délibérée),
  audit log (lot D `34224bc`). Concurrence `platform_settings` : transaction verrouillée
  READ COMMITTED + fusion metadata clé-à-clé (écart arbitré, documenté au port).
  Preuves boot réel à chaque lot (404 désactivé / 200 activé, webhook atteint son
  handler métier sous désactivation, toggle joignable BAC désactivé).
  **Lot T2** : démontage physique des registres — livré ci-dessous (post-T2).
- **Métriques finales quater 2026-12-10 (post-T1)** : suite complète **4117 passed /
  0 failed** (15 skipped, 3 todo, exit 0) ; build racine vert ; tsc racine 0 ;
  lint **32 erreurs / 69 warnings** inchangées, toutes en fichiers de programmes
  concurrents encore WT (inventaire identique aux métriques ter).
- **M-006 T2 — démontage physique (arbitré, lots T2-1 + T2-2A/B)** :
  T2-1 (`017e692` + sous-modules `e9da41e`/`39bbfc2`/`55a1c28`/`d5e0368`) : ownership canonique
  rétro-compatible, `removeByOwner` routes/middlewares, `delete` TypedRegistry,
  `removeByOwnerApp` experience, éviction orchestrateur (bug de résurrection par clé préfixée
  trouvé et corrigé), instance `BacRuntime` unique conservée, primitives
  `activateBac`/`deactivateBac` idempotentes ;
  T2-2 lot A (`2ab0dea` + `755eb29`/`f7dffcf`/`7dcbd7f`) : prédicat webhook canonique en
  contracts, owner `<bac>#webhook` séparé — `shutdown()` SAUTÉ pour les BACs à webhook
  (chez Shifty il détruirait les services : faux succès dégradé prouvé sur le loader réel),
  retrait sélectif des handlers agrégés capability et des closures Shell tagguées
  (commerce = gate seul, limite documentée : webhook sur le même Router que le métier) ;
  T2-2 lot B (`3ce1a94` + developer-portal `b69eaeb`) : toggle branché aux séquences
  physiques transactionnelles — désactivation : persistance → gate → démontage
  (`DEACTIVATION_PARTIAL_FAILURE` conservant l’état désactivé) ; réactivation : remontage
  complet → persistance en dernier (`ACTIVATION_FAILED`) ; refus transitif des dépendances
  (409) ; réconciliation idempotente au boot avant trafic (échec = boot refusé fail-closed) ;
  tombstone catalogue portal prouvé au niveau service. HOLD levé sur preuves : les deux
  systèmes de loaders (runtime `dynamicLoaders` jamais évincés par `deactivateBac` vs
  orchestrateur SSR régénéré) rendent l’ordre runtime-puis-SSR correct.
  Limites documentées : commerce gate-only en physique, surfaces Spaces experience non
  taggées (retrait 0), cycle HTTP authentifié prouvé au niveau dispatcher (pas de session
  admin réelle mintée en test), tombstone portal prouvé sur repo mémoire.
- **Métriques finales quinquies 2026-12-11 (post-T2)** : suite complète **4201 passed /
  5 failed** — les 5 échecs sont des flakes de charge classés (portfolio libvips ×2 +
  command-center supervisor ×3), tous verts en relance isolée groupée (89/89) ; les lots
  T2 eux-mêmes sont verts sur leurs suites ciblées et le boot réel.
  **Attention mesure WT du jour** : tsc/build/lint relancés après coup dégradés par des
  programmes concurrents EN COURS d’édition au même moment (beam `TS2769` dans
  `beam-service-provider.ts`, lint 59E dont solidarity/beam) — fichiers hors périmètre
  de ces lots, non touchés ; l’état commité de mes lots a été vérifié vert à chaque
  commit (tsc 0, suites ciblées, boots réels). Réserves finales : format (c) attente
  mainteneur/stabilisation WT ; lint des programmes WT (solidarity inclus, agent actif) ;
  limites T2 documentées ci-dessus.
- **Critères de validation complémentaires (arbitrage final ChatGPT) exécutés** :
  clôture d'implémentation roadmap GO du 2026-12-11, validation globale conditionnée à
  deux preuves ciblées — toutes deux livrées :
  (1) cycle HTTP authentifié réel du toggle sur boot complet (clone jetable seedé d'un
  admin superadmin via identity+credential rows du schéma réel, session login réelle) :
  LOGIN 200 → toggle solara off 200 → SSR authentifié 404 « désactivé » + API feed 404
  (gate) → webhook payments atteint son handler métier (401 MISSING_SIGNATURE, pas le
  gate) → liste d'état reflète false → toggle on 200 → SSR/API restaurés 200 ; clone supprimé.
  (2) tombstone catalogue sur PostgreSQL RÉEL : nouveau test d'intégration env-gaté
  (`catalog-tombstone.integration.test.ts`, DB jetable créée/dropée — 0 résiduel vérifié) :
  suppression bac:/api: prouvée, commerce intact, idempotence au second appel.
  Restent ouvertes et assumées : limite commerce gate-only en physique,
  dettes lint des programmes WT concurrents.
  **Décision mainteneur 2026-12-11 (format)** : pas de passe format globale — les
  fichiers seront formatés au fil de leurs prochaines modifications (formatage à la
  touche, écarts cosmétiques seulement). L'étape (c) est close en ce sens ; la réserve
  format (c) des métriques précédentes est résorbée par cette politique.
- **Sidebar Imperia par BAC (retour utilisateur, arbitré)** : sections pliables par BAC
  dans la sidebar Imperia (noms humains, pages déclarées filtrées par les permissions
  réelles du viewer — fail-closed déclaratif : sans permission explicite, jamais affichée),
  générées depuis le registre à chaque résolution sur le chemin réel prouvé (mode résolu
  M-007 sans surface Imperia → adaptateur minimal commenté migration-vers-moteur, aucun
  second registre) ; grille/détail avec identité BAC (breadcrumb, aria-current) ;
  l'API `listGovernanceSlots` alignée fail-closed (permissions absentes = `[]`).
  Preuve boot réel : groupes governance/platform/imperia.bac.{spaces,portfolio,solidarity},
  aucun lien citadelle/booking sans leurs grants, détail avec breadcrumb.
  Incident d'arbre partagé réparé en transparence : un commit concurrent a emporté le
  staging parent dans un commit Solidarity puis l'a réécrit sans mes fichiers ; l'index
  parent est resté intact et le lot a été recommité proprement par-dessus
  (`08f141e`, gitlinks imperia `b0907a1` descendant du `4193030` concurrent — aucun
  travail perdu des deux côtés). Limites assumées : harmonisation des fragments BAC
  (doubles titres, liens sortants) en lot ultérieur par BAC ; pages admin Solara à déclarer
  (lot séparé, après harmonisation — arbitrage ChatGPT).
- **M-001 micro-zones ✅ (session autonome)** : payments mécanique `ea38f41` + typages
  `cc4dfc0` (subagent, revérifié) ; access-control résolution injectée `d1e8cf0`+bump `ca6cdf5` ;
  contracts casts HttpMethod `e3104ba`+bump `2120a36` ; mcp narrowing IPC `9d476f4`+bump `31ebf39`.
  Lint frais : 166 problèmes (96E/70W) — `eslint -f json` sur `%TEMP%\eslint-now4.json`.
- **Triage suite re-baseline ✅** : suite complète 3509 passés / 11 échecs (5 fichiers) ;
  backup-restore vert isolé (timeout sous charge seulement) ; reload command-center
  synchronisé `a53cc8a`+bump `880a2ba` (75/75) ; capability-grants baseline 18 `29af1aa` (5/5).
  Restants qualifiés : adminOnly×5+legacy×1 (WT shell différé), Invariant1 timeout sous charge,
  capability-http-surface (test stale vs WT ADR-0047 core, différé option b jusqu'à atterrissage core).
- **Registres Phase 1 ✅** contracts `87a1a2a`, bac-runtime `17d9cbac`, bumps `c55c580`, server
  `71e28cd` (adaptateur middleware au composition root, dette Phase 2 documentée), loaders
  parent `5e52459` (+tsconfig include test-bac) ; payment-processing différé (WIP untracked) ;
  typecheck racine bacs/test-bac inclus = 0.
- **Format (a) ✅** parent `af4c5fe` (script fiable reconstitué, tracké ; (b) triage scratch
  owner et (c) passe --write différés à la stabilisation WT).
- **Triage suite ✅ (clusters clos)** : voir commits cluster1/T1/T2/reload/Invariant1/commerce/
  bac-access (loader port `9b38131`, spawn `405b20b`, Origin `6ad2b18`, vitrine `4f576c2` — 12/12),
  backup (`fdad1c5` maxBuffer + `4acab59` timeout ; artefact .js fantôme supprimé localement),
  cli.test (`3bc57dd`+`498c460`). Restants : adminOnly (WT), casts différés, lint résiduel ~218.
- **M-001 zones ✅ (partiel)** api-runtime `ac459c9`/`fee1eb8` ; M-server parent `c9aaea1` ;
  lot B mécanique clos : dev-server `2464c75`+typages `f6b441a`, hmr-bus `83668ab`+`74ec88f`,
  bac-runtime `62b796c`, http `90160a0`+typages `d938537`, sdk `188a7e8`, citadelle `3d8d5d7`,
  portfolio `900d143`, cli `95c7e6a` (bumps parent associés) ;
  setup-core imports `e361dec`/`f104649` puis env() `8a97dac`/`2397343` (harnais corrigé :
  restauration par mutation, env() capture process.env à l'import) ; typages server parent
  `838b71b` (config/middleware/kernel ; imports registres bac-discovery exclus = divergence
  bac-runtime, lot design) ; foundation `457d68f`/`60579fa` ; plugin-engine A `81c01ef`/`88f54f3` ;
  dev-server `2464c75`/`75b759e`, hmr-bus `83668ab`/`a14139a`, bac-runtime `62b796c`/`aee9dd7`,
  http `90160a0`/`a8cd3c4`, sdk `188a7e8`/`7be9207` (mécaniques imports/args) ;
  Media doc parent `3566d01`.
- **M-001 E4 durcissement ✅** parent E4a `2793bec` (portées/URL stricte/require qualifié),
  E4b `56248b6` (frames blocs + réassignations SQL), E4c `3ef8adc` (cibles exports réelles
  bare, traversal rejeté) ; plugin 71/71. R3/R5 restent documentés (garde-fous syntaxiques,
  dettes exceptions larges) — pas de complexification supplémentaire arbitrée.
