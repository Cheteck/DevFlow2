# Booking Payment Contract

## Overview

The booking payment contract defines the canonical interface for processing payments in the Booking domain. It ensures idempotency, provides replay protection via verified signatures, and enforces booking-specific rules like cancellation windows and discounts.

## Contract Structure

### Core Types

#### `BookingPaymentIntent`

The primary data structure representing a payment intent for a booking reservation.

```typescript
interface BookingPaymentIntent {
  id: string;                                    // UUID-like: pi_...
  reservationId: string;
  slotId: string;
  customerId: string;
  amountMinor: number;                           // Amount in minor units (cents)
  currency: BookingPaymentCurrency;              // EUR, USD, DZD, etc.
  status: BookingPaymentStatus;
  idempotencyKey: string;                         // UNIQUE per payment attempt
  signature: string;
  keyId: string;
  algorithm: "ed25519" | "ecdsa-p256" | "rsa-pss-4096";
  createdAt: string;                             // ISO 8601
  updatedAt: string;
  authorizedAt?: string;
  capturedAt?: string;
  canceledAt?: string;
  failedAt?: string;
  providerRef?: string;
  provider?: string;
  amountCapturedMinor: number;
  amountRefundedMinor: number;
  cancellationWindowMinutes?: number;             // Slot-specific
  discountMinor?: number;                         // Pre-computed at intent creation
  metadata?: Record<string, string>;
}
```

**Status Transitions:**
```
requires_payment_method
  → requires_confirmation
    → processing
      → authorized
        → captured
          → partially_refunded
            → refunded
managed by state machine (see BookingPaymentService)
```

#### `BookingPaymentSigningPayload`

Canonical payload that MUST be signed by the client.

```typescript
interface BookingPaymentSigningPayload {
  reservationId: string;
  slotId: string;
  customerId: string;
  amountMinor: number;
  currency: BookingPaymentCurrency;
  idempotencyKey: string;
  clientTimestamp: string;                       // Replay protection
}
```

### Port Interfaces

#### `BookingPaymentProviderPort`

Technical execution against payment providers (SATIM, Stripe, etc.).

```typescript
interface BookingPaymentProviderPort {
  authorize(input: {
    paymentIntentId: string;
    amountMinor: number;
    currency: BookingPaymentCurrency;
    idempotencyKey: string;
    returnUrl: string;
    customerEmail: string;
    customerName: string;
  }): Promise<{
    success: boolean;
    providerRef: string;
    redirectUrl?: string;
    errorCode?: string;
    errorMessage?: string;
  }>;

  capture(input: { paymentIntentId, providerRef, amountMinor, idempotencyKey }): Promise<Payload>;
  void(input: { paymentIntentId, providerRef, idempotencyKey }): Promise<Payload>;
  refund(input: { paymentIntentId, providerRef, amountMinor, idimpotencyKey }): Promise<Payload>;
  verifyWebhook(signature, payload): boolean;
}
```

#### `BookingPaymentValidationPort`

Business rules enforcement (reservation validation, discount computation, reservation transitions).

```typescript
interface BookingPaymentValidationPort {
  validateReservation(input: {
    reservationId, slotId, customerId
  }): Promise<{ valid, reservation, errorCode?, errorMessage? }>;

  computeDiscount(input: {
    reservationId, slotId, customerId, baseAmountMinor
  }): Promise<{ discountMinor, discountReason? }>;

  confirmReservationPaid(reservationId): Promise<void>;
  markReservationPaymentFailed(reservationId, reason): Promise<void>;
  releaseSlotHold(reservationId): Promise<void>;
}
```

#### `BookingPaymentIdempotencyPort`

Durable idempotency key storage.

```typescript
interface BookingPaymentIdempotencyPort {
  checkIdempotencyKey(key): Promise<string | null>;      // Returns existing PI ID
  storeIdempotencyKey(key, paymentIntentId): Promise<void>;
}
```

#### `BookingPaymentSignaturePort`

Signature verification using provider-public key infrastructure.

```typescript
interface BookingPaymentSignaturePort {
  verifySignature(input: {
    payload: BookingPaymentSigningPayload;
    signature: string;
    algorithm: string;
    keyId: string;
  }): Promise<{ valid: true; keyId: string };
  getPublicKey(keyId): Promise<{ algorithm: string; publicKey: string } | null>;
}
```

## Security Requirements

### 1. Signature Verification

- Client MUST sign the canonical `BookingPaymentSigningPayload` before sending payment intent.
- Signature is verified using algorithm and keyId provided in request.
- Fail-closed: unknown keyId → rejected.

### 2. Replay Protection

- Client MUST include `clientTimestamp` in the signing payload.
- Server MUST accept timestamps within ±5 minutes of current time.
- Reject timestamps in the future or too far in the past.

### 3. Idempotency

- `idempotencyKey` MUST be unique per payment attempt.
- Idempotency keys are stored durably and checked before any payment action.
- Same key on authorize/capture/void → returns existing intent, no side-effect.

### 4. TLS

- All payment endpoints MUST be secured via HTTPS.
- Certificate validation and strong cipher suites required.

## Business Rules

### Cancellation Window

- Authorized payments expire after `cancellationWindowMinutes` (slot-specific, default 15 minutes).
- Timer:
  - `authorizedAt` + `cancellationWindowMinutes` = max grace period.
  - Expiration event triggers `cancelPayment()` automatically.
- FINISHED: Timer implementation by `expireStaleIntents()`; integration via cron.

### Discount Computation

- Discount is computed at intent creation time (by `ValidationPort::computeDiscount`).
- Discount is deducted from `amountMinor` before charging.
- Discount is stored on the intent (`discountMinor`) for audit and reconciliation.

## Usage Flow (Happy Path)

```mermaid
sequenceDiagram
  participant Client
  participant PaymentService
  participant ValidationPort
  participant IdempotencyPort
  participant SignaturePort
  participant Provider

  Client->>PaymentService: POST /payments (payload + signature)
  PaymentService->>IdempotencyPort: checkIdempotencyKey(key)
  IdempotencyPort-->>PaymentService: null
  PaymentService->>SignaturePort: verifySignature(payload, signature)
  SignaturePort-->>PaymentService: valid

  PaymentService->>ValidationPort: validateReservation(...)
  ValidationPort-->>PaymentService: valid + slot details
  PaymentService->>ValidationPort: computeDiscount(...)
  PaymentService->>ValidationPort: confirmReservationPaid(...)

  PaymentService-->>Client: BookingPaymentIntent (status: requires_payment_method)

  Client->>PaymentService: POST /payments/:id/authorize (returnUrl)
  PaymentService->>Provider: authorize(...)
  Provider-->>PaymentService: providerRef, redirectUrl

  if Provider returns redirectUrl
    PaymentService-->>Client: Redirect to provider (3DS/OTP)
    Client->>Provider: Handle redirection
    Provider->>PaymentService: webhook callback
  else
    PaymentService-->>Client: { success: true, redirectUrl }
  end

  PaymentService->>IdempotencyPort: update key (if not already stored)
  PaymentService-->>Client: { success: true, paymentIntent.status: authorized }

  Client->>PaymentService: POST /payments/:id/capture
  PaymentService->>Provider: capture(...)
  Provider-->>PaymentService: success

  PaymentService->>ValidationPort: confirmReservationPaid(reservationId)
  PaymentService-->>Client: { success: true, paymentIntent.status: captured }
```

## Error Handling

### Client Errors

| Error Condition | Error Code | Action |
|-----------------|------------|--------|
| Invalid signature | INVALID_SIGNATURE | Reject request, log tampering attempt |
| Replay attack (future timestamp) | CLIENT_TIMESTAMP_IN_FUTURE | Reject request, log replay attempt |
| Replay protection (too old) | CLIENT_TIMESTAMP_TOO_OLD | Reject request (replay attempt) |
| Missing required fields | MISSING_FIELDS | Reject request, 400 Bad Request |
| Invalid status | INVALID_STATUS | Reject operation, 409 Conflict |

### Transaction Errors

| Error Condition | Error Code | Action |
|-----------------|------------|--------|
| Payment intent not found | NOT_FOUND | Reject request, 404 Not Found |
| Provider error | PROVIDER_... | Rollback intent, mark failed, log outbound error |
| Idempotency key already used | IDEMPOTENT_KEY | Return existing intent, 200 OK (duplicate) |
| Reservation invalid | RESERVATION_... | Reject request, reason provided |

## Testing

### Automated Tests

All operations undergo comprehensive unit tests:

- [`createPaymentIntent`](packages/payments/src/booking/booking-payment-service.test.ts:145): idempotency, signature, validation, discount, replay protection
- [`authorizePayment`](packages/payments/src/booking/booking-payment-service.test.ts:491): success, invalid status, void handling
- [`capturePayment`](packages/payments/src/booking/booking-payment-service.test.ts:619): success, invalid status, provider ref, amount validation
- [`cancelPayment`](packages/payments/src/booking/booking-payment-service.test.ts:740): success, invalid status, slot release
- [`refundPayment`](packages/payments/src/booking/booking-payment-service.test.ts:875): partial/full refund, amount validation
- `expireStaleIntents`: cancellation window expiration, non-expiring before window

### Test Idempotence

A dedicated sub-suite verifies idempotence via repeated intent reuse on:

- Authorization (`authorizePayment`)
- Capture (`capturePayment`)
- Cancellation (`cancelPayment`)

Each repeated operation MUST NOT trigger provider calls again.

### Test Coverage

Run tests:

```bash
pnpm test -- packages/payments
```

Expected: 100% of booking payment service functions tested.

## Idempotency Persistence

### Storage

Durable column (PostgreSQL):

```sql
CREATE TABLE payment_idempotency_keys (
  idempotency_key TEXT UNIQUE NOT NULL,
  payment_intent_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Lookup order:

1. Check durable storage (`IdempotencyPort::checkIdempotencyKey` — select rows)
2. If found → return existing `payment_intent_id`
3. If not found → proceed with create; create entry in table via `storeIdempotencyKey`

Failure cases:

- Duplicate insert for existing `idempotency_key` → Postgres `UNIQUE` constraint violation
- Pessimistic locking not required: SELECT + INSERT is safe because idempotency requires transaction-safety

### Multi-tenant Isolation

- Each tenant has separate `payment_idempotency_keys` table or distinct column prefix.
- Frontend must provide `tenantId` in signing/signature payload.
- Signature validation verifies `tenantId` via key lookup.

## Migration Plan

### Phase 1: Contracts and Service

Complete items:
- [x] `BookingPaymentContract` (`@mosaix/contracts`)
- [x] `BookingPaymentService` (`@mosaix/payments`)
- [x] In-memory ports for testing
- [x] Automated tests

### Phase 2: Persistence

Additions:
- `PostgresIdempotencyPort` with table creation migration.
- `PostgresPaymentIntentRepository` for persisting intents (e.g., `payment_intents` table replacing `mapper.saveIntent()`).
- Migrations don’t duplicate `amountMinor`/`currency` in `booking.reservations`—they are денормализованы for queryability only (see contracts).

Security: Secure `private key` catalog stored securely (KMS/secrets manager).

### Phase 3: Provider Integrations

- Implement `BookingPaymentProviderPort` for SATIM (as SATIMPaymentPort).
- Implement for Stripe (placeholder).
- Convention: same port contract, provider-specific payloads.

### Phase 4: Integration with Booking

- Extend `BookmarkPaymentService` to use `BookingPort` for reservation payment orchestration.
- Integrate webhook handling on the application side (e.g., `booking src/index.ts`).
- Idempotency key injection into reservation creation (association model `bookings_idempotency` optional).

## Audit Checklist

- [x] Contract documented
- [x] Idempotency key mechanism defined
- [x] Signature verification over canonical payload defined
- [x] Replay protection (clientTimestamp) defined
- [x] Status machine with valid transitions
- [x] Business rules captured: cancellation window, discount
- [x] All ports defined (validate, idempotent, signature, provider)
- [x] TLS requirement defined
- [x] Automated tests covering happy path and idempotence
- [ ] Security audit (deferred to Phase 2)
- [ ] Provider audit (deferred to Phase 3)
- [ ] Performance benchmarks (deferred)

---

*Contract version: 1.0.0*
*Last updated: 2026-11-26*