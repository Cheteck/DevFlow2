# Mutualization Decisions — Per Philosophy (Task t_af057ff9)

Based on the responsibility similarity table from upstream task t_13fc0372, 6 duplicated sections were analyzed. Classifications: **same_responsibility** = 3 (nowIso, validateClientTimestamp, validateHost); **different_responsibility** = 3 (canTransition, canonicalizeSigningPayload, UUID generation).

For each duplication, the decision to mutualize (extract a shared function) or retain duplication is documented with the relevant rule(s) and a short rationale.

---

## 1. nowIso()

- **Classification**: same responsibility
- **Decision**: **MUTUALIZE** — extract to `@mosaix/core` shared utility
- **Rule applied**: *Same responsibility → consolidate*; *Critical duplication (replay protection) → centralize for consistent test coverage*
- **Rationale**: `nowIso()` is identified as having identical responsibility across booking and space payment services. The 5-minute replay protection timestamp generation is critical for consistency; centralizing eliminates the risk of divergent validation rules. Extracted to `@mosaix/core` as P0 priority (high impact/low complexity).

**Changed files** (future):
- `packages/payments/src/booking/booking-payment-service.ts` — replace `new Date().toISOString()` with import from `@mosaix/core`
- `packages/payments/src/space/space-payment-service.ts` — same
- `@mosaix/core` — add `export function nowIso(): string { return new Date().toISOString(); }`

---

## 2. validateClientTimestamp()

- **Classification**: same responsibility
- **Decision**: **MUTUALIZE** — extract to `@mosaix/core` shared utility
- **Rule applied**: *Same responsibility + identical 5-minute tolerance → centralize*; *Replay protection consistency*
- **Rationale**: Both services implement identical 5-minute (`5 * 60 * 1000`) maximum age client timestamp validation for replay protection. Any rule change requires updates in both places, creating drift risk. Centralizing to `@mosaix/core` ensures uniform behavior. Extracted as P0 priority.

**Changed files** (future):
- `packages/payments/src/booking/booking-payment-service.ts` — replace validation logic with import from `@mosaix/core`
- `packages/payments/src/space/space-payment-service.ts` — same
- `@mosaix/core` — add `export function validateClientTimestamp(clientTimestamp: string): { valid: boolean; error?: string }` with 5-minute tolerance

---

## 3. canTransition()

- **Classification**: different responsibility (BookingPaymentStatus vs SpacePaymentStatus domains)
- **Decision**: **RETAIN** separate transition tables but **EXTRACT** shared state-machine function to `@mosaix/payments-domain`
- **Rule applied**: *Different responsibility domains → retain separation*; *Extract pattern to domain layer with service-specific enums*
- **Rationale**: The valid-transition tables have the same structure but serve distinct domains (BookingPaymentStatus vs SpacePaymentStatus). While the pattern is identical, the status enums differ. Extracting the `canTransition()` function to `@mosaix/payments-domain` with union types for both statuses preserves the shared logic while keeping domain separation. Each service maps its own enum into the shared function signature.

**Changed files** (future):
- `packages/payments/src/booking/booking-payment-service.ts` — replace inlined transition check with `import { canTransition } from "@mosaix/payments-domain"`
- `packages/payments/src/space/space-payment-service.ts` — same
- `@mosaix/payments-domain` — add `export function canTransition(from: BookingPaymentStatus | SpacePaymentStatus, to: BookingPaymentStatus | SpacePaymentStatus): boolean` with transition tables

---

## 4. canonicalizeSigningPayload()

- **Classification**: different responsibility (same sort-then-stringify pattern but different field sets per service)
- **Decision**: **RETAIN** service-specific payload construction but **EXTRACT** shared sorting utility to `@mosaix/core`
- **Rule applied**: *Same pattern, different fields → extract pure function*; *Keep service-specific payload field selection*
- **Rationale**: All three payment services (booking, plugin, space) follow the identical `Object.keys(payload).sort()` + `JSON.stringify()` pattern, but each uses different payload field sets (reservationId, slotId, customerId, etc. for booking; plugin_id, amount, currency, etc. for plugin; space_id, amount, currency, etc. for space). Extracting the sorting/stringification logic to `@mosaix/core` as a pure function `canonicalizeSigningPayload(payload)` allows each service to pass its own payload without duplicating the sort-then-stringify pattern.

**Changed files** (future):
- `packages/payments/src/booking/booking-payment-service.ts` — replace inline sort+stringify with `import { canonicalizeSigningPayload } from "@mosaix/core"; canonicalizeSigningPayload(payload)`
- `packages/payments/src/plugin/plugin-payment-service.ts` — same
- `packages/payments/src/space/space-payment-service.ts` — same
- `@mosaix/core` — add `export function canonicalizeSigningPayload(payload: Record<string, unknown>): string` with sorted key reduction and JSON stringification

---

## 5. validateHost()

- **Classification**: same responsibility
- **Decision**: **MUTUALIZE** — consolidate to `@mosaix/http-security` as single source of truth
- **Rule applied**: *Same responsibility → consolidate*; *Coherence risk reduction*; *SRP alignment (one reason to change)*
- **Rationale**: Host header validation against allowed hosts list is implemented identically in both `packages/http` and `packages/http-security`. Maintaining it in two places creates divergence risk if the host list changes. Consolidating to `@mosaix/http-security` as the canonical source, with `packages/http` importing from it, eliminates the dual-implementation risk and clarifies the security responsibility boundary. Aligns with SRP and DIP.

**Changed files** (future):
- `packages/http/src/server-kernel.ts` — replace local `validateHost` definition with `import { validateHost } from "@mosaix/http-security"`
- `packages/http-security/src/security-middleware.ts` — keep as canonical export; ensure compatible signatures
- `@mosaix/http-security` — add/export canonical `validateHost(req, res, allowedHosts, logger?, requestId)`

---

## 6. UUID generation (generatePaymentIntentId, generateEventId, generatePaymentId)

- **Classification**: different responsibility (same prefix+randomUUID pattern but distinct pi_/evt_/sp_ prefixes serving different identification domains)
- **Decision**: **RETAIN** prefix-specific functions but **EXTRACT** shared UUID+prefix pattern to `@mosaix/core`
- **Rule applied**: *Same pattern, different prefixes → extract generic function*; *Keep domain-specific prefix conventions*
- **Rationale**: All three functions follow the identical `prefix + crypto.randomUUID()` pattern, but with different prefixes serving different identification domains (`pi_` for payment intent, `evt_` for event, `pay_` for payment ID). Extracting the generic `generateId(prefix: string)` function to `@mosaix/core` allows each service to call `generateId("pi")`, `generateId("evt")`, or `generateId("pay")` while preserving the prefix convention. Changing these prefixes would require coordinated updates across all consumers, so the domain-specific prefixes are retained.

**Changed files** (future):
- `packages/payments/src/booking/booking-payment-service.ts` — replace `generatePaymentIntentId()` → `import { generateId } from "@mosaix/core"; generateId("pi")`; replace `generateEventId()` → `generateId("evt")`
- `packages/payments/src/space/space-payment-service.ts` — replace `generatePaymentId()` → `import { generateId } from "@mosaix/core"; generateId("pay")`
- `@mosaix/core` — add `export function generateId(prefix: string): string { return \`${prefix}_${crypto.randomUUID()}\` }`

---

## Summary Table

| Duplication | Classification | Decision | Rationale |
|---|---|---|---|
| nowIso() | same responsibility | MUTUALIZE | Critical for replay protection; centralize for consistent test coverage |
| validateClientTimestamp() | same responsibility | MUTUALIZE | Identical 5-minute window; any rule change requires both updates |
| canTransition() | different responsibility | RETAIN+EXTRACT | Same structure, different domains (BookingPaymentStatus vs SpacePaymentStatus) |
| canonicalizeSigningPayload() | different responsibility | RETAIN+EXTRACT | Same sort-then-stringify pattern, different field sets per service |
| validateHost() | same responsibility | MUTUALIZE | Coherence risk; consolidate to single security boundary |
| UUID generation | different responsibility | RETAIN+EXTRACT | Same prefix+UUID pattern, different prefixes (pi_/evt_/sp_) |

**Total**: 3 duplications mutualized (extract full shared function), 3 duplications retained with pattern extraction (keep domain-specific adaptations).

---
*Decisions based on responsibility similarity table from task t_13fc0372. Audit source: DUPLICATION_AUDIT.md, REFACTORING_RECOMMENDATIONS.md. Seven decision rules derived from responsibility classification: same responsibility → mutualize; different responsibility → extract pattern, retain domain adaptation.*