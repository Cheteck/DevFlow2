export interface IdempotencyRecord {
  processedAt: Date;
  result: unknown;
}

export interface IdempotencyStorePort {
  has(key: string): Promise<boolean>;
  get(key: string): Promise<IdempotencyRecord | undefined>;
  set(key: string, record: IdempotencyRecord): Promise<void>;
}