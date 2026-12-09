/**
 * Pure payment-intent state machine + calculations (domain layer).
 * Guards mirror the transitions previously inlined in route handlers;
 * use cases map `false` guards to the historical HTTP errors.
 */
import type { PaymentIntent } from "./payment-intent-repository.port.js";

export function canConfirm(intent: PaymentIntent): boolean {
  return intent.status === "requires_payment_method";
}

export function canAuthorize(intent: PaymentIntent): boolean {
  return intent.status === "requires_confirmation";
}

export function canCapture(intent: PaymentIntent): boolean {
  return intent.status === "processing" || intent.status === "authorized";
}

const CANCELLABLE_STATUSES: readonly PaymentIntent["status"][] = [
  "requires_payment_method",
  "requires_confirmation",
  "processing",
  "authorized",
];

export function canCancel(intent: PaymentIntent): boolean {
  return CANCELLABLE_STATUSES.includes(intent.status);
}

export function canRefund(intent: PaymentIntent): boolean {
  return intent.status === "succeeded" || intent.status === "partially_refunded";
}

/** Amount still refundable: received minus already refunded. */
export function maxRefundableInCents(intent: PaymentIntent): number {
  return intent.amountReceivedInCents - intent.amountRefundedInCents;
}

/** Pure capture transition (returns a new intent object). */
export function applyCapture(
  intent: PaymentIntent,
  capturedAmountInCents: number,
  providerCaptureId: string,
  nowIso: string,
): PaymentIntent {
  return {
    ...intent,
    status: "succeeded",
    amountReceivedInCents: capturedAmountInCents,
    providerData: { ...intent.providerData, providerCaptureId },
    capturedAt: nowIso,
    updatedAt: nowIso,
  };
}

/** Pure refund bookkeeping on the parent intent (retry flow). */
export function applyRefundToIntent(
  intent: PaymentIntent,
  refundAmountInCents: number,
  nowIso: string,
): PaymentIntent {
  const amountRefundedInCents = intent.amountRefundedInCents + refundAmountInCents;
  return {
    ...intent,
    amountRefundedInCents,
    status:
      amountRefundedInCents >= intent.amountReceivedInCents
        ? "refunded"
        : "partially_refunded",
    updatedAt: nowIso,
  };
}
