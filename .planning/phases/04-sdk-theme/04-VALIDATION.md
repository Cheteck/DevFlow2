---
phase: 4
slug: sdk-theme
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-11-14
---

# Phase 4 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Source : `.planning/phases/04-sdk-theme/04-RESEARCH.md` § Validation Architecture.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest 3.2.7 (config racine unique `vitest.config.ts`, `globals: true`, `environment: "node"`) |
| **Config file** | `vitest.config.ts` (racine) — alias `@mosaix/theme` et `@mosaix/core` déjà présents |
| **Quick run command** | `pnpm exec vitest run packages/sdk/src/theme` |
| **Full suite command** | `pnpm exec vitest run packages/sdk/src/theme packages/theme/src packages/contracts/src/theme` |
| **Type gate** | `pnpm exec tsc --noEmit` (racine, exit 0 attendu) |
| **Lint gate** | `pnpm lint` (inclut `eslint-plugin-boundaries` + l'interdiction `new InMemory*` hors tests) |
| **Naming** | `*.test.ts` co-localisé, **jamais** `*.spec.ts` ; pas de dossier `__tests__/` |
| **Describe style** | `"<package>: <subject> — <scenario>"` |
| **Estimated runtime** | ~5 s (quick) / ~25 s (full) |

> Contrainte d'environnement : `pnpm install` est **bloqué localement** (politique supply-chain `aws-sdk` `minimumReleaseAge`). **Aucun nouvel�� dépendance.** Les symboles theme sont importés via `@mosaix/core` (déjà déclaré dans `packages/sdk/package.json`).

---

## Sampling Rate

- **After every task commit:** `pnpm exec vitest run packages/sdk/src/theme`
- **After every plan wave:** `pnpm exec vitest run packages/sdk/src/theme packages/theme/src packages/contracts/src/theme`
- **Before `/gsd-verify-work`:** quick suite **AND** `pnpm exec tsc --noEmit` **AND** `pnpm lint` **AND** `pnpm test` green
- **Max feedback latency:** 30 secondes

---

## Per-task Verification Map

| task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 04-01-01 | 01 | 1 | THEME-13 | T-4-01 | `get()` retourne `{ resolution, compiled, appliedAt }` pour le contexte lié | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "get"` | ❌ W0 | ⬜ pending |
| 04-01-02 | 01 | 1 | THEME-13 | T-4-01 | `watch()` se déclenche sur `theme.changed` publié sur le bus **kernel** | integration | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "watch"` | ❌ W0 | ⬜ pending |
| 04-01-03 | 01 | 1 | THEME-13 | T-4-01 | `unsubscribe()` stoppe les callbacks ; aucune émission initiale | integration | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "unsubscribe"` | ❌ W0 | ⬜ pending |
| 04-02-01 | 02 | 2 | THEME-13 | T-4-02 | `resolve(ctx)` résout une cible **différente** de la cible liée et renvoie son thème compilé | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "resolve"` | ❌ W0 | ⬜ pending |
| 04-02-02 | 02 | 2 | THEME-13 | T-4-02 | `get()` sans contexte lié lève `ThemeValidationError` (fail-closed typé) | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "without context"` | ❌ W0 | ⬜ pending |
| 04-03-01 | 03 | 3 | THEME-13 | T-4-03 | `targets.register/list/get` round-trip via le registre ; `get()` inconnu → `undefined` | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "targets"` | ❌ W0 | ⬜ pending |
| 04-03-02 | 03 | 3 | THEME-13 | T-4-03 | `assign()` persiste via le store et l'assignation est visible à la résolution suivante | integration | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "assign"` | ❌ W0 | ⬜ pending |
| 04-03-03 | 03 | 3 | THEME-13 | T-4-03 | `assign()` refusé quand `can()` → `false` : lève `ThemeAuthorizationError`, **store non muté** | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "authorization"` | ❌ W0 | ⬜ pending |
| 04-03-04 | 03 | 3 | THEME-13 | T-4-03 | `assign()` **await** un store async avant de résoudre (Pitfall 5) | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "async store"` | ❌ W0 | ⬜ pending |
| 04-03-05 | 03 | 3 | THEME-13 | T-4-03 | `theme.assignment.changed` publié sur le bus kernel lors d'une mutation | integration | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "assignment.changed"` | ❌ W0 | ⬜ pending |
| 04-03-06 | 03 | 3 | THEME-13 | T-4-03 | Aucune surface de mutation de tokens dans le SDK | grep gate | `pnpm exec vitest run packages/sdk/src/theme/no-mutation-surface.test.ts` | ❌ W0 | ⬜ pending |
| 04-03-07 | 03 | 3 | THEME-13 | T-4-04 | Toute erreur SDK est une sous-classe de `ThemeError` (jamais `Error` nue) | unit | `pnpm exec vitest run packages/sdk/src/theme/theme-client.test.ts -t "error"` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `packages/sdk/src/theme/theme-client.test.ts` — suite d'acceptation Phase 4 (SC-1 → SC-4)
- [ ] `packages/sdk/src/theme/no-mutation-surface.test.ts` — **grep gate** critère roadmap #3 + sens de dépendance
- [ ] `packages/sdk/src/theme/index.ts` — barrel local au package
- [ ] Framework install : **aucun** — Vitest 3.2.7 et les alias `@mosaix/*` sont déjà configurés à la racine

---

## Grep-verifiable conditions (exactes)

```bash
# G1 — Aucune surface de mutation de tokens dans le SDK (critère roadmap #3).
pnpm exec rg -n "setToken|updateToken|writeToken|\.tokens\s*\[|tokens\s*=|patchTokens|mutateToken" packages/sdk/src/theme
#   Attendu : ZERO match.

# G2 — Le SDK ne construit pas de store in-memory hors tests.
pnpm exec rg -n "new InMemory" packages/sdk/src/theme --glob '!*.test.ts'
#   Attendu : ZERO match.

# G3 — Sens de dépendance descendant uniquement.
pnpm exec rg -n "from \"(@mosaix/[a-z-]+)\"" packages/sdk/src/theme -o -r '$1' | sort -u
#   Attendu : sous-ensemble de @mosaix/contracts, @mosaix/core, @mosaix/schemas, @mosaix/types
#   (jamais @mosaix/apps, jamais @mosaix/ports-*, jamais un chemin relatif profond vers packages/theme).

# G4 — Le SDK n'importe jamais d'un inexistant packages/core/src/theme (Pitfall 1).
pnpm exec rg -n "core/src/theme" packages/sdk/src/theme
#   Attendu : ZERO match.

# G5 — Aucune nouvelle dépendance de package introduite.
pnpm exec rg -n "\"@mosaix/theme\"" packages/sdk/package.json
#   Attendu : ZERO match (la dépendance arrive via @mosaix/core).

# G6 — Aucune Error nue.
pnpm exec rg -n "throw new Error\(" packages/sdk/src/theme --glob '!*.test.ts'
#   Attendu : ZERO match.

# G7 — Toutes les erreurs lancées sont des sous-classes de ThemeError.
pnpm exec rg -n "throw new " packages/sdk/src/theme --glob '!*.test.ts'
#   Attendu : uniquement des sous-classes de ThemeError.
```

---

## Determinism notes (no wall-clock, no fake timers)

- Le repo n'utilise **aucun** `vi.useFakeTimers` (TESTING.md). Utiliser des horloges injectées.
- `ThemeRuntime.apply()` estampille `appliedAt` : asserter sur la **forme** (`typeof appliedAt === "string"`), jamais sur une valeur fixe.
- `ThemeInjector.inject()` n'utilise `requestAnimationFrame` qu'au-delà de **40** racines ; avec 0–1 racine le flush est synchrone → aucun DOM requis en Node.
- `uuidV7()` est temporel → asserter `typeof id === "string"`, jamais l'id exact.
- `ThemeCache` est indexé `themeId:version:mode` → un `apply()` répété renvoie la **même référence** de `CompiledTheme` (`toBe`, pas `toEqual`).

---

## Manual-Only Verifications

*Toutes les comportements de la phase ont une vérification automatisée. Aucune vérification manuelle requise.*

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30 s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
