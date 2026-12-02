/**
 * @mosaix/payments — In-memory port implementations for testing and development.
 */

import type {
  BookingPaymentProviderPort,
  BookingPaymentValidationPort,
  BookingPaymentIdempotencyPort,
  BookingPaymentSignaturePort,
  BookingPaymentSigningPayload,
  BookingPaymentIntent,
  BookingPaymentIntent as BookingPaymentIntentType,
} from "@mosaix/contracts";

/** Minimal reservation shape for validation port (avoids cross-package import). */
interface ReservationLike {
  id: string;
  slotId: string;
  customerId: string;
  status: string;
  holdExpiresAt?: string;
  cancelledAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** Minimal slot shape for validation port. */
interface BookingSlotLike {
  id: string;
  price?: number;
  currency?: string;
  startTime: string;
  endTime: string;
  cancellationWindowMinutes?: number;
}

/**
 * In-memory idempotency store.
 */
export class InMemoryIdempotencyPort implements BookingPaymentIdempotencyPort {
  private store = new Map<string, string>();

  async checkIdempotencyKey(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  async storeIdempotencyKey(key: string, paymentIntentId: string): Promise<void> {
    this.store.set(key, paymentIntentId);
  }

  clear(): void {
    this.store.clear();
  }
}

/**
 * In-memory signature verification (test-only).
 * Accepts any signature for testing purposes.
 */
export class InMemorySignaturePort implements BookingPaymentSignaturePort {
  private keys = new Map<string, { algorithm: string; publicKey: string }>();

  async verifySignature(input: {
    payload: BookingPaymentSigningPayload;
    signature: string;
    algorithm: "ed25519" | "ecdsa-p256" | "rsa-pss-4096";
    keyId: string;
  }): Promise<{ valid: boolean; keyId: string }> {
    // Test mode: accept any non-empty signature
    return { valid: input.signature.length > 0, keyId: input.keyId };
  }

  async getPublicKey(keyId: string): Promise<{ algorithm: string; publicKey: string } | null> {
    return this.keys.get(keyId) ?? null;
  }

  registerKey(keyId: string, algorithm: string, publicKey: string): void {
    this.keys.set(keyId, { algorithm, publicKey });
  }
}

/**
 * In-memory payment provider (test-only).
 * Simulates a payment gateway without external calls.
 */
export class InMemoryPaymentProvider implements BookingPaymentProviderPort {
  private authorized = new Map<string, { providerRef: string; amountMinor: number }>();
  private captured = new Set<string>();
  private voids = new Set<string>();
  private refunds = new Map<string, number>();

  async authorize(input: {
    paymentIntentId: string;
    amountMinor: number;
    currency: string;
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
  }> {
    const providerRef = `prov_${input.paymentIntentId}_${Date.now()}`;
    this.authorized.set(input.paymentIntentId, { providerRef, amountMinor: input.amountMinor });
    return {
      success: true,
      providerRef,
      redirectUrl: `${input.returnUrl}?payment_id=${providerRef}&status=authorized`,
    };
  }

  async capture(input: {
    paymentIntentId: string;
    providerRef: string;
    amountMinor: number;
    idempotencyKey: string;
  }): Promise<{
    success: boolean;
    errorCode?: string;
    errorMessage?: string;
  }> {
    const auth = this.authorized.get(input.paymentIntentId);
    if (!auth || auth.providerRef !== input.providerRef) {
      return { success: false, errorCode: "INVALID_PROVIDER_REF", errorMessage: "Invalid provider reference" };
    }
    this.captured.add(input.paymentIntentId);
    return { success: true };
  }

  async void(input: {
    paymentIntentId: string;
    providerRef: string;
    idempotencyKey: string;
  }): Promise<{
    success: boolean;
    errorCode?: string;
    errorMessage?: string;
  }> {
    const auth = this.authorized.get(input.paymentIntentId);
    if (!auth || auth.providerRef !== input.providerRef) {
      return { success: false, errorCode: "INVALID_PROVIDER_REF", errorMessage: "Invalid provider reference" };
    }
    this.voids.add(input.paymentIntentId);
    return { success: true };
  }

  async refund(input: {
    paymentIntentId: string;
    providerRef: string;
    amountMinor: number;
    idempotencyKey: string;
  }): Promise<{
    success: boolean;
    refundedAmountMinor: number;
    errorCode?: string;
    errorMessage?: string;
  }> {
    const auth = this.authorized.get(input.paymentIntentId);
    if (!auth || auth.providerRef !== input.providerRef) {
      return { success: false, refundedAmountMinor: 0, errorCode: "INVALID_PROVIDER_REF", errorMessage: "Invalid provider reference" };
    }
    if (!this.captured.has(input.paymentIntentId)) {
      return { success: false, refundedAmountMinor: 0, errorCode: "NOT_CAPTURED", errorMessage: "Payment not captured" };
    }
    const alreadyRefunded = this.refunds.get(input.paymentIntentId) ?? 0;
    if (alreadyRefunded + input.amountMinor > auth.amountMinor) {
      return { success: false, refundedAmountMinor: 0, errorCode: "EXCEEDS_CAPTURED", errorMessage: "Refund exceeds captured amount" };
    }
    this.refunds.set(input.paymentIntentId, alreadyRefunded + input.amountMinor);
    return { success: true, refundedAmountMinor: input.amountMinor };
  }

  verifyWebhook(signature: string, payload: unknown): boolean {
    // Test mode: accept any non-empty signature
    return signature.length > 0;
  }

  // Test helpers
  reset(): void {
    this.authorized.clear();
    this.captured.clear();
    this.voids.clear();
    this.refunds.clear();
  }
}

/**
 * In-memory validation port using booking service types.
 */
export class InMemoryValidationPort implements BookingPaymentValidationPort {
  private reservations = new Map<string, ReservationLike>();
  private slots = new Map<string, BookingSlotLike>();

  constructor(
    reservations?: ReservationLike[],
    slots?: BookingSlotLike[],
  ) {
    reservations?.forEach((r) => this.reservations.set(r.id, r));
    slots?.forEach((s) => this.slots.set(s.id, s));
  }

  addReservation(reservation: ReservationLike): void {
    this.reservations.set(reservation.id, reservation);
  }

  addSlot(slot: BookingSlotLike): void {
    this.slots.set(slot.id, slot);
  }

  async validateReservation(input: {
    reservationId: string;
    slotId: string;
    customerId: string;
  }): Promise<{
    valid: boolean;
    reservation?: {
      id: string;
      slotId: string;
      customerId: string;
      status: string;
      holdExpiresAt?: string;
      slot?: {
        id: string;
        priceMinor: number;
        currency: string;
        startTime: string;
        endTime: string;
        cancellationWindowMinutes?: number;
      };
    };
    errorCode?: string;
    errorMessage?: string;
  }> {
    const reservation = this.reservations.get(input.reservationId);
    if (!reservation) {
      return { valid: false, errorCode: "NOT_FOUND", errorMessage: `Reservation [${input.reservationId}] not found` };
    }
    if (reservation.slotId !== input.slotId) {
      return { valid: false, errorCode: "SLOT_MISMATCH", errorMessage: "Reservation slot mismatch" };
    }
    if (reservation.customerId !== input.customerId) {
      return { valid: false, errorCode: "CUSTOMER_MISMATCH", errorMessage: "Reservation customer mismatch" };
    }
    if (reservation.status !== "held" && reservation.status !== "pending") {
      return { valid: false, errorCode: "INVALID_STATUS", errorMessage: `Reservation not in payable state: ${reservation.status}` };
    }

    const slot = this.slots.get(input.slotId);
    return {
      valid: true,
      reservation: {
        id: reservation.id,
        slotId: reservation.slotId,
        customerId: reservation.customerId,
        status: reservation.status,
        holdExpiresAt: reservation.holdExpiresAt,
        slot: slot
          ? {
              id: slot.id,
              priceMinor: Math.round((slot.price ?? 0) * 100),
              currency: slot.currency ?? "EUR",
              startTime: slot.startTime,
              endTime: slot.endTime,
              cancellationWindowMinutes: slot.cancellationWindowMinutes ?? 15,
            }
          : undefined,
      },
    };
  }

  async computeDiscount(input: {
    reservationId: string;
    slotId: string;
    customerId: string;
    baseAmountMinor: number;
  }): Promise<{
    discountMinor: number;
    discountReason?: string;
  }> {
    // No discounts by default in test implementation
    return { discountMinor: 0 };
  }

  async confirmReservationPaid(reservationId: string): Promise<void> {
    const reservation = this.reservations.get(reservationId);
    if (reservation) {
      reservation.status = "confirmed";
      reservation.updatedAt = new Date().toISOString();
    }
  }

  async markReservationPaymentFailed(reservationId: string, reason: string): Promise<void> {
    const reservation = this.reservations.get(reservationId);
    if (reservation) {
      reservation.status = "rejected";
      reservation.updatedAt = new Date().toISOString();
    }
  }

  async releaseSlotHold(reservationId: string): Promise<void> {
    const reservation = this.reservations.get(reservationId);
    if (reservation) {
      reservation.status = "cancelled";
      reservation.cancelledAt = new Date().toISOString();
      reservation.updatedAt = new Date().toISOString();
    }
  }
}

/**
 * PostgreSQL-backed idempotency port (placeholder for production).
 * Would use a dedicated table with UNIQUE constraint on idempotency_key.
 */
export class PostgresIdempotencyPort implements BookingPaymentIdempotencyPort {
  constructor(private readonly db: any) {} // DatabasePort

  async checkIdempotencyKey(key: string): Promise<string | null> {
    // SELECT payment_intent_id FROM payment_idempotency_keys WHERE idempotency_key = $1
    return null; // Placeholder
  }

  async storeIdempotencyKey(key: string, paymentIntentId: string): Promise<void> {
    // INSERT INTO payment_idempotency_keys (idempotency_key, payment_intent_id) VALUES ($1, $2)
    // ON CONFLICT (idempotency_key) DO NOTHING
  }
}