/**
 * Use case ProcessRefund — ex-logique de `POST /api/payments/refund`.
 *
 * Même ordre historique que le receipt : validation (orderId, amount si
 * fourni, tenant), clé d'idempotence effective, replay, création refund,
 * enregistrement d'idempotence, entrée de journal (avec `reason`), événement
 * `payment.refund.initiated`. Montant omis → 0 dans le résultat et le journal,
 * mais `undefined` dans le payload d'événement (comportement historique).
 */
import { TenantRequiredError, ValidationError } from '../domain/errors.js';
import type { PaymentProcessingDeps, PaymentExecutionEffects } from './ports.js';

export interface ProcessRefundCommand {
  readonly tenantId?: string;
  /** Clé extraite du header par le middleware (contexte présentation). */
  readonly idempotencyKey?: string;
  readonly bodyIdempotencyKey?: string;
  readonly orderId?: unknown;
  readonly amount?: unknown;
  readonly currency?: string;
  readonly reason?: string;
  readonly metadata?: Record<string, unknown>;
}

export interface RefundResult {
  success: true;
  refundId: string;
  orderId: string;
  amount: number;
  currency: string | undefined;
  status: 'pending';
  processedAt: string;
  idempotencyReplayed?: boolean;
}

export interface ProcessRefundOutcome {
  readonly replayed: boolean;
  readonly result: RefundResult;
}

export class ProcessRefundUseCase {
  constructor(private readonly deps: PaymentProcessingDeps) {}

  async execute(
    command: ProcessRefundCommand,
    effects: PaymentExecutionEffects = {},
  ): Promise<ProcessRefundOutcome> {
    if (!command.orderId || typeof command.orderId !== 'string') {
      throw new ValidationError('orderId is required and must be a string');
    }
    if (command.amount !== undefined && (typeof command.amount !== 'number' || command.amount <= 0)) {
      throw new ValidationError('amount must be a positive number if provided');
    }
    if (!command.tenantId) {
      throw new TenantRequiredError();
    }

    const orderId = command.orderId;
    const amount = command.amount as number | undefined;
    const tenantId = command.tenantId;
    const currency = command.currency || this.deps.config().defaultCurrency;
    const effectiveIdempotencyKey =
      command.idempotencyKey ||
      command.bodyIdempotencyKey ||
      `refund:${orderId}:${amount || 'full'}:${currency}`;

    const existing = await this.deps.idempotency.get(effectiveIdempotencyKey);
    if (existing) {
      effects.logger?.info?.('[payment-processing] Idempotent replay', {
        idempotencyKey: effectiveIdempotencyKey,
      });
      return {
        replayed: true,
        result: {
          ...(existing.result as RefundResult),
          idempotencyReplayed: true,
        },
      };
    }

    const refund = await this.deps.refunds.create(
      {
        orderId,
        amount,
        // Legacy: currency may be undefined when neither body nor config set it.
        currency: currency as string,
        reason: command.reason,
        idempotencyKey: effectiveIdempotencyKey,
        metadata: command.metadata,
      },
      tenantId,
    );
    const refundId = refund.id;

    const result: RefundResult = {
      success: true,
      refundId,
      orderId,
      amount: amount || 0,
      currency,
      status: 'pending',
      processedAt: new Date().toISOString(),
    };

    await this.deps.idempotency.set(effectiveIdempotencyKey, {
      processedAt: new Date(),
      result,
    });

    await this.deps.transactionLog.create({
      type: 'refund',
      tenantId,
      refundId,
      orderId,
      amount: amount || 0,
      currency: currency as string,
      status: 'pending',
      reason: command.reason,
      idempotencyKey: effectiveIdempotencyKey,
      metadata: command.metadata as Record<string, unknown>,
    });

    effects.events?.publish('payment.refund.initiated', {
      refundId,
      orderId,
      tenantId,
      amount,
      currency,
      reason: command.reason,
      processedAt: result.processedAt,
    });

    effects.logger?.info?.('[payment-processing] Refund initiated', {
      refundId,
      orderId,
      tenantId,
      amount,
      currency,
      reason: command.reason,
    });

    return { replayed: false, result };
  }
}
