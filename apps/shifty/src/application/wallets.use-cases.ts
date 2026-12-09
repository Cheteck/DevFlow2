/**
 * Wallet use cases (application layer): get (auto-create default),
 * recharge, escrow hold/release, payout. Transcribed from the former
 * `routes/wallets/*` handlers preserving wallet literal shapes,
 * statuses/codes/messages, ledger entries and events. Writes spanning
 * wallet + hold/payout + ledger entry run in one transaction.
 */
import type { Wallet } from "../domain/wallet-repository.port.js";
import type { EscrowHold } from "../domain/escrow-hold-repository.port.js";
import type { Payout } from "../domain/payout-repository.port.js";
import {
  applyEscrowHoldToWallet,
  applyEscrowReleaseToWallet,
  applyPayoutDebit,
  applyRecharge,
} from "../domain/wallet.rules.js";
import { applyEscrowRelease, canReleaseHold, escrowAvailableToRelease } from "../domain/escrow.rules.js";
import {
  buildEscrowHeldEntry,
  buildEscrowReleasedEntry,
  buildPayoutEntry,
  buildWalletRechargeEntry,
} from "../domain/ledger.js";
import { ShiftyUseCaseError } from "./errors.js";
import { ledgerId, nowIso, throwIfReplay, type ShiftyFlowContext } from "./use-case-context.js";
import type { ShiftyServices } from "./shifty-services.js";

function walletIdFor(ownerType: string, ownerId: string): string {
  return `wal-${ownerType}:${ownerId}`;
}

function walletNotFound(): ShiftyUseCaseError {
  return new ShiftyUseCaseError(404, "NOT_FOUND", "Wallet not found");
}

export class GetWalletUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(ownerType: string, ownerId: string, ctx: ShiftyFlowContext): Promise<Wallet> {
    const walletId = walletIdFor(ownerType, ownerId);
    const wallet = await this.services.wallets.get(walletId);

    if (!wallet) {
      // Create default wallet if not exists (historical behavior).
      const defaultWallet: Wallet = {
        id: walletId,
        ownerId,
        ownerType,
        balanceInCents: 0,
        currency: "EUR",
        isEscrowEnabled: ownerType === "space",
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      await this.services.wallets.save(defaultWallet);
      return defaultWallet;
    }

    if (wallet.tenantId && wallet.tenantId !== ctx.tenantId) {
      throw walletNotFound();
    }
    return wallet;
  }
}

export interface RechargeWalletInput {
  amountInCents: number;
  currency: string;
  paymentIntentId: string;
}

export class RechargeWalletUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(
    ownerType: string,
    ownerId: string,
    input: RechargeWalletInput,
    ctx: ShiftyFlowContext,
  ): Promise<Wallet> {
    throwIfReplay(ctx);

    const walletId = walletIdFor(ownerType, ownerId);
    let wallet = await this.services.wallets.get(walletId);
    if (!wallet) {
      wallet = {
        id: walletId,
        ownerId,
        ownerType,
        balanceInCents: 0,
        currency: input.currency,
        isEscrowEnabled: ownerType === "space",
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
    }
    if (wallet.tenantId && wallet.tenantId !== ctx.tenantId) {
      throw walletNotFound();
    }

    const previousBalanceInCents = wallet.balanceInCents;
    const updated = applyRecharge(wallet, input.amountInCents, nowIso());
    const entry = buildWalletRechargeEntry(
      updated,
      input.amountInCents,
      input.currency,
      input.paymentIntentId,
      ctx.tenantId ?? "",
      ctx.spaceId ?? null,
      nowIso(),
      ledgerId,
    );

    await this.services.runInTransaction(async (stores) => {
      await stores.wallets.save(updated);
      await stores.financialEntries.append(entry);
    });
    await this.services.idempotencyStore.set(ctx.idempotencyKey ?? "", {
      processedAt: new Date(),
      result: updated,
    });
    this.services.eventBus.publish("shifty.wallet.balance_changed", {
      walletId,
      ownerId,
      ownerType,
      previousBalanceInCents,
      newBalanceInCents: updated.balanceInCents,
      currency: updated.currency,
      transactionId: ledgerId("fe"),
      transactionType: "wallet_recharge",
    });
    return updated;
  }
}

export interface EscrowHoldInput {
  amountInCents: number;
  referenceType: string;
  referenceId: string;
}

export interface EscrowHoldResult {
  hold: EscrowHold;
  wallet: Wallet;
}

export class EscrowHoldUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(
    ownerType: string,
    ownerId: string,
    input: EscrowHoldInput,
    ctx: ShiftyFlowContext,
  ): Promise<EscrowHoldResult> {
    throwIfReplay(ctx);

    const walletId = walletIdFor(ownerType, ownerId);
    let wallet = await this.services.wallets.get(walletId);
    if (!wallet) {
      wallet = {
        id: walletId,
        ownerId,
        ownerType,
        balanceInCents: 0,
        currency: "EUR",
        isEscrowEnabled: true,
        escrowBalanceInCents: 0,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
    }
    if (wallet.tenantId && wallet.tenantId !== ctx.tenantId) {
      throw walletNotFound();
    }
    if (!wallet.isEscrowEnabled) {
      throw new ShiftyUseCaseError(422, "VALIDATION_ERROR", "Escrow not enabled for this wallet");
    }
    if (wallet.balanceInCents < input.amountInCents) {
      throw new ShiftyUseCaseError(422, "INSUFFICIENT_FUNDS", "Insufficient balance for escrow hold");
    }

    const holdId = ledgerId("esc");
    const hold: EscrowHold = {
      id: holdId,
      walletId,
      amountInCents: input.amountInCents,
      currency: wallet.currency,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      status: "held",
      createdAt: nowIso(),
      releasedAt: null,
      releasedAmountInCents: 0,
      tenantId: ctx.tenantId ?? "",
      spaceId: ctx.spaceId ?? null,
    };
    const updatedWallet = applyEscrowHoldToWallet(wallet, input.amountInCents, nowIso());
    const entry = buildEscrowHeldEntry(
      updatedWallet,
      holdId,
      input.amountInCents,
      input.referenceType,
      input.referenceId,
      ctx.tenantId ?? "",
      ctx.spaceId ?? null,
      nowIso(),
      ledgerId,
    );

    await this.services.runInTransaction(async (stores) => {
      await stores.wallets.save(updatedWallet);
      await stores.escrowHolds.save(hold);
      await stores.financialEntries.append(entry);
    });
    await this.services.idempotencyStore.set(ctx.idempotencyKey ?? "", {
      processedAt: new Date(),
      result: { hold, wallet: updatedWallet },
    });
    this.services.eventBus.publish("shifty.escrow.held", {
      holdId,
      walletId,
      amountInCents: input.amountInCents,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
    });
    return { hold, wallet: updatedWallet };
  }
}

export interface EscrowReleaseInput {
  holdId: string;
  amountInCents: number;
}

export class EscrowReleaseUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(
    ownerType: string,
    ownerId: string,
    input: EscrowReleaseInput,
    ctx: ShiftyFlowContext,
  ): Promise<EscrowHoldResult> {
    throwIfReplay(ctx);

    const walletId = walletIdFor(ownerType, ownerId);
    const wallet = await this.services.wallets.get(walletId);
    const hold = await this.services.escrowHolds.get(input.holdId);

    if (!wallet || wallet.tenantId !== ctx.tenantId) {
      throw walletNotFound();
    }
    if (!hold || hold.walletId !== walletId) {
      throw new ShiftyUseCaseError(404, "NOT_FOUND", "Escrow hold not found");
    }
    if (!canReleaseHold(hold)) {
      throw new ShiftyUseCaseError(422, "INVALID_STATE_TRANSITION", "Escrow hold already released");
    }
    const availableToRelease = escrowAvailableToRelease(hold);
    if (input.amountInCents > availableToRelease) {
      throw new ShiftyUseCaseError(
        422,
        "CONFLICT",
        `Cannot release more than held amount: ${availableToRelease}`,
      );
    }

    const updatedHold = applyEscrowRelease(hold, input.amountInCents, nowIso());
    const updatedWallet = applyEscrowReleaseToWallet(wallet, input.amountInCents, nowIso());
    const entry = buildEscrowReleasedEntry(
      updatedWallet,
      input.holdId,
      input.amountInCents,
      ctx.tenantId ?? "",
      ctx.spaceId ?? null,
      nowIso(),
      ledgerId,
    );

    await this.services.runInTransaction(async (stores) => {
      await stores.wallets.save(updatedWallet);
      await stores.escrowHolds.save(updatedHold);
      await stores.financialEntries.append(entry);
    });
    await this.services.idempotencyStore.set(ctx.idempotencyKey ?? "", {
      processedAt: new Date(),
      result: { hold: updatedHold, wallet: updatedWallet },
    });
    this.services.eventBus.publish("shifty.escrow.released", {
      holdId: input.holdId,
      walletId,
      releasedAmountInCents: input.amountInCents,
      totalReleasedInCents: updatedHold.releasedAmountInCents,
      status: updatedHold.status,
    });
    return { hold: updatedHold, wallet: updatedWallet };
  }
}

export interface PayoutInput {
  amountInCents: number;
  currency: string;
  destination: unknown;
  provider?: string;
  metadata?: Record<string, unknown>;
}

export interface PayoutResult {
  payout: Payout;
  wallet: Wallet;
}

export class PayoutUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(
    ownerType: string,
    ownerId: string,
    input: PayoutInput,
    ctx: ShiftyFlowContext,
  ): Promise<PayoutResult> {
    throwIfReplay(ctx);

    const walletId = walletIdFor(ownerType, ownerId);
    const wallet = await this.services.wallets.get(walletId);
    if (!wallet || wallet.tenantId !== ctx.tenantId) {
      throw walletNotFound();
    }
    if (wallet.balanceInCents < input.amountInCents) {
      throw new ShiftyUseCaseError(422, "INSUFFICIENT_FUNDS", "Insufficient balance for payout");
    }

    const payout: Payout = {
      id: ledgerId("pay"),
      walletId,
      amountInCents: input.amountInCents,
      currency: input.currency,
      destination: input.destination,
      status: "pending",
      provider: input.provider ?? "stripe",
      providerPayoutId: null,
      idempotencyKey: ctx.idempotencyKey ?? null,
      tenantId: ctx.tenantId ?? "",
      spaceId: ctx.spaceId ?? null,
      metadata: input.metadata ?? {},
      createdAt: nowIso(),
      updatedAt: nowIso(),
      processedAt: null,
      failedAt: null,
      failureReason: null,
    };
    const updatedWallet = applyPayoutDebit(wallet, input.amountInCents, nowIso());
    const entry = buildPayoutEntry(
      updatedWallet,
      payout.id,
      input.amountInCents,
      input.currency,
      input.destination,
      ctx.tenantId ?? "",
      ctx.spaceId ?? null,
      nowIso(),
      ledgerId,
    );

    await this.services.runInTransaction(async (stores) => {
      await stores.wallets.save(updatedWallet);
      await stores.payouts.save(payout);
      await stores.financialEntries.append(entry);
    });
    await this.services.idempotencyStore.set(ctx.idempotencyKey ?? "", {
      processedAt: new Date(),
      result: { payout, wallet: updatedWallet },
    });
    this.services.eventBus.publish("shifty.payout.created", {
      payoutId: payout.id,
      walletId,
      amountInCents: payout.amountInCents,
      currency: payout.currency,
      destination: payout.destination,
    });
    return { payout, wallet: updatedWallet };
  }
}
