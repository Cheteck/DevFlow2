# Nettoyage documentation — 2026-12-10 (audit CTO)

Objectif (directive propriétaire) : mettre à jour la doc, supprimer tout doc expiré.
Savepoint préalable : commit `421ec56` « chore(doc): savepoint avant nettoyage » (seed v2 + constitution + ADR/working déc. 2026). Aucune écriture applicative hors doc.

## Supprimés (expirés / périmés, sans référence code vivante)

| Classe | Fichiers | Motif |
|---|---|---|
| `.project/_archive_review/` | 94 | Rapports de session sept.–nov. 2026 ; déjà couverts par `changelog.md` + commits. Zone de rétention devenue doublon. |
| `.kilo/` | 1 plan (+ `.gitignore`) | Plan `mosaix admin:create` livré le 2026-11-29 (AGENTS.md §11) ; résidu d'outillage Kilo Code. |
| Scratch racine | 46 | `test-cols*.mjs`, `test-db*.mjs`, `verify-*.mjs`, `.tmp-*`, `dbg-tmp.ts`, logs `test-output*.txt` — probes one-shot hors vitest/eslint (dont `verify-beam-schema2.mjs` syntaxiquement cassé). |
| Rapports racine nov. | 62 `.md` | `DUPLICATION_*`, `DEVSERVER-*`, `EXPERIENCE-ENGINE-*`, `IJIDEALS-*`, `SHIFTY_*`, `AUDIT_ET_GAP_*`, `AUDIT_*`, `PORTS_ADAPTERS_*`, `RAPPORT_*`, `ANALYSE_*`, `ETUDE-*`, `liste-pages.md`, `plan-test-data.md`, etc. Supersédés par `.project/reports/AUDIT-ROADMAP-P0-P1-2026-12-09.md` (vérifié 2026-12-10) et ADR-0039→0047. Validé `rg` : aucune référence depuis `*.{ts,js,mjs,json,yml}` hors bruit (`audit` générique, `SERVER_STACK_ANALYSIS`→`server-consolidated-summary.json` mort lui-même). |
| Artefacts | `AUDIT_REUSABLE_CAPABILITIES.md` (2 o, vide), `audit.md`, `conversation-checkpoint.md` | Vides / checkpoints de session. |

## Déplacés (conservation historique, hors racine)

`.project/archive/audits-2026-12/` : `TECHNICAL_DEBT_INVENTORY.md`, `MUTUALIZATION_DECISIONS.md`, `STATIC_ANALYSIS_DUPLICATION_REPORT.md`, `PROCESS_OPTIMIZATION_AUDIT.md`, `MOSAIX_ARCHITECTURE_AUDIT_REPORT.md`, `PACKAGE_USAGE_REPORT.md`, `MIGRATION_PLAN.md`, `MIGRATION_REDAUNDANT_COMPONENTS_COMPLETE.md`, `MOSAIX-PLUGIN-ENGINE-REMEDIATION-ROADMAP.md` — datés nov.–déc. 2026, aucune référence code ; ils restent lisibles comme snapshots, ils ne polluent plus la racine.

Résultat racine : **82 → 11 `.md`** (`AGENTS`, `README`, `FRAMEWORK`, `PACKAGES`, `PLAN-VERIFICATION`, `PORTFOLIO_REFACTORING_PLAN`, `MOSAIX_APPLICATION_RUNTIME_SPEC`, `PREPARATION-GO-MULTI-ACTEURS`, `QUESTIONNAIRE-DECISIONS-RESTANTES`, `ETUDE-PROFILS-ACTEURS-SOLARA`, `DESIGN_SYSTEM_SPECS`).

## Mis à jour (état vérifié code/tests le 2026-12-10)

| Fichier | Correction |
|---|---|
| `.project/dashboard.md` | En-tête + §1 + §3 : dates, compteurs BAC (14 réels) et tests (~450 fichiers), blockers P0-7/8/9 **partiels**, suppression des affirmations fausses COD/delivery, source de vérité unique. |
| `.project/backlog/BACKLOG.md` | En-tête : recomptage 36 actifs (4 P0 · 11 P1 · 21 P2) ; `MIG-IMMUT-01` et `PLG-04` soldés DONE après vérification code ; namespace PROD-R03/R04/R08 fusionné avec ordre CTO R04→R03→R08. |
| `.project/backlog/RELEASE-READINESS.md` | Gate daté 2026-10-09 → état 2026-12-10 : cases prouvées cochées (MCP-03c, AUCTION-PERSIST, PIM sans price/stock, BOUND-07), reste rouge explicite (COD absent, PROD-R04 non câblé, AUTH-E2E VERIFY). |
| `.project/PRODUCTION_ROADMAP.md` | P0-7/8/9 : OPEN → PARTIEL avec preuves et manques précis. |
| `.project/PROJECT_OVERVIEW.md`, `PRODUCTION_AUDIT.md`, `CLEANUP_REPORT.md` | Bannières « snapshot gelé » (ne plus éditer ; vérité = dashboard + AUDIT-ROADMAP 2026-12-09 + changelog). |

## Vague 2 (même jour) — `docs/`, `.project/reports|working|knowledge`

Inventaire complet re-fait (dates + suivi Git + références code). Critère identique : expiré = audit ponctuel nov. 2026 supersédé, zéro référence `*.{ts,js,mjs,json,yml}`.

| Zone | Action | Détail |
|---|---|---|
| `docs/` (40 → 26) | 14 déplacés en archive | `dev-config-audit`, `nav-audit/nav-refonte-spec/nav-socle`, `plans/dev-server-modernization`, `UNIFIED_DEV_SERVER_ARCHITECTURE(.md+.html)`, `ui-package-audit*` (×2), `mobile-navbar-design-system`, `SERVER_CONTROL_API`, `IJIDEALS-ECOSYSTEM-ROADMAP`, `MOSAIX-ROADMAP-EVOLUTION`, `plans/citadelle-frontend-consolidation`. Restent : conventions BAC/architecture (déc.), `docs/bacs/*`, runbooks, `booking-payment-contract` (référencé par `packages/contracts`), ADR. |
| `.project/reports/` (50 → 15) | 36 pré-décembre archivés, 0 supprimé | sessions + phases 01-05 du 2026-11-09/11, `strangler-*`, `quality-analysis-2026-11-03`, `architecture-sanity`, `DEV-SERVER-MIGRATION-PLAN`, `ETAT-DES-LIEUX`, `P0-MOSAIX-IJIDEALS-ETAT-DES-LIEUX`, `REPOSITORY_ECOSYSTEM_COHERENCE_AUDIT`, `migrations-*-2026-11-09` — conservés en archive (valeur historique), hors dossier actif. Restent : lots 1B/2C/2D/3/4/5/7 (déc.) + `AUDIT-ROADMAP` + ce rapport. |
| `.project/working/` (10 → 4) | 6 supprimés | `chatgpt-context-bundle.md` + `chatgpt-prompt-2.md` (prompts ChatGPT one-shot du 2026-11-01), `commit-msg-7.txt`, `P1.1-P1.2-EXECUTION-PLAN.md`, `PLAN-GLOBAL-MVP-IJIDEALS.md`, `session-report-2026-10-31.md`. Restent : 4 plans déc. 2026 actifs. |
| `.project/knowledge/` (11) | **0 touché** | Connaissance durable référencée (`auth-terminology`, GSD, runbooks C4, `component-documentation-convention` utilisé par `check-component-docs`) ; `mcp-tool-contracts` (déc.) et `capability-grants-inventory` (déc.) récents. Aucun expiré prouvé. |

Archive totale `.project/archive/audits-2026-12/` : **59 fichiers**.

## Non touchés (volontaire)

- ADR-0001→0047 (`.project/decisions/`) : mémoire verrouillée, seuls les récents ont été versionnés.
- `changelog.md` : vérité intérimaire jusqu'à 2026-12-07.
- Rapports vivants `.project/reports/` (déc. 2026) : versionner reste à faire (hors scope suppression).
- `AGENTS.md` / constitutions : inchangés par ce nettoyage.
