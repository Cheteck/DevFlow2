/**
 * POST /api/payments/receipt — Enregistrer la réception d'un paiement pour une commande
 * Idempotent: repeated calls with same idempotency key return the same result.
 *
 * Présentation uniquement : parse le corps, délègue au use case
 * `ProcessReceiptUseCase`, projette erreurs de domaine et réponses
 * (201 création, 200 replay idempotent — formes historiques inchangées).
 */
import type { IncomingMessage } from 'node:http';
import type { LoadedRouteResponse } from '@mosaix/contracts/bac';
import type { PaymentUseCases } from '../../application/create-use-cases.js';
import { PaymentDomainError } from '../../domain/errors.js';
import { getPaymentUseCases } from '../../infrastructure/payment-processing-composition.js';
import {
  asPaymentHttpContext,
  parseJsonBody,
  sendError,
  sendJson,
  type PaymentRouteResult,
} from './context.js';

interface ReceiptRequestBody {
  orderId?: unknown;
  amount?: unknown;
  currency?: string;
  paymentMethod?: string;
  idempotencyKey?: string;
  metadata?: Record<string, unknown>;
}

export type ReceiptHandler = (
  req: IncomingMessage,
  res: LoadedRouteResponse,
  parsedUrl: URL,
  context: unknown,
) => Promise<false | PaymentRouteResult>;

export function createReceiptHandler(useCases: Pick<PaymentUseCases, 'processReceipt'>): ReceiptHandler {
  return async (req, _res, parsedUrl, context) => {
    if (req.method !== 'POST') return false;
    if (parsedUrl.pathname !== '/api/payments/receipt') return false;

    const ctx = asPaymentHttpContext(context);

    try {
      const body = (await parseJsonBody(req)) as ReceiptRequestBody;

      const outcome = await useCases.processReceipt.execute(
        {
          tenantId: ctx.tenantId,
          idempotencyKey: ctx.idempotencyKey,
          bodyIdempotencyKey: body.idempotencyKey,
          orderId: body.orderId,
          amount: body.amount,
          currency: body.currency,
          paymentMethod: body.paymentMethod,
          metadata: body.metadata,
        },
        { events: ctx.eventBackplane, logger: ctx.logger },
      );

      return sendJson(outcome.replayed ? 200 : 201, outcome.result);
    } catch (error) {
      if (error instanceof PaymentDomainError) {
        return sendError(error.statusCode, error.code, error.message);
      }
      ctx.logger?.error?.('[payment-processing] Receipt processing failed', error);
      return sendError(500, 'INTERNAL_ERROR', 'Failed to process payment receipt');
    }
  };
}

/** Handler pré-câblé sur la composition du BAC (chargé par `loader.ts`). */
export const receiptPost: ReceiptHandler = createReceiptHandler(getPaymentUseCases());
