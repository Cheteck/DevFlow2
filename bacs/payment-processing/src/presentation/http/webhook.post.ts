/**
 * POST /api/payments/webhook — Webhook de notification PSP (Stripe, SATIM, etc.)
 * Validates HMAC signature, processes payment events, updates transaction status.
 *
 * Présentation uniquement : lit le corps brut (signature sur les octets),
 * resolve le secret via la composition (config BAC ou `PSP_WEBHOOK_SECRET`),
 * délègue au use case `HandleWebhookUseCase` (vérification, transitions,
 * événements). Formes de réponse historiques inchangées.
 */
import type { IncomingMessage } from 'node:http';
import type { LoadedRouteResponse } from '@mosaix/contracts/bac';
import type { PaymentUseCases } from '../../application/create-use-cases.js';
import { PaymentDomainError } from '../../domain/errors.js';
import {
  getPaymentUseCases,
  resolvePspWebhookSecret,
} from '../../infrastructure/payment-processing-composition.js';
import {
  asPaymentHttpContext,
  readRawBody,
  sendError,
  sendJson,
  type PaymentRouteResult,
} from './context.js';

export interface WebhookHandlerDeps {
  readonly handleWebhook: PaymentUseCases['handleWebhook'];
  /** Résolution du secret à chaque requête (config, sinon environnement). */
  readonly webhookSecret: () => string | undefined;
}

export type WebhookHandler = (
  req: IncomingMessage,
  res: LoadedRouteResponse,
  parsedUrl: URL,
  context: unknown,
) => Promise<false | PaymentRouteResult>;

export function createWebhookHandler(deps: WebhookHandlerDeps): WebhookHandler {
  return async (req, _res, parsedUrl, context) => {
    if (req.method !== 'POST') return false;
    if (parsedUrl.pathname !== '/api/payments/webhook') return false;

    const ctx = asPaymentHttpContext(context);

    try {
      // Read raw body for signature verification
      const rawBody = await readRawBody(req);
      const signatureHeader = (req.headers['x-psp-signature'] ||
        req.headers['stripe-signature'] ||
        req.headers['satim-signature']) as string | undefined;

      const result = await deps.handleWebhook.execute(
        {
          rawBody,
          signatureHeader,
          webhookSecret: deps.webhookSecret(),
          tenantId: ctx.tenantId,
        },
        { events: ctx.eventBackplane, logger: ctx.logger },
      );

      return sendJson(200, result);
    } catch (error) {
      if (error instanceof PaymentDomainError) {
        return sendError(error.statusCode, error.code, error.message);
      }
      ctx.logger?.error?.('[payment-processing] Webhook processing failed', error);
      return sendError(500, 'WEBHOOK_PROCESSING_FAILED', 'Failed to process webhook');
    }
  };
}

/** Handler pré-câblé sur la composition du BAC (chargé par `loader.ts`). */
export const webhookPost: WebhookHandler = createWebhookHandler({
  handleWebhook: getPaymentUseCases().handleWebhook,
  webhookSecret: resolvePspWebhookSecret,
});
