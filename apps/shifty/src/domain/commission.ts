/**
 * Pure commission calculation (platform fee on capture).
 * `Math.round(captured * bps / 10000)` — identical to the former
 * route-inline computation (`rate = bps / 10000; Math.round(amount * rate)`).
 */
export interface CommissionBreakdown {
  commissionAmountInCents: number;
  netAmountInCents: number;
}

export function computeCommission(
  capturedAmountInCents: number,
  commissionRateBps: number,
): CommissionBreakdown {
  const commissionAmountInCents = Math.round(
    capturedAmountInCents * (commissionRateBps / 10000),
  );
  return {
    commissionAmountInCents,
    netAmountInCents: capturedAmountInCents - commissionAmountInCents,
  };
}
