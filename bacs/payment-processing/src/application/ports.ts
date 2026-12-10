/**
 * Ports applicatifs du payment processing : configuration résolue, bus
 * d'événements et journal sortants, injectés par la présentation à chaque
 * exécution (le contexte HTTP est par requête, les repositories sont le
 * seul état partagé, via la composition du loader).
 */
import type {
  IdempotencyStore,
  PaymentRepository,
  RefundRepository,
  TransactionLogRepository,
} from '../domain/repositories.js';

/** Configuration effective du BAC (extraite telle quelle, sans défauts inventés). */
export interface PaymentProcessingConfig {
  readonly pspProvider?: string;
  readonly webhookSecret?: string;
  readonly defaultCurrency?: string;
  readonly idempotencyKeyHeader?: string;
  readonly tenantHeader?: string;
}

/** Publication d'événements métier (ex-`context.eventBackplane.publish`). */
export interface PaymentEventPublisher {
  publish(type: string, payload: Record<string, unknown>): void;
}

/** Journal minimal consommé par les use cases (miroir structurel de LoggingPort). */
export interface PaymentLogger {
  debug?(message: string, meta?: Record<string, unknown>): void;
  info?(message: string, meta?: Record<string, unknown>): void;
  warn?(message: string, meta?: Record<string, unknown>): void;
  error?(message: string, error?: unknown, meta?: Record<string, unknown>): void;
}

/** Effets sortants optionnels fournis par la présentation par requête. */
export interface PaymentExecutionEffects {
  readonly events?: PaymentEventPublisher;
  readonly logger?: PaymentLogger;
}

/** Dépendances repositories d'un faisceau de use cases. */
export interface PaymentProcessingDeps {
  readonly payments: PaymentRepository;
  readonly refunds: RefundRepository;
  readonly transactionLog: TransactionLogRepository;
  readonly idempotency: IdempotencyStore;
  /** Getter de configuration : l'initialisation du BAC peut arriver après la création des handlers. */
  readonly config: () => PaymentProcessingConfig;
}
