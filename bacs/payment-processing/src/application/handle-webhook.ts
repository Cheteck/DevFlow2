/**
 * Use case HandleWebhook — ex-logique de `POST /api/payments/webhook`.
 *
 * Vérification HMAC fail-closed (SHA-256, formats Stripe `v1=` et SATIM
 * `sha256=`/hex brut — `node:crypto` natif, dépendance runtime sanctionnée),
 * validation de l'événement, puis transitions de statut via les fonctions
 * pures du domaine et publications d'événements historiques. L'accusé de
 * réception est retourné même si aucune entrée de journal ne correspond.
 */
import * as crypto from 'node:crypto';
import {
  InvalidWebhookEventError,
  InvalidWebhookSignatureError,
  MissingWebhookSignatureError,
} from '../domain/errors.js';
import type { PaymentStatus, RefundStatus } from '../domain/models.js';
import {
  transitionPaymentStatus,
  transitionRefundStatus,
} from '../domain/transitions.js';
import type { PaymentProcessingDeps, PaymentExecutionEffects } from './ports.js';

export interface PspWebhookEvent {
  id: string;
  type: string;
  data: {
    orderId?: string;
    paymentId?: string;
    refundId?: string;
    amount?: number;
    currency?: string;
    status?: string;
    metadata?: Record<string, unknown>;
  };
  created: number;
}

export interface HandleWebhookCommand {
  readonly rawBody: string;
  readonly signatureHeader?: string;
  readonly webhookSecret?: string;
  /** Tenant du contexte HTTP (repli si l'événement n'en porte pas). */
  readonly tenantId?: string;
}

export interface HandleWebhookResult {
  received: true;
  eventId: string;
  processedAt: string;
}

export class HandleWebhookUseCase {
  constructor(private readonly deps: PaymentProcessingDeps) {}

  async execute(
    command: HandleWebhookCommand,
    effects: PaymentExecutionEffects = {},
  ): Promise<HandleWebhookResult> {
    // Mandatory signature verification (fail-closed)
    if (!command.signatureHeader || !command.webhookSecret) {
      effects.logger?.warn?.('[payment-processing] Webhook missing signature or secret');
      throw new MissingWebhookSignatureError();
    }

    if (!verifyWebhookSignature(command.rawBody, command.signatureHeader, command.webhookSecret)) {
      effects.logger?.warn?.('[payment-processing] Invalid webhook signature');
      throw new InvalidWebhookSignatureError();
    }

    const event = JSON.parse(command.rawBody || '{}') as PspWebhookEvent;
    if (!event.type || !event.id) {
      throw new InvalidWebhookEventError();
    }

    effects.logger?.info?.('[payment-processing] Webhook received', {
      eventId: event.id,
      type: event.type,
    });

    await this.processEvent(event, command.tenantId, effects);

    return {
      received: true,
      eventId: event.id,
      processedAt: new Date().toISOString(),
    };
  }

  private async processEvent(
    event: PspWebhookEvent,
    contextTenantId: string | undefined,
    effects: PaymentExecutionEffects,
  ): Promise<void> {
    const { type, data } = event;
    const tenantId = (data.metadata?.tenantId as string | undefined) || contextTenantId;
    // Legacy lookup is tenant-scoped through the port: without a resolved
    // tenant nothing matches (event is still published, as before).
    const lookupTenantId = tenantId || '';

    switch (type) {
      case 'payment_intent.succeeded':
      case 'charge.succeeded':
      case 'checkout.session.completed': {
        if (data.paymentId && data.orderId) {
          const [txn] = await this.deps.transactionLog.findByPaymentId(data.paymentId, lookupTenantId);
          if (txn) {
            await this.deps.transactionLog.update(txn.id, lookupTenantId, {
              status: transitionPaymentStatus(txn.status as PaymentStatus, 'succeeded'),
              processedAt: new Date().toISOString(),
            });
          }
          effects.events?.publish('payment.received', {
            paymentId: data.paymentId,
            orderId: data.orderId,
            tenantId,
            amount: data.amount,
            currency: data.currency,
            processedAt: new Date().toISOString(),
          });
        }
        break;
      }

      case 'payment_intent.failed':
      case 'charge.failed': {
        if (data.paymentId) {
          const [txn] = await this.deps.transactionLog.findByPaymentId(data.paymentId, lookupTenantId);
          if (txn) {
            await this.deps.transactionLog.update(txn.id, lookupTenantId, {
              status: transitionPaymentStatus(txn.status as PaymentStatus, 'failed'),
            });
          }
          effects.events?.publish('payment.failed', {
            paymentId: data.paymentId,
            orderId: data.orderId,
            tenantId,
            reason: data.metadata?.failureReason,
          });
        }
        break;
      }

      case 'charge.refunded':
      case 'refund.succeeded': {
        if (data.refundId && data.orderId) {
          const [txn] = await this.deps.transactionLog.findByRefundId(data.refundId, lookupTenantId);
          if (txn) {
            await this.deps.transactionLog.update(txn.id, lookupTenantId, {
              status: transitionRefundStatus(txn.status as RefundStatus, 'succeeded'),
            });
          }
          effects.events?.publish('payment.refund.completed', {
            refundId: data.refundId,
            orderId: data.orderId,
            tenantId,
            amount: data.amount,
            currency: data.currency,
          });
        }
        break;
      }

      case 'refund.failed': {
        if (data.refundId) {
          const [txn] = await this.deps.transactionLog.findByRefundId(data.refundId, lookupTenantId);
          if (txn) {
            await this.deps.transactionLog.update(txn.id, lookupTenantId, {
              status: transitionRefundStatus(txn.status as RefundStatus, 'failed'),
            });
          }
          effects.events?.publish('payment.refund.failed', {
            refundId: data.refundId,
            orderId: data.orderId,
            tenantId,
          });
        }
        break;
      }

      default:
        effects.logger?.info?.('[payment-processing] Unhandled webhook event type', { type });
    }
  }
}

function verifyWebhookSignature(rawBody: string, signatureHeader: string, secret: string): boolean {
  try {
    // Support Stripe format: "t=timestamp,v1=hash"
    let signature = signatureHeader;
    if (signatureHeader.includes('v1=')) {
      const parts = signatureHeader.split(',');
      const v1Part = parts.find((p: string) => p.startsWith('v1='));
      if (v1Part) {
        signature = v1Part.substring(3);
      }
    }

    // Support SATIM format: "sha256=<hex>" or raw hex
    if (signature.startsWith('sha256=')) {
      signature = signature.slice('sha256='.length);
    }

    const hmac = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
    return crypto.timingSafeEqual(Buffer.from(hmac, 'hex'), Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}
