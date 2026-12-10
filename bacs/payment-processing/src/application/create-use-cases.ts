/**
 * Fabrique du faisceau de use cases payment-processing sur des dépendances
 * repositories données (composition in-memory du loader, ou adapters de test).
 */
import { GetPaymentStatusUseCase } from './get-payment-status.js';
import { HandleWebhookUseCase } from './handle-webhook.js';
import { ProcessReceiptUseCase } from './process-receipt.js';
import { ProcessRefundUseCase } from './process-refund.js';
import type { PaymentProcessingDeps } from './ports.js';

export interface PaymentUseCases {
  readonly processReceipt: ProcessReceiptUseCase;
  readonly processRefund: ProcessRefundUseCase;
  readonly getPaymentStatus: GetPaymentStatusUseCase;
  readonly handleWebhook: HandleWebhookUseCase;
}

export function createPaymentUseCases(deps: PaymentProcessingDeps): PaymentUseCases {
  return {
    processReceipt: new ProcessReceiptUseCase(deps),
    processRefund: new ProcessRefundUseCase(deps),
    getPaymentStatus: new GetPaymentStatusUseCase(deps),
    handleWebhook: new HandleWebhookUseCase(deps),
  };
}
