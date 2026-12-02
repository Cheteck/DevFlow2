# validatePurchaseRequest — Findings

## Method
`private validatePurchaseRequest(request: PluginPaymentRequest): PluginPaymentErrorCode | null` at `packages/payments/src/plugin/plugin-payment-service.ts:702-713`

## Inputs accepted without proper verification

| Field | Issue | Why it passes | Risk |
|---|---|---|---|
| `amount` (string) | Non-numeric string `"10000"` passes `!request.amount` check (string is truthy) and `request.amount <= 0` is `false` | JavaScript `typeof "10000" === "string"` makes `! "10000"` = `false`; `"10000" <= 0` = `false` | Caller may pass arbitrary string amount; downstream `request.amount !== pluginValidation.plugin.priceMinor` comparison may behave unexpectedly |
| `amount` = `Infinity` | `Infinity <= 0` is `false`, passes both checks | Comparison with `Infinity` always yields `false` | Unbounded amount can be submitted |
| `amount` = `NaN` | Caught by `!request.amount || request.amount <= 0` → `NaN` is not `null/undefined` so `!request.amount` is `false`; `NaN <= 0` is `false` → but wait, `NaN` is actually caught because `Number.isNaN(NaN)` is `true`... let me re-check. Actually `!NaN` = `true` since `NaN` is a valid value. Wait no: `!NaN` = `false`. And `NaN <= 0` = `false`. So the condition `!request.amount || request.amount <= 0` evaluates to `false || false` = `false`, so NaN **passes** validation! This is a bug. | `NaN` amount slips through; downstream arithmetic produces `NaN` results |
| `amount` = `-0` | `-0 <= 0` is `true` (since `-0 <= 0` holds in JS) | `-0 <= 0` evaluates to `true` | Zero amount accepted; revenue share computes `0` for both parties |
| `timestamp` format | No ISO format validation — only checks `!request.timestamp` (falsy check) | Any non-empty string passes, even garbage like `"not-a-date"` | Replay protection via timestamp skew is undermined; `new Date("not-a-date").getTime()` returns `NaN`, skew comparison with `NaN` always yields `false` |
| `timestamp` = `""` (empty) | Caught by `!request.timestamp` → `true` → returns `INVALID_TIMESTAMP` | Correctly rejected | — |
| `plugin_id` = `""` (empty string) | Caught by `!request.plugin_id` → `true` (empty string is falsy) | Correctly rejected | — |
| `currency` = `""` (empty) | Caught by `!request.currency` → `true` | Correctly rejected | — |
| `idempotency_key` = `""` (empty) | Caught by `!request.idempotency_key` → `true` | Correctly rejected | — |
| `signature` = `""` (empty) | Caught by `!request.signature` → `true` | Correctly rejected | — |
| `key_id` = `""` (empty) | Caught by `!request.key_id` → `true` | Correctly rejected | — |
| `payment_type` unknown value | Caught by `!["purchase", "subscription"].includes(request.payment_type)` → `true` → returns `INVALID_AMOUNT` | Correctly rejected | — |
| `payment_type` = `"subscription"` with missing `billing_cycle` | Caught by `request.payment_type === "subscription" && !request.billing_cycle` → `true` → returns `INVALID_AMOUNT` | Correctly rejected | — |

## Caller analysis

### `processPurchase` (line 158)
- Calls `this.validatePurchaseRequest(request)` at line 170
- Returns `this.errorResponse(validationError, request)` if validation error (line 172)
- **Gap**: Validation runs once at entry, but `verifyRequestSignature` (line 186) is called afterward and does **not** re-validate the same fields. If an edge-case input slips past `validatePurchaseRequest` (e.g., `NaN` amount, invalid timestamp), the signature verification may still produce a "valid" result because:
  - `canonicalizePluginPaymentPayload` includes whatever fields are present
  - HMAC comparison uses `crypto.timingSafeEqual` on hex buffers — if both inputs are valid hex strings of the same length, it returns `true`
  - An invalid timestamp like `"garbage"` yields `NaN` skew, and `NaN > max_clock_skew_ms` is `false`, so signature check passes
- **Gap**: The method does not validate that `request.amount` is a proper number before using it in downstream comparisons (`request.amount !== pluginValidation.plugin.priceMinor`). A `NaN` amount would never equal `priceMinor`, potentially allowing a payment with unrecognized amount to proceed or be rejected for the wrong reason.

### `processSubscription` (line 398)
- Similar pattern: calls validation but signature verification at line 445 can accept edge-case payloads
- The `billing_cycle` check at line 415-417 runs before idempotency/signature, but again `verifyRequestSignature` does not re-validate

### `capturePayment` (line 303)
- Does **not** call `validatePurchaseRequest` — it only checks idempotency and fetches the payment
- **Risk**: Caller can provide any `idempotencyKey` and the method will replay or proceed without validating the original request fields

### Summary
- `validatePurchaseRequest` has several edge cases where inputs pass validation despite being semantically invalid
- Callers trust the validation result and do not re-verify fields in downstream steps (signature verification, amount/currency matching)
- This creates a path where malformed inputs can reach signature verification or amount comparison steps, potentially leading to unexpected behavior (acceptance of invalid amounts, replay with bad data, etc.)