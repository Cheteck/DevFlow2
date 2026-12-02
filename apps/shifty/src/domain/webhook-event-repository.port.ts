export interface WebhookEvent {
  id: string;
  provider: string;
  type: string | undefined;
  payload: unknown;
  signature: string;
  verified: boolean;
  processedAt: string;
  tenantId: string;
  spaceId: string | null;
}

export interface WebhookEventRepositoryPort {
  get(id: string): Promise<WebhookEvent | undefined>;
  save(event: WebhookEvent): Promise<void>;
}