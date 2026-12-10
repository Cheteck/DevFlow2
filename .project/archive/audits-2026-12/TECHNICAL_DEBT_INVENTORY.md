# Technical Debt Inventory — MosaiX Monorepo

**Date**: 2026-11-29
**Workspace**: `E:/Projets/devflow`
**Scope**: Full monorepo (58 packages, 15 apps/BACs, shell under `src/shell`)
**Method**: Grep-based pattern matching, file reads, existing audit reports (DUPLICATION_AUDIT.md, AUDIT_SERVEURS_PRATIQUES_DUPLICATION.md, AUDIT_SERVEUR_EXPERIENCE.md, AUDIT_FRONTEND_CONSOLIDATED.md)

---

## Executive Summary

| Category | Count | Severity |
|----------|-------|----------|
| **TODO/FIXME/HACK/XXX/DEPRECATED/LEGACY markers** | 26 occurrences across 18 files | Medium |
| **Problematic duplications (DUP-001 to DUP-011)** | 14 entities | High/Critical |
| **Intentional duplications (preserved)** | 11 entities | — |
| **Registry/Factory abstraction layers** | 39 files with Registry patterns | Medium |
| **Port interfaces (hexagonal architecture)** | 34 interfaces across apps | Medium |
| **Dead code / unused exports** | 7+ files with indicators | Low-Medium |
| **Large files (>500 lines)** | 23 files | Medium-High |
| **SOLID violations (5 principles)** | 15+ documented instances | High |
| **Incomplete/stub implementations** | 0 active (rule enforced) | — |
| **Legacy code patterns** | 5 locations | Medium |
| **Over-engineering indicators** | Multiple (god objects, dual APIs, etc.) | High |

---

## 1. Code Smell Markers (TODO/FIXME/HACK/XXX/DEPRECATED/LEGACY)

**Total**: 26 occurrences in 18 files (excluding test files and conformance rules)

### By Category

| File | Line | Marker | Context |
|------|------|--------|---------|
| `apps/citadelle/src/infrastructure/in-memory-otp-delivery.ts` | 36 | FIXME (comment) | Extract code from message "Your verification code is XXXXXX" |
| `apps/commerce/src/domain/order-state-machine.ts` | 74, 81 | LEGACY_EDGES | Legacy transition edges maintained for backward compatibility |
| `apps/commerce/src/infrastructure/migrations/20261013000000_order_pending_payment.ts` | 17 | LEGACY (comment) | Pending orders work via LEGACY_EDGES |
| `packages/cli/src/setup/steps.ts` | 308 | TODO(MOSAIX-101) | Implement actual admin creation via auth system |
| `packages/command-center/src/process-manager.ts` | 42 | DEPRECATED | Readiness probe via log regex; HTTP probe exists but unused |
| `packages/migrations/src/migration.ts` | 36, 60 | LEGACY_SQL_FIELDS | Legacy SQL migration fields constant |
| `packages/migrations/src/index.ts` | 68 | LEGACY_SQL_FIELDS | Export of legacy fields |
| `packages/server/src/bac-discovery.ts` | 128 | TODO | Validate config schema (commented out) |
| `src/server/middleware/health-check.middleware.ts` | 54 | TODO: P0-2 | Implement DB/Redis health checks |
| `vitest.config.ts` | 78 | DEPRECATED | Workbench aliases — passive/inert layer (ADR-0039, INV-EXP-011) |

### Conformance Rule
- `packages/conformance/src/suites/slop/rules.ts:32-34` enforces tracked TODOs (must include ticket # or date)
- Rule: `SLOP-P0-02 (no-untracked-todo)` — bare TODOs fail CI

---

## 2. Problematic Duplications (from DUPLICATION_AUDIT.md)

**14 entities requiring refactoring** — categorized by severity:

### Critical (P0) — Replay Protection & Consistency
| ID | Functionality | Files | Decision |
|----|---------------|-------|----------|
| **DUP-004** | `nowIso()` | `booking-payment-service.ts:71`, `space-payment-service.ts:44` | EXTRACT to `@mosaix/core` |
| **DUP-005** | `validateClientTimestamp()` (5-min window) | `booking-payment-service.ts:78`, `space-payment-service.ts:52` | EXTRACT to `@mosaix/core` |
| **DUP-006** | `canTransition()` state machine | `booking-payment-service.ts:112`, `space-payment-service.ts:214` | EXTRACT to `@mosaix/payments-domain` |

### High (P1) — Security & Responsibility Boundaries
| ID | Functionality | Files | Decision |
|----|---------------|-------|----------|
| **DUP-001** | `.ts`/`.js` dual files | ~15 packages | REFACTOR — enforce build pipeline |
| **DUP-002** | `validateHost` | `packages/http`, `packages/http-security` | CONSOLIDATE to `@mosaix/http-security` |
| **DUP-003** | `getMimeType` | `packages/http/static-file-handler`, `packages/static-assets` | CONSOLIDATE to `@mosaix/static-assets` |
| **DUP-009** | Payment canonicalization (signature, idempotency, timestamp) | 4 payment services | CONSOLIDATE to `@mosaix/payments` core |

### Medium (P2) — Consistency & Centralization
| ID | Functionality | Files | Decision |
|----|---------------|-------|----------|
| **DUP-007** | `canonicalizeSigningPayload` variants | booking, plugin, space payment services | EXTRACT sorting logic to `@mosaix/core` |
| **DUP-008** | UUID generation (`generatePaymentIntentId`, `generateEventId`, `generatePaymentId`) | booking, space services | EXTRACT to `@mosaix/core` with prefix param |

### Low-Medium (P3) — Preventive & Clarification
| ID | Functionality | Files | Decision |
|----|---------------|-------|----------|
| **DUP-010** | Build pipeline enforcement for `.js` generation | All packages | KEEP as constraint; add lint rule |
| **DUP-011** | Security header overlap (`generateETag`, `generateRequestId`, `buildCspHeader`) | `packages/http` + `packages/http-security` | INVESTIGATE boundaries |

---

## 3. Intentional Duplications (Preserved — 11 entities)

These are **not** technical debt — separation is justified:

1. **Plugin payment service vs. booking/space** — different business rules (revenue share, usage limits, cancellation windows)
2. **`generateETag`/`generateRequestId`/`buildCspHeader` in `http` vs `http-security`** — different concerns (general response vs security headers)
3. **Business rule variations across BACs** — discounts, cancellation windows, revenue share
4. **`.js` files for runtime scenarios** — some may serve dev/runtime outside standard build
5. **UUID prefix differences** — `pi_`, `evt_`, `pay_` serve different identification domains
6. **In-memory vs Postgres repositories per BAC** — intentional for test/prod isolation
7. **Port interfaces per BAC** — hexagonal architecture boundary enforcement
8. **Theme assignment stores** — in-memory vs Postgres implementations
9. **Multiple health check implementations** — transitional (being unified)
10. **API route registries** — transitional (being unified)
11. **Dev server watchers** — multiple for different file types

---

## 4. Over-Engineering & Excessive Abstraction

### 4.1 Registry Pattern Proliferation (39 files)

| Package/Module | Registry Type | Concern |
|----------------|---------------|---------|
| `packages/api-runtime` | `ApiRouteRegistry` | API route registration |
| `packages/auth` | `ProviderRegistry` | Auth provider management |
| `packages/core` | `AppRegistry`, `CapabilityRegistry`, `ContextRegistry`, `PermissionRegistry`, `PluginRegistry`, `RouteRegistry`, `ShellRegistry` | 7 registries in core alone |
| `packages/events` | `EventSchemaRegistry` | Event schema validation |
| `packages/experience-engine` | `ProfileRegistry`, `DimensionRegistry`, `ContributionRegistry` | 3 registries |
| `packages/feed-engine` | Registry pattern | Feed engine internals |
| `packages/intelligence` | Registry pattern | Intelligence module |

**Impact**: High cognitive load, indirection, testing complexity. Many registries serve similar purposes (map<string, T> with register/resolve/list).

### 4.2 Port Interface Explosion (34 interfaces across 15 apps)

Each BAC defines its own `*Port` interfaces (e.g., `MessagingRepositoryPort`, `OrderRepositoryPort`, `PaymentPort`, `InventoryPort`, `WalletRepositoryPort`, etc.). While this enforces hexagonal boundaries, it creates:
- **Duplication of similar port signatures** across BACs
- **No shared base ports** for common patterns (CRUD, pagination, etc.)
- **High maintenance burden** when adding new persistence adapters

### 4.3 God Objects (from AUDIT_SERVEURS_PRATIQUES_DUPLICATION.md)

| File | Lines | Responsibilities | SOLID Violation |
|------|-------|------------------|-----------------|
| `packages/server/src/start-mosaix.ts` | 459 | Config, plugins, BACs, shell, kernel, middlewares, health, lifecycle | SRP, DIP |
| `packages/command-center/src/supervisor.ts` | 1,382 | Supervision, watch, TUI, keyboard, diagnostics, shutdown | SRP |
| `src/host.ts` | 1,110 | 6 HTTP responsibilities | SRP |
| `packages/command-center/src/process-manager.ts` | 845 | Process lifecycle, readiness, health | SRP |
| `apps/portfolio/src/domain/portfolio-service.ts` | 734 | Business logic orchestration | SRP |

### 4.4 Dual API Pipelines (S-01, S-02)

- **`createServer()`** (`packages/server/src/create-server.ts`) — no consumers outside tests
- **`startMosaix()`** (`packages/server/src/start-mosaix.ts`) — 459 lines, 9 sequential steps
- **`src/host.ts`** — actual production pipeline (600-1098 lines)
- **`src/server/api-dispatcher.ts`** — compatibility bridge with own `ApiRouteRegistry`

**Result**: Code duplication, unclear ownership, double handler execution (S-02).

---

## 5. Dead Code & Unused Exports

### 5.1 Confirmed Dead Code

| File | Issue | Evidence |
|------|-------|----------|
| `apps/commerce/src/infrastructure/migrations/20260926110000_harden_commerce.ts` | `clientSecret` column never written | Migration comment: "DROP unused clientSecret (never written by code)" |
| `packages/gateway/**` | 408 lines, no consumers | Only referenced in `vitest.config.ts:31` alias |
| `src/shell/boot.ts:31-61` | Second composition root | Only referenced in test |
| `packages/server/src/shell-loader.ts:8-21` | Imports shell from published package, swallows errors | Not used in production (shell injected by `src/start.ts`) |

### 5.2 Unused Variables / Imports (ESLint flags)

- `packages/cli/src/dev-flags.ts:75` — "Positional arguments (currently unused)"
- `packages/server/src/start-mosaix.ts:164` — variables `engine`/`registry`/`lifecycle` unused
- `bacs/payment-processing/src/infrastructure/postgres-repositories.ts:182,307` — `@typescript-eslint/no-unused-vars` disables

### 5.3 Deprecated / Stale Artifacts

| Artifact | Location | Status |
|----------|----------|--------|
| `.js` twin files | ~15 packages | Generated artifacts, ignored by Git, not loaded by `tsx` when `.ts` exists |
| `packages/contracts/src/experience/shell-module.d.ts` | Contracts package | **Stale** — `.ts` modified 2026-11-28, `.d.ts` from 2026-11-27, missing `experience`, `request`/`response`, `ExperienceResolverLike` |
| `vitest.config.ts:78` | Workbench aliases | Marked DEPRECATED (ADR-0039, INV-EXP-011) |

---

## 6. Legacy Code Patterns

| Location | Pattern | Risk |
|----------|---------|------|
| `apps/commerce/src/domain/order-state-machine.ts:74,81` | `LEGACY_EDGES` constant for backward-compatible transitions | Medium — migration path unclear |
| `apps/commerce/src/infrastructure/migrations/20261013000000_order_pending_payment.ts:17` | Legacy edges referenced in migration | Medium |
| `packages/migrations/src/migration.ts:36,60` | `LEGACY_SQL_FIELDS` constant | Low — documented legacy format |
| `packages/command-center/src/process-manager.ts:42` | DEPRECATED log-based readiness probe | Medium — HTTP probe exists but unused |
| `src/server/middleware/health-check.middleware.ts:54` | TODO: P0-2 — DB/Redis checks not implemented | High — health endpoint incomplete |

---

## 7. Incomplete / Stub Implementations

**Finding**: The conformance rule `SLOP-P0-03 (no-unimplemented)` detects `throw new Error("not implemented")` patterns. **No active occurrences found in production code** — only in test fixtures (`packages/conformance/src/suites/slop/slop.test.ts:40`).

**However**, several in-memory implementations exist that may be considered "stubs" for production:
- `apps/citadelle/src/infrastructure/in-memory-*.ts` — used for testing/dev
- `apps/commerce/src/infrastructure/orm-order-repository.ts:216` — `InMemoryOrderRepository`
- `apps/commerce/src/infrastructure/postgres-auction-repository.ts:245` — `InMemoryAuctionRepository`
- `apps/commerce/src/infrastructure/postgres-offer-repository.ts:132` — `InMemoryCommerceOfferRepository`

These are **intentional test doubles**, not technical debt.

---

## 8. SOLID Violations (Documented in AUDIT_SERVEURS_PRATIQUES_DUPLICATION.md)

| Principle | Violations | Examples |
|-----------|------------|----------|
| **SRP** (Single Responsibility) | 3+ god objects | `start-mosaix.ts` (459 lines, 9 steps), `supervisor.ts` (1382 lines), `host.ts` (1110 lines) |
| **OCP** (Open/Closed) | 2+ | Health endpoints hardcoded in 4 files despite `systemRouteRegistry`; `ReloadPlanner` decision ignored, forced `"all"` scope |
| **LSP** (Liskov Substitution) | 2+ | `ShellModule.handleRequest` returns `null` vs `handleHttp` returns `true`; fake `ServerResponse` implementations missing methods |
| **ISP** (Interface Segregation) | 2+ | Two incompatible `ServerLogger` interfaces; `createApiContext` receives `unknown` then casts |
| **DIP** (Dependency Inversion) | 1+ | `start-mosaix.ts` imports 10+ concrete classes instead of abstractions |

---

## 9. Complexity Concerns

### 9.1 Large Files (>500 lines) — Top 23

| Lines | File | Concern |
|-------|------|---------|
| 1,600 | `packages/command-center/src/supervisor.ts` | God object, multiple responsibilities |
| 1,403 | `packages/feed-engine/src/index.ts` | Monolithic feed engine |
| 1,182 | `apps/spaces/src/presentation/spaces-view.ts` | View logic mixed with presentation |
| 904 | `packages/payments/src/plugin/plugin-payment-service.ts` | Payment service with multiple concerns |
| 887 | `packages/server/src/services/payment/subscription-payment-service.ts` | Subscription logic |
| 883 | `apps/portfolio/src/infrastructure/postgres-vendable-repository.ts` | Repository implementation |
| 882 | `apps/portfolio/src/infrastructure/mysql-vendable-repository.ts` | Duplicate of above for MySQL |
| 858 | `apps/portfolio/src/infrastructure/vendable-repository-orm.ts` | ORM layer |
| 845 | `packages/command-center/src/process-manager.ts` | Process management + readiness |
| 768 | `apps/citadelle/src/domain/mfa-service.ts` | MFA business logic |
| 763 | `packages/contracts/src/payment/plugin-payment-contract.ts` | Contract definition |
| 734 | `apps/portfolio/src/domain/portfolio-service.ts` | Service orchestration |
| 681 | `packages/intelligence/src/index.ts` | Intelligence module barrel |
| 666 | `apps/portfolio/src/infrastructure/portfolio-controller.ts` | Controller |
| 661 | `apps/solidarity/src/domain/solidarity-operational-rules.ts` | Business rules |
| 654 | `packages/core/src/kernel.ts` | Core kernel |
| 650 | `packages/payments/src/booking/booking-payment-service.ts` | Booking payment logic |
| 630 | `apps/citadelle/src/presentation/citadelle-view.ts` | View rendering |
| 621 | `apps/portfolio/src/presentation/portfolio-view.ts` | View rendering |
| 620 | `packages/command-center/src/cockpit.ts` | TUI cockpit |
| 593 | `packages/mcp/src/providers/portfolio.ts` | MCP provider |
| 548 | `apps/booking/src/domain/booking.model.ts` | Domain model |
| 539 | `apps/solara/src/presentation/solara-view.ts` | View rendering |

### 9.2 Cyclomatic Complexity Indicators

- **Multiple watchers** (D-04): `env` watcher, `fs.watch` on `src/` and `packages/`, `tsx --watch` on stale `.js` files
- **Triple timeout mechanisms** (S-05): `createTimeoutSignal`, `createTimeoutMiddleware`, `adaptive-timeout.ts`
- **Five copies of `excludePaths`** (S-05): inconsistent path names across middlewares
- **Four health check implementations** (S-03): different response formats (`"ok"`, `"alive"`, `"healthy"`)

---

## 10. Redundant Mechanisms

| Mechanism | Locations | Issue |
|-----------|-----------|-------|
| `generateRequestId` | `server-kernel.ts:72`, `src/host.ts:182`, `create-server.ts:138` | 3 implementations, different formats |
| `validateHost` | `server-kernel.ts`, `security-middleware.ts` | Duplicate (DUP-002) |
| `getMimeType` | `static-file-handler.ts`, `security-middleware.ts:355`, `static-assets.ts` | Triple duplicate (DUP-003) |
| Security headers | `server-kernel.ts:95-116`, `security-middleware.ts:94-141`, `start-mosaix.ts:444-452` | Divergent (`SAMEORIGIN` vs `DENY`) |
| `excludePaths` tuples | 5 locations | Copied with variants |
| Theme assignment stores | In-memory, Postgres, contracts | Multiple implementations, `onMutation` duplicate events (governance-slot-resolver) |

---

## 11. Architectural Debt

### 11.1 Server Stack Fragmentation
- **3 entry points**: `src/start.ts` → `startMosaix()` → `createServerKernel()` vs `src/host.ts` vs `createServer()`
- **2 API registries**: `api-runtime` + `api-dispatcher.ts` internal
- **4 health endpoints**: inconsistent status formats
- **Compatibility bridge**: `api-dispatcher.ts` re-registers 18 handlers into framework registries

### 11.2 Dev Server Unreliability
- `waitForShutdown()` missing (D-01) — `pnpm mosaix dev` crashes
- Non-blocking command (D-02) — supervisor returns before children ready
- Readiness by log regex (D-03) — HTTP probe implemented but unused
- HMR loop open (D-06) — SSE endpoint exists but no browser consumer
- Double renderer clear (D-10) — redundant `clearScreenDown()` calls

### 11.3 Configuration Debt
- `PlatformConfig` missing `csp`, `port`, `host` fields
- 12 `as any` casts in `start-mosaix.ts`
- 7 phantom plugins invented in `config-loader.ts` without consumers
- `dist` diverges from source (S-08) — build outputs not matching source

---

## 12. Prioritized Remediation Plan

### P0 — Unblock Development (Critical)
| Action | Target | Effort | Risk |
|--------|--------|--------|------|
| Implement `waitForShutdown()` in `DevServerCliAdapter` | `packages/cli/src/dev-server/cli-adapter.ts` | Low | Low |
| Wire `waitForExit` in CLI router | `packages/cli/src/command-router.ts`, `run.ts` | Low | Low |
| Replace log readiness with HTTP probe | `packages/command-center/src/supervisor.ts:277` → `process-manager.ts` | Low | Low |
| Choose single API pipeline (host.ts vs @mosaix/server) | **Decision required** | High | High |

### P1 — Consolidate Duplications (High Impact)
| Action | Target | Effort | Risk |
|--------|--------|--------|------|
| Extract `nowIso()`, `validateClientTimestamp()` to `@mosaix/core` | DUP-004, DUP-005 | Low | Low |
| Extract `canTransition()` to `@mosaix/payments-domain` | DUP-006 | Medium | Medium |
| Consolidate `validateHost` to `@mosaix/http-security` | DUP-002 | Medium | Low |
| Route `getMimeType` through `@mosaix/static-assets` | DUP-003 | Low | Low |
| Fix 4 health check implementations → single source | S-03 | Medium | Medium |
| Unify API route registries | S-04 | Medium | Medium |

### P2 — Reduce Complexity (Medium Impact)
| Action | Target | Effort | Risk |
|--------|--------|--------|------|
| Extract canonical payload sorting utility | DUP-007 | Low | Low |
| Extract UUID generation utility | DUP-008 | Low | Low |
| Consolidate payment service canonicalization | DUP-009 | High | Medium |
| Decompose god objects (`supervisor.ts`, `start-mosaix.ts`, `host.ts`) | SRP violations | High | High |
| Remove stale `.d.ts` and regenerate | `packages/contracts/src/experience/shell-module.d.ts` | Low | Low |

### P3 — Cleanup & Prevention (Low Impact)
| Action | Target | Effort | Risk |
|--------|--------|--------|------|
| Enforce build pipeline for `.js` generation (lint rule) | DUP-010 | Low | Very Low |
| Investigate security header overlap | DUP-011 | Low | Very Low |
| Remove dead code (`gateway`, `shell-loader`, `boot.ts`) | S-09, S-10, S-11 | Low | Low |
| Fix 2 test collection failures, 11 TS errors | CI health | Low | Low |
| Address 56 ESLint errors on audited files | Code quality | Low | Low |

---

## 13. Risk Assessment

### High Risk (Require Decision Before Action)
1. **API Pipeline Choice** — `src/host.ts` vs `@mosaix/server` — affects all HTTP handling
2. **God Object Decomposition** — `supervisor.ts` (1382 lines), `start-mosaix.ts` (459 lines), `host.ts` (1110 lines) — high regression risk
3. **Payment Service Consolidation** (DUP-009) — touches 4 services, signature/idempotency/timestamp logic

### Medium Risk
1. **Registry Pattern Rationalization** — 39 files, may break internal consumers
2. **Port Interface Harmonization** — 34 interfaces, requires cross-BAC coordination
3. **Health Check Unification** — 4 implementations, external consumers possible

### Low Risk
1. **Utility Extractions** (nowIso, validateClientTimestamp, canonicalize, generateId) — isolated, well-tested
2. **Dead Code Removal** — no consumers verified
3. **Build Pipeline Enforcement** — preventive only
4. **Stale `.d.ts` Regeneration** — mechanical

---

## 14. Metrics Summary

| Metric | Value |
|--------|-------|
| Total packages | 58 |
| Total apps/BACs | 15 |
| Total TypeScript files (excl. tests, dist, .mosaix) | ~2,500+ |
| Lines of code (packages + apps, excl. tests) | ~150,000+ |
| Registry patterns | 39 files |
| Port interfaces | 34 |
| Problematic duplications | 14 |
| Intentional duplications | 11 |
| TODO/FIXME/HACK/XXX/DEPRECATED/LEGACY markers | 26 |
| Large files (>500 lines) | 23 |
| SOLID violations documented | 15+ |
| Active stub implementations | 0 (enforced by conformance) |
| Dead code locations | 7+ |

---

## 15. Conclusion

The MosaiX monorepo exhibits **significant technical debt** concentrated in:

1. **Server stack fragmentation** — 3 competing pipelines, dual registries, 4 health endpoints
2. **Duplication of critical payment logic** — timestamp validation, replay protection, state machines duplicated across services
3. **Over-engineering via registry/port proliferation** — 39 registries, 34 port interfaces creating cognitive overhead
4. **God objects violating SRP** — 3 files >1000 lines with 6-9 responsibilities each
5. **Dev server unreliability** — missing `waitForShutdown`, non-blocking commands, open HMR loop
6. **Stale artifacts** — `.d.ts` drift, `.js` twins, deprecated configs

**Immediate focus** should be on P0 unblocking (dev server) and P1 consolidation (payment utilities, validateHost, getMimeType), followed by architectural decisions on API pipeline unification and god object decomposition. The conformance rules (SLOP-P0-02, SLOP-P0-03) are actively preventing new stub/untracked-TODO debt.

---

*Report generated by technical debt audit task `t_eac86110`. No source files were modified during this analysis.*