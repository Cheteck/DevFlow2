import type { IdempotencyRecord, IdempotencyStorePort } from "../domain/idempotency-store.port.js";
import type { EventHandler, EventBusPort } from "../domain/event-bus.port.js";

export class InMemoryIdempotencyStore implements IdempotencyStorePort {
  private readonly store = new Map<string, IdempotencyRecord>();

  async has(key: string): Promise<boolean> {
    return this.store.has(key);
  }

  async get(key: string): Promise<IdempotencyRecord | undefined> {
    return this.store.get(key);
  }

  async set(key: string, record: IdempotencyRecord): Promise<void> {
    this.store.set(key, record);
  }
}

export class InMemoryEventBus implements EventBusPort {
  private readonly handlers = new Map<string, EventHandler[]>();

  subscribe(pattern: string, handler: EventHandler): void {
    const list = this.handlers.get(pattern) ?? [];
    list.push(handler);
    this.handlers.set(pattern, list);
  }

  publish(event: string, payload: unknown): void {
    const exact = this.handlers.get(event) ?? [];
    for (const handler of exact) {
      void handler(payload);
    }
    for (const [pattern, list] of this.handlers) {
      if (pattern === event) continue;
      const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
      if (new RegExp(`^${escaped}$`).test(event)) {
        for (const handler of list) {
          void handler(payload);
        }
      }
    }
  }
}
