/**
 * Pure double-entry ledger construction (domain layer).
 *
 * Each builder returns the `FinancialEntry` objects a flow appends, with
 * the exact types/amounts/wallet ids/descriptions previously inlined in
 * route handlers. Entry ids come from the injected `idFactory` so the
 * builders stay pure and deterministic under test.
 */
import type { FinancialEntry } from "./financial-entry-repository.port.js";
import type { PaymentIntent } from "./payment-intent-repository.port.js";
import type { Refund } from "./refund-repository.port.js";
import type { Wallet } from "./wallet-repository.port.js";

export type LedgerIdFactory = (prefix: string) => string;

interface EntryDraft {
  type: string;
  amountInCents: number;
  currency: string;
  walletId: string;
  walletOwnerType: string;
  walletOwnerId: string;
  referenceId: string;
  referenceType: string;
  tenantId: string;
  spaceId: string | null;
  description: string;
}

function toEntry(
  draft: EntryDraft,
  nowIso: string,
  idFactory: LedgerIdFactory,
): FinancialEntry {
  return { id: idFactory("fe"), ...draft, createdAt: nowIso };
}

/** Entry recorded when a payment intent is created (+amount on buyer wallet). */
export function buildPaymentIntentCreatedEntry(
  intent: PaymentIntent,
  nowIso: string,
  idFactory: LedgerIdFactory,
): FinancialEntry {
  return toEntry(
    {
      type: "payment_received",
      amountInCents: intent.amountInCents,
      currency: intent.currency,
      walletId: `wal-user:${intent.userId}`,
      walletOwnerType: "user",
      walletOwnerId: intent.userId ?? "",
      referenceId: intent.id,
      referenceType: "payment_intent",
      tenantId: intent.tenantId,
      spaceId: intent.spaceId,
      description: `Payment intent created for ${intent.referenceType} ${intent.referenceId}`,
    },
    nowIso,
    idFactory,
  );
}

/**
 * Capture double-entry: buyer debit (-captured), platform net credit,
 * and the platform commission entry (only when commission > 0).
 */
export function buildCaptureEntries(
  intent: PaymentIntent,
  capturedAmountInCents: number,
  netAmountInCents: number,
  commissionAmountInCents: number,
  nowIso: string,
  idFactory: LedgerIdFactory,
): FinancialEntry[] {
  const entries: FinancialEntry[] = [
    toEntry(
      {
        type: "payment_received",
        amountInCents: -capturedAmountInCents,
        currency: intent.currency,
        walletId: `wal-user:${intent.userId}`,
        walletOwnerType: "user",
        walletOwnerId: intent.userId ?? "",
        referenceId: intent.id,
        referenceType: "payment_intent",
        tenantId: intent.tenantId,
        spaceId: intent.spaceId,
        description: `Payment captured for ${intent.referenceType} ${intent.referenceId}`,
      },
      nowIso,
      idFactory,
    ),
    toEntry(
      {
        type: "payment_received",
        amountInCents: netAmountInCents,
        currency: intent.currency,
        walletId: `wal-tenant:${intent.tenantId}`,
        walletOwnerType: "tenant",
        walletOwnerId: intent.tenantId,
        referenceId: intent.id,
        referenceType: "payment_intent",
        tenantId: intent.tenantId,
        spaceId: intent.spaceId,
        description: `Net amount received for ${intent.referenceType} ${intent.referenceId}`,
      },
      nowIso,
      idFactory,
    ),
  ];
  if (commissionAmountInCents > 0) {
    entries.push(
      toEntry(
        {
          type: "platform_commission",
          amountInCents: commissionAmountInCents,
          currency: intent.currency,
          walletId: `wal-tenant:${intent.tenantId}_commission`,
          walletOwnerType: "tenant",
          walletOwnerId: intent.tenantId,
          referenceId: intent.id,
          referenceType: "payment_intent",
          tenantId: intent.tenantId,
          spaceId: intent.spaceId,
          description: `Platform commission for ${intent.referenceType} ${intent.referenceId}`,
        },
        nowIso,
        idFactory,
      ),
    );
  }
  return entries;
}

/**
 * Refund-retry double-entry: platform debit (-amount) and buyer credit
 * (+amount, only when the parent intent is known — historical behavior).
 */
export function buildRefundEntries(
  refund: Refund,
  paymentIntent: PaymentIntent | undefined,
  nowIso: string,
  idFactory: LedgerIdFactory,
): FinancialEntry[] {
  const entries: FinancialEntry[] = [
    toEntry(
      {
        type: "payment_refunded",
        amountInCents: -refund.amountInCents,
        currency: refund.currency,
        walletId: `wal-tenant:${refund.tenantId}`,
        walletOwnerType: "tenant",
        walletOwnerId: refund.tenantId,
        referenceId: refund.id,
        referenceType: "refund",
        tenantId: refund.tenantId,
        spaceId: refund.spaceId,
        description: `Refund processed for payment ${refund.paymentIntentId}`,
      },
      nowIso,
      idFactory,
    ),
  ];
  if (paymentIntent) {
    entries.push(
      toEntry(
        {
          type: "payment_refunded",
          amountInCents: refund.amountInCents,
          currency: refund.currency,
          walletId: `wal-user:${paymentIntent.userId}`,
          walletOwnerType: "user",
          walletOwnerId: paymentIntent.userId ?? "",
          referenceId: refund.id,
          referenceType: "refund",
          tenantId: refund.tenantId,
          spaceId: refund.spaceId,
          description: `Refund received for payment ${refund.paymentIntentId}`,
        },
        nowIso,
        idFactory,
      ),
    );
  }
  return entries;
}

export function buildWalletRechargeEntry(
  wallet: Wallet,
  amountInCents: number,
  currency: string,
  paymentIntentId: string,
  tenantId: string,
  spaceId: string | null,
  nowIso: string,
  idFactory: LedgerIdFactory,
): FinancialEntry {
  return toEntry(
    {
      type: "wallet_recharge",
      amountInCents,
      currency,
      walletId: wallet.id,
      walletOwnerType: wallet.ownerType,
      walletOwnerId: wallet.ownerId,
      referenceId: paymentIntentId,
      referenceType: "wallet",
      tenantId,
      spaceId,
      description: `Wallet recharge for ${wallet.ownerType} ${wallet.ownerId}`,
    },
    nowIso,
    idFactory,
  );
}

export function buildEscrowHeldEntry(
  wallet: Wallet,
  holdId: string,
  amountInCents: number,
  referenceType: string,
  referenceId: string,
  tenantId: string,
  spaceId: string | null,
  nowIso: string,
  idFactory: LedgerIdFactory,
): FinancialEntry {
  return toEntry(
    {
      type: "escrow_held",
      amountInCents: -amountInCents,
      currency: wallet.currency,
      walletId: wallet.id,
      walletOwnerType: wallet.ownerType,
      walletOwnerId: wallet.ownerId,
      referenceId: holdId,
      referenceType: "escrow_hold",
      tenantId,
      spaceId,
      description: `Escrow hold for ${referenceType} ${referenceId}`,
    },
    nowIso,
    idFactory,
  );
}

export function buildEscrowReleasedEntry(
  wallet: Wallet,
  holdId: string,
  amountInCents: number,
  tenantId: string,
  spaceId: string | null,
  nowIso: string,
  idFactory: LedgerIdFactory,
): FinancialEntry {
  return toEntry(
    {
      type: "escrow_released",
      amountInCents,
      currency: wallet.currency,
      walletId: wallet.id,
      walletOwnerType: wallet.ownerType,
      walletOwnerId: wallet.ownerId,
      referenceId: holdId,
      referenceType: "escrow_release",
      tenantId,
      spaceId,
      description: `Escrow release for hold ${holdId}`,
    },
    nowIso,
    idFactory,
  );
}

export function buildPayoutEntry(
  wallet: Wallet,
  payoutId: string,
  amountInCents: number,
  currency: string,
  destination: unknown,
  tenantId: string,
  spaceId: string | null,
  nowIso: string,
  idFactory: LedgerIdFactory,
): FinancialEntry {
  const destType =
    typeof destination === "object" && destination !== null
      ? (destination as { type?: unknown }).type
      : undefined;
  const label = destType ?? destination;
  return toEntry(
    {
      type: "payout_initiated",
      amountInCents: -amountInCents,
      currency,
      walletId: wallet.id,
      walletOwnerType: wallet.ownerType,
      walletOwnerId: wallet.ownerId,
      referenceId: payoutId,
      referenceType: "payout",
      tenantId,
      spaceId,
      description: `Payout initiated to ${String(label)}`,
    },
    nowIso,
    idFactory,
  );
}
