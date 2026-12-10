/**
 * Composition explicite du BAC payment-processing (infrastructure).
 *
 * ⚠️ VOLATILE in-memory persistence — dev/test only, NOT acceptable for
 * financial data in production. Les adapters ci-dessous sont les seuls
 * backing stores du BAC ; tout redémarrage perd l'historique (paiements,
 * remboursements, journal, clés d'idempotence). Les repositories Postgres
 * historiques ont été retirés comme code mort le 2026-12-09 (aucun
 * consommateur de production — les routes ne les utilisaient pas ; l'historique
 * git les conserve). Réactivation : migration explicite future sur
 * `@mosaix/orm` implémentant les ports du domaine — jamais de bascule implicite.
 *
 * Le loader (`loader.ts`) appelle `configurePaymentProcessing` à
 * l'initialisation ; les handlers HTTP résolvent les use cases à chaque
 * requête via `getPaymentProcessingDeps` (l'activation des routes précède
 * l'initialisation dans le cycle de vie BAC).
 */
import { createPaymentUseCases, type PaymentUseCases } from '../application/create-use-cases.js';
import type {
  PaymentProcessingConfig,
  PaymentProcessingDeps,
} from '../application/ports.js';
import { VolatileIdempotencyStore } from './in-memory-idempotency-store.js';
import { VolatilePaymentRepository } from './in-memory-payment-repository.js';
import { VolatileRefundRepository } from './in-memory-refund-repository.js';
import { VolatileTransactionLogRepository } from './in-memory-transaction-log-repository.js';

let currentConfig: PaymentProcessingConfig = {};

const payments = new VolatilePaymentRepository();
const refunds = new VolatileRefundRepository();
const transactionLog = new VolatileTransactionLogRepository();
const idempotency = new VolatileIdempotencyStore();

const deps: PaymentProcessingDeps = {
  payments,
  refunds,
  transactionLog,
  idempotency,
  config: () => currentConfig,
};

const useCases: PaymentUseCases = createPaymentUseCases(deps);

/** Enregistre la configuration résolue par le loader (extraction typée, sans défauts inventés). */
export function configurePaymentProcessing(config: PaymentProcessingConfig): void {
  currentConfig = config;
}

/** Dépendances repositories + configuration courantes (handlers HTTP). */
export function getPaymentProcessingDeps(): PaymentProcessingDeps {
  return deps;
}

/** Faisceau de use cases du BAC (handlers HTTP, un par route). */
export function getPaymentUseCases(): PaymentUseCases {
  return useCases;
}

/**
 * Secret webhook effectif : configuration du BAC, sinon variable
 * d'environnement relue à chaque appel (comportement historique du handler).
 */
export function resolvePspWebhookSecret(): string | undefined {
  return currentConfig.webhookSecret || process.env.PSP_WEBHOOK_SECRET;
}
