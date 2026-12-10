/**
 * GET /api/payments/:orderId — Récupérer le statut de paiement d'une commande
 *
 * Présentation uniquement : extrait l'`orderId` du chemin, délègue au use
 * case `GetPaymentStatusUseCase` (filtrage/totaux historiques), projette les
 * erreurs de domaine (400 tenant, 404 commande inconnue) et la réponse 200.
 */
import type { IncomingMessage } from 'node:http';
import type { LoadedRouteResponse } from '@mosaix/contracts/bac';
import type { PaymentUseCases } from '../../application/create-use-cases.js';
import { PaymentDomainError } from '../../domain/errors.js';
import { getPaymentUseCases } from '../../infrastructure/payment-processing-composition.js';
import {
  asPaymentHttpContext,
  sendError,
  sendJson,
  type PaymentRouteResult,
} from './context.js';

export type PaymentStatusHandler = (
  req: IncomingMessage,
  res: LoadedRouteResponse,
  parsedUrl: URL,
  context: unknown,
) => Promise<false | PaymentRouteResult>;

export function createPaymentStatusHandler(
  useCases: Pick<PaymentUseCases, 'getPaymentStatus'>,
): PaymentStatusHandler {
  return async (req, _res, parsedUrl, context) => {
    if (req.method !== 'GET') return false;

    // Extract orderId from path: /api/payments/:orderId
    const pathMatch = parsedUrl.pathname.match(/^\/api\/payments\/([^/]+)$/);
    if (!pathMatch) return false;
    const orderId = pathMatch[1];

    const ctx = asPaymentHttpContext(context);

    try {
      const result = await useCases.getPaymentStatus.execute(
        { tenantId: ctx.tenantId, orderId },
        { events: ctx.eventBackplane, logger: ctx.logger },
      );

      return sendJson(200, result);
    } catch (error) {
      if (error instanceof PaymentDomainError) {
        return sendError(error.statusCode, error.code, error.message);
      }
      ctx.logger?.error?.('[payment-processing] Payment status retrieval failed', error, { orderId });
      return sendError(500, 'INTERNAL_ERROR', 'Failed to retrieve payment status');
    }
  };
}

/** Handler pré-câblé sur la composition du BAC (chargé par `loader.ts`). */
export const paymentStatusGet: PaymentStatusHandler = createPaymentStatusHandler(getPaymentUseCases());
