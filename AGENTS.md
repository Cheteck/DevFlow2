# AGENTS.devflow

> **Document vivant.** Ce fichier s'améliore à chaque session.
> Chaque agent qui le lit a le droit — et le devoir — de proposer
> des ajouts, des corrections et des suppressions. Voir §2.
>
> Index de la constitution, lu par tous les harnais (Claude via
> `@AGENTS.md`, Codex et les autres directement).
> Les règles détaillées vivent dans `.project/constitution/` ; les sections §1, §9 et §11 restent ici.

## 1. Principes stables (ne pas modifier sans accord explicite)

Ces règles sont le socle. Elles changent rarement, et jamais seules.

1. **Sécurité d'abord** — Save point Git avant toute modification non triviale.
2. **Un changement à la fois** — Une chose, puis vérification, puis la suivante.
3. **Vérification humaine** — L'utilisateur teste manuellement après chaque changement. L'agent attend la confirmation.
4. **Demander avant de détruire** — Suppression, renommage massif, nouvelle dépendance : toujours demander.
5. **Ne pas inventer** — Une information manquante se demande, elle ne se devine pas.

## 2. Protocole d'amélioration de ce fichier

> Voir `.project/constitution/improvement-protocol.md` (signaux, niveaux, anatomie des règles, anti-obésité, nettoyage, édition).

## 3. Contexte du projet

> Voir `.project/constitution/context.md` (contexte MosaiX/IJIDeals, prérequis Docker + Verdaccio).

## 4. Organisation du code

> Voir `.project/constitution/code-organization.md` (rangement, SRP, nommage, BAC `@ijideals/*`).

## 5. Frontières entre modules métier — OPTIONNEL

> Voir `.project/constitution/module-boundaries.md` (modules métier et frontière Server ↔ Shell).

## 6. Avant d'écrire du code

> Voir `.project/constitution/before-after-code.md` (§6 avant code, §7 après code).

## 8. Workflows disponibles

> Voir `.project/constitution/workflows.md` (catalogue des commandes et format des workflows).

## 9. Glossaire métier

| Terme | Définition | Ne pas confondre avec |
|---|---|---|
| `SetupProvider` | Extension d'installation fournissant une liste d'étapes d'initialisation | ServiceProvider |
| `SetupStep` | Étape unitaire d'installation avec exécution idempotente et vérification facultative | Migration |
| `SetupContext` | Contexte d'exécution de l'assistant d'installation (chemin racine, loggers, état) | CommandContext |
| `Contrat transversal réutilisable` | Contrat de `@mosaix/contracts` couvrant une responsabilité déjà définie (ex: SurfaceContract, ContributionContract, CompositionContext, LayoutContract, NavigationContract, WidgetContract) | Nouveau contrat spécifique créé sans vérification d'existant |
| `AdminPageContribution` | Contrat de `@mosaix/contracts` décrivant une console administrative déclarée par un BAC, avec destination, permission et rendu | Sous-vue SSR (`BacDescriptor`) ou page publique d'authentification |
| `Sous-vue` | Vue interne d'un BAC sélectionnée par `?view=`, avec politique SSR déclarée dans `config/shell.config.json` | Page autonome ou contribution d'administration |
| `Dashboard du Space` | Module natif de Spaces de pilotage du Space actif (membres, modules, activité), alimenté par les capacités des BAC | Administration de la plateforme (Imperia) ou profil utilisateur |
| `EventSeries` | Agrégat générateur Avenza (Phase 4) : règle structurée + défauts partagés copiés aux occurrences à leur création ; sans participation ni capacité propres | Événement parent, participation globale, pool de capacité partagé |
| `Occurrence` | Instance d'événement d'une série, portée par un `AvanzaEvent` autonome (`seriesId` + `occurrenceIndex`) avec son cycle de vie, sa participation et sa capacité propres ; exception = ligne modifiée, règle inchangée | Événement ponctuel (`seriesId = null`, occurrence implicite Phase 1) |
| `Session d'événement` | Sous-unité de programme d'une occurrence (Phase 4b), avec capacité propre seulement si réservation Booking déléguée (Phase 4c, autorité unique) | Créneau Booking (slot), inscription Event |
| `Inscription de session` | Engagement distinct d'un acteur dans une session d'une occurrence (`SessionRegistration`, Phase 4b) : exige une participation **confirmée** à l'occurrence, capacité propre avec liste d'attente FIFO ; jamais fusionnée avec l'inscription Event | Inscription à l'événement (occurrence), réservation Booking |
| `EventResourceCommitment` | Lien canonique Avenza↔Booking d'une session déléguée (Phase 4c) : référence ressource+slot et progression de compensation persistée ; autorité du lien côté Avenza, jamais copie de disponibilité/réservations | Réservation Booking, déclaration de ressource |
| `Provider System` | Ensemble des capacités **configurables et interchangeables** gouvernées par Imperia (logging, cache, storage, database, email, events, search, feature-flags) | Bootstrap Capability, Native Runtime Dependency |
| `Bootstrap Capability` | Capacité nécessaire à l'initialisation, résolue avant les providers (SecretResolver, config loader, validation d'environnement, composition) | Provider System |
| `Native Runtime Dependency` | API runtime stable utilisée directement sans port (`node:crypto`, `Date`, `process`, `Buffer`, `URL`) | Port/Adapter créé par réflexe |
| `Port métier` | Contrat exprimant un besoin métier/applicatif (`PasswordHasher`, `TokenSigner`) | `CryptoPort` générique qui recopie une API de bibliothèque |

Règle : tout nouveau terme métier rencontré doit être ajouté ici avant d'être utilisé ailleurs. Signal de **niveau 1** — l'agent ajoute directement et le mentionne.

## 10. Ce qu'il ne faut jamais faire

> Voir `.project/constitution/prohibitions.md` (interdits Git, SOLID, submodules, dogfooding).

## 11. Changelog de ce fichier

> Une ligne par modification. Jamais réécrit, jamais purgé. Mémoire du fichier et garde-fou contre la dérive.

| Date | Niveau | Modification | Signal |
|---|---|---|---|
| 2026-11-10 | v2 | Réécriture selon le modèle auto-améliorant : protocole d'amélioration (§2), anti-obésité 250 lignes (§2.4), nettoyage périodique (§2.5) | demande utilisateur |
| 2026-11-11 | v2 | Ajout du workflow `migration-conversion` au catalogue (§8) | pattern répété côté humain |
| 2026-11-11 | v2 | Catalogue §8 corrigé : chemins workflows réels (`.project/workflows/`) au lieu de `.rescue/workflows/` inexistant | chemin obsolète |
| 2026-11-11 | v2 | §10 : aucune commande Git écrivant dans l'arbre ou l'historique sans accord explicite ; reformatage soumis au périmètre annoncé | règle contrariée (restauration unilatérale) |
| 2026-11-19 | v2 | §7.6 : toute correction d'un contrat partagé inclut le balayage de ses consommateurs (grep + tests) | erreur de l'agent due au contexte (P0-3 → 9 tests portfolio cassés) |
| 2026-11-19 | v2 | §3 : prérequis d'exécution locale (Docker `db`/`cache`, base `mosaix_dev` migrée, `.npmrc` limité à `@mosaix`/`@ijideals`, aucun secret dans le dépôt) | erreur de l'agent due au contexte (401 Verdaccio + `localhost:3000` injoignable) |
| 2026-11-20 | v2 | §7.7 : vérifier qu'un fichier écrit compile (typecheck/transpile/commande réelle) avant de rendre la main | erreur de l'agent due au contexte (`steps.ts` livré avec exports dupliqués, découvert par l'utilisateur sur `pnpm mosaix migrate`) |
| 2026-11-21 | v2 | §7.8 : envoi à un bridge LLM externe — découpage < 50 000 chars, vérification des parties reçues | erreur de l'agent due au contexte (renderer.ts analysé à 1/3 sans détection initiale, relance requise) |
| 2026-11-21 | v2 | §4 enrichi SRP ; règles SOLID (OCP, LSP, ISP, DIP) intégrées dans §10 ; §12 et §13 supprimés | analyse violations SOLID dans src/ (15 violations, 5 principes) |
| 2026-11-21 | v2 | §9 : ajout du terme "Contrat transversal réutilisable" pour prévenir la duplication des contrats @mosaix/contracts dans le Workbench | audit Phase 0 MosaiX Workbench (découverte des contrats experience existants) |
| 2026-11-22 | v2 | §4 : Généralisation du namespace @ijideals/* à tous les BACs (apps/*), @apps/* obsolète | demande utilisateur |
| 2026-11-23 | v2 | §10 : tout nouveau submodule versionne un `.gitignore` (`node_modules/`, `dist/`, `*.tsbuildinfo`) | 134 sous-modules sales en permanence à cause de `node_modules/` non ignoré |
| 2026-11-26 | v3 | Modularisation : §§2-8 et §10 extraits vers `.project/constitution/` ; nouvelle règle de frontière Server ↔ Shell dans `module-boundaries.md` | demande utilisateur |
| 2026-11-29 | v2 | §8 : commande `mosaix admin:create` (bootstrap `superadmin`, idempotent, fail-closed) ajoutée à `@mosaix/cli` | demande utilisateur |
| 2026-11-29 | v2 | §8 : help CLI complet — `mosaix help` / `mosaix help <commande>`, alias `--help`/`-h`, `list` registry-backed groupé, descriptions sur toutes les commandes | demande utilisateur |
| 2026-11-30 | v2 | §9 : ajout de `AdminPageContribution`, `Sous-vue` et `Dashboard du Space` ; aucun nouveau contrat créé | signal de niveau 1 — audit architectural des pages IJIDeals |
| 2026-12-05 | v2 | §4 : règle de nommage sans ambiguïté avec l'existant (ex. `runtime-contracts` → `infrastructure-contracts`) | décision implicite de l'agent sur le nom d'un package |
| 2026-12-05 | v2 | §4 : politique d'abstraction hexagonal pragmatique (YAGNI) — 3 catégories, 6 règles, cas clock/id/crypto/secrets/config ; §9 : 4 termes associés | recommandation utilisateur (sur-abstraction des dépendances techniques) |
| 2026-12-09 | v2 | §7.9 : revérifier le HEAD du dépôt touché avant clôture et réintégrer tout commit concurrent (jamais d'écrasement/restore aveugle) | erreur de l'agent due au contexte (commit 73bc9e8 apparu pendant la refonte ORM, failli être écrasé) |
| 2026-12-09 | v2 | Lot 0 consolidation fondations : 5 `responsibilities.md` alignées sur le code réel (foundation, ui-runtime, bac-runtime, cache, schemas) + gabarit `library/responsibilities` ; `PACKAGES.md` corrigé | signal répété doc/code (audit fondations, plan R1) |
| 2026-12-09 | v2 | Programme fondations Lots 0-4 clos comme audit/remédiation (validation ChatGPT, réserves P1/P2) ; ADR-0048..0052 acceptées sur arbitrage ChatGPT ; intégrations restantes aux chantiers propriétaires (pipeline 1C, D1/D2 server, hasher 1D, core→support, build mcp, pnpm check complet à rejouer) | décision mainteneur suivant arbitrage ChatGPT |
| 2026-12-12 | v2 | §9 : ajout de `EventSeries`, `Occurrence` et `Session d'événement` (cadrage Phase 4 Avenza, `.project/reports/AVENZA-PHASE4-STUDY-2026-12-12.md`) | signal niveau 1 — cadrage Phase 4 arbitrage ChatGPT (GO P4.0, GO conditionnel P4.1) |
| 2026-12-12 | v2 | §9 : ajout de `Inscription de session` (cadrage P4b, `.project/reports/AVENZA-PHASE4-STUDY-2026-12-12.md`) | signal niveau 1 — cadrage P4b arbitrage ChatGPT (GO P4b.0, HOLD P4b.2/b.3) |
| 2026-12-12 | v2 | §9 : ajout de `EventResourceCommitment` (cadrage P4c, `.project/reports/AVENZA-PHASE4C-STUDY-2026-12-12.md`) | signal niveau 1 — cadrage P4c arbitrage ChatGPT (GO P4c.0, GO conditionnel P4c.1, HOLD P4c.2/c.3) |


