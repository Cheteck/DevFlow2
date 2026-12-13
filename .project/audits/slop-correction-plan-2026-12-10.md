# Plan de correction — `pnpm mosaix check:slop` (2026-12-10)

> **Verdict : FAIL** — 203 erreurs P0 (bloquant CI), 266 warnings P1, 1 423 fichiers analysés, 185 fichiers touchés.
> Ce document est un **plan**, pas une correction. Aucun code n'est modifié par ce lot.
> Règles de gouvernance (AGENTS.md §1) : savepoint Git avant chaque lot non trivial, un changement
> à la fois, vérification humaine après chaque lot. Règle d'or du skill `slop-check` : jamais
> d'allowlist globale ni de règle mise en `off` pour blanchir — chaque exception est ciblée,
> par règle + chemin, avec un `reason` dans `.slop.json`.

## 1. Résultat brut (parse intégral de la sortie)

| Règle | Alias | Sév. | Nb | Qualification dominante |
|---|---|---:|---:|---|
| SLOP-P0-04 | `no-console` | error | 146 | Vrais positifs sauf ~9 cas « sink » légitimes (lot 1) |
| SLOP-P0-01 | `no-math-random` | error | 24 | 18 IDs réels, 2 jitters légitimes, 4 auto-références du checker |
| SLOP-P0-06 | `no-empty-catch` | error | 18 | Avalements navigateur justifiés mais muets ; 2–3 masquages réels |
| SLOP-P0-05 | `no-alert` | error | 10 | 8 réels (citadelle + shell), 2 auto-références |
| SLOP-P0-02 | `no-untracked-todo` | error | 4 | 3 réels, 1 auto-référence |
| SLOP-P0-07 | `no-ts-ignore` | error | 1 | 100 % auto-référence (aucun cas réel) |
| SLOP-P1-02 | `no-unknown-chain` | warn | 171 | 28 template MANIFEST, ~66 frontière SQL, ~77 hétérogènes |
| SLOP-P1-01 | `no-as-never` | warn | 89 | Concentrés geon (43) : mismatch de typage d'entrée |
| SLOP-P1-03 | `no-explicit-any` | warn | 6 | DI générique + contrat d'outil MCP |
| SLOP-P1-03/04 | `secrets-suspect` | warn | 0 | — |

Répartition des erreurs par zone : `packages/` 85, `apps/` 61, `src/` 56, `scripts/` 1.

## 2. Constat préalable (bloquant pour démarrer)

L'arbre de travail est très sale au 2026-12-10 (~150 entrées modifiées/supprimées/non suivies,
nombreux sous-modules). **Prérequis du lot 0** : savepoint Git du dépôt + sous-modules concernés,
ou exécution des lots sur un working tree propre, afin de ne pas mélanger la dette slop avec les
modifications en cours. Le HEAD (`feat(shell): derivation declarative adminOnly…`) doit être
revérifié avant chaque lot (AGENTS.md §7.9).

## 3. Lots de correction (ordre proposé)

### Lot 0 — Hygiène du checker lui-même (P0 : −8, P1 : −3) — faire en premier

Le fichier `packages/conformance/src/suites/slop/rules.ts` se flag lui-même : ses messages,
remediations et patterns contiennent littéralement `Math.random()`, `TODO`, `alert()`,
`@ts-ignore`, `as never`, `as unknown as` (9 findings). Même classe de faux positifs : les
commentaires `packages/mcp/src/providers/app.ts:9` et `workflows.ts:11` qui racontent
l'ancien usage de `Math.random()`.

- Exclure `packages/conformance/src/suites/slop/**` du scan pour toutes les règles
  (fixtures définitionnelles) — ou ajouter un `refine` qui ignore les lignes de la suite slop.
- Ajouter aux règles `no-math-random`/`no-untracked-todo` un refine « lignes de commentaire »
  (aligné sur le refine existant de `no-console`/`no-alert`).
- Corriger l'`allow` de SLOP-P0-04 : il vise `packages/core/src/logging.ts` (inexistant) au
  lieu de `packages/core/src/observability.ts` (le vrai `ConsoleLogger`).
- Vérification : `packages/conformance` tests `slop.test.ts` verts + re-run : plus aucun
  finding dans `rules.ts`.

### Lot 1 — `no-console` : les « sinks » légitimes (P0 : −6 à −9)

La règle exige de passer par `LoggingPort`/`ConsoleLogger`… mais flag les implémentations elles-mêmes :

- `packages/core/src/observability.ts` (2) : **le** `ConsoleLogger`.
- `apps/citadelle/src/infrastructure/console-logger-adapter.ts` (4) : l'implémentation
  `LoggingPort` de citadelle.
- `packages/plugin-engine/src/runtime/plugin-sandbox.ts` (3) : pont logger fourni aux plugins.

→ Allowlister ces chemins dans `.slop.json` avec `reason` (« implémentation du LoggingPort »),
**sauf** arbitrage contraire pour plugin-sandbox (y injecter un logger hôte plutôt qu'un pont
console direct). Aucun changement de comportement.

### Lot 2 — `no-console` : vrais positifs (P0 : ≈ −137) — le gros lot, par tranches

Pattern de remédiation déjà présent dans le code : paramètre logger **optionnel avec défaut**
`ConsoleLogger` (précédent : `packages/core/src/modules/observability-module.ts:38`) ou logger
de composition (`new ConsoleLogger("info", { component: "ShellServer" })` dans
`src/shell/http-pipeline.ts:139`). Correction (inventaire lot 2a, 2026-12-10) : chez
`MfaService` (citadelle), le `LoggingPort` est au contraire **requis** en positionnel
(`mfa-service.ts:77`), fourni par le provider — ne pas le prendre comme modèle d'optionnel.
Attention aussi : `Logger` (@mosaix/core) et `LoggingPort` (@mosaix/ports-logging) ont des
signatures `error()` incompatibles ; une seule voie doit être choisie pour la tranche (voir §7).
Tranches par contexte,
une app/package à la fois, jamais en big-bang :

| Tranche | Cibles principales | Nb |
|---|---|---:|
| 2a Services applicatifs (logger injectable) | `solidarity-service.ts` (8), `space-service.ts` (5), `messaging.use-cases.ts` beam (3), imperia audit/supervisor/policy (6), `identity-controller.ts` (3), `feed-engine/index.ts` (4), auth jwt (2)… | ~40 |
| 2b Wiring/composition server+shell | `src/server/routes/mcp-routes.ts` (8), `bac-wiring.ts` (3), `src/shell/*` (editor 3, ssr-auth 3, theme-persistence 3, dynamic-bac-registry 2…) — brancher le logger de composition existant | ~35 |
| 2c Packages infra | `workspace-loader.ts` (4), `middleware-pipeline.ts` (3), `observability` consommateurs, events, http, control-plane, sdk feature-flags (2)… | ~35 |
| 2d MCP stdio | `packages/mcp/src/stdio-server.ts` (10) | 10 |
| 2e Navigateur / vues | `citadelle-view.ts` (2), `renderer.ts:460` (`console.log` dans un `onclick` CTA) | 3 |

Contraintes spécifiques :

- **2d stdio** : stdout est réservé au JSON-RPC. Ne **pas** brancher le `ConsoleLogger`
  générique tel quel ; créer/interdire un logger **stderr-only** pour le bootstrap stdio
  (les `console.error/warn` actuels y vont déjà, les éventuels `console.log` sont un bug latent).
- **2e navigateur** : pas de `LoggingPort` côté client inline ; retirer le `console.log` du CTA
  (`renderer.ts`) et passer les logs de vue par le canal client existant ou les supprimer.
- Chaque tranche : tests du package touché + re-run ciblé (`--scope=diff` pendant le lot).

### Lot 3 — `no-math-random` : IDs déterministes (P0 : −18 / allowlist : 2)

Vrais positifs = générations d'IDs. Remédiation : `crypto.randomUUID()` (déjà le pattern dominant
du repo) ou le `CryptoPort` quand un port domaine existe, en retirant le préfixe `Date.now()` devenu inutile.

- **Priorité sécurité/finance** : `packages/auth/src/oauth/social-auth-service.ts:371,421`
  (IDs utilisateur OAuth prévisibles !), `packages/mcp/src/execution/idempotency.ts:117`
  (clé d'idempotence randomisée = rejeu possible), `subscription-payment-service.ts:818` (référence paiement).
- **Standard** : mcp execution/context, permission-gate, gateway, providers portfolio/workflows ;
  adapters email-ses/smtp (fallback `messageId`), intelligence-typesafe `decisionId`,
  migrations runner, plugin-engine hook-engine, cli dev-server/folder-manager, citadelle
  OTP delivery (in-memory dev, mais même correction), portfolio media-management.
- **Jitter légitime (2)** — `outbox-daemon.ts:65` (jitter de poll) et `scripts/import-gsmarena.ts:740`
  (backoff) : l'aléa est voulu. → allowlist ciblée `reason: "poll jitter"` plutôt qu'un faux fix,
  ou jitter déterministe dérivé d'un hash.

### Lot 4 — `no-untracked-todo` réels (P0 : −3) — quick win, mais 1 bug latent

- `apps/geon/src/application/geon.service.ts:529` : `verified.placeId ? undefined : undefined` —
  condition morte, `spaceId` **toujours** `undefined`. Implémenter la récupération via la place
  (ou corriger le find-or-create) et valider par le test geon concerné ; à défaut, ticket daté.
- `packages/server/src/bac-discovery.ts:148` : implémenter `validateConfig(...)` ou `TODO(#ticket)`.
- `src/server/middleware/health-check.middleware.ts:54` : implémenter les checks DB/Redis ou ticket daté.

### Lot 5 — `no-alert` (P0 : −8)

- `apps/citadelle/src/presentation/citadelle-view.ts` (5 `alert`, 2 `confirm`) : succès/erreurs →
  `showToast` existant (`window.showToast`, shell-client-scripts) ; les 2 `confirm`
  (anonymisation RGPD irréversible, révocation de sessions) → modale de confirmation du shell.
  **Test manuel humain obligatoire** (parcours RGPD sensible).
- `src/shell/client/shell-client-scripts.ts:101` : `window.confirm` encapsulé dans le helper
  de dialogues du shell — remplacer l'implémentation par la modale promise-based, ou allowlist
  temporaire justifiée le temps de la refonte dialogues.

### Lot 6 — `no-empty-catch` (P0 : −18)

Remédiation du checker elle-même : traiter, relancer, **ou commenter explicitement** pourquoi
l'avalement est sûr (un commentaire dans le bloc fait sortir du pattern regex).

- **Browser safe-swallow (13)** : `shell-client-scripts.ts` (6 : localStorage), `navigation/mobile.ts`
  (3 : history), `pages/auth/bac/home/search` (5 : storage/parse) → commentaire explicite par
  occurrence (`catch (e) { /* storage indisponible (navigation privée) : état par défaut */ }`).
  Ne pas ajouter de log navigateur.
- **Avalements réels (4)** : `citadelle-view.ts:1463` (`.catch` vide), `solara composer.ts:123`
  (DELETE média), `solara-view.ts:383`, `imperia-consoles.ts:727` (JSON.stringify metadata) →
  journaliser (logger/toast selon contexte) ou propager.

### Lot 7 — `no-unknown-chain` P1 (warn : −171 visés, par sous-pattern)

Warnings non bloquants (PRD-0012) : traiter après les P0, pattern par pattern.

- **7a Template MANIFEST (28, ~14 apps × 2)** : racine dans `apps/_template/src/index.ts`.
  Typer `MANIFEST` à la source (`satisfies ApplicationManifest` ou validation par schéma au
  chargement dans le bootstrap BAC), puis propager mécaniquement aux apps. Gain rapide et sûr.
- **7b Frontière SQL `Record<string, unknown>` (~66)** : les repos postgres castent chaque ligne
  avant hydratation. Chantier amont : typer `DatabasePort.query<T>` côté adapter
  (`database-postgres` fait déjà `res.rows as unknown as T[]`) puis typer les fonctions
  `hydrate*`/`rowTo*` par le type de ligne réel. Prioriser geon, citadelle (user/mfa), commerce (cart/order).
- **7c Casts hétérogènes (~77)** : au cas par cas (type guards). Les frontières réellement
  non typées (`cache-redis`, `kafka`, `rabbitmq` génériques `data as unknown as T`) sont des
  candidates à une justification ciblée plutôt qu'à un typage forcé.

### Lot 8 — `no-as-never` P1 (warn : −89 visés)

Concentré : **geon 43** (`index.ts` 23, `geon-routes.ts` 16, `geon-service-provider.ts` 4).
Cause racine vérifiée : les handlers capability reçoivent `input: unknown` et un `auth` ad-hoc
(`{userId, permissions, roles, spaceId?}`), puis castent en `never` vers les DTOs du service
(`CreatePlaceInput`, IDs brandés `UUID`, `AuthorizationContext`).

- Fix design geon : schémas d'entrée par capability + **un** mapping `auth → AuthorizationContext`
  factorisé dans `index.ts` ; côté routes HTTP, parser/typer le body une fois avant l'appel service.
  Même pattern, plus petit : solidarity-controller (8), portfolio-controller + proposal-service (7).
- `scripts/seed-*` + `check-capability-contract.ts` (11) : les helpers clients BAC exigent des
  interfaces que les seeds ne satisfont pas → typer les helpers, ou allowlist `scripts/` justifiée
  (déjà le cas pour `no-console`).

### Lot 9 — `no-explicit-any` P1 (warn : −6)

- `packages/container/src/container.ts:12` : `new (...args: any[])` → `unknown[]` (DI générique).
- `packages/mcp/src/providers/spaces.ts` (4) : constructors `any[]` → `unknown[]`, `metadata?: any` → `Record<string, unknown>`.
- `packages/mcp/src/tool-contract.ts:79` : `MCPToolHandler (input: any, …)` — cœur du typage MCP ;
  chantier dédié `input: unknown` + narrowing par schéma d'outil (ne pas traiter en passant).

## 4. Porte de sortie (définition de « terminé »)

1. `pnpm mosaix check:slop` → **0 erreur P0** (les P1 restants sont soit corrigés, soit
   qualifiés : entrée `.slop.json` motivée ou ticket daté au backlog).
2. Tests verts des packages touchés à chaque lot (au minimum : `packages/conformance` pour le
   lot 0, tests service des apps pour les lots 2–6, build/typecheck geon pour le lot 8).
3. Vérification humaine après chaque lot (AGENTS.md §1.3) — en particulier lots 3 (auth/OTP),
   4 (geon spaceId), 5 (RGPD).
4. Relecture HEAD avant clôture de chaque lot (§7.9) : ne jamais écraser un commit concurrent.

## 5. Risques identifiés

- **Bug latent geon** : `spaceId` toujours `undefined` (lot 4) — la correction peut changer un
  comportement aujourd'hui « stable par accident » ; test dédié requis.
- **Pollution stdout MCP stdio** : un mauvais branchement de logger au lot 2d casse le transport.
- **Sécurité** : IDs `Math.random()` OAuth (lot 3) et clé d'idempotence MCP — traiter avant le reste du lot 3.
- **Dérive d'allowlist** : les lots 1/3(jitter)/7c ouvrent des exceptions ; chacune doit rester
  par-chemin avec `reason`, relue à chaque PR (skill `slop-check`, étape 3).
- **Arbre sale** : démarrer sans savepoint mélangerait dette et WIP en cours (voir §2).

## 6. Estimations

| Lot | Findings résorbés | Risque | Taille |
|---|---:|---|---|
| 0 Checker | 8 E + 3 W | Faible | XS |
| 1 Sinks console | 6–9 E | Nul (allowlist) | XS |
| 2 Console (2a–2e) | ≈137 E | Moyen (comportement log) | L (découpé en 5 tranches) |
| 3 Math.random IDs | 18 E (+2 allow) | Moyen (auth/idempotence) | M |
| 4 TODO réels | 3 E | Moyen (geon) | S |
| 5 Alert → toast/modale | 8 E | Moyen (UX RGPD) | M |
| 6 Empty catch | 18 E | Faible | S |
| 7 Unknown-chain | ≤171 W | Variable | L |
| 8 As-never (geon…) | ≤89 W | Moyen (typage) | M–L |
| 9 Explicit any | 6 W | Faible sauf MCP contract | S |

Total P0 : 203 = 8 (lot 0) + 9 (lot 1, dont 3 si plugin-sandbox est allouable) + 137 (lot 2)
+ 20 (lot 3 : 18 fixes + 2 jitters alloués) + 3 (lot 4) + 8 (lot 5) + 18 (lot 6).
Le solde allouable au maximum est de 8 à 11 findings, tous par-chemin avec `reason`.

## 7. Statut d'exécution au 2026-12-10 (subagents parallèles à périmètres disjoints)

Re-run consolidé après les lots 0, 1 (partiel), 3, 4 (agent principal) et 6 :
**147 erreurs / 257 warnings** (départ : 203/266, soit −56 E / −9 W).

| Règle | Avant | Après | Reste à traiter |
|---|---:|---:|---|
| `no-console` | 146 | 102 | 2a faite (−37, vague 2) ; reste lots 2b–2e (−99) dont arbitrage `plugin-sandbox` (3, inclus) |
| `no-math-random` | 24 | **0** | Jitters alloués (`.slop.json`), IDs en `crypto.randomUUID()` (163 tests verts) |
| `no-empty-catch` | 18 | **0** | Résiduel signalé : DELETE média solara best-effort (asset orphelin possible) |
| `no-alert` | 10 | **0** | Lot 5 fait (agent principal) : toast + `promiseConfirm` du shell, repli fail-closed |
| `no-untracked-todo` | 4 | **0** | Geon `spaceId` implémenté, `bac-discovery` validé fail-closed, health-check TODO daté 2027-03-31 |
| `no-ts-ignore` | 1 | **0** | Auto-référence éliminée par le lot 0 |
| `no-unknown-chain` | 171 | 166 | Lot 7 |
| `no-as-never` | 89 | 85 | Lot 8 (geon : frontières aujourd'hui fonctionnellement mortes — voir analyse §8 ci-dessous) |
| `no-explicit-any` | 6 | 6 | Lot 9 |

Lots exécutés par subagents (aucune commande Git écrivante, périmètres disjoints) :
lot 0 (checker : `allow` par règle sur la suite slop, refines commentaires — TODO en variante
« prose vs directive », `observability.ts` corrigé dans l'`allow` P0-04 ; 10/10 tests suite),
lot 3 (18 sites IDs ; format `media_` préservé via regex de test existante), lot 6 (18 catch,
122 tests). Analyses livrées : inventaire 2a (38 occurrences, 13 fichiers — paramètre logger
**optionnel avec défaut** obligatoire vu les instanciations tests/scripts ; décision
`Logger` vs `LoggingPort` et dépendance `@mosaix/core` requises) et lot 8 geon (plan 8.1→8.5 ;
arbitrages i–v : zod, enveloppes, politique permissions, strip/strict, plages lat/lon).

Restant bloquant avant exécution 2a/8 : trancher les arbitrages logger/dépendances (2a) et
i–v (lot 8) — voir le bilan de session. Vérification humaine requise après chaque lot livré.

**Vague 2 (2026-12-10, arbitrages utilisateur : voie A partout + `@mosaix/core` ajouté ;
geon = dogfooding/conventions)** — re-run consolidé : **102 erreurs / 257 warnings**,
toutes les erreurs restantes sont du `no-console` (lots 2b–2e ; top : stdio MCP 10,
`mcp-routes` 8, workspace-loader 4). Tranche 2a exécutée par 4 subagents (−37 console :
imperia 10, solidarity 8, spaces 5, feed-engine 4 en interface locale no-op — la matrice
d'architecture interdit `@mosaix/core` aux packages `capability`, résidu silencieux via le
registre statique à arbitrer — beam 3 + site stdio error-only, identity-controller 3,
subscription 2, jwt 2 ; tests ciblés verts partout, typechecks propres hors erreurs
composites préexistantes citadelle/geon). Lot 5 exécuté par l'agent principal (−8 alert).
Sous-lot 8.1 livré : `geon-schemas.ts` + `authorization-context.ts` (+41 tests, 71/71 geon
verts), conventions frères suivies (zod copié de subscription, throw des handlers spaces/
solara, interfaces structurelles locales) ; branchements 8.2–8.4 restants, avec question
ouverte sur la politique permissions (le `GrantPrincipal` kernel ne porte pas de permissions).
`pnpm install` consolidé effectué (liens `@mosaix/core` ×3, `zod` geon en place).
Vérification humaine de la vague 2 requise avant vague 3 (notamment le nouveau format JSON
des logs `ConsoleLogger` et les fondations geon).

## 8. Arbitrages ChatGPT (direction, 2026-12-10)

Source : conversation bridge `2a6c491b-7696-4dfe-8d66-a93e213d5e44` (ChatGPT
`6b1b290d-12e4-83ea-8f5d-38057c778f98`), deux échanges (arbitrages puis preuve kernel).

- **Logging (règle matrice)** : le type de package décide du contrat autorisé —
  `app-application` → `Logger` @mosaix/core injecté ; `capability` →
  `@mosaix/ports-logging`/interface locale ; `port` → contrat seul ; `contracts` → aucun
  logging. Pas de refactor rétroactif de la vague 2 (les apps sont `app-application`).
- **Q1 feed-engine → C** : dépendre de `@mosaix/ports-logging`, pas de no-op implicite
  silencieux en production (dégradé toléré seulement temporaire, observable et documenté).
- **Q2 plugin-sandbox → B** : injecter le logger de l'hôte dans la fabrique du sandbox ;
  le sandbox est un adaptateur, pas un sink (allowlist seulement si disproportionné).
- **Q3 geon permissions → A court terme, C cible** (B rejetée) : injection des permissions
  du manifeste **uniquement en mode `all`** (preuve kernel lue : `kernel.ts:547-593`
  vérifie scope tenant + grant du principal effectif avant l'exécuteur ; geon = 1 permission
  par capability, mode défaut `all`). En mode `any`, aucune injection d'ensemble. Cible C :
  `GrantPrincipal` enrichi des permissions accordées + provenance. Test de caractérisation
  all/any/principal absent/refus kernel requis.
- **Q4 geon erreurs → throw** (convention spaces/solara), `{error}` seulement aux frontières
  protocolaires explicites.
- **Q5 séquence vague 3** : 2d stdio → 2b wiring → geon 8.2–8.4 → 2c/2e → 7a → lot 9.
  Arrêt par vague : zéro nouveau P0, tests verts, `diff --check` propre ; fin de vague 3 :
  zéro P0. P1 : aucune augmentation nette, chaque dette restante a propriétaire + échéance.
- **Q6 micro-résidus** : (a) fallback spaces — brancher seulement si le logger est déjà
  disponible chez l'appelant ; (b) DELETE média solara — le commentaire seul ne suffit pas
  si l'orphelin est durable : erreur observable minimum + réconciliation/retry durable après
  vérification des mécanismes existants (pas de système de jobs aveugle) ; (c) health-check —
  TODO daté validé, probes réelles avant branchement.
- **Validation rétroactive** : fail-closed RGPD accepté **à condition** qu'une autre
  interface permette information compréhensible + action explicite quand la modale est
  absente (à compléter : notification d'annulation) ; `validateConfig` fail-closed validé ;
  TODO health-check validé.

## 9. Statut vague 3 — zéro P0 (2026-12-11)

Re-run final : **`check:slop` = 0 erreur / 191 warnings** (départ 203/266 ; sortie CI
débloquée). Vague 3a par subagents (2d, 2b server/shell, feed-engine C, sandbox B,
geon 8.2/8.3) puis 3b exécutée par l'agent principal (quota subagents épuisé) :
geon 8.4 routes HTTP (`req.principal`, parsers 8.1, 90/90 tests geon) + alignement
`manage` au manifeste (6 capabilities, invariant de test mis à jour), reliquat console
56→0 par type matrice (Logger core injecté/module ; capability/adapter/foundation →
contrat port local ou sink stderr documenté — `api-runtime`/`http`/`events`/`support`
sans dépendance core pour éviter les cycles), 7a (`satisfies ApplicationManifest` :
template + 12 apps propagées, suppressions des champs `experience.frontend` morts des
MANIFEST TS ; shifty restauré en résidu — isolation `"isolated"` hors contrat, 2 casts
conservés), lot 9 partiel (container `unknown[]`, provider spaces `Record/unknown[]` ;
`MCPToolHandler any` conservé : choix documenté de bivariance, chantier générique séparé).

Dette P1 restante — propriétaire + échéance par item (critère ChatGPT Q5) :

| Reste | Nb | Propriétaire | Échéance |
|---|---:|---|---|
| `as unknown as` frontière SQL / hétérogènes (lot 7b/7c) | 140 | adapters/database + repos postgres | vague suivante (typage des lignes) |
| `as never` handlers/routes (solidarity-controller 16, core kernel 8, seeds…) | 50 | apps concernées (pattern geon 8.3/8.4 à répliquer) | vague suivante |
| `any` contrat MCP (`tool-contract.ts`) | 1 | packages/mcp | chantier handlers génériques |
| Casts MANIFEST shifty | 2 (inclus dans 140) | packages/contracts (union isolation) ou shifty | décision contrat |

Vérification humaine requise : activation auth des routes geon (401 systématique →
principal réel), admission `manage` plus stricte sur 6 capabilities, format JSON des
nouveaux logs module (server/shell/packages), DELETE média solara (retry persistant).
