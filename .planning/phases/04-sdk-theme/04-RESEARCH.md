# Phase 4: SDK theme.* - Research

**Researched:** 2026-11-14
**Domain:** MosaiX Theme System — developer-facing SDK client (`@mosaix/sdk`), three progressive API levels
**Confidence:** HIGH (every claim below was read from source or reproduced with a throwaway Vitest probe in this repo)

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### API Object Shape & Access

- `theme` namespace surfaced via `createThemeClient(kernel, tenant, options)` factory returning a `theme` object — mirrors the existing SDK kernel-injection pattern (`MosaixApp.register`)
- `theme.watch()` returns an `Unsubscribe` closure (mirrors `bus.subscribe`)
- The `ThemeClient` instance keeps its last `ThemeApplyOutcome` (client-held state, no re-fetch of unchanged data)
- `createThemeClient` + types exported from the SDK barrel (`packages/sdk/src/index.ts`)

#### get() / watch() (Level 1)

- `theme.get(ctx?)` returns the full `ThemeApplyOutcome` `{ resolution, compiled, appliedAt }` — reuses the Phase-3 shape exactly
- `get()` is async — calls `ThemeRuntime.apply(ctx)` (the resolver is async)
- `get(ctx?: Partial<ThemeResolutionContext>)` — optional context; default reads from the client's registered/bound context
- `theme.watch()` emits `ThemeChangedPayload` (subscribed to `theme.changed` via the kernel `DomainEventBus`, client tenant)

#### resolve() (Level 2)

- `theme.resolve(ctx)` returns `ThemeApplyOutcome` (resolved+compiled+appliedAt) — same as `get()`
- Signature: `resolve(ctx: ThemeResolutionContext)` with a required target
- Runs the full `apply()` pipeline including injection + notify
- `get()` is a thin wrapper over `resolve(defaultCtx)`

#### Level 3 Admin Surface & Permissions

- Per-operation permission strings: `theme.configure:<type>:<id>` for assign/unassign (fail-closed); list/get are read-only
- SDK client holds an injected `can(permission, tenant)` check (factory option); L3 mutation methods consult it and throw `ThemeAuthorizationError` on denial (fail-closed)
- `theme.targets.register(registration)` forwards to the registry (bootstrap surface)
- assign/unassign route through the store (emits `ThemeAssignmentChangedEvent`); NO direct token mutation surface exists anywhere in the SDK

### OpenCode's Discretion

- Exact file layout inside `packages/sdk/src/theme/`
- Whether `ThemeClient` requires core collaborators (registry/store/runtime) as options or constructs them itself (likely: accept injected registry/store/cache/injector/runtime, mirroring `createThemeResolver`/`createThemeRuntime` factories)
- How the default client context is bound (constructor option vs lazy)
- Watch plumbing details (initial emission semantics, cleanup)

### Deferred Ideas (OUT OF SCOPE)

- Token-level mutation APIs — never (out of scope by design)
- Governance catalog/UI integration — Phase 2+ (Control Plane)
- Persisted store adapter, tenant/parent inheritance — Phase 2+
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| THEME-13 | SDK three levels — `theme.get()` / `theme.watch()` (L1), `theme.resolve(ctx)` (L2), `theme.targets.register/list/get` + `theme.assign/unassign` (L3, admin) — no direct token mutation exposed | §"Public API Surface of the Phase-3 Building Blocks" (exact signatures), §"Architecture Patterns" (recommended `ThemeClient` shape + file layout), §"Common Pitfalls" (8 reproduced defects that break L1/L2/L3 if not designed around), §"Validation Architecture" (per-criterion test map) |
</phase_requirements>

---

## Summary

Phase 4 ships a **developer-facing client** in `packages/sdk/src/theme/` that wraps the Phase-3 `ThemeRuntime` behind three progressive levels. This is a **thin, mostly-mechanical delegation layer** — the hard logic (resolution, compilation, caching, injection) already exists in `@mosaix/theme`. The real risk of this phase is **not** "can we write the client" but "will the client actually receive change notifications and actually persist assignments", because three independent defects in the Phase-3 building blocks silently break those paths. All three were **reproduced in this repo** during research (see §Common Pitfalls).

**The single most important correction for the planner:** `04-CONTEXT.md` (and the phase brief) say the building blocks live in `packages/core/src/theme/`. **They do not.** They live in `packages/theme/src/` (package `@mosaix/theme`). Commit `cadd403` ("fix(conformance): resolve bypass integrity findings and establish @mosaix/theme package", 2026-09-26) moved `packages/core/src/theme/*` → `packages/theme/src/*` and made `@mosaix/theme` a standalone package that `@mosaix/core` re-exports. The Phase-3 `03-04-SUMMARY.md` still lists the **old** paths. Every path in the plan must use `packages/theme/src/...`. Building against `packages/core/src/theme/...` will produce a green-looking plan that fails at execution time.

**The three reproduced defects** (all HIGH confidence, all verified by running throwaway probes):

1. `createThemeRuntime({ ..., onMutation })` **silently breaks resolution.** `createThemeResolver` re-wraps the store in a *second* `InMemoryThemeAssignmentsStore` seeded from `store.list()`. `ThemeRuntime.assignTheme()` writes to the *original* store while the resolver reads the *wrapper*. After an assign, `resolution.resolved` and `resolution.decision` are both `undefined` and the mutation listener fires **0 times**. The fix is mechanical: put `onMutation` on the **store constructor**, never on the runtime options.
2. `createThemeRuntime` **overrides any injected `publish`** (`return new ThemeRuntime({ ...options, publish })`) and builds its **own** `DomainEventBus` instance. A subscription on the kernel's bus therefore **never receives** `theme.changed`. The working recipe (also reproduced) is to construct `new ThemeRuntime({ ..., publish })` directly with a publisher that calls `kernel.events.publish(...)`.
3. `ThemeRuntime.assignTheme()` does **not await** an async store's `assign()`. With `PostgresThemeAssignmentsStore`, `theme.assign()` returns an outcome whose `resolution.resolved` is `undefined` — the write has not landed yet. The SDK must `await` the store write itself.

**Recommendation:** implement the client as a **pure delegating facade over injected collaborators** — `ThemeRuntime`, `ThemeAssignmentsStore`, `ThemeTargetRegistry` — with **zero** theme logic of its own, and expose exactly one new behaviour: routing `theme.changed` and `theme.assignment.changed` through the **kernel's** `DomainEventBus` so that Shell (Phase 5) and other apps observe the same stream.

**Primary recommendation:** build `packages/sdk/src/theme/theme-client.ts` (+ `theme-client.test.ts`) exporting `createThemeClient(kernel, tenant, options)`; inject `ThemeRuntime` + `ThemeAssignmentsStore` + an optional `can(permission, tenant)` callback; import all theme symbols from `@mosaix/core` (already a declared SDK dependency) to avoid touching `packages/sdk/package.json` and the frozen lockfile.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| L1 `theme.get()` — read resolved+compiled theme | SDK (`packages/sdk/src/theme/`) | Theme package (`@mosaix/theme`) | The SDK is the developer-facing surface; `ThemeRuntime.apply()` owns resolution. SDK only delegates + caches the last outcome. |
| L1 `theme.watch()` — subscribe to changes | SDK | Kernel (`@mosaix/core` — `DomainEventBus`) | Subscription is an SDK concern (returns `Unsubscribe`), but the **transport** is the kernel bus, which owns schema validation, permission checks, retry and dead-lettering. |
| L2 `theme.resolve(ctx)` — arbitrary target context | SDK | Theme package | `ThemeRuntime.apply(ctx)` is the only correct implementation; the SDK adds nothing but argument shaping. |
| L3 `theme.targets.*` — target registration/read | SDK | Theme package (`ThemeTargetRegistry`) | Registration is bootstrap-only (D-16); the SDK forwards, the registry owns the single Map. |
| L3 `theme.assign/unassign` — assignment mutation | SDK | Theme package (`ThemeAssignmentsStore`) + Kernel (`PermissionRegistry`/`AuthorizationEngine`) | The store owns persistence + `onMutation`; the kernel owns authorization. The SDK is the **gate** that must fail closed. |
| Permission evaluation | Kernel (`@mosaix/core`) | SDK (calls it) | `PermissionRegistry` / `AuthorizationEngine` own the `domain:resource:action:scope` grammar. The SDK must never re-implement it. |
| Event publication (`theme.changed`, `theme.assignment.changed`) | Kernel (`DomainEventBus`) | Theme package (`ThemeRuntime.publish` seam, store `onMutation`) | Single-owner event rule (Loi 4) + schema registry live in the kernel. |
| Theme resolution / compilation / injection | Theme package (`@mosaix/theme`) | — | Delivered in Phases 2–3. The SDK must not duplicate any of it. |
| Error taxonomy | Theme package (`ThemeError` hierarchy) | SDK (re-surfaces, never re-wraps) | CONTEXT criterion #4: SDK errors surface the typed `ThemeError` hierarchy, never a bare `Error`. |

---

## Project Constraints (from AGENTS.md)

Extracted from the repo-root `AGENTS.md` (living document, last updated 2026-11-14). These are binding on the executor.

| # | Directive | Impact on Phase 4 |
|---|-----------|-------------------|
| A-1 | §1.4 "Demander avant de détruire" — deletion, mass rename, **new dependency**: always ask | Adding `@mosaix/theme` to `packages/sdk/package.json` is a **new dependency** → requires explicit user approval. The recommended design avoids this entirely (see §Standard Stack). |
| A-2 | §1.1 "Save point Git avant toute modification non triviale" + §10 "**Aucune commande Git qui écrit dans l'arbre de travail ou dans l'historique sans accord explicite, imminent et spécifique**" (`git add`, `git commit`, `git push`, `git checkout --`, `git restore`, `git reset --hard`, `git clean -fd`, `git stash drop`, `git rm`, branch change, removal/move of a modified file) | The executor **must announce** each git write command and wait for explicit, specific, imminent approval. A prior/implicit/off-topic approval is **not** authorization. |
| A-3 | §10 "Un reformatage hors périmètre reste une modification hors périmètre" — `prettier --write` / `eslint --fix` must be scoped; list affected files first; never "restore then reformat" a file mixing functional + format changes | Format only the files the phase creates. `prettier --check .` is **repo-wide red pre-existing** (Windows `core.autocrlf=true` vs `endOfLine:lf`) — do **not** attempt to fix it. |
| A-4 | §4 "**Aucun fichier > 300 lignes**" (stable, added 2026-11-10) | `theme-client.ts` must stay under 300 lines; split into `theme-client.ts` / `theme-permissions.ts` / `theme-events.ts` if needed. |
| A-5 | §4 "Un fichier = un job" + §10 "Dupliquer un nom de fichier : chaque fichier doit avoir un basename unique dans le repository" | `packages/sdk/src/theme/theme-client.ts` must not collide with `packages/theme/src/theme-sdk.ts` (different package, different basename — fine). |
| A-6 | §10 "Imports : privilégier les aliases de module (`@mosaix/core`, `@mosaix/ports-database`, …) définis dans `tsconfig.json` plutôt que les chemins relatifs en dur" | Use `@mosaix/core` / `@mosaix/contracts` / `@mosaix/types` — never `../../theme/...` deep relative imports across packages. |
| A-7 | §10 "**Dogfooding Mosaix** : avant toute dépendance externe ou nouvelle abstraction, vérifier qu'une capacité équivalente n'existe pas déjà dans le monorepo et la réutiliser/étendre plutôt que de réimplémenter" | There is already a `ThemeSDK` class in `packages/theme/src/theme-sdk.ts` — the planner **must** read it and decide the relationship (see §Open Questions OQ-2). |
| A-8 | §6 "Vérification de l'alignement sur la vision" (experimental, added 2026-11-14) — a feature is only implemented if it maps to an explicitly validated requirement; unvalidated behaviour must be marked as a hypothesis | Every SDK method must trace to THEME-13 or a CONTEXT decision. Do not invent extra surface (e.g. `theme.catalog.*`, `theme.discover()`) without flagging it as an assumption. |
| A-9 | §1.3 "Vérification humaine — l'utilisateur teste manuellement après chaque changement" | The executor reports what to test manually and hands back control; it does not chain into another task. |
| A-10 | §10 "Factoriser entre deux modules métier sans demande explicite" | Do not refactor `@mosaix/theme` or `@mosaix/core` as part of Phase 4 unless a task explicitly says so. The three defects in §Common Pitfalls are **worked around in the SDK**, not fixed upstream, unless the user approves an upstream fix. |

---

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@mosaix/theme` (workspace) | 0.1.0 | `ThemeRuntime`, `ThemeTargetRegistry`, `InMemoryThemeAssignmentsStore`, `ThemeCache`, `ThemeInjector`, `compile()`, `ThemeError` hierarchy | The Phase-1–3 theme engine. Re-exported by `@mosaix/core`; no new dependency needed. |
| `@mosaix/core` (workspace) | 0.1.0 | `RuntimeKernel`, `DomainEventBus`, `EventStore`, `EventSchemaRegistry`, `PermissionRegistry`, `AuthorizationEngine` — **and** a full re-export of `@mosaix/theme` | Already a declared dependency of `@mosaix/sdk`. Provides both the kernel services and the theme symbols. |
| `@mosaix/contracts` (workspace) | 0.1.0 | `ThemeTarget`, `ThemeAssignment`, `ThemePreference`, `ThemeResolutionContext`, `ThemeResolution`, `ResolvedTheme`, `CompiledTheme`, `ThemeChangedPayload`, `ThemeAssignmentChangedPayload`, `themeChangedEvent`, `themeAssignmentChangedEvent`, `TenantIdentity` | The type-only ABI. Never import values from here. |
| `@mosaix/types` (workspace) | 0.1.0 | `PermissionString`, `parsePermission`, `uuidV7` | Permission grammar + ids. |
| `@mosaix/schemas` (workspace) | 0.1.0 | `ThemeChangedPayloadSchema`, `ThemeAssignmentChangedPayloadSchema` | Payload contracts for event registration. |
| TypeScript | 5.9.3 | Types | `strict`, `exactOptionalPropertyTypes` (root `tsconfig.json`), `verbatimModuleSyntax`, `isolatedModules`. |
| Vitest | 3.2.7 | Tests | Repo-wide runner; co-located `*.test.ts`. |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@mosaix/support` | 0.1.0 | `InMemoryGuard` (already used by the theme package) | Not needed by the SDK; the SDK must not construct `InMemory*` classes at all (see Pitfall 8). |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Import theme symbols from `@mosaix/core` (**recommended**) | Import from `@mosaix/theme` directly | `@mosaix/theme` is **not** declared in `packages/sdk/package.json`. Adding it = a new dependency (AGENTS.md A-1 → user approval) **and** a lockfile change that `pnpm install` (blocked locally) cannot regenerate → CI `pnpm install --frozen-lockfile` would fail. Both import paths typecheck cleanly from `packages/sdk/src` (verified), but `@mosaix/core` needs **zero** metadata changes. |
| Extend the existing `ThemeSDK` (`packages/theme/src/theme-sdk.ts`) | Write a new `ThemeClient` in `packages/sdk/src/theme/` | `ThemeSDK` has a different shape (`get(target)` not `get(ctx?)`, `watch(target, listener)` not `watch(listener)`, no kernel/tenant, no `can`) and its `watch()` is **dead** (Pitfall 3). CONTEXT locks `createThemeClient(kernel, tenant, options)` → new client. Extending `ThemeSDK` would require changing a Phase-3 file (cross-package edit, AGENTS.md A-10). |
| Build the client on `createThemeRuntime(...)` | Build the client on `new ThemeRuntime({ ..., publish })` | `createThemeRuntime` hard-overrides `publish` and builds a private bus → the kernel-bus `watch()` cannot work through it. `new ThemeRuntime(...)` is exported and accepts a `publish` seam → **use this**. |
| Publish `theme.assignment.changed` from the SDK | Publish from the theme package | The event is **never published anywhere today** (Pitfall 5). The SDK is the only layer that holds both the store's `onMutation` and the kernel bus → publish it from the SDK. |
| Re-implement permission evaluation in the SDK | Call `kernel.authz.authorize(perm, tenant, app)` | CONTEXT locks an **injected `can(permission, tenant)` callback**; the SDK must not embed the grammar. Provide a default adapter that delegates to `kernel.authz` when `can` is not supplied — but see Pitfall 1 (grammar mismatch). |

**Installation:** none required. Do **not** run `pnpm install` (blocked locally by the `aws-sdk` `minimumReleaseAge` supply-chain policy).

**Version verification:**
```
$ pnpm --version      → 9.15.4
$ pnpm exec tsc --version  → Version 5.9.3
$ pnpm exec vitest --version → vitest/3.2.7 win32-x64 node-v26.12.1
$ node --version       → v26.12.1
$ pnpm exec eslint --version → v9.39.5
```
All `@mosaix/*` packages are workspace-local at `0.1.0` (verified in each `package.json`).

---

## Architecture Patterns

### System Architecture Diagram

```
 Developer app (Phase 5 Shell, apps/*)
            │
            │  theme.get() / theme.resolve(ctx) / theme.watch(cb)
            │  theme.targets.* / theme.assign() / theme.unassign()
            ▼
 ┌──────────────────────────────────────────────────────────────────────┐
 │  @mosaix/sdk — packages/sdk/src/theme/theme-client.ts               │
 │  createThemeClient(kernel, tenant, options) -> ThemeClient          │
 │                                                                      │
 │   L1 get(ctx?) ──► ThemeRuntime.apply(ctx) ──► ThemeApplyOutcome     │
 │   L2 resolve(ctx) ► (same pipeline; get = resolve(boundCtx))        │
 │   L1 watch(cb) ──► kernel.events.subscribe("theme.changed", ...)     │
 │   L3 targets.* ──► ThemeTargetRegistry                              │
 │   L3 assign()  ──► await store.assign() ──► ThemeRuntime.apply()    │
 │        │                   │                                          │
 │        │                   └── onMutation ─┐                         │
 │        └── can(perm, tenant) ──► ThemeAuthorizationError (fail-closed)│
 └────────┬──────────────────────────┬───────────────────────────────────┘
          │                          │
          ▼                          ▼
 ┌───────────────────────┐   ┌────────────────────────────────────────┐
 │ @mosaix/theme         │   │ @mosaix/core  (RuntimeKernel)           │
 │  ThemeRuntime         │   │   DomainEventBus  ── publish/subscribe  │
 │   └ resolver          │   │   EventSchemaRegistry (single owner)    │
 │   └ ThemeCache        │   │   PermissionRegistry/AuthorizationEngine│
 │   └ ThemeInjector     │   └────────────────────────────────────────┘
 │  ThemeTargetRegistry  │
 │  InMemoryThemeAssign..│   Event flow for L1 watch():
 │  ThemeError hierarchy  │     ThemeRuntime.apply()
 └───────────────────────┘       └─► publish(payload)  [injected seam]
                                          │
                                          ▼
                              kernel.events.publish(envelope, ownerApp)
                                          │
                    ┌─────────────────────┼─────────────────────┐
                    ▼                     ▼                     ▼
            theme.changed         theme.assignment.changed   EventStore
            (client watch cb)     (admin/audit consumers)   (tenant-scoped)
```

### Recommended Project Structure

```
packages/sdk/src/theme/
├── index.ts                    # barrel: export { createThemeClient } + types
├── theme-client.ts             # ThemeClient class + createThemeClient factory (<=300 lines)
├── theme-client.test.ts        # co-located suite — the Phase-4 acceptance suite
├── theme-permissions.ts        # permission string builder + can() adapter + ThemeAuthorizationError raise
├── theme-permissions.test.ts   # grammar + fail-closed tests
└── theme-events.ts             # envelope builders for theme.changed / theme.assignment.changed
```

`packages/sdk/src/index.ts` gets an additive re-export block:
```ts
export { createThemeClient } from "./theme/index.js";
export type { ThemeClient, ThemeClientOptions, ThemeUnsubscribe } from "./theme/index.js";
```

### Pattern 1: Public API Surface of the Phase-3 Building Blocks (exact signatures)

> **Source:** read directly from `packages/theme/src/*.ts` on 2026-11-14. Use these verbatim — do not re-derive from memory.

```ts
// packages/theme/src/theme-runtime.ts
export const THEME_CHANGED_EVENT_VERSION = "1.0.0";
export const THEME_RUNTIME_OWNER_APP = "mosaix/theme";
export const THEME_RUNTIME_DEFAULT_TENANT: TenantIdentity = { organizationId: "mosaix" };

export interface ThemeChangedPublisher { (payload: ThemeChangedPayload): Promise<void> | void; }

export interface ThemeApplyOutcome {
  readonly resolution: ThemeResolutionOutcome;
  readonly compiled?: CompiledTheme;
  readonly appliedAt?: string;
}

export interface ThemeRuntimeOptions {
  readonly registry: ThemeTargetRegistry;
  readonly store: ThemeAssignmentsStore;
  readonly loadManifest?: (themeId: string) => ThemeManifest | undefined;
  readonly inheritance?: ThemeInheritanceResolverLike;
  readonly defaultMode?: ThemeMode;
  readonly onMutation?: ThemeMutationListener;
  readonly cache?: ThemeCache;
  readonly injector?: ThemeInjector;
  readonly publish?: ThemeChangedPublisher;
  readonly tenant?: TenantIdentity;
}

export class ThemeRuntime {
  constructor(options: ThemeRuntimeOptions);
  registerTarget(registration: ThemeTargetRegistration): void;
  registerTheme(manifest: ThemeManifest): void;          // validates -> ThemeValidationError
  getTheme(themeId: string): ThemeManifest | undefined;
  listThemes(): ThemeManifest[];
  getRegistry(): ThemeTargetRegistry;
  getAssignment(target: ThemeTarget): ThemeAssignment | undefined;
  async assignTheme(target: ThemeTarget, themeId: string,
                    options?: { mode?: ThemeMode; source?: AssignmentSource }): Promise<ThemeApplyOutcome>;
  async unassignTheme(target: ThemeTarget): Promise<ThemeApplyOutcome>;
  async apply(ctx: ThemeResolutionContext): Promise<ThemeApplyOutcome>;
}

export interface ThemeRuntimeEventWiring {
  readonly schemas?: EventSchemaRegistry;
  readonly eventStore?: EventStore;
  readonly permissionCheck?: (permission: PermissionString, tenant: TenantIdentity, app: string) => boolean;
  readonly owner?: string;
}
export interface ThemeRuntimeFactoryOptions extends ThemeRuntimeOptions, ThemeRuntimeEventWiring {}
export function createThemeRuntime(options: ThemeRuntimeFactoryOptions): ThemeRuntime;
```

```ts
// packages/theme/src/theme-target-registry.ts
export interface ThemeTargetCapabilities {
  readonly userSelectable: boolean;
  readonly adminConfigurable: boolean;
}
export interface ThemeTargetRegistration {
  readonly type: string;
  readonly capabilities: ThemeTargetCapabilities;
}
export class ThemeTargetRegistry {
  constructor(initial?: readonly ThemeTargetRegistration[]);
  register(registration: ThemeTargetRegistration): void;
  get(type: string): ThemeTargetRegistration | undefined;   // undefined, never throws
  has(type: string): boolean;
  list(): ThemeTargetRegistration[];
  get size(): number;
}
```

```ts
// packages/theme/src/in-memory-theme-assignments-store.ts
export interface ThemeMutationListener { (mutation: ThemeAssignmentChangedPayload): void; }
export interface InMemoryThemeAssignmentsStoreOptions { onMutation?: ThemeMutationListener; }

export class InMemoryThemeAssignmentsStore implements ThemeAssignmentsStore {
  constructor(options?: InMemoryThemeAssignmentsStoreOptions);
  assign(assignment: ThemeAssignment): void;      // Zod-validated BEFORE write -> ThemeValidationError
  unassign(target: ThemeTarget): void;            // idempotent no-op if absent
  get(target: ThemeTarget): ThemeAssignment | undefined;
  list(): ThemeAssignment[];
  seed(assignments: readonly ThemeAssignment[]): void;
}
```

```ts
// packages/theme/src/theme-errors.ts  (NOTE: its OWN KernelError — see Pitfall 6)
export class KernelError extends Error { readonly code: string; readonly details: KernelErrorDetails; }
export type ThemeErrorCode =
  | "THEME_NOT_FOUND" | "THEME_CYCLE" | "THEME_VERSION" | "THEME_VALIDATION"
  | "THEME_COMPATIBILITY" | "THEME_AUTHORIZATION" | "THEME_INJECTION";

export class ThemeError extends KernelError {
  constructor(codeOrMessage: ThemeErrorCode | string,
              messageOrDetails?: string | KernelErrorDetails,
              details?: KernelErrorDetails);
}
export class ThemeNotFoundError extends ThemeError { constructor(themeId: string); }
export class ThemeCycleError extends ThemeError { constructor(cycle: readonly string[]); }
export class ThemeVersionError extends ThemeError { constructor(themeId: string, required: string, found: string); }
export class ThemeValidationError extends ThemeError { constructor(issues: readonly unknown[]); }
export class ThemeCompatibilityError extends ThemeError { constructor(); }
export class ThemeAuthorizationError extends ThemeError { constructor(); }   // ← no details argument
export class ThemeInjectionError extends ThemeError { constructor(hostKind: string, cause?: unknown); }
```

```ts
// packages/theme/src/theme-cache.ts
export const THEME_CACHE_DEFAULT_MAX = 100;
export function toThemeCacheKey(themeId: string, version: string, mode: string): string; // `${id}:${ver}:${mode}`
export class ThemeCache {
  constructor(maxEntries?: number);
  get(themeId: string, version: string, mode: string): CompiledTheme | undefined;
  set(themeId: string, version: string, mode: string, compiled: CompiledTheme): void; // LRU evict
  has(themeId: string, version: string, mode: string): boolean;
  invalidate(themeId?: string, version?: string, mode?: string): void;
  clear(): void;
  get size(): number;
}

// packages/theme/src/theme-injector.ts
export const INJECTOR_BATCH_THRESHOLD = 40;
export interface CssStyleHost { readonly style: { setProperty(n: string, v: string): void; removeProperty(n: string): void; }; }
export type ThemeRoot = HTMLElement | ShadowRoot | CssStyleHost;
export function diffCompiledTheme(previous: CompiledTheme | undefined, next: CompiledTheme):
  { changed: Array<[string, string]>; removed: string[] };
export class ThemeInjector {
  register(root: ThemeRoot): void;
  unregister(root: ThemeRoot): void;
  has(root: ThemeRoot): boolean;
  inject(compiled: CompiledTheme): void;   // >40 roots -> requestAnimationFrame
  flush(): void;
}

// packages/theme/src/theme-compiler.ts
export const THE_GROUP_CSS_NAMES: Readonly<Record<string, string>>; // colors->color, spacing->space, ...
export function compile(manifest: ThemeManifest, mode: ThemeMode): CompiledTheme;  // pure, "--mx-<group>-<token>"
```

### Pattern 2: Exact `ThemeResolutionContext` / `ThemePreference` / `ThemeApplyOutcome` shapes

```ts
// packages/contracts/src/theme/theme-resolution.ts
export type ThemeResolutionSource = "entity" | "user" | "application" | "platform";
export interface ThemeResolution { readonly themeId: string; readonly mode: ThemeMode; readonly source: ThemeResolutionSource; }
export interface ThemeResolutionContext {
  readonly target: ThemeTarget;                              // ← REQUIRED
  readonly userPreference?: ThemePreference;
  readonly applicationPreference?: ThemePreference;
  readonly precedence?: readonly ThemeResolutionSource[];
}

// packages/contracts/src/theme/theme-preference.ts
export interface ThemePreference {
  readonly inherit: boolean;
  readonly allowedModes?: readonly ThemeMode[];
  readonly preferredMode?: ThemeMode;
}

// packages/contracts/src/theme/theme-target.ts
export interface ThemeTarget { readonly type: string; readonly id: string; }

// packages/contracts/src/theme/theme-mode.ts
export type ThemeMode = "light" | "dark" | "system";

// packages/contracts/src/theme/theme-assignment.ts
export type AssignmentSource = "platform" | "admin" | "user" | "application";
export interface ThemeAssignment {
  readonly target: ThemeTarget;
  readonly themeId: string;
  readonly version?: string;     // semver range, e.g. "^1.0.0"
  readonly mode?: ThemeMode;
  readonly source: AssignmentSource;
  readonly updatedAt?: string;
  readonly updatedBy?: string;
}

// packages/theme/src/theme-resolver.ts
export interface ThemeResolutionOutcome {
  readonly target: ThemeTarget;
  readonly decision?: ThemeResolution;     // present only when a themeId was chosen
  readonly resolved?: ResolvedTheme;       // present only when the manifest resolved
  readonly error?: ThemeError;             // present on fail-open (not-found / cycle / version)
}
```

**Consequence for `get(ctx?: Partial<ThemeResolutionContext>)`:** `ThemeResolutionContext.target` is **required**, so a partial context MUST be merged with the client's bound context:
```ts
const ctx: ThemeResolutionContext = { ...this.boundContext, ...partial };
```
`resolve(ctx: ThemeResolutionContext)` takes a **full** context (CONTEXT-locked).

### Pattern 3: Kernel `DomainEventBus` — exact event names, payloads, subscribe/unsubscribe API

```ts
// packages/core/src/event-bus.ts
export type EventHandler = (event: MosaixEventEnvelope) => Promise<void> | void;

export class DomainEventBus {
  constructor(
    store: EventStore,
    permissionCheck: (permission: PermissionString, tenant: TenantIdentity, app: string) => boolean,
    schemaCheck?: (envelope: MosaixEventEnvelope) => boolean,
    payloadCheck?: (envelope: MosaixEventEnvelope) => boolean,
    logger?: Logger,
  );
  subscribe(type: string, handler: EventHandler, subscriber: string): () => void;   // ← returns Unsubscribe
  setRetryPolicy(type: string, policy: RetryPolicy): void;
  deadLetters(): DeadLetterEntry[];
  flushDeadLetters(): void;
  async publish(envelope: MosaixEventEnvelope, publisher: string): Promise<void>;
}
```

Event names and payload shapes (`packages/contracts/src/theme/theme-events.ts`):
```ts
export const themeAssignmentChangedEvent = "theme.assignment.changed" as const;
export const themeChangedEvent = "theme.changed" as const;

export interface ThemeAssignmentChangedPayload {
  readonly target: ThemeTarget;
  readonly assignment: ThemeAssignment;
  readonly changedBy: string;
  readonly at: string;
}
export interface ThemeChangedPayload {
  readonly theme: string;      // themeId
  readonly mode: string;
  readonly version: string;
  readonly appliedAt: string;
  readonly target?: ThemeTarget;
}
```

**`publish()` gate order** (must all pass, or `EventError` is thrown):
1. `schemaCheck` → `EventSchemaRegistry.validateEnvelope` → the event type@version must be **registered** *and* `schema.ownerApp === envelope.source.application` (single-owner, Loi 4).
2. `payloadCheck` → `EventSchemaRegistry.validatePayload` → `payloadSchema.safeParse(payload).success` (no registered schema ⇒ payload accepted).
3. `permissionCheck("*:{type}:publish:tenant", tenant, publisher)` → must be `true`.
4. `store.append(envelope)` (tenant-scoped, idempotent by `envelope.id`).
5. For each subscriber: `permissionCheck("*:{type}:consume:tenant", tenant, subscriber)` → **silently skipped** if false.

**Kernel accessors** (`packages/core/src/kernel.ts`): `kernel.events` (alias `kernel.bus`, deprecated), `kernel.eventStore` (`kernel.store`, deprecated), `kernel.permissions`, `kernel.authorization` (alias `kernel.authz`, deprecated), `kernel.eventSchemas`, `kernel.capabilities`.

### Pattern 4: Existing SDK patterns the client must mirror

`packages/sdk/src/index.ts` (the whole SDK is a single file today — 284 lines):

- **Class + static factory**: `MosaixApp` has a **public constructor** `constructor(registration: MosaixAppRegistration, kernel: RuntimeKernel)` plus a **static** `MosaixApp.register(registration, kernel)` that calls `kernel.register(registration.manifest)` first. CONTEXT names `MosaixApp.register` as the mirror target, so `createThemeClient` should follow the **same shape**: `createThemeClient(kernel, tenant, options)` → does its side-effecting setup (registering the `theme.changed` event schema) → returns a new client instance.
- **Constructor injection with parameter properties**: `constructor(registration: MosaixAppRegistration, kernel: RuntimeKernel) { this.manifest = ...; this.tenant = ...; this.kernel = ...; }`.
- **`readonly` public fields**: `readonly manifest`, `readonly tenant`, `readonly kernel`.
- **Option-bag suffix**: `MosaixAppRegistration`, `PublishEventOptions`, `BoundedAppBootstrapOptions` — use `ThemeClientOptions`.
- **`create*` factory naming**: `createIdentityApp`, `createSalesApp`, `createBoundedAppBootstrap`, `createExecutionContext`.
- **Async methods return `Promise<...>`** and use `async`/`await`.
- **Lookups return `undefined`; mutations throw** (CONVENTIONS.md).
- **Barrel**: `packages/sdk/src/index.ts` re-exports with grouped `export { }` / `export type { }` blocks.
- **`MosaixApp.registerEventSchema(entry)`** already exists and is the exact mechanism the SDK client needs for `theme.changed`:
  ```ts
  registerEventSchema(entry: { type: string; version: string; schema?: PayloadValidator | Record<string, unknown>; payloadSchema?: PayloadValidator; }): void
  ```
  It delegates to `kernel.registerEventSchema({ ..., ownerApp: this.manifest.id })`.

**There is NO existing `create*` factory in `packages/sdk/src/` other than `createBoundedAppBootstrap`**, and **no `helpers.ts`** in the current tree (CONVENTIONS.md / TESTING.md reference `packages/sdk/src/helpers.ts` and `packages/sdk/src/index.test.ts` — those files **do not exist** today; the codebase docs are stale on this point). The SDK package currently has **zero test files** — Phase 4 will create the first one (`packages/sdk/src/theme/theme-client.test.ts`).

### Pattern 5: The proven L1 `watch()` wiring (reproduced end-to-end)

**Problem:** `createThemeRuntime` builds its **own** `DomainEventBus` and **overrides** any injected `publish`, so a subscription on the kernel bus never fires.

**Solution (verified):** construct `ThemeRuntime` directly with a `publish` seam that publishes on the **kernel's** bus.

```ts
// packages/sdk/src/theme/theme-events.ts
import { uuidV7 } from "@mosaix/types";
import { themeChangedEvent, themeAssignmentChangedEvent } from "@mosaix/contracts";
import { ThemeChangedPayloadSchema, ThemeAssignmentChangedPayloadSchema } from "@mosaix/schemas";

export function buildThemeChangedEnvelope(
  payload: ThemeChangedPayload,
  tenant: TenantIdentity,
  ownerApp: string,
): MosaixEventEnvelope {
  return {
    id: uuidV7(),
    type: themeChangedEvent,
    version: THEME_CHANGED_EVENT_VERSION,        // "1.0.0"
    source: { application: ownerApp },
    tenant,
    timestamp: payload.appliedAt,
    correlationId: uuidV7(),
    payload,
    security: { classification: "internal" },
  };
}
```

```ts
// inside createThemeClient
const runtime = options.runtime ?? new ThemeRuntime({
  registry, store, cache, injector,
  publish: async (payload) => {
    await kernel.events.publish(
      buildThemeChangedEnvelope(payload, tenant, ownerApp),
      ownerApp,
    );
  },
});
```

**Required preconditions (both are hard gates — verified):**
1. `theme.changed@1.0.0` must be registered in `kernel.eventSchemas` with `ownerApp === ownerApp` — otherwise `publish` throws `EventError("Schema validation failed: theme.changed@1.0.0 is not a registered/owned event")`. Use `kernel.registerEventSchema({ type: themeChangedEvent, version: "1.0.0", ownerApp, payloadSchema: ThemeChangedPayloadSchema })`.
2. Grants must exist: `*:theme.changed:publish:tenant` for the publisher and `*:theme.changed:consume:tenant` for the subscriber — otherwise `EventError("Permission denied: ...")` is thrown from `publish`, and because `ThemeRuntime.apply()` **awaits** `publish`, `theme.get()` / `theme.resolve()` will **reject**.

> **Fail-closed consequence to decide (OQ-3):** a missing grant turns `theme.get()` into a rejection. Options: (a) accept it (fail-closed, consistent with the runtime), (b) catch publish errors inside the SDK's publisher and log-and-continue (fail-open — contradicts the runtime's stated fail-closed-on-injection posture), (c) let the SDK publish only when a subscriber exists. **Recommendation: (a)**, with an explicit, documented error type.

### Pattern 6: The proven L3 `assign()` wiring (async-store safe)

`ThemeRuntime.assignTheme()` does **not** await an async store's `assign()` (reproduced: with `PostgresThemeAssignmentsStore`, `resolution.resolved` was `undefined` immediately after the call). The SDK must await the write itself:

```ts
async assign(assignment: ThemeAssignment): Promise<ThemeApplyOutcome> {
  this.assertCanConfigure(assignment.target);          // fail-closed
  await this.store.assign(assignment);                 // void | Promise<void> — await handles both
  const outcome = await this.runtime.apply({ target: assignment.target });
  this.last = outcome;
  return outcome;
}

async unassign(target: ThemeTarget): Promise<ThemeApplyOutcome> {
  this.assertCanConfigure(target);
  await this.store.unassign(target);
  const outcome = await this.runtime.apply({ target });
  this.last = outcome;
  return outcome;
}
```
`ThemeRuntime.getAssignment(target)` is **not** a substitute for `store.get(target)` here — with the `onMutation`-on-runtime bug (Pitfall 1) the runtime's resolver may be reading a *different* store instance than `runtime.store`.

### Pattern 7: The proven `onMutation` wiring (L3 → `theme.assignment.changed`)

```ts
// ✅ CORRECT — listener on the STORE constructor
const store = new InMemoryThemeAssignmentsStore({
  onMutation: (mutation) => { void publishAssignmentChanged(mutation); },
});
const runtime = new ThemeRuntime({ registry, store, publish });

// ❌ WRONG — listener on the runtime options breaks resolution (see Pitfall 1)
const runtime = createThemeRuntime({ registry, store, onMutation: fn });
```

Verified mutation payload shape (exact, from the probe):
```json
{ "target": { "type": "store", "id": "s1" },
  "assignment": { "target": {...}, "themeId": "probe-theme", "source": "admin" },
  "changedBy": "system",
  "at": "2026-11-14T15:59:00.154Z" }
```
This is exactly `ThemeAssignmentChangedPayload` → publish it as `theme.assignment.changed` on the kernel bus (register `ThemeAssignmentChangedPayloadSchema` in `kernel.eventSchemas` first).

### Anti-Patterns to Avoid

- **Anti-pattern: importing from `packages/core/src/theme/`.** That path does not exist. Use `packages/theme/src/` (or, better, the `@mosaix/core` re-export).
- **Anti-pattern: `createThemeRuntime({ ..., onMutation })`.** Silently breaks resolution and swallows mutations (Pitfall 1).
- **Anti-pattern: `createThemeRuntime({ ..., publish })`.** The `publish` option is silently discarded (Pitfall 2).
- **Anti-pattern: re-implementing resolution, compilation, caching or injection inside the SDK.** Delegate to `ThemeRuntime`/`compile`/`ThemeCache`/`ThemeInjector`.
- **Anti-pattern: `new InMemoryThemeAssignmentsStore()` inside `packages/sdk/src/theme/*.ts`.** ESLint `no-restricted-syntax` bans `new InMemory*` outside `*.test.ts` / `*.bench.ts` (`eslint.config.mjs:245-254`). The store must be injected.
- **Anti-pattern: a `theme.tokens.set(...)` / `theme.setToken(...)` method.** CONTEXT and roadmap criterion #3 forbid any direct token-mutation surface; this must be grep-gated.
- **Anti-pattern: catching `KernelError` to detect theme failures.** `ThemeError` extends the theme package's *own* `KernelError`, not core's (Pitfall 6). Catch `ThemeError` (or `instanceof ThemeError`).
- **Anti-pattern: `throw new Error(...)` in the SDK.** CONTEXT criterion #4 — every SDK error must be a `ThemeError` subclass.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Resolve theme for a target | A second resolution pipeline | `ThemeRuntime.apply(ctx)` | Entity-first precedence, themeId/mode decoupling, inheritance DFS and cycle detection are Phase-2 logic with 4 plan files of edge cases. |
| Compile tokens → CSS variables | A token flattener | `compile(manifest, mode)` from `@mosaix/theme` | Pure, deterministic, group→CSS-name mapping (`colors`→`color`), malicious-value rejection. |
| Cache compiled themes | An LRU map | `ThemeCache` | Keyed `themeId:version:mode` with LRU eviction + `invalidate()`. |
| Apply CSS variables to roots | A DOM style writer | `ThemeInjector` | Shadow-DOM-safe, diff-based, `requestAnimationFrame` batching >40 roots, fail-closed `ThemeInjectionError`. |
| Publish / subscribe domain events | A local emitter | `kernel.events` (`DomainEventBus`) | Schema validation, single-owner rule, publish/consume permissions, retry, dead-letter, tenant-scoped store. |
| Evaluate permissions | A bespoke `if (role === "admin")` | `kernel.permissions.check` / `kernel.authorization.authorize` (or an injected `can` that delegates to them) | `domain:resource:action:scope` grammar, wildcards, deny-overrides-allow, tenant scoping. |
| Generate ids | `Math.random()` / `Date.now()` strings | `uuidV7()` from `@mosaix/types` | UUID v7 byte-lane layout, already used by the theme runtime. |
| Define theme errors | `Error` subclasses in the SDK | `ThemeError` + subclasses from `@mosaix/theme` | Stable `code` + structured `details`; `ThemeAuthorizationError` already exists (declared in Phase 2, first raised here). |
| Validate an assignment before write | Manual field checks | `ThemeAssignmentSchema.safeParse` (already inside the store) | `.strict()` Zod contract; the store throws `ThemeValidationError`. |
| Discover theme manifests | A directory scanner in the SDK | `ThemeDiscovery.discoverThemes(dir)` | Already exists — but it is **out of Phase-4 scope** (CONTEXT deferred "Governance catalog/UI integration"). Do not add `theme.catalog.*` to the SDK (AGENTS.md A-8). |

**Key insight:** the SDK layer's value is **reachability** (a stable `theme.*` namespace an app developer can use) and **guardrails** (fail-closed authorization, no token mutation). Every line of theme logic re-implemented in the SDK is a line that will drift from Phases 2–3 and break Phase 6's conformance checks.

---

## Runtime State Inventory

*Not applicable — Phase 4 is a greenfield SDK surface, not a rename / refactor / migration phase. No stored data, live service config, OS-registered state, secrets, or build artifacts carry the phase's concern.*

One build-artifact note for completeness: `packages/theme/dist/` and `.mosaix/build/packages/theme/` exist as stale compiled output. They are **not** consumed by the SDK (`packages/theme/package.json` `exports` points at `./src/index.ts`, and `vitest.config.ts` aliases `@mosaix/theme` → `packages/theme/src/index.ts`). **Do not touch them.**

---

## Common Pitfalls

### Pitfall 1: The Phase-3 building blocks are NOT in `packages/core/src/theme/` — they are in `packages/theme/src/`

**What goes wrong:** The plan (and `04-CONTEXT.md`, and the Phase-3 `03-04-SUMMARY.md`) reference `packages/core/src/theme/theme-runtime.ts`, `theme-target-registry.ts`, `in-memory-theme-assignments-store.ts`, `theme-cache.ts`, `theme-injector.ts`, `theme-compiler.ts`, `theme-errors.ts`. **None of those paths exist.** The code lives in `packages/theme/src/` (package `@mosaix/theme`).

**Why it happens:** commit `cadd403` — *"fix(conformance): resolve bypass integrity findings and establish @mosaix/theme package"* (2026-09-26) — extracted the theme family into a dedicated package to break the `core → theme → core` circular dependency (`packages/theme/src/theme-runtime.ts` imports `EventStore`/`DomainEventBus`/`EventSchemaRegistry` from `@mosaix/core`, while `packages/core/src/index.ts` does `export * from "@mosaix/theme"`). The planning docs were never updated.

**How to avoid:** Every path in the Phase-4 plan must use `packages/theme/src/...`. The import specifier should be `@mosaix/core` (recommended) or `@mosaix/theme`.

**Warning signs:** `tsc`/`vitest` reporting "Cannot find module './theme-runtime'" or an `eslint` boundary error naming `framework-primitive`.

---

### Pitfall 2: `createThemeRuntime({ onMutation })` silently breaks resolution and swallows mutations — **REPRODUCED**

**What goes wrong:** After `runtime.assignTheme(target, "probe-theme")`:
- `outcome.resolution.resolved` → `undefined`
- `outcome.resolution.decision` → `undefined`
- the mutation listener fired → **0 times**

Yet `runtime.getAssignment(target)` returns the assignment correctly. The write "succeeded" but resolution sees nothing.

**Why it happens:** `createThemeResolver` (`packages/theme/src/theme-resolver.ts:200-216`) re-wraps the store:
```ts
let wiredStore = store;
if (onMutation !== undefined) {
  if (!(store instanceof InMemoryThemeAssignmentsStore)) throw new TypeError(...);
  const seededStore = new InMemoryThemeAssignmentsStore({ onMutation });
  seededStore.seed(store.list());
  wiredStore = seededStore;              // ← the RESOLVER now reads a DIFFERENT store
}
```
`ThemeRuntime` keeps `this.store = options.store` (the original) and `assignTheme()` writes to **it**, while `this.resolver` reads the **wrapper**. The wrapper is never updated → the resolver sees no assignment → `resolveThemeId()` returns `undefined` → `{ target }` (no decision, no resolved). The mutation listener lives only on the wrapper, which never receives a write.

**How to avoid:** Put `onMutation` on the **store constructor** and pass the store to the runtime **without** the `onMutation` option:
```ts
const store = new InMemoryThemeAssignmentsStore({ onMutation: listener });
const runtime = new ThemeRuntime({ registry, store, publish });   // no onMutation here
```
Verified working: resolution returns `probe-theme` and exactly **1** mutation is emitted.

**Warning signs:** `resolution.decision === undefined` after a successful `assign`; `outcome.compiled === undefined` for a target that clearly has an assignment.

---

### Pitfall 3: The kernel bus never receives `theme.changed` if the runtime was built by `createThemeRuntime` — **REPRODUCED**

**What goes wrong:** `kernel.events.subscribe("theme.changed", handler, "consumer")` never fires, because `createThemeRuntime` creates its **own** `DomainEventBus`:
```ts
const bus = new DomainEventBus(eventStore, permissionCheck, schemaCheck, payloadCheck);
const publish = async (payload) => { ...; await bus.publish(envelope, owner); };
return new ThemeRuntime({ ...options, publish });     // ← `publish` AFTER the spread ⇒ OVERRIDES any injected publish
```
Two independent breaks: (1) the injected `publish` is discarded; (2) the runtime's bus is a different `DomainEventBus` instance, and `DomainEventBus` keeps subscriptions in a **per-instance** `handlers` map — sharing an `EventStore` does not share subscriptions.

**Why it happens:** the runtime was designed as a self-contained facade with its own event wiring (D-11/D-12), unaware that the SDK would want to observe the same stream.

**How to avoid:** construct `new ThemeRuntime({ ..., publish })` **directly** (the class is exported) with a publisher that calls `kernel.events.publish(envelope, ownerApp)`. Verified end-to-end: the kernel-bus subscriber received exactly **1** event with payload `{ theme, mode, version, appliedAt, target }`.

**Warning signs:** `watch()` callback never fires even though `theme.get()` reports a new `appliedAt`; `kernel.eventStore.query(tenant, "theme.changed")` is empty.

---

### Pitfall 4: `theme.assignment.changed` is **never published anywhere in the repo** — **VERIFIED BY GREP**

**What goes wrong:** The CONTEXT says assign/unassign "route through the store (emits `ThemeAssignmentChangedEvent`)". In reality the event is **declared but never emitted**. `themeAssignmentChangedEvent` appears only in `packages/contracts/src/index.ts`, `packages/contracts/src/theme/theme-events.ts` and its test — **no publisher exists**. The only mutation signal is the store's synchronous `onMutation` callback (`ThemeMutationListener`).

**Why it happens:** the store port is deliberately publish-free — "the port itself declares no publish surface" (`packages/contracts/src/theme/theme-assignments-store.ts:13-14`).

**How to avoid:** the SDK is the only layer holding both the store's `onMutation` and the kernel bus → **the SDK must publish it**. Register `theme.assignment.changed@1.0.0` + `ThemeAssignmentChangedPayloadSchema` in `kernel.eventSchemas` (owner = the app) and publish from the `onMutation` listener.

**Warning signs:** `grep -rn "theme.assignment.changed" packages --include=*.ts` returns only the contract declarations.

---

### Pitfall 5: `ThemeRuntime.assignTheme()` does not await an async store — **REPRODUCED**

**What goes wrong:** With `PostgresThemeAssignmentsStore` (whose `assign()` awaits a DB round-trip before updating its cache), `runtime.assignTheme(...)` returns an outcome whose `resolution.resolved` is `undefined`. Only after the write settles does a later `apply()` resolve the theme.

**Why it happens:** `ThemeRuntime.assignTheme` calls `this.store.assign({...})` **without `await`**, then immediately `return this.apply({ target })`. The port declares `assign(assignment): void | Promise<void>` — the sync/async duality is legal but unhandled at the call site. `PostgresThemeAssignmentsStore.assign` updates `this.cache` only *after* `await this.db.execute(...)` (`packages/theme/src/postgres-theme-assignments-store.ts:90`).

**How to avoid:** the SDK's `assign()`/`unassign()` must `await this.store.assign(...)` / `await this.store.unassign(...)` **before** calling `this.runtime.apply(...)` (see Pattern 6). `await` on a `void` return is a no-op, so this works for both store flavours.

**Warning signs:** `theme.assign()` returns `{ resolution: { resolved: undefined } }` while `store.get(target)` already returns the assignment.

---

### Pitfall 6: The theme package defines its **own** `KernelError` — `instanceof core.KernelError` is `false`

**What goes wrong:** `packages/theme/src/theme-errors.ts:7` declares a *separate* `KernelError` class; `ThemeError extends` **that** one. `packages/core/src/index.ts` does `export * from "@mosaix/theme"`, but core also has an explicit `export { KernelError }` — per the ES module spec an explicit local export **shadows** a star export, so `@mosaix/core`'s `KernelError` is core's, and theme's `KernelError` is *not* re-exported from core.

**Consequence:** `catch (e) { if (e instanceof KernelError) ... }` where `KernelError` comes from `@mosaix/core` will **not** catch a `ThemeValidationError`.

**How to avoid:** import `ThemeError` (and the concrete subclasses) and test `error instanceof ThemeError`. Never use `core.KernelError` as a theme-error discriminator.

**Warning signs:** a `ThemeValidationError` slipping past a `KernelError` guard.

---

### Pitfall 7: `ThemeAuthorizationError` carries **no** context

**What goes wrong:** `ThemeAuthorizationError` is `constructor() { super("THEME_AUTHORIZATION", "Theme authorization error"); }` — no `details`, no permission string, no target. A developer denied `theme.configure:store:s1` sees only "Theme authorization error".

**Why it happens:** it was declared in Phase 2 (THEME-12) but never raised, so it was never given a details parameter.

**How to avoid:** two options — (a) raise it as-is (CONTEXT only requires "throw `ThemeAuthorizationError` on denial"); (b) extend it to `constructor(details: KernelErrorDetails = {})` in `packages/theme/src/theme-errors.ts` and raise it with `{ permission, target }`. Option (b) edits a Phase-2 file in another package → AGENTS.md A-10 (cross-module factorisation without explicit request) applies. **Recommendation: (a) for Phase 4** — raise the existing class unchanged; log the permission/target detail through the SDK's logger. Escalate (b) as an optional, explicitly-approved sub-task.

**Warning signs:** a denial with no actionable context in logs.

---

### Pitfall 8: ESLint forbids `new InMemory*` outside tests — the SDK must **inject** the store

**What goes wrong:** `eslint.config.mjs:245-254` registers `no-restricted-syntax` with selector `NewExpression[callee.name=/^InMemory/]` → error outside `*.test.ts` / `*.bench.ts` ("Stockage en memoire interdit hors tests/bench").

**How to avoid:** `packages/sdk/src/theme/*.ts` must **never** construct `InMemoryThemeAssignmentsStore` (or any `InMemory*`). Accept `store: ThemeAssignmentsStore` and `runtime: ThemeRuntime` as **required** factory options.

**Warning signs:** `pnpm lint` fails with the "Stockage en memoire interdit" message.

---

### Pitfall 9: `theme.configure:<type>:<id>` is **not a valid kernel permission string** — **REPRODUCED**

**What goes wrong:** `parsePermission` (`packages/types/src/index.ts:46-63`) requires **exactly 4** segments `domain:resource:action:scope` with `scope ∈ {tenant, organization, store, self, space}` (or `"*"`). Verified:
- `parsePermission("theme.configure:store:s1")` → **`null`**
- `kernel.permissions.grant("theme.configure:store:s1", tenant, "admin")` → **throws** `Invalid permission string: theme.configure:store:s1`
- `parsePermission("theme:store:configure:tenant")` → `{ domain: "theme", resource: "store", action: "configure", scope: "tenant" }` ✅

**Why it happens:** the CONTEXT's 3-segment form was authored without the kernel grammar in view. Note the kernel's own event permissions use 4 segments (`*:theme.changed:publish:tenant`).

**How to avoid:** the SDK's `can(permission, tenant)` is an **injected callback**, so the SDK itself never parses the string — a consumer supplying a custom `can` can use the CONTEXT format verbatim. But if the default `can` delegates to `kernel.authz.authorize(...)`, the string must be 4-segment. **Recommendation (see OQ-1):** keep the CONTEXT string as the SDK's **default request string** (locked decision), and additionally export a grammar-valid builder `themeConfigurePermission(type, id)` → `"theme:{type}:configure:tenant"` for consumers wiring to the kernel, documenting the caveat. **Never** have the SDK call `kernel.permissions.grant()` with the CONTEXT string.

**Warning signs:** `Error: Invalid permission string` at grant time; or a `can()` that always returns `false` because `matchSegments` requires equal segment counts.

---

### Pitfall 10: The existing `ThemeSDK` in `@mosaix/theme` has a **dead** `watch()` — **REPRODUCED**

**What goes wrong:** `packages/theme/src/theme-sdk.ts` already implements a 3-level `ThemeSDK` with `get`/`watch`/`resolve`/`targets`/`catalog`/`assign`/`unassign`. But `notifyWatchers(payload)` — the only thing that would fire the watchers — has **zero callers** (verified: the single grep hit is its own declaration). A probe subscribing via `sdk.watch(target, cb)` and then calling `sdk.assign(...)` recorded **0** callbacks.

**Why it happens:** the class was written against a `ThemeChangedPublisher` seam that never got wired to `notifyWatchers`.

**How to avoid:** the Phase-4 `ThemeClient` must **not** reuse `ThemeSDK`'s watcher mechanism. Implement `watch()` by subscribing to the **kernel bus** (Pattern 5). Decide explicitly whether `ThemeSDK` is deprecated, left alone, or re-exported (see OQ-2) — but do not silently ship a second, broken 3-level theme API.

**Warning signs:** two `theme.*`-shaped APIs with different semantics in the same monorepo.

---

### Pitfall 11: `exactOptionalPropertyTypes` — conditional spread for every optional property

**What goes wrong:** the root `tsconfig.json` enables `exactOptionalPropertyTypes: true`; `tsconfig.build.json` does **not**. A property assigned `undefined` explicitly is an error under the root config but not under the build config → a change can pass `pnpm build` and fail `pnpm test:typecheck` (and vice-versa).

**How to avoid:** follow the theme package's established idiom — never assign `undefined` to an optional field; use conditional spread:
```ts
const payload: ThemeChangedPayload = {
  theme: themeId,
  mode,
  version,
  appliedAt,
  ...(ctx.target ? { target: ctx.target } : {}),
};
```
**Verified baseline:** `pnpm exec tsc --noEmit` (root config) currently exits **0** — the repo is green. Keep it green.

---

### Pitfall 12: `apply()` awaits `publish()` — a missing grant makes `theme.get()` reject

**What goes wrong:** `ThemeRuntime.apply()` ends with `await this.publish(payload)`. If the publisher throws (`EventError("Permission denied: …")` because `*:theme.changed:publish:tenant` was not granted), the **whole `get()`/`resolve()` call rejects** — not just the notification.

**How to avoid:** the SDK should document that `theme.changed` must be granted (publish + consume) for the client to work, and the Phase-4 test harness must include those grants. Decide the fail-open/fail-closed posture explicitly (OQ-3).

---

## Code Examples

All examples below were **executed** in this repository during research (throwaway probe files, since deleted).

### Example 1 — Theme resolution + compilation (verified output)

```ts
import { ThemeTargetRegistry, InMemoryThemeAssignmentsStore, ThemeRuntime } from "@mosaix/core";

const registry = new ThemeTargetRegistry();
registry.register({ type: "store", capabilities: { userSelectable: true, adminConfigurable: true } });

const store = new InMemoryThemeAssignmentsStore();          // ← onMutation goes HERE, not on the runtime
const runtime = new ThemeRuntime({ registry, store });

runtime.registerTheme({
  type: "theme", id: "probe-theme", name: "Probe",
  version: "1.0.0", contractVersion: "1.0.0",
  tokens: { colors: { primary: "#123456" } },
});

await runtime.assignTheme({ type: "store", id: "s1" }, "probe-theme");
const out = await runtime.apply({ target: { type: "store", id: "s1" } });

// VERIFIED OUTPUT
// out.resolution.decision -> { themeId: "probe-theme", mode: "system", source: "entity" }
// out.resolution.resolved -> { themeId: "probe-theme", version: "1.0.0", mode: "system", manifest: {...} }
// out.compiled           -> { "--mx-color-primary": "#123456" }
// out.appliedAt          -> "2026-11-14T15:59:00.154Z"
```

### Example 2 — Kernel-bus `theme.changed` subscription (verified: 1 event received)

```ts
import { RuntimeKernel } from "@mosaix/core";

const TENANT = { organizationId: "acme" };
const kernel = new RuntimeKernel({}, {
  config: { grants: [
    { permission: "*:theme.changed:publish:tenant", tenant: TENANT, app: "mosaix/theme" },
    { permission: "*:theme.changed:consume:tenant", tenant: TENANT, app: "consumer" },
  ]},
});

kernel.registerEventSchema({
  type: "theme.changed",
  version: "1.0.0",
  ownerApp: "mosaix/theme",
  schema: {},
  payloadSchema: ThemeChangedPayloadSchema,
});

const seen: unknown[] = [];
const unsubscribe = kernel.events.subscribe("theme.changed", (envelope) => { seen.push(envelope.payload); }, "consumer");

await runtime.apply({ target: { type: "store", id: "s1" } });

// VERIFIED OUTPUT
// seen.length -> 1
// seen[0]     -> { theme: "probe-theme", mode: "system", version: "1.0.0",
//                  appliedAt: "2026-11-14T15:59:48.935Z",
//                  target: { type: "store", id: "s1" } }
unsubscribe();
```

### Example 3 — Fail-closed permission check

```ts
import { ThemeAuthorizationError } from "@mosaix/core";

function assertCanConfigure(target: ThemeTarget, can: CanPermission): void {
  if (can(themeConfigurePermission(target.type, target.id), tenant)) return;
  throw new ThemeAuthorizationError();     // ← no details argument exists (Pitfall 7)
}
```

### Example 4 — Co-located Vitest structure (mirrors `packages/theme/src/theme.test.ts`)

```ts
import { describe, expect, it } from "vitest";
import { ThemeTargetRegistry, InMemoryThemeAssignmentsStore } from "@mosaix/core";
import type { ThemeManifest } from "@mosaix/contracts";
import { createThemeClient } from "./theme-client.js";

const TENANT = { organizationId: "acme" };

describe("sdk: ThemeClient — L1 get/watch", () => {
  it("get() returns the compiled theme for the bound context", async () => {
    // arrange: registry + store + runtime + client
    // act:    const outcome = await client.get();
    // assert: outcome.compiled?.["--mx-color-primary"] === "#123456"
  });

  it("watch() delivers theme.changed to the subscriber and stops after unsubscribe", async () => {
    // arrange: kernel with grants + kernel.events.subscribe
    // act:    const unsub = client.watch(cb); await client.get(); unsub();
    // assert: cb called once while subscribed, not after unsubscribe
  });
});
```

### Example 5 — The existing 3-level `ThemeSDK` (for reference; do not extend blindly)

```ts
// packages/theme/src/theme-sdk.ts — existing, and its watch() is DEAD (Pitfall 10)
export class ThemeSDK {
  constructor(private readonly runtime: ThemeRuntime) {}
  async get(target: ThemeTarget): Promise<ThemeApplyOutcome>;
  watch(target: ThemeTarget, listener: ThemeWatcher): () => void;   // listener never fires
  notifyWatchers(payload: ThemeChangedPayload): void;               // ← NO CALLERS
  async resolve(context: ThemeResolutionContext): Promise<ThemeApplyOutcome>;
  readonly targets: { register(r: ThemeTargetRegistration): void;
                      get(type: string): ThemeTargetRegistration | undefined;
                      list(): ThemeTargetRegistration[] };
  readonly catalog: { list(): ThemeManifest[]; get(id: string): ThemeManifest | undefined;
                      discover(dir: string): DiscoveredThemeInfo[] };
  async assign(assignment: ThemeAssignment): Promise<ThemeApplyOutcome>;
  async unassign(target: ThemeTarget): Promise<ThemeApplyOutcome>;
}
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Theme family inside `@mosaix/core` (`packages/core/src/theme/`) | Dedicated `@mosaix/theme` package, re-exported by `@mosaix/core` | commit `cadd403`, 2026-09-26 | All Phase-3 planning docs are stale; imports must target `@mosaix/theme` or `@mosaix/core`. |
| Self-contained `createThemeRuntime` with a private bus | `ThemeRuntime` class with an injectable `publish` seam | Phase 3, plan 03-04 (D-11/D-12) | The SDK can now publish on the kernel bus — but **only** by using `new ThemeRuntime(...)`, not `createThemeRuntime(...)`. |
| `ThemeSDK` class with an in-memory watcher map | Kernel-bus subscription (`DomainEventBus.subscribe`) | not yet done | `ThemeSDK.watch()` is dead; the Phase-4 client must use the bus. |
| Store mutation signalled by a bare `onMutation` callback | `theme.assignment.changed` published on the kernel bus | not yet done | The SDK is the layer that must close this loop. |
| 3-segment permission strings (`theme.configure:<type>:<id>`) | 4-segment `domain:resource:action:scope` kernel grammar (`packages/types/src/index.ts`) | pre-existing | The CONTEXT permission format is not grantable through `kernel.permissions.grant()`. |

**Deprecated/outdated:**
- `packages/core/src/theme/*` — **does not exist**; do not reference it.
- `packages/sdk/src/helpers.ts` and `packages/sdk/src/index.test.ts` — referenced by CONVENTIONS.md / TESTING.md but **absent** from the tree. The SDK package currently has **no** test file; Phase 4 creates the first.
- `ThemeSDK.notifyWatchers()` — dead code; do not wire the Phase-4 client to it.
- `kernel.bus` / `kernel.store` / `kernel.authz` — `@deprecated` aliases; use `kernel.events` / `kernel.eventStore` / `kernel.authorization`.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | The Phase-4 SDK client belongs in `packages/sdk/src/theme/` (per the phase brief and CONTEXT) and is a **new** `ThemeClient`, distinct from the existing `ThemeSDK` in `@mosaix/theme` | Summary / OQ-2 | If the intent was to fix/extend `ThemeSDK` instead, all file paths in the plan change and a cross-package edit becomes in scope (AGENTS.md A-10). |
| A2 | `packages/theme/src/` is the authoritative location of the Phase-3 building blocks and will not be moved again | Pitfall 1 | Paths in the plan become wrong; a rename/move would need a new phase. |
| A3 | `theme.changed` and `theme.assignment.changed` will be published by the **SDK client** (not by the theme package) | Pitfall 4 | If the theme package must publish them, the SDK's `watch()` cannot work → the whole L1 criterion fails. |
| A4 | The default `can(permission, tenant)` may delegate to `kernel.authorization.authorize(...)` | Pitfall 9 / OQ-1 | If the default must be a no-op-allow, fail-closed semantics are lost; if it must be kernel-backed, the permission string must be 4-segment. |
| A5 | A `Partial<ThemeResolutionContext>` argument to `get()` is merged over a **bound** default context supplied at construction | Pattern 2 | If the bound context is lazy (resolved on first call), the factory signature changes and `get()` becomes stateful. |
| A6 | `theme.watch()` is **client-scoped** (all `theme.changed` for the client tenant) rather than per-target | Pattern 5 / OQ-4 | The CONTEXT mentions "client tenant" but not per-target filtering; `ThemeSDK.watch(target, listener)` is per-target. A per-target filter is a small addition. |
| A7 | The SDK's `assign()`/`unassign()` should await the store write itself rather than call `runtime.assignTheme()` | Pattern 6 / Pitfall 5 | If the SDK calls `runtime.assignTheme()`, async stores silently mis-report. Awaits are compatible with both store flavours, so this is low risk. |
| A8 | `ThemeAuthorizationError` is raised as-is (no `details` extension) in Phase 4 | Pitfall 7 / OQ-5 | If the user wants `{ permission, target }` in the error, `packages/theme/src/theme-errors.ts` must change (cross-package edit). |
| A9 | `packages/sdk/package.json` is **not** modified in Phase 4 (theme symbols imported from `@mosaix/core`) | Standard Stack | If the user prefers a direct `@mosaix/theme` dependency, a `pnpm install` is required (blocked) and the lockfile drifts → CI `--frozen-lockfile` breaks. |
| A10 | The Phase-4 plan does **not** add `theme.catalog.*` / `theme.discover()` | Don't Hand-Roll / AGENTS.md A-8 | If a consumer needs the catalog, it is an extra unlocked surface → needs explicit approval. |

---

## Open Questions

### OQ-1 (BLOCKING) — What permission string format does `can(permission, tenant)` receive?

- **What we know:** CONTEXT locks `theme.configure:<type>:<id>` (3 segments). The kernel grammar requires exactly 4 (`domain:resource:action:scope`). **Reproduced:** `parsePermission("theme.configure:store:s1")` → `null`; `kernel.permissions.grant(...)` with it → throws `Invalid permission string`.
- **What's unclear:** whether the SDK's default `can` delegates to `kernel.authorization.authorize` (→ needs 4 segments) or is purely a user-supplied callback (→ any string works).
- **Recommendation:** implement the SDK so that **both** work — (1) keep the CONTEXT string as the *default request string* passed to `can` (honours the locked decision, works with a custom `can`); (2) export a named builder `themeConfigurePermission(type, id)` that returns the grammar-valid `"theme:{type}:configure:tenant"` and use **that** as the default when a kernel-backed `can` is supplied; (3) never call `kernel.permissions.grant()` from the SDK with a non-4-segment string. **Escalate to the user**: does the default `can` bind to the kernel authorization engine?

### OQ-2 — What is the relationship between the new `ThemeClient` and the existing `ThemeSDK`?

- **What we know:** `packages/theme/src/theme-sdk.ts` already exposes a 3-level `ThemeSDK` with a different shape and a dead `watch()`. The CONTEXT locks `createThemeClient(kernel, tenant, options)` in the SDK package.
- **What's unclear:** whether `ThemeSDK` should be deprecated, left untouched, re-exported from the SDK barrel, or deleted.
- **Recommendation:** **leave `ThemeSDK` untouched** (out of scope per AGENTS.md A-10) and add a short deprecation note in the SDK barrel docs. Do **not** re-export it — two 3-level theme APIs with different semantics is a trap (Pitfall 10). **Escalate to the user** only if a consumer is expected to use `ThemeSDK`.

### OQ-3 — Fail-open or fail-closed when the `theme.changed` publish fails?

- **What we know:** `ThemeRuntime.apply()` awaits `publish()`; a missing publish grant makes `theme.get()` reject (`EventError`).
- **What's unclear:** whether the SDK should swallow publish errors (fail-open, matching the resolution posture) or propagate them (fail-closed, matching the injection posture).
- **Recommendation:** **propagate** (fail-closed) but wrap the failure in a `ThemeError` subclass so criterion #4 ("all SDK errors surface the typed `ThemeError` hierarchy") holds even for event-layer failures. Note: `EventError` is a **core** error, not a `ThemeError` — wrapping is required to satisfy the criterion.

### OQ-4 — Is `theme.watch()` client-scoped or target-scoped?

- **What we know:** CONTEXT says `theme.watch()` "emits `ThemeChangedPayload` (subscribed to `theme.changed` via the kernel `DomainEventBus`, client tenant)". The existing `ThemeSDK.watch(target, listener)` is target-scoped.
- **What's unclear:** whether the SDK must filter by target.
- **Recommendation:** implement **client-scoped** `watch(listener)` (matching the CONTEXT wording) and expose an **optional** second parameter `watch(listener, filter?: { target?: ThemeTarget })` so Phase 5's `ExperienceThemeBridge` can filter without a second API. Document the initial-emission semantics explicitly: **no initial emission** — the caller calls `get()` for the current state (avoids double-fetch and matches "no re-fetch of unchanged data").

### OQ-5 — Should `ThemeAuthorizationError` carry details?

- **What we know:** its constructor takes no arguments (Pitfall 7).
- **What's unclear:** whether the user wants `{ permission, target }` in the error.
- **Recommendation:** raise it unchanged in Phase 4; log the denied permission + target through the SDK's logger. Escalate an optional upstream extension of `packages/theme/src/theme-errors.ts` as a separate, explicitly-approved task.

### OQ-6 — Where does the `ThemeResolutionContext` default for `get()` come from?

- **What we know:** `ThemeResolutionContext.target` is required; `get(ctx?)` takes a partial; CONTEXT leaves the binding to OpenCode's discretion.
- **What's unclear:** constructor option vs lazy resolution.
- **Recommendation:** **constructor option** — `options.context: ThemeResolutionContext` (required for `get()` to have a default) or `options.target: ThemeTarget` (convenience). If neither is supplied, `get()` without arguments throws `ThemeValidationError` (fail-closed, typed) rather than silently resolving nothing.

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | build / test / vitest | ✓ | v26.12.1 | — |
| pnpm | workspace scripts | ✓ | 9.15.4 | — |
| TypeScript | `tsc -p tsconfig.build.json`, `tsc --noEmit` | ✓ | 5.9.3 | — |
| Vitest | all Phase-4 tests | ✓ | 3.2.7 | — |
| ESLint 9 + `eslint-plugin-boundaries` | `pnpm lint` | ✓ | 9.39.5 | — |
| Prettier 3 | format check | ✓ | 3.x | repo-wide `prettier --check .` is **pre-existing red** (Windows `core.autocrlf=true` vs `endOfLine:lf`) — scope the check to the phase's files |
| `pnpm install` | adding a dependency | ✗ **blocked** | — | Supply-chain policy (`aws-sdk` `minimumReleaseAge`). **Do not add a dependency.** Use `@mosaix/core`'s re-export of `@mosaix/theme` instead. |
| `@mosaix/theme` resolvable from `packages/sdk/src` | SDK imports | ✓ (via root `node_modules/@mosaix/theme` junction → `packages/theme/src/index.ts`) | 0.1.0 | Verified with `require.resolve` **and** `tsc --noEmit` (0 errors) |
| `@mosaix/core` resolvable from `packages/sdk/src` | SDK imports | ✓ (junction → `packages/core/src/index.ts`) | 0.1.0 | Verified |
| `vitest.config.ts` alias `@mosaix/theme` | test resolution | ✓ | — | Present (line 19) |

**Missing dependencies with no fallback:** none.

**Missing dependencies with fallback:**
- `pnpm install` — blocked. Fallback: **no new dependency**; import theme symbols from `@mosaix/core` (already declared in `packages/sdk/package.json`).

**Verification performed:**
```
$ pnpm exec vitest run packages/theme/src/theme.test.ts    → 7 passed
$ pnpm exec tsc --noEmit                                  → exit 0 (root config, repo green)
$ node -e "require.resolve('@mosaix/theme', {paths:['<repo>/packages/sdk/src']})"
    → <repo>/packages/theme/src/index.ts
```

---

## Validation Architecture

> `workflow.nyquist_validation` is **absent** from `.planning/config.json` (the file does not exist) → treated as **enabled**. `security_enforcement` is likewise absent → treated as **enabled**.

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Vitest 3.2.7 (repo-wide root config `vitest.config.ts`, `globals: true`, `environment: "node"`) |
| Config file | `vitest.config.ts` (root — single config, no per-package config) |
| Aliases | `@mosaix/theme` → `packages/theme/src/index.ts`; `@mosaix/core` → `packages/core/src/index.ts` (already present) |
| Quick run command | `pnpm exec vitest run packages/sdk/src/theme` |
| Full suite command | `pnpm exec vitest run packages/sdk/src/theme packages/theme/src` |
| Repo-wide gate | `pnpm test` (all 119+ files) |
| Type gate | `pnpm exec tsc --noEmit` (root config, **currently exit 0** — keep green) |
| Lint gate | `pnpm lint` (includes `eslint-plugin-boundaries` + the `new InMemory*` restriction) |
| Naming | `*.test.ts`, co-located, **never** `*.spec.ts`; no `__tests__/` or `test/` dirs |
| Describe style | `"<package>: <subject> — <scenario>"`, e.g. `"sdk: ThemeClient — L1 get/watch"` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| THEME-13 / SC-1 | `theme.get()` returns `{ resolution, compiled, appliedAt }` for the bound context; `theme.resolve(ctx)` returns the same for an arbitrary ctx | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "get\|resolve"` | ❌ Wave 0 |
| THEME-13 / SC-1 | `theme.watch(cb)` fires on `theme.changed` published on the **kernel** bus, and stops after `unsubscribe()` | integration (real `RuntimeKernel`) | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "watch"` | ❌ Wave 0 |
| THEME-13 / SC-2 | `theme.resolve(ctx)` resolves a **different** target than the bound one and returns that target's compiled theme | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "resolve"` | ❌ Wave 0 |
| THEME-13 / SC-3 | `theme.targets.register/list/get` round-trips through the registry; `get()` on an unknown type returns `undefined` (never throws) | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "targets"` | ❌ Wave 0 |
| THEME-13 / SC-3 | `theme.assign()` persists via the store and the assignment is visible to a subsequent resolution; `theme.unassign()` removes it | integration | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "assign"` | ❌ Wave 0 |
| THEME-13 / SC-3 | `theme.assign()` is **denied** when `can()` returns `false` → throws `ThemeAuthorizationError`; the store is **not** mutated | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "authorization"` | ❌ Wave 0 |
| THEME-13 / SC-3 | `theme.assign()` **awaits** an async store before resolving (guards Pitfall 5) | unit (fake async store) | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "async store"` | ❌ Wave 0 |
| THEME-13 / SC-4 | Every SDK error path throws a `ThemeError` subclass (never a bare `Error`) | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "error"` | ❌ Wave 0 |
| THEME-13 / SC-3 | **No token-mutation surface**: the SDK exposes no method that mutates tokens | grep gate | `pnpm exec vitest run packages/sdk/src/theme/no-mutation-surface.test.ts` | ❌ Wave 0 |
| THEME-13 / SC-3 | **Fail-closed**: a denied mutation leaves the store untouched and emits no `theme.assignment.changed` | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "fail-closed"` | ❌ Wave 0 |
| THEME-13 / SC-1 | `theme.assignment.changed` is published on the kernel bus when an assignment mutates | integration | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "assignment.changed"` | ❌ Wave 0 |
| THEME-13 | Dependency direction: the SDK imports theme symbols from `@mosaix/core` / `@mosaix/contracts` / `@mosaix/types` only | grep gate | `pnpm exec vitest run packages/sdk/src/theme/no-mutation-surface.test.ts` (source scan) | ❌ Wave 0 |

### Sampling Rate

- **Per task commit:** `pnpm exec vitest run packages/sdk/src/theme` (targeted, < 5 s)
- **Per wave merge:** `pnpm exec vitest run packages/sdk/src/theme packages/theme/src packages/contracts/src/theme`
- **Phase gate:** `pnpm exec vitest run packages/sdk/src/theme` **AND** `pnpm exec tsc --noEmit` **AND** `pnpm lint` **AND** `pnpm test` green before `/gsd-verify-work`

### Wave 0 Gaps

- [ ] `packages/sdk/src/theme/theme-client.test.ts` — the Phase-4 acceptance suite (SC-1 → SC-4)
- [ ] `packages/sdk/src/theme/theme-permissions.test.ts` — permission grammar + fail-closed tests (or fold into `theme-client.test.ts` if the file would exceed 300 lines)
- [ ] `packages/sdk/src/theme/no-mutation-surface.test.ts` — the **grep gate** for roadmap criterion #3 and the dependency-direction check
- [ ] `packages/sdk/src/theme/index.ts` — the package-local barrel
- [ ] Framework install: **none needed** — Vitest 3.2.7 and the `@mosaix/*` aliases are already configured at the repo root

### Grep-verifiable conditions (exact commands)

```bash
# G1 — No direct token-mutation surface in the SDK (roadmap criterion #3).
#     Expect: ZERO matches.
pnpm exec rg -n "setToken|updateToken|writeToken|\.tokens\s*\[|tokens\s*=|patchTokens|mutateToken" packages/sdk/src/theme
#   (also assert the SDK exports no `compile(` / `ThemeCache` write path of its own)

# G2 — The SDK does not construct in-memory stores outside tests (eslint rule, mirrored as a test).
pnpm exec rg -n "new InMemory" packages/sdk/src/theme --glob '!*.test.ts'
#   Expect: ZERO matches.

# G3 — Downward-only dependency direction: the SDK imports nothing above @mosaix/core.
pnpm exec rg -n "from \"(@mosaix/[a-z-]+)\"" packages/sdk/src/theme -o -r '$1' | sort -u
#   Expect a subset of: @mosaix/contracts, @mosaix/core, @mosaix/schemas, @mosaix/types
#   (never @mosaix/apps, never @mosaix/ports-*, never a deep relative path into packages/theme)

# G4 — The SDK never imports from a non-existent path.
pnpm exec rg -n "core/src/theme" packages/sdk/src/theme
#   Expect: ZERO matches (Pitfall 1).

# G5 — No new package dependency was introduced.
pnpm exec rg -n "\"@mosaix/theme\"" packages/sdk/package.json
#   Expect: ZERO matches (dependency comes via @mosaix/core).

# G6 — All SDK errors are typed ThemeErrors (no bare `new Error(`).
pnpm exec rg -n "throw new Error\(" packages/sdk/src/theme --glob '!*.test.ts'
#   Expect: ZERO matches.

# G7 — Every SDK error path is a ThemeError subclass.
pnpm exec rg -n "throw new " packages/sdk/src/theme --glob '!*.test.ts'
#   Expect: only ThemeError subclasses (ThemeValidationError, ThemeAuthorizationError, ...).
```

### Determinism notes (no wall-clock, no fake timers)

- The repo uses **no** `vi.useFakeTimers` anywhere (TESTING.md). Use injected clocks: `runtime.apply()` stamps `appliedAt` internally, so assert on **shape** (`typeof appliedAt === "string"`) rather than a fixed value, or inject a deterministic `appliedAt` through a stubbed publisher.
- `ThemeInjector.inject()` uses `requestAnimationFrame` only when **> 40** roots are registered. With 0–1 roots it flushes synchronously → deterministic. `ThemeRuntime.apply()` calls `injector.inject(compiled)`; with no registered roots `flush()` is a no-op → **no DOM required** in Node.
- `uuidV7()` is time-based → never assert on exact ids; assert on `typeof id === "string"` or on `envelope.type`.
- `ThemeCache` is keyed `themeId:version:mode` → repeat `apply()` returns the **same `CompiledTheme` reference** (`toBe`, not `toEqual`) — a good deterministic assertion for the cache-first path.
- The kernel bus needs `requestAnimationFrame`? No — only the injector does, and only above the batch threshold.

---

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | The theme system does not authenticate; the kernel's `AuthorizationEngine` + `Control Plane` grants handle the app identity. |
| V3 Session Management | no | No sessions in the theme client. `TenantIdentity` is a plain value carried on every envelope. |
| V4 Access Control | **yes** | L3 mutations are gated by an injected `can(permission, tenant)` that must **fail closed** → `ThemeAuthorizationError`. Prefer delegating to `kernel.authorization.authorize(perm, tenant, app)` (the kernel owns the `domain:resource:action:scope` grammar, wildcards, deny-overrides-allow and tenant scoping). Do **not** re-implement the grammar in the SDK. |
| V5 Input Validation | **yes** | The store validates assignments with `ThemeAssignmentSchema.safeParse` **before** the write → `ThemeValidationError`. `registerTheme` validates manifests with `ThemeManifestSchema`. The SDK must not bypass these by writing to the store's internals. `ThemeTarget.type`/`id` are free-form strings — treat them as untrusted input in log lines and error messages. |
| V6 Cryptography | **yes (indirect)** | Event envelope ids and correlation ids must come from `uuidV7()` (`@mosaix/types`), never `Math.random()`. Never log tokens, compiled CSS values, or full assignments in permission-denial messages — log the permission string and the target type/id only. |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Privilege escalation via a client-side permission check | Elevation of privilege | The `can` callback must be **server/kernel-backed** (`kernel.authorization.authorize`), never a value supplied by the browser. The SDK must default to **deny** when `can` is absent or throws (fail-closed). |
| Permission-string grammar confusion (a 3-segment string that can never match a 4-segment grant) | Elevation of privilege | Ship a single named builder for the permission string; unit-test it against `parsePermission` so the format can never drift silently. |
| Assignment tampering through a direct store write that bypasses the SDK's guard | Tampering | The SDK is the only sanctioned mutation path; the store's Zod validation is the backstop. Route every mutation through `theme.assign`/`theme.unassign`. |
| CSS injection through theme tokens | Tampering | `compile()` already rejects `;`, `}`, `data:` and `expression(` in token values → `ThemeValidationError` (`packages/theme/src/theme-compiler.ts:85-92`). The SDK must never build CSS strings itself. |
| Cross-tenant event leakage | Information disclosure | The kernel bus is tenant-scoped: `EventStore.tenantKey` is `organizationId[:spaceId]`, and publish/consume permissions are checked per tenant. The SDK must publish with **the client's `tenant`**, never a hard-coded one. |
| Event spoofing / single-owner violation | Spoofing | `EventSchemaRegistry.validateEnvelope` requires `schema.ownerApp === envelope.source.application` → the SDK must publish with a consistent `ownerApp` for both the schema registration and the envelope. |
| Denial of service through unbounded watchers | Denial of service | `watch()` returns an `Unsubscribe`; the SDK should also cap the number of active watchers per client or at least document that every subscription must be released. |
| Sensitive data in error details | Information disclosure | `ThemeAuthorizationError` currently carries no details (Pitfall 7) — do not "improve" it by dumping the full assignment or compiled theme into `details`. |

---

## Sources

### Primary (HIGH confidence — read directly from source in this repo, 2026-11-14)

- `packages/theme/src/theme-runtime.ts` — `ThemeRuntime`, `ThemeRuntimeOptions`, `ThemeApplyOutcome`, `ThemeChangedPublisher`, `createThemeRuntime`, `THEME_CHANGED_EVENT_VERSION`, `THEME_RUNTIME_OWNER_APP`
- `packages/theme/src/theme-sdk.ts` — the existing `ThemeSDK` (3 levels) and the dead `notifyWatchers`
- `packages/theme/src/theme-target-registry.ts` — `ThemeTargetRegistry`, `ThemeTargetRegistration`, `ThemeTargetCapabilities`
- `packages/theme/src/in-memory-theme-assignments-store.ts` — `InMemoryThemeAssignmentsStore`, `ThemeMutationListener`
- `packages/theme/src/postgres-theme-assignments-store.ts` — async store semantics (cache updated after the DB write)
- `packages/theme/src/theme-errors.ts` — the `ThemeError` hierarchy and the theme package's own `KernelError`
- `packages/theme/src/theme-resolver.ts` — `createThemeResolver` store re-wrapping (Pitfall 2 root cause), `ThemeResolutionOutcome`
- `packages/theme/src/theme-cache.ts`, `theme-injector.ts`, `theme-compiler.ts` — Phase-3 building blocks
- `packages/contracts/src/theme/*.ts` — `ThemeResolutionContext`, `ThemePreference`, `ThemeTarget`, `ThemeAssignment`, `ThemeMode`, `ResolvedTheme`, `CompiledTheme`, `ThemeManifest`, `ThemeChangedPayload`, `ThemeAssignmentChangedPayload`, `ThemeAssignmentsStore` port
- `packages/core/src/event-bus.ts` — `DomainEventBus.subscribe/publish`, permission gates, retry/dead-letter
- `packages/core/src/event-schema-registry.ts` — `register`, `validateEnvelope` (single-owner), `validatePayload`
- `packages/core/src/permission.ts` — `PermissionRegistry.check/grant/registerPermission`, `AuthorizationEngine.authorize`
- `packages/core/src/kernel.ts` — `kernel.events`, `kernel.eventStore`, `kernel.permissions`, `kernel.authorization`, `kernel.eventSchemas`, `applyExternalGrants`
- `packages/core/src/modules/events-module.ts` — the kernel's own bus wiring (the mirror for the SDK publisher)
- `packages/core/src/effective-permission-resolver.ts` — the existing `can(permission)` precedent
- `packages/types/src/index.ts` — `PermissionString`, `parsePermission` (4-segment grammar), `uuidV7`
- `packages/sdk/src/index.ts` — `MosaixApp` (+ `static register`), `MosaixAppRegistration`, `registerEventSchema`, `createBoundedAppBootstrap`
- `packages/sdk/package.json`, `packages/core/package.json`, `packages/theme/package.json` — dependency declarations
- `eslint.config.mjs` — boundary element types (`packages/theme/**` and `packages/core/**` = `framework-primitive`; `sdk` may use `framework-primitive`), the `new InMemory*` restriction (lines 245-254)
- `vitest.config.ts` — the `@mosaix/theme` alias (line 19), node environment, excludes
- `tsconfig.json` / `tsconfig.build.json` / `scripts/build.ts` — strictness and build pipeline
- `AGENTS.md` (repo root, 2026-11-14) — the 12 project constraints extracted above
- `.planning/phases/04-sdk-theme/04-CONTEXT.md`, `.planning/REQUIREMENTS.md`, `.planning/STATE.md`, `.planning/ROADMAP.md`, `.planning/codebase/{CONVENTIONS,ARCHITECTURE,INTEGRATIONS,TESTING}.md`
- git commit `cadd403` — "fix(conformance): resolve bypass integrity findings and establish @mosaix/theme package" (the `packages/core/src/theme` → `packages/theme/src` relocation)

### Secondary (MEDIUM confidence — reproduced by execution)

- Probe: `createThemeRuntime` + `onMutation` splits the store → resolution silently fails, 0 mutations (Pitfall 2)
- Probe: store-constructor `onMutation` → resolution works, exactly 1 mutation with payload `{ target, assignment, changedBy, at }` (Pattern 7)
- Probe: `new ThemeRuntime({ publish })` → `kernel.events.subscribe("theme.changed", …)` receives exactly 1 event (Pattern 5)
- Probe: `PostgresThemeAssignmentsStore` → `assignTheme()` returns `resolved: undefined` (Pitfall 5)
- Probe: `parsePermission("theme.configure:store:s1")` → `null`; `grant()` throws `Invalid permission string` (Pitfall 9)
- Probe: `ThemeSDK.watch()` → 0 callbacks after `assign()` (Pitfall 10)
- Probe: `require.resolve("@mosaix/theme", { paths: ["<repo>/packages/sdk/src"] })` → `packages/theme/src/index.ts`
- `tsc --noEmit` on a scratch file importing `@mosaix/core` **and** `@mosaix/theme` from `packages/sdk/src` → 0 errors
- `pnpm exec vitest run packages/theme/src/theme.test.ts` → 7 passed
- `pnpm exec tsc --noEmit` (root config) → exit 0 (repo green baseline)

### Tertiary (LOW confidence — flagged for validation)

- The Phase-3 planning docs (`03-04-PLAN.md`, `03-04-SUMMARY.md`) reference `packages/core/src/theme/*` and `packages/core/bench/*`; the bench directory does not exist at the current path. **[ASSUMED]** the bench was relocated to `packages/theme/bench/` or dropped in the `cadd403` move — the planner should not rely on a Phase-3 bench artifact existing.
- `04-CONTEXT.md`'s claim that Phase-3 building blocks live in `packages/core/src/theme/` is **stale** (verified). Any other CONTEXT claim about paths should be re-verified against the tree before use.

---

## Metadata

**Confidence breakdown:**

| Area | Level | Reason |
|------|-------|--------|
| Standard stack | **HIGH** | Every version read from the local registry/config; both import paths verified to typecheck from `packages/sdk/src` with 0 errors; no dependency addition needed. |
| Architecture | **HIGH** | All signatures quoted verbatim from source; the L1-watch and L3-assign recipes were **executed** and produced the documented outputs. |
| Pitfalls | **HIGH** | 6 of the 12 pitfalls were reproduced by running throwaway Vitest probes in this repo; the other 6 are verified by direct source reading + grep. |
| Validation architecture | **HIGH** | Vitest 3.2.7 confirmed by running the existing theme suite (7 passed); `tsc --noEmit` baseline confirmed green (exit 0). |
| Security | **MEDIUM** | ASVS mapping is standard practice; the V4 fail-closed and V5 validation controls are backed by real source behaviour, but no ASVS-level audit of the theme system exists. |

**Research date:** 2026-11-14
**Valid until:** 2026-12-14 (stable) — but re-verify if `packages/theme/` is moved again (see Pitfall 1) or if `cadd403`-style conformance moves recur.
