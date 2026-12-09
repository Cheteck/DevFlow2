/**
 * Pure escrow-hold rules (domain layer).
 */
import type { EscrowHold } from "./escrow-hold-repository.port.js";

export function canReleaseHold(hold: EscrowHold): boolean {
  return hold.status !== "released";
}

/** Amount still held (not yet released) for a hold. */
export function escrowAvailableToRelease(hold: EscrowHold): number {
  return hold.amountInCents - hold.releasedAmountInCents;
}

/** Pure release transition (returns a new hold object). */
export function applyEscrowRelease(
  hold: EscrowHold,
  amountInCents: number,
  nowIso: string,
): EscrowHold {
  const releasedAmountInCents = hold.releasedAmountInCents + amountInCents;
  return {
    ...hold,
    releasedAmountInCents,
    status: releasedAmountInCents >= hold.amountInCents ? "released" : hold.status,
    releasedAt: nowIso,
  };
}
