export type PaymentIntentStatus =
  | "requires_payment_method"
  | "requires_confirmation"
  | "processing"
  | "authorized"
  | "succeeded"
  | "partially_refunded"
  | "refunded"
  | "canceled"
  | "failed";

export interface PaymentIntent {
  id: string;
  referenceId: string;
  referenceType: string;
  amountInCents: number;
  currency: string;
  status: PaymentIntentStatus;
  provider: string;
  providerPaymentId: string | null;
  providerData: Record<string, unknown> | null;
  idempotencyKey: string | null;
  amountReceivedInCents: number;
  amountRefundedInCents: number;
  metadata: Record<string, unknown>;
  tenantId: string;
  spaceId: string | null;
  userId: string | null;
  createdAt: string;
  updatedAt: string;
  capturedAt: string | null;
  canceledAt: string | null;
}

export interface PaymentIntentRepositoryPort {
  get(id: string): Promise<PaymentIntent | undefined>;
  save(intent: PaymentIntent): Promise<void>;
  listByTenant(tenantId: string): Promise<PaymentIntent[]>;
}