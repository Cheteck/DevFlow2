export type EscrowHoldStatus = "held" | "released";

export interface EscrowHold {
  id: string;
  walletId: string;
  amountInCents: number;
  currency: string;
  referenceType: string;
  referenceId: string;
  status: EscrowHoldStatus;
  createdAt: string;
  releasedAt: string | null;
  releasedAmountInCents: number;
  tenantId: string;
  spaceId: string | null;
}

export interface EscrowHoldRepositoryPort {
  get(id: string): Promise<EscrowHold | undefined>;
  save(hold: EscrowHold): Promise<void>;
}