# Lot 4 — Conformance et gouvernance continue (2026-12-09)

> Gates ChatGPT Lot 4 : checker structurel hybride (scripts + suites existantes),
> gate dur sur les erreurs seulement, aucun nouveau package, vérification
> documentaire dans la continuité de `check:docs` (qui reste hors `pnpm check`).

## 1. Checker structurel (4A)

`scripts/check-package-coherence.ts`, câblé en `pnpm check:coherence` dans la
chaîne `pnpm check` (après `check:conformance`). Périmètre : packages top-level
`packages/*` avec `package.json` ; scan textuel des imports/statements dans
`src/` (tests, `.d.ts` et lignes de commentaire exclus ; nom de package = deux
premiers segments, sous-chemins/alias tsconfig attribués correctement).

Erreurs (bloquantes) : E1 `src/` présent sans `src/index.ts` ; E2 import
`@mosaix/*` non déclaré en `dependencies` ; E3 cible `exports["."].import`
`./src/*` inexistante (`./dist/*` accepté si script build).
Warnings (jamais bloquants) : W0 pas de `src/` (exception scaffolder documentée) ;
W1 `responsibilities.md` absent ; W2 dépendance workspace déclarée jamais
importée en `src/` ; W3 script/fichiers de test déséquilibrés.

### Baseline mesurée et corrections

| Mesure | Avant (4A baseline) | Après 4A+4B |
|---|---|---|
| Erreurs | 9 (E2×8, E1×1) | **1** |
| Warnings | 88 | 79 |

Corrections commitées (dépendances workspace réellement importées, vérifiées
par grep) : api-runtime +`ports-database`/`ports-identity-store` (fe12c50),
auth +`core` (a1db128), intelligence +`contracts` (0120bc3), mcp
+`auth`/`sdk`/`support` (2c9d294) ; builds `tsc --build` verts sur
api-runtime/auth/intelligence. Le build `mcp` échoue sur des erreurs
préexistantes hors périmètre (TS6059 `rootDir` dans theme/events concurrents,
TS2344 stdio-server) — les ajouts de `package.json` ne modifient pas le graphe
tsconfig et ne peuvent ni causer ni réparer ces erreurs ; l'absence de cycle
a été vérifiée par inspection du graphe de dépendances déclarées.

**Erreur résiduelle historique** : `core` importait `@mosaix/support`
(runtime, `InMemoryGuard`) sans le déclarer. Résolue en intégration
post-clôture (voir addendum §6) : les hunks concurrents du `package.json`
de core ont d'abord été sauvegardés tels quels, puis la dépendance a été
déclarée — le checker est repassé à zéro erreur, gate vérifié par exécution.

### Règle E1 ajustée (validée au gate 4A)

`create-mosaix-platform` n'a pas de `src/` (scaffolder) : absence de `src/`
= warning W0 documenté, pas une erreur. `src/` présent sans `index.ts`
reste une erreur E1.

## 2. Scripts de test (4B)

Ajout de `"test": "vitest run"` aux packages ayant des fichiers de test mais
aucun script, **uniquement lorsque leur `package.json` était propre** :
analytics (2f4ab71), auth (e70a71a), contracts (06c0121), intelligence
(d6507ea), otp (6b036e8), schemas (1a445df), security (eb31766), support
(701df0c), telemetry (997ed87), types (62ac657). Chaque script ajouté a été
exécuté : suites découvertes et vertes (4, 65, 30, 10, 27, 34, 7, 16, 5, 17 tests).

Différés (package.json sales au moment de l'édition, à traiter par leurs
chantiers) : **core, feed-engine, mobile-bridge** — le checker les signale en
W3 tant qu'ils n'ont pas de script.

Dette de couverture documentée (aucun test inventé pour satisfaire le checker) :
12 packages déclarent un script `test` sans aucun fichier `*.test.ts`
(access-control, api-runtime, bac-runtime, create-mosaix-platform, dev-session,
experience-engine, http-security, infrastructure-contracts, navigation,
scaffolding, shell-renderer, static-assets) — signalés en W3.

## 3. Gouvernance documentaire (4C)

- `check:docs` (convention v1) **reste hors `pnpm check`** : la migration
  phase D (README/docs structurés des packages) n'est pas terminée ; y brancher
  le gate rendrait la chaîne verte impossible pour une raison documentaire
  sans rapport avec le code. Décision inchangée, baseline inchangée.
- Présence de `responsibilities.md` : suivie en warning W1 par le checker
  (15 packages top-level concernés, liste dans la sortie du checker) —
  promotion en erreur seulement quand la migration de ce socle sera terminée.
- Les 48 warnings W2 (dépendances déclarées jamais importées en `src/`) sont
  un rapport, pas un verdict : une partie peut être des usages en tests
  (exclus du scan) ou des réexports. Aucun nettoyage en Lot 4.

## 4. Conformité ports/adapters (4D)

Aucune suite nouvelle en doublon : la conformité comportementale reste portée
par les suites Vitest de chaque adapter/package existantes (exécutées au fil
des lots : storage, crypto, auth, otp, events, core…), la conformité
structurelle (imports déclarés, entrypoints, exports) par le checker 4A, et
les signatures par `tsc --build`. La matrice ports/adapters de référence est
celle du rapport Lot 2D.

## 5. Inventaire des non-commités hérités (traçabilité des lots précédents)

Modifications présentes dans l'arbre de travail, fonctionnellement vérifiées
par les tests des lots concernés, mais **non intégrées à HEAD** faute de
périmètre propre (fichiers portés par des chantiers concurrents) :

1. **Lot 1C** — enforcement d'origine pré-dispatch dans
   `src/shell/http-pipeline.ts` (fichier du chantier pipeline concurrent).
2. **Lot 1D** — versionnage `scrypt-v1` dans `packages/contracts/src/password-hasher.ts`
   et `packages/auth/src/scrypt-password-hasher.ts` (+ test), retraits
   `verifyPassword` des copies Citadelle (`apps/citadelle/src/index.ts`, deux
   fakes MFA), corrections des 4 READMEs credential/token stores.
3. **Lot 2A** — correctif D1/D2 dans
   `packages/server/src/start-mosaix.ts` (+ dépendance `@mosaix/support` dans
   son `package.json`) et son test `minimal-kernel-context.test.ts`.
4. **Lot 4A** — dépendance `@mosaix/support` à déclarer dans
   `packages/core/package.json` (erreur résiduelle unique du checker).
5. **Lot 4B** — scripts `test` à ajouter à core, feed-engine, mobile-bridge
   quand leurs `package.json` seront propres.

Ne pas déclarer ces chantiers intégrés à HEAD avant vérification de leur
commit par leurs propriétaires.

## 6. Addendum post-clôture — intégrations réalisées à la demande du mainteneur (2026-12-09)

Sur instruction « fais le nécessaire pour continuer », les intégrations
suivantes ont été réalisées sans écraser aucun travail concurrent :

- **core** : savepoint des 2 lignes concurrentes (`database`, `orm`) commitées
  telles quelles, puis dépendance `@mosaix/support` déclarée (commit séparé).
  Checker relancé : **0 erreur**, 77 warnings.
- **feed-engine / mobile-bridge** : même séquence (savepoint concurrent, puis
  script `test` ajouté et exécuté vert : 27 et 12 tests). Il ne reste qu'**un**
  package en W3 `test-files-no-script` : core (son `package.json` est de
  nouveau propre mais l'ajout du script n'a pas été fait ici — à intégrer avec
  le chantier core).
- **server** : `start-mosaix.ts` + `package.json` commités en racine avec un
  message d'intégration explicite (hunks concurrents préservés : constantes
  HTTP par défaut, typage config, commentaires eslint ; correctif 2A D1/D2
  inclus), puis le fichier de test du contexte minimal commité séparément —
  valide sur HEAD seulement après le commit d'implémentation.
- **Statut réel de la chaîne `pnpm check`** (étapes pré-build exécutées
  individuellement, l'arbre concurrent n'étant pas stabilisé) :
  conformance **échec** (manifeste `inventory` concurrent), coherence **vert**,
  capability-contract **échec** (2 violations C-05 espaces, concurrent),
  architecture **vert**, manifests **vert**, contracts **échec** (même
  manifeste inventory), themes **vert**, artifacts **échec** (fichiers
  générés `.js/.d.ts` épars dans `src/shell`, préexistants). Build/lint/
  typecheck/tests complets non rejoués : le build `mcp` échoue déjà sur des
  erreurs préexistantes hors périmètre, et la chaîne s'arrête dès la première
  étape en échec.
- **Toujours non intégrés** (arbres de travail des chantiers propriétaires,
  inchangés) : enforcement d'origine 1C dans `http-pipeline.ts` (refactor
  concurrent encore rouge au test contrat du Shell), unité hasher
  contracts/auth non suivie, copies Citadelle, READMEs credential/token stores.
