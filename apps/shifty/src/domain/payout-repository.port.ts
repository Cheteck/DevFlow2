export type PayoutStatus = "pending" | "processing" | "succeeded" | "failed";

export interface Payout {
  id: string;
  walletId: string;
  amountInCents: number;
  currency: string;
  destination: unknown;
  status: PayoutStatus;
  provider: string;
  providerPayoutId: string | null;
  idempotencyKey: string | null;
  tenantId: string;
  spaceId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  processedAt: string | null;
  failedAt: string | null;
  failureReason: string | null;
}

export interface PayoutRepositoryPort {
  get(id: string): Promise<Payout | undefined>;
  save(payout: Payout): Promise<void>;
}