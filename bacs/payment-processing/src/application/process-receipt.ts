/**
 * Use case ProcessReceipt — ex-logique de `POST /api/payments/receipt`.
 *
 * Ordre historique préservé à l'identique : validation (orderId, amount,
 * tenant), clé d'idempotence effective (header → body → fallback dérivé),
 * replay (200 côté présentation), création paiement, enregistrement
 * d'idempotence, entrée de journal, événement `payment.received`.
 */
import { TenantRequiredError, ValidationError } from '../domain/errors.js';
import type { PaymentProcessingDeps, PaymentExecutionEffects } from './ports.js';

export interface ProcessReceiptCommand {
  readonly tenantId?: string;
  /** Clé extraite du header par le middleware (contexte présentation). */
  readonly idempotencyKey?: string;
  readonly bodyIdempotencyKey?: string;
  readonly orderId?: unknown;
  readonly amount?: unknown;
  readonly currency?: string;
  readonly paymentMethod?: string;
  readonly metadata?: Record<string, unknown>;
}

export interface ReceiptResult {
  success: true;
  paymentId: string;
  orderId: string;
  amount: number;
  currency: string | undefined;
  status: 'received';
  processedAt: string;
  idempotencyReplayed?: boolean;
}

export interface ProcessReceiptOutcome {
  readonly replayed: boolean;
  readonly result: ReceiptResult;
}

export class ProcessReceiptUseCase {
  constructor(private readonly deps: PaymentProcessingDeps) {}

  async execute(
    command: ProcessReceiptCommand,
    effects: PaymentExecutionEffects = {},
  ): Promise<ProcessReceiptOutcome> {
    if (!command.orderId || typeof command.orderId !== 'string') {
      throw new ValidationError('orderId is required and must be a string');
    }
    if (typeof command.amount !== 'number' || command.amount <= 0) {
      throw new ValidationError('amount must be a positive number');
    }
    if (!command.tenantId) {
      throw new TenantRequiredError();
    }

    const orderId = command.orderId;
    const amount = command.amount;
    const tenantId = command.tenantId;
    const currency = command.currency || this.deps.config().defaultCurrency;
    const effectiveIdempotencyKey =
      command.idempotencyKey ||
      command.bodyIdempotencyKey ||
      `receipt:${orderId}:${amount}:${currency}`;

    const existing = await this.deps.idempotency.get(effectiveIdempotencyKey);
    if (existing) {
      effects.logger?.info?.('[payment-processing] Idempotent replay', {
        idempotencyKey: effectiveIdempotencyKey,
      });
      return {
        replayed: true,
        result: {
          ...(existing.result as ReceiptResult),
          idempotencyReplayed: true,
        },
      };
    }

    const payment = await this.deps.payments.create(
      {
        orderId,
        amount,
        // Legacy: currency may be undefined when neither body nor config set it.
        currency: currency as string,
        paymentMethod: command.paymentMethod,
        idempotencyKey: effectiveIdempotencyKey,
        metadata: command.metadata,
      },
      tenantId,
    );
    const paymentId = payment.id;

    const result: ReceiptResult = {
      success: true,
      paymentId,
      orderId,
      amount,
      currency,
      status: 'received',
      processedAt: new Date().toISOString(),
    };

    await this.deps.idempotency.set(effectiveIdempotencyKey, {
      processedAt: new Date(),
      result,
    });

    await this.deps.transactionLog.create({
      type: 'receipt',
      tenantId,
      paymentId,
      orderId,
      amount,
      currency: currency as string,
      status: 'received',
      idempotencyKey: effectiveIdempotencyKey,
      metadata: command.metadata as Record<string, unknown>,
    });

    effects.events?.publish('payment.received', {
      paymentId,
      orderId,
      tenantId,
      amount,
      currency,
      processedAt: result.processedAt,
    });

    effects.logger?.info?.('[payment-processing] Payment receipt recorded', {
      paymentId,
      orderId,
      tenantId,
      amount,
      currency,
    });

    return { replayed: false, result };
  }
}
