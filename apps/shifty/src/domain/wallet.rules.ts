/**
 * Pure wallet balance transitions (domain layer). Each returns a new
 * wallet object; persistence is the caller's (use case) job.
 */
import type { Wallet } from "./wallet-repository.port.js";

export function applyRecharge(wallet: Wallet, amountInCents: number, nowIso: string): Wallet {
  return {
    ...wallet,
    balanceInCents: wallet.balanceInCents + amountInCents,
    updatedAt: nowIso,
  };
}

export function applyEscrowHoldToWallet(wallet: Wallet, amountInCents: number, nowIso: string): Wallet {
  return {
    ...wallet,
    balanceInCents: wallet.balanceInCents - amountInCents,
    escrowBalanceInCents: (wallet.escrowBalanceInCents ?? 0) + amountInCents,
    updatedAt: nowIso,
  };
}

export function applyEscrowReleaseToWallet(wallet: Wallet, amountInCents: number, nowIso: string): Wallet {
  return {
    ...wallet,
    escrowBalanceInCents: (wallet.escrowBalanceInCents ?? 0) - amountInCents,
    balanceInCents: wallet.balanceInCents + amountInCents,
    updatedAt: nowIso,
  };
}

export function applyPayoutDebit(wallet: Wallet, amountInCents: number, nowIso: string): Wallet {
  return {
    ...wallet,
    balanceInCents: wallet.balanceInCents - amountInCents,
    updatedAt: nowIso,
  };
}
