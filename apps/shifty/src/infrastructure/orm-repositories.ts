import { Model, Repository } from "@mosaix/orm";
import type { DatabasePort, Dialect } from "@mosaix/ports-database";
import type { PaymentIntent, PaymentIntentRepositoryPort } from "../domain/payment-intent-repository.port.js";
import type { Refund, RefundRepositoryPort } from "../domain/refund-repository.port.js";
import type { Wallet, WalletRepositoryPort } from "../domain/wallet-repository.port.js";
import type { EscrowHold, EscrowHoldRepositoryPort } from "../domain/escrow-hold-repository.port.js";
import type { Payout, PayoutRepositoryPort } from "../domain/payout-repository.port.js";
import type { WebhookEvent, WebhookEventRepositoryPort } from "../domain/webhook-event-repository.port.js";
import type { FinancialEntry, FinancialEntryRepositoryPort } from "../domain/financial-entry-repository.port.js";

type Row = Record<string, unknown>;

function toDomain<T>(row: Row | undefined): T | undefined {
  if (!row) return undefined;
  return JSON.parse(String(row["data"])) as T;
}

function toDomainList<T>(rows: Row[] | undefined): T[] {
  return (rows ?? []).map((row) => JSON.parse(String(row["data"])) as T);
}

function formatQuery(sql: string, dialect: Dialect): string {
  if (dialect === "postgres") {
    let idx = 1;
    return sql.replace(/\?/g, () => `$${idx++}`);
  }
  return sql;
}

abstract class JsonRepository<T extends Model> extends Repository<T> {
  protected readonly jsonTable: string;

  constructor(db: DatabasePort, modelCtor: new () => T, tableName: string) {
    super(db, modelCtor, tableName, "id", db.capabilities.dialect);
    this.jsonTable = tableName;
  }

  protected async readById(id: string): Promise<unknown | undefined> {
    const sql = formatQuery(`SELECT data FROM ${this.jsonTable} WHERE id = ? LIMIT 1`, this.dialect);
    return toDomain<unknown>(await this.db.query<Row>(sql, [id]).then((r) => r[0]));
  }

  protected async write(id: string, tenantId: string | null, value: unknown): Promise<void> {
    const sql = formatQuery(
      `INSERT INTO ${this.jsonTable} (id, tenant_id, data) VALUES (?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET data = excluded.data`,
      this.dialect,
    );
    await this.db.execute(sql, [id, tenantId, JSON.stringify(value)]);
  }

  protected async readByTenant(tenantId: string): Promise<unknown[]> {
    const sql = formatQuery(`SELECT data FROM ${this.jsonTable} WHERE tenant_id = ?`, this.dialect);
    const rows = await this.db.query<Row>(sql, [tenantId]);
    return toDomainList<unknown>(rows);
  }

  protected async countAll(): Promise<number> {
    const rows = await this.db.query<Row>(`SELECT COUNT(*) AS total FROM ${this.jsonTable}`);
    return Number(rows[0]?.["total"] ?? 0);
  }
}

class PaymentIntentModel extends Model {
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

class RefundModel extends Model {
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

class WalletModel extends Model {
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

class EscrowHoldModel extends Model {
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

class PayoutModel extends Model {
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

class WebhookEventModel extends Model {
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

class FinancialEntryModel extends Model {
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