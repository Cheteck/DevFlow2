# Repository Ecosystem Coherence Audit — Final Synthesis

**Repository:** `E:\Projets\devflow` (MosaiX framework + IJIDeals platform)  
**Mode:** Read-only audit. No source code modified.  
**Streams:** Discovery (TASK 01), Duplication/Dogfooding (TASK 02), Architecture/API (TASK 03, ARC-01..17), Tech Debt (TASK 04), Testing/Docs/Reliability (TASK 05, F-01..14), Security/Perf/Dependencies (TASK 06, S1-S10/P1-P6/D1-D4), plus independent cross-review (verified/rejected/merged/new/severity adjustments).

> **Mise à jour 2026-11-29 — Retrait du Workbench.** Le Workbench a été déplacé hors du dépôt vers `E:\Projets\mosaix-workbench` (dépôt git autonome) et **détaché du repo** : submodule retiré (`.gitmodules`, index), dossier `src/workbench/` supprimé, alias `@mosaix/workbench` retirés de `tsconfig.json`/`tsconfig.build.json`/`vitest.config.ts`, entrée workspace retirée de `pnpm-workspace.yaml`, config `config/workbench.ijideals.json` et docs de façade supprimés, code WIP `src/shell/experience/` (façade inerte + tests) retiré, `src/start.ts` rendu autonome. **F-10 (Workbench deprecation drift) est donc résolue** ; les lignes 20/23/57/123/124/142/180 ci-dessous sont conservées pour l'historique de l'audit initial.

---

## 1. Executive summary

The repository is a large monorepo (~135 workspace packages + 13 platform apps + 6 plugins, organized as git submodules). The framework (`packages/*`, `@mosaix/*`) and platform (`apps/*`, `@ijideals/*`) boundaries are conceptually clear, but enforcement is partial and several load-bearing invariants are not actually wired at runtime.

Highest-impact findings cluster around **manifest truth divergence** (JSON vs TS constants, 3-part vs 4-part permission grammar, missing validation), **path-based coupling** that bypasses package boundaries (apps importing `src/shell/...`, packages importing apps by URL), **duplicate HTTP authorities** (ADR-0040 unresolved), **untested real-DB paths and unenforced coverage**, and **demo-mode privilege escalation** reachable in misconfigured deploys. Cross-review confirmed most findings, rejected a few (S1 downgrade, D3 reject), merged several duplicates, and added new findings N1 (manifests ship perms the kernel rejects), N2 (pervasive `as unknown as ApplicationManifest` casts), N3 (phantom declarative dependency).

## 2. Repository architecture map

- **Framework plane:** `packages/*` — core, contracts, schemas, ports (26), adapters (46), http, server, auth, intelligence, experience-engine, theme, cli, mcp, database, cache, etc. (`@mosaix/*`).
- **Platform plane:** `apps/*` — 13 BACs: beam, booking, citadelle, commerce, developer-portal, experience-manager, imperia, inventory, otp, portfolio, shifty, solara, solidarity, spaces, subscription (`@ijideals/*`).
- **Shell host:** `src/shell/*`, `src/server/*`, `src/host.ts` (dead copy of http-pipeline).
- **Workbench:** `src/workbench/` — nested git repo, marked deprecated/passive (ADR-0039) yet still actively tested and imported.
- **Plugins:** `plugins/*` — 6 commerce/solara plugins, zero tests.
- **Config:** `config/bacs.json` (BAC registry), `config/shell.config*.json`, `config/app.config.ts`.
- **Tests:** root `tests/` (~20), per-package `src/*.test.ts`, shell, workbench; single root `vitest.config.ts`, no coverage config.

## 3. Capability inventory (selected)

Framework provides: kernel/RuntimeKernel, application runtime, port/adapter system (26 ports, 46 adapters), HTTP router, auth (JWT scrypt), access control (SSR context, demo mode), database (postgres/sqlite) + RLS/multi-tenant resolver, events (outbox/DLQ/schema-registry), conformance suites (16 contracts + integrity + slop), theme, intelligence, experience-engine, plugin-engine, mcp, cli, dev-server, scaffolding, setup-engine, migrations.

Platform apps use only a subset; many reimplement capabilities locally (events, database multi-tenant, auth in shifty).

## 4. Consolidated findings register (prioritized)

### P0 — Critical

| ID | Title | Evidence | Severity/Conf | Effort |
|---|---|---|---|---|
| SEC-S3 | Demo-mode `?role=admin` escalation in misconfigured deploy | `demo-mode.ts:26`, `profiles.ts:168-173`, `ssr-auth-context.ts:35-43`, `user-routes.ts:35-38` | Medium (downgraded) / Medium | S |
| SEC-S2 | Hardcoded webhook fallback secret, no fail-fast | `psp-webhook-handler.ts:125` | High / High | S |
| ARC-01/02/N1/N2 | Manifest truth divergence + perms kernel rejects + casts defeating compile-time checks | `commerce/mosaix.json:35-38` vs `src/index.ts:36-39`; `schemas:22`; `beam/src/index.ts:30-31`; `as unknown as ApplicationManifest` casts | High / High | M |
| SEC-S4/P4 | Unbounded body parsing on auth/MCP routes | `auth-routes.ts:217-232`, `mcp-routes.ts:176-185` | High / High | S |

### P1 — High

| ID | Title | Evidence | Effort |
|---|---|---|---|
| ARC-03 | Apps import Shell internals; framework imports apps by URL | `imperia/.../plugin-manager.service.ts:2`, `mcp/stdio-server.ts:53,112,157` | M |
| ARC-04 | Shell reaches into BAC infra; enforcement scoped to one dir | `src/shell/bac-migrations.ts:60-91`, `eslint.config.mjs:265` | M |
| ARC-05 | Two HTTP authorities; ShellModule contract contradicts impl | `create-server.ts:61-64`, `start-mosaix.ts:276-283`, `shell-module.ts:45-61`, `shell.ts:19-25` | L |
| ARC-06 | `src/host.ts` dead 1114-line copy | identical to `http-pipeline.ts`, unreferenced | S |
| ARC-08/07 | Broken layer taxonomy + unclassified packages + `@ijideals/ui` in packages/ | `eslint.config.mjs:7-63`, `packages/ui/package.json` | M |
| ARC-10/11 | Six manifest scanners + registry drift (experience-manager, otp) | `bac-discovery.ts:46-51`, `validate-manifests.ts`, `bacs.json:59-62` | M |
| ARC-13 | Phantom deps (portfolio, spaces, booking, beam, developer-portal, solara) | `portfolio-view.ts:1,10` vs `package.json` | S |
| Dup #1 | ~90% identical app bootstrap across 12+ apps | `beam/src/index.ts`, `booking/src/index.ts` | M |
| Dup dogfood | `@mosaix/events`, `@mosaix/database`, `@mosaix/auth` effectively unused by platform apps | (reuse gaps) | L |
| F-01/F-02 | No coverage config; real-DB suites non-CI-safe | `vitest.config.ts:83-94`, 4 isolation suites | S/M |
| F-05/F-06/F-07 | Untested packages (cache, static-assets, dev-session, plugins, shell/server subtrees) | directory listing vs test glob | L |
| ~~F-10~~ | ~~Workbench deprecation drift (config vs tests vs imports)~~ — **RÉSOLU 2026-11-29** (Workbench détaché hors repo) | ~~`vitest.config.ts:78-80`, `workbench/` tests~~ | S |
| SEC-S8 | TRUST_PROXY flag vs actual proxy topology | `compose.prod.yml:36`, `rate-limiter.ts:53-63` | S |

### P2 — Significant

| ID | Title | Effort |
|---|---|---|
| SEC-S5 | Internal error text in responses | S |
| SEC-S6 | Unauthenticated `GET /__mosaix` disclosure | S |
| SEC-S7 | CSP `unsafe-inline` | M |
| SEC-S9/S10 | Missing HSTS/Permissions-Policy; no security eslint plugin | S |
| P1-P3 | Production via tsx; per-request sort/splice; sync stat on static path | M |
| ARC-09 | Stub conformance suites beside real validator | S |
| ARC-12 | Divergent `main`/`types` conventions | S |
| ARC-14/F-13/F-08 | Committed build artifacts + orphaned test scripts | S |
| ARC-15 | Two shell configs, one referencing non-existent BACs | S |
| ARC-16 | ADR status contradicts shipped code; duplicate ADR numbers | S |
| ARC-17 | Divergent tsconfig path maps | S |
| F-03/F-04 | Weak/mislabelled E2E tests | M |
| F-08/F-09 | Redundant test scaffolding + orphaned root test scripts | S |
| F-11/F-12 | Inconsistent error-handling assertions; mocked-vs-real DB imbalance | M |
| F-14 | Windows-only HTTP integration test | S |
| Dup #2-#7 | Competing HTTP Controller vs Router, dynamic path-param workaround, hand-rolled JWT in shifty, duplicate state machines, per-app Postgres repo boilerplate | M-L |

### P3 — Minor

| ID | Title |
|---|---|
| SEC-S1 (downgraded) | Working-tree `.env` hygiene |
| D1/D2 | Duplicate `pg` declaration; per-submodule tooling pins |
| F-13 (alias part) | Dead vitest aliases |
| TechDebt | 3 actionable TODOs (health-check DB/Redis probe, admin:create, bac-discovery validateConfig), deprecated markers, legacy implementations |

## 5. Duplication matrix (summary)

| # | Source A | Source B | Similarity | Recommendation |
|---|---|---|---|---|
| 1 | beam/src/index.ts | booking/src/index.ts (+10 apps) | ~90% bootstrap boilerplate | Consolidate into shared app-bootstrap helper (keep per-app MANIFEST) |
| 2 | HTTP Controller pattern | raw Router pattern | competing | Standardize on Router; add dynamic path params |
| 3 | developer-portal + portfolio | dynamic path-param workaround | ~100% identical workaround | Add path-param support to Router, migrate |
| 4 | shifty auth | @mosaix/auth | hand-rolled JWT | Migrate to @mosaix/auth |
| 5 | commerce order FSM | spaces domain FSM | ~70% similar | Keep separate (different bounded contexts); reject premature shared FSM |
| 6 | per-app Postgres repo boilerplate | — | ~80% | Extract shared repository base |
| 7 | JSON manifest vs TS MANIFEST | — | drift | Parity gate (not forced identity) |

## 6. Dogfooding opportunity matrix

| Capability | Framework package | Platform usage | Opportunity |
|---|---|---|---|
| Outbox/DLQ/schema-registry events | @mosaix/events | Apps reimplement locally | Migrate apps to @mosaix/events |
| Multi-tenant resolver + RLS | @mosaix/database | Apps reimplement Postgres repos | Migrate to @mosaix/database resolver |
| Auth (JWT/scrypt) | @mosaix/auth | shifty hand-rolls JWT | Migrate shifty to @mosaix/auth |
| HTTP Router path params | @mosaix/http | Workaround in 2 apps | Add feature to Router |

## 7. Architectural consistency report (key)

- **No package-graph cycle** between `packages/*` and `apps/*`; coupling is *path-based* (ARC-03/04), which is why pnpm and boundaries miss it.
- **No app-to-app imports** except commerce→@ijideals/ui.
- **Manifest chaos** is the central structural issue: 3 parallel manifest formats (mosaix.json, bac.manifest.json, src/index.ts MANIFEST), 3-part vs 4-part permission grammar conflict between schema validator and conformance, 6 independent scanners, registry drift.
- **Two HTTP authorities** (create-server vs start-mosaix) with unreachable engine pipeline (ADR-0040 unresolved).
- **Layer taxonomy broken**: `eslintBoundaries.type` vocabulary disagrees with enforced element types; ~20 packages unclassified.
- **ADR governance drift**: proposed ADRs describe shipped code; duplicate ADR-0019; 3-digit ADR-001.

## 8. Technical debt inventory (summary)

- 3 actionable TODOs in production: health-check DB/Redis probe, admin:create (not wired to auth), bac-discovery validateConfig.
- Deprecated markers across src/shell/*, kernel, application-runtime (legacy composition), contracts (theme aliases), workbench.
- Legacy implementations: application-runtime, portfolio/developer-portal sync composition roots, shell hard-coded data, workbench (alpha), migrations SQL legacy mode (rejected at 3 levels, checksums retained for compat).
- Overengineering: triple rendering pipeline in command-center, compat flags in CLI, legacyFollowedSpaceIds fallback, legacy initialize fallback in kernel.

## 9. Security & performance findings (summary)

Security: demo-mode escalation (P0), hardcoded webhook secret (P0), unbounded body parsing (P0), internal error text (P2), unauthenticated __mosaix (P2), CSP unsafe-inline (P2), TRUST_PROXY mismatch (P1), missing HSTS/Permissions-Policy (P3), no security eslint plugin (P3). Positive controls: parameterized queries, timingSafeEqual, __Host- cookies, open-redirect guard, forced member role on registration, JWT secret fail-closed in prod, InMemoryGuard, env validation, scrypt hashing.

Performance: production runs via tsx (P2), per-request sort/splice in adaptive timeout (P2), sync stat on static path (P2), string-concat body parsing O(n²) (P2), session DB lookup per SSR page (P3), app discovery at import time (P3).

Dependencies: duplicate pg declaration (P3), per-submodule tooling pins (P3), wide adapter surface (intentional, not redundant), fragile localhost:3400 submodule URLs (P2).

## 10. Testing & documentation assessment (summary)

- No coverage config/thresholds (F-01).
- 4 real-DB isolation suites require local Postgres and are not CI-safe; no pool/isolate config (F-02).
- Mislabelled E2E tests using in-memory fakes with weak/no assertions (F-03, F-04).
- Untested packages: cache, static-assets, dev-session, ports (most), intelligence, otp, payments, dev-server, all 6 plugins, large src/server and src/shell subtrees (F-05, F-06, F-07).
- Redundant test scaffolding + orphaned root test scripts (F-08, F-09).
- ~~Workbench deprecation drift (F-10).~~ **Résolu 2026-11-29** : Workbench déplacé hors repo (`E:\Projets\mosaix-workbench`) et détaché ; `src/shell/experience/` (façade inerte + tests) supprimé.
- Inconsistent error-handling assertion style; env mutation not isolation-safe (F-11).
- Mocked-vs-real DB imbalance; no sqlite adapter contract tests (F-12).
- Dead vitest aliases; committed .js/.map artifacts (F-13).
- Windows-only HTTP integration test (F-14).

## 11. Missing capability opportunities

- Dynamic path parameters in `@mosaix/http.Router` (would remove workaround in 2 apps).
- Shared app-bootstrap helper (would cut ~90% duplicated entry points).
- Shared repository base for Postgres BACs.
- Unified manifest repository + parity gate.
- ShellConfig schema + check.
- Coverage thresholds + real-DB skip guards in vitest.
- Security eslint plugin.

## 12. Prioritized remediation roadmap

**P0 (immediate):**
1. Gate demo mode: fail-closed when `MOSAIX_DEMO_USERS` unset in non-dev; remove `?role=` escalation or restrict to explicit demo users.
2. Fail-fast on missing `PSP_WEBHOOK_SECRET` in non-dev (keep dev fallback gated on env).
3. Cap request bodies on auth/MCP routes (reuse safe-body-parser).
4. Unify manifest schema + grammar; drop `as unknown as ApplicationManifest` casts; wire kernel validation; add parity gate.

**P1 (high impact):**
5. Inject PluginEnginePort via composition root; stop packages importing apps by URL.
6. Extend no-restricted-imports to `src/shell/**`; expose migrations via composition root.
7. Resolve ADR-0040 (two HTTP authorities) — execute gates G1-G3, delete `src/host.ts`.
8. Migrate apps to `@mosaix/events` outbox + `@mosaix/database` resolver; migrate shifty to `@mosaix/auth`.
9. Shared app-bootstrap helper.
10. Fix layer taxonomy + boundary enforcement for all packages; classify `bootstrap`.
11. Reconcile `bacs.json` ↔ filesystem; add check.
12. Add coverage thresholds + real-DB skip guards + pool config in vitest.

**P2 (significant):**
13. Standardize `main`/`types`/exports across BACs.
14. Remove committed artifacts; delete orphaned test scripts; deduplicate register-project-bac-rules.
15. Add tests for untested packages/plugins/shell/server subtrees.
16. ~~Fix workbench deprecation drift (remove or update aliases/tests/ADR).~~ **Fait 2026-11-29** : Workbench détaché hors repo, alias/tests/config/docs supprimés.
17. Add ShellConfig schema + check; delete/​mark ERP sample.
18. Promote/close ADRs; renumber duplicates; enforce 4-digit convention.
19. Add security eslint plugin; HSTS/Permissions-Policy headers.
20. Production build via compiled dist instead of tsx.

**P3 (minor):**
21. Working-tree `.env` hygiene documentation.
22. Cleanup deprecated markers after migrations complete.
23. Windows-only HTTP test portability.
24. Per-submodule tooling pin consolidation.

---

## 13. Cross-review verdict summary

Verified: ARC-01, ARC-02, ARC-06, Dup #1, S2, S3 (mechanism), F-01, ARC-03/04, S4-S10, P1-P6, F-02-F-14, Dup #2-#7, tech debt.  
Rejected/downgraded: S1→Low, D3 (reject as finding), D1 (Low/noise), tech debt (re-confirmation).  
Merged: S4≡P4, ARC-07⊂ARC-08, ARC-14/F-13/F-08 (artifacts), F-02/F-12, ARC-10/11/01 family, Dup#4≈ARC-05.  
New: N1 (manifests ship perms kernel rejects), N2 (pervasive casts), N3 (phantom declarative dep).  
Severity adjustments: S3 High→Medium, S1→Low, F-01 High→Medium, D2→Low, tech debt downgrade.  
Separation beats consolidation for: per-app MANIFEST content, per-backend adapters, commerce vs spaces FSM, S2 dev fallback (gate, don't remove).

---

*End of audit. All findings are static observations; runtime hypotheses are explicitly marked and require validation before action.*
