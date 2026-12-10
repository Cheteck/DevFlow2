/**
 * ⚠️ VOLATILE in-memory persistence — dev/test only, NOT acceptable for
 * financial data in production.
 *
 * Explicit in-memory adapter for the IdempotencyStore port, replicating the
 * historical container Map semantics exactly: keyed by effective idempotency
 * key only (not tenant-scoped), records hold `{ processedAt, result }`.
 * Reactivation path: a future explicit migration implementing this port on a
 * durable store — never an implicit switch.
 */
import type { IdempotencyRecord, IdempotencyStore } from '../domain/repositories.js';

export class VolatileIdempotencyStore implements IdempotencyStore {
  private records: Map<string, IdempotencyRecord> = new Map();

  async get(key: string): Promise<IdempotencyRecord | undefined> {
    return this.records.get(key);
  }

  async set(key: string, record: IdempotencyRecord): Promise<void> {
    this.records.set(key, record);
  }

  // Test helper
  clear(): void {
    this.records.clear();
  }
}
