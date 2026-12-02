export type RefundStatus = "pending" | "processing" | "succeeded" | "failed";

export interface Refund {
  id: string;
  paymentIntentId: string;
  amountInCents: number;
  currency: string;
  reason: string;
  status: RefundStatus;
  provider: string;
  providerRefundId: string | null;
  idempotencyKey: string | null;
  tenantId: string;
  spaceId: string | null;
  userId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  processedAt: string | null;
  failedAt: string | null;
  failureReason: string | null;
}

export interface RefundRepositoryPort {
  get(id: string): Promise<Refund | undefined>;
  save(refund: Refund): Promise<void>;
  listByTenant(tenantId: string): Promise<Refund[]>;
}