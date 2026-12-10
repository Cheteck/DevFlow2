/**
 * Transitions de statut pures (domaine).
 *
 * Sémantique historique du webhook, préservée à l'identique : l'événement
 * PSP applique son statut cible sans condition sur le statut courant
 * (`succeeded` → `received`/`processed`, `failed` → `failed`), y compris
 * après un échec antérieur. Les `isAllowed*` décrivent les cibles atteignables
 * via webhook ; les fonctions de transition sont totales (pur mapping).
 */
import type { PaymentStatus, RefundStatus } from './models.js';

export type PaymentWebhookEventKind = 'succeeded' | 'failed';
export type RefundWebhookEventKind = 'succeeded' | 'failed';

export function transitionPaymentStatus(
  _current: PaymentStatus,
  event: PaymentWebhookEventKind,
): PaymentStatus {
  return event === 'succeeded' ? 'received' : 'failed';
}

export function transitionRefundStatus(
  _current: RefundStatus,
  event: RefundWebhookEventKind,
): RefundStatus {
  return event === 'succeeded' ? 'processed' : 'failed';
}

export function isAllowedPaymentStatusTransition(
  _from: PaymentStatus,
  to: PaymentStatus,
): boolean {
  return to === 'received' || to === 'failed';
}

export function isAllowedRefundStatusTransition(
  _from: RefundStatus,
  to: RefundStatus,
): boolean {
  return to === 'processed' || to === 'failed';
}
