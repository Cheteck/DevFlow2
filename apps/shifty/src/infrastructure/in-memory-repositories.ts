import type { PaymentIntent, PaymentIntentRepositoryPort } from "../domain/payment-intent-repository.port.js";
import type { Refund, RefundRepositoryPort } from "../domain/refund-repository.port.js";
import type { Wallet, WalletRepositoryPort } from "../domain/wallet-repository.port.js";
import type { EscrowHold, EscrowHoldRepositoryPort } from "../domain/escrow-hold-repository.port.js";
import type { Payout, PayoutRepositoryPort } from "../domain/payout-repository.port.js";
import type { WebhookEvent, WebhookEventRepositoryPort } from "../domain/webhook-event-repository.port.js";
import type { FinancialEntry, FinancialEntryRepositoryPort } from "../domain/financial-entry-repository.port.js";
import type { IdempotencyRecord, IdempotencyStorePort } from "../domain/idempotency-store.port.js";
import type { EventHandler, EventBusPort } from "../domain/event-bus.port.js";

function byTenant<T extends { tenantId?: string }>(items: T[], tenantId: string): T[] {
  return items.filter((item) => item.tenantId === tenantId);
}

export class InMemoryPaymentIntentRepository implements PaymentIntentRepositoryPort {
  private readonly store = new Map<string, PaymentIntent>();

  async get(id: string): Promise<PaymentIntent | undefined> {
    return this.store.get(id);
  }

  async save(intent: PaymentIntent): Promise<void> {
    this.store.set(intent.id, intent);
  }

  async listByTenant(tenantId: string): Promise<PaymentIntent[]> {
    return byTenant(Array.from(this.store.values()), tenantId);
  }
}

export class InMemoryRefundRepository implements RefundRepositoryPort {
  private readonly store = new Map<string, Refund>();

  async get(id: string): Promise<Refund | undefined> {
    return this.store.get(id);
  }

  async save(refund: Refund): Promise<void> {
    this.store.set(refund.id, refund);
  }

  async listByTenant(tenantId: string): Promise<Refund[]> {
    return byTenant(Array.from(this.store.values()), tenantId);
  }
}

export class InMemoryWalletRepository implements WalletRepositoryPort {
  private readonly store = new Map<string, Wallet>();

  async get(id: string): Promise<Wallet | undefined> {
    return this.store.get(id);
  }

  async save(wallet: Wallet): Promise<void> {
    this.store.set(wallet.id, wallet);
  }

  async listByTenant(tenantId: string): Promise<Wallet[]> {
    return byTenant(Array.from(this.store.values()), tenantId);
  }

  async count(): Promise<number> {
    return this.store.size;
  }
}

export class InMemoryEscrowHoldRepository implements EscrowHoldRepositoryPort {
  private readonly store = new Map<string, EscrowHold>();

  async get(id: string): Promise<EscrowHold | undefined> {
    return this.store.get(id);
  }

  async save(hold: EscrowHold): Promise<void> {
    this.store.set(hold.id, hold);
  }
}

export class InMemoryPayoutRepository implements PayoutRepositoryPort {
  private readonly store = new Map<string, Payout>();

  async get(id: string): Promise<Payout | undefined> {
    return this.store.get(id);
  }

  async save(payout: Payout): Promise<void> {
    this.store.set(payout.id, payout);
  }
}

export class InMemoryWebhookEventRepository implements WebhookEventRepositoryPort {
  private readonly store = new Map<string, WebhookEvent>();

  async get(id: string): Promise<WebhookEvent | undefined> {
    return this.store.get(id);
  }

  async save(event: WebhookEvent): Promise<void> {
    this.store.set(event.id, event);
  }
}

export class InMemoryFinancialEntryRepository implements FinancialEntryRepositoryPort {
  private readonly entries: FinancialEntry[] = [];

  async append(entry: FinancialEntry): Promise<void> {
    this.entries.push(entry);
  }

  async listByTenant(tenantId: string): Promise<FinancialEntry[]> {
    return byTenant(this.entries, tenantId);
  }
}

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
      if (matchesPattern(pattern, event)) {
        for (const handler of list) {
          void handler(payload);
        }
      }
    }
  }
}

function matchesPattern(pattern: string, event: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`).test(event);
}