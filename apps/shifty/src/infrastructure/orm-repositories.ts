import { Model, Repository } from "@mosaix/orm";
import type { DatabasePort } from "@mosaix/ports-database";
import type { PaymentIntent, PaymentIntentRepositoryPort } from "../domain/payment-intent-repository.port.js";
import type { Refund, RefundRepositoryPort } from "../domain/refund-repository.port.js";
import type { Wallet, WalletRepositoryPort } from "../domain/wallet-repository.port.js";
import type { EscrowHold, EscrowHoldRepositoryPort } from "../domain/escrow-hold-repository.port.js";
import type { Payout, PayoutRepositoryPort } from "../domain/payout-repository.port.js";
import type { WebhookEvent, WebhookEventRepositoryPort } from "../domain/webhook-event-repository.port.js";
import type { FinancialEntry, FinancialEntryRepositoryPort } from "../domain/financial-entry-repository.port.js";

function parseData<T>(raw: unknown): T {
  return (typeof raw === "string" ? JSON.parse(raw) : raw) as T;
}

abstract class JsonModel extends Model {
  declare tenant_id: string | null;
  declare data: unknown;
}

abstract class JsonRepository<T extends JsonModel> extends Repository<T> {
  constructor(db: DatabasePort, modelCtor: new () => T, tableName: string) {
    super(db, modelCtor, tableName, "id");
  }

  protected async readById(id: string): Promise<unknown | undefined> {
    const row = await this.findById(id);
    return row ? parseData<unknown>(row.data) : undefined;
  }

  protected async write(id: string, tenantId: string | null, value: unknown): Promise<void> {
    await this.upsert(
      { id, tenant_id: tenantId, data: JSON.stringify(value) },
      { conflictColumns: ["id"] },
    );
  }

  protected async readByTenant(tenantId: string): Promise<unknown[]> {
    const rows = await this.findWhere({ tenant_id: tenantId });
    return rows.map((row) => parseData<unknown>(row.data));
  }

  protected async countAll(): Promise<number> {
    return this.count();
  }
}

class PaymentIntentModel extends JsonModel {
  static tableName = "shifty.payment_intents";
}

export class OrmPaymentIntentRepository extends JsonRepository<PaymentIntentModel> implements PaymentIntentRepositoryPort {
  constructor(db: DatabasePort) {
    super(db, PaymentIntentModel, "shifty.payment_intents");
  }

  async get(id: string): Promise<PaymentIntent | undefined> {
    return (await this.readById(id)) as PaymentIntent | undefined;
  }

  async save(intent: PaymentIntent): Promise<void> {
    await this.write(intent.id, intent.tenantId, intent);
  }

  async listByTenant(tenantId: string): Promise<PaymentIntent[]> {
    return (await this.readByTenant(tenantId)) as PaymentIntent[];
  }
}

class RefundModel extends JsonModel {
  static tableName = "shifty.refunds";
}

export class OrmRefundRepository extends JsonRepository<RefundModel> implements RefundRepositoryPort {
  constructor(db: DatabasePort) {
    super(db, RefundModel, "shifty.refunds");
  }

  async get(id: string): Promise<Refund | undefined> {
    return (await this.readById(id)) as Refund | undefined;
  }

  async save(refund: Refund): Promise<void> {
    await this.write(refund.id, refund.tenantId, refund);
  }

  async listByTenant(tenantId: string): Promise<Refund[]> {
    return (await this.readByTenant(tenantId)) as Refund[];
  }
}

class WalletModel extends JsonModel {
  static tableName = "shifty.wallets";
}

export class OrmWalletRepository extends JsonRepository<WalletModel> implements WalletRepositoryPort {
  constructor(db: DatabasePort) {
    super(db, WalletModel, "shifty.wallets");
  }

  async get(id: string): Promise<Wallet | undefined> {
    return (await this.readById(id)) as Wallet | undefined;
  }

  async save(wallet: Wallet): Promise<void> {
    await this.write(wallet.id, wallet.tenantId ?? null, wallet);
  }

  async listByTenant(tenantId: string): Promise<Wallet[]> {
    return (await this.readByTenant(tenantId)) as Wallet[];
  }

  async count(): Promise<number> {
    return this.countAll();
  }
}

class EscrowHoldModel extends JsonModel {
  static tableName = "shifty.escrow_holds";
}

export class OrmEscrowHoldRepository extends JsonRepository<EscrowHoldModel> implements EscrowHoldRepositoryPort {
  constructor(db: DatabasePort) {
    super(db, EscrowHoldModel, "shifty.escrow_holds");
  }

  async get(id: string): Promise<EscrowHold | undefined> {
    return (await this.readById(id)) as EscrowHold | undefined;
  }

  async save(hold: EscrowHold): Promise<void> {
    await this.write(hold.id, hold.tenantId, hold);
  }
}

class PayoutModel extends JsonModel {
  static tableName = "shifty.payouts";
}

export class OrmPayoutRepository extends JsonRepository<PayoutModel> implements PayoutRepositoryPort {
  constructor(db: DatabasePort) {
    super(db, PayoutModel, "shifty.payouts");
  }

  async get(id: string): Promise<Payout | undefined> {
    return (await this.readById(id)) as Payout | undefined;
  }

  async save(payout: Payout): Promise<void> {
    await this.write(payout.id, payout.tenantId, payout);
  }
}

class WebhookEventModel extends JsonModel {
  static tableName = "shifty.webhook_events";
}

export class OrmWebhookEventRepository extends JsonRepository<WebhookEventModel> implements WebhookEventRepositoryPort {
  constructor(db: DatabasePort) {
    super(db, WebhookEventModel, "shifty.webhook_events");
  }

  async get(id: string): Promise<WebhookEvent | undefined> {
    return (await this.readById(id)) as WebhookEvent | undefined;
  }

  async save(event: WebhookEvent): Promise<void> {
    await this.write(event.id, event.tenantId, event);
  }
}

class FinancialEntryModel extends JsonModel {
  static tableName = "shifty.financial_entries";
}

export class OrmFinancialEntryRepository extends JsonRepository<FinancialEntryModel> implements FinancialEntryRepositoryPort {
  constructor(db: DatabasePort) {
    super(db, FinancialEntryModel, "shifty.financial_entries");
  }

  async append(entry: FinancialEntry): Promise<void> {
    await this.write(entry.id, entry.tenantId, entry);
  }

  async listByTenant(tenantId: string): Promise<FinancialEntry[]> {
    return (await this.readByTenant(tenantId)) as FinancialEntry[];
  }
}

// ---------------------------------------------------------------------------
// Composition helpers (loader wiring): all stores share one DatabasePort;
// the transaction runner binds tx-scoped stores on a single connection so
// multi-repository writes commit atomically.
// ---------------------------------------------------------------------------

export interface OrmShiftyStores {
  paymentIntents: OrmPaymentIntentRepository;
  refunds: OrmRefundRepository;
  wallets: OrmWalletRepository;
  escrowHolds: OrmEscrowHoldRepository;
  payouts: OrmPayoutRepository;
  webhookEvents: OrmWebhookEventRepository;
  financialEntries: OrmFinancialEntryRepository;
}

export function createOrmShiftyStores(db: DatabasePort): OrmShiftyStores {
  return {
    paymentIntents: new OrmPaymentIntentRepository(db),
    refunds: new OrmRefundRepository(db),
    wallets: new OrmWalletRepository(db),
    escrowHolds: new OrmEscrowHoldRepository(db),
    payouts: new OrmPayoutRepository(db),
    webhookEvents: new OrmWebhookEventRepository(db),
    financialEntries: new OrmFinancialEntryRepository(db),
  };
}

/**
 * Runs `work` inside ONE `DatabasePort.transaction` with tx-bound ORM
 * repositories (same transaction-facade pattern as
 * `Repository.transactionWith`): dialect/capabilities inherited from the
 * parent port, nested transactions and migration locks fail loudly.
 */
export function createDbTransactionRunner(
  db: DatabasePort,
): <T>(work: (stores: OrmShiftyStores) => Promise<T>) => Promise<T> {
  return (work) =>
    db.transaction(async (txConn) => {
      const txPort: DatabasePort = {
        capabilities: db.capabilities,
        query: (sql, params) => txConn.query(sql, params),
        execute: (sql, params) => txConn.execute(sql, params),
        transaction: async () => {
          throw new Error("[shifty] Nested transactions are not supported inside a Shifty unit of work.");
        },
        acquireMigrationLock: async () => {
          throw new Error("[shifty] Migration locks are not available inside a Shifty unit of work.");
        },
      };
      return work(createOrmShiftyStores(txPort));
    });
}
