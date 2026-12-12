/**
 * @server — Orchestration billetterie P5.3.2 (C4/C5/C6 + orphelins §8.5).
 *
 * Chemin serveur interne, JAMAIS exposé comme API publique de confirmation :
 * le déclencheur est le webhook provider vérifié (route Shell
 * `/api/payments/billetterie/webhook/:provider`, voir routes/payments-routes.ts).
 * Autorités inchangées : Shifty = état du paiement (intention lue via son
 * service public câblé), Commerce = commande + snapshot (OrderService câblé),
 * Booking = réservation + corrélation durable (confirmHeldReservation /
 * recordPaymentOrphan). Aucune lecture directe des tables d'un autre BAC,
 * aucun prix recalculé côté Booking.
 *
 * Fail-closed : secret webhook absent pour le provider ⇒ refus (503) ;
 * signature HMAC invalide ⇒ refus (401) ; aucun de ces refus ne touche à la
 * réservation. Tout échec métier APRÈS paiement ⇒ orphelin durable tracé
 * côté Booking (motif + montants), résultat `orphan` — jamais de
 * confirmation sur capacité réattribuée, jamais de remboursement automatique.
 *
 * Limite documentée : la vérification HMAC historique de Shifty est
 * permissive hors chemin billetterie (secret non configuré = accepté) ;
 * l'orchestrateur revérifie donc lui-même la signature sur le corps brut
 * avant toute lecture — le flag `verified` stocké par Shifty n'est jamais
 * cru sur parole sur ce chemin.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import type { DatabasePort } from "@mosaix/ports-database";
import {
  createBookingWiredService,
  HoldExpiredLatePaymentError,
  InvalidStatusTransitionError,
  PaymentConfirmationConflictError,
  ReservationNotFoundError,
  type PaymentConfirmationCorrelation,
  type RecordPaymentOrphanInput,
} from "../../apps/booking/src/composition-root.js";
import { createShiftyWiredServices } from "../../apps/shifty/src/composition-root.js";
import { createCommerceWiredOrderService } from "../../apps/commerce/src/composition-root.js";
import { resolveTenantId } from "../shell/tenant-context.js";

export type PaymentOrchestrationRefusalCode =
  | "missing_webhook_secret"
  | "invalid_signature"
  | "invalid_payload";

export class PaymentOrchestrationRefusedError extends Error {
  constructor(
    public readonly code: PaymentOrchestrationRefusalCode,
    message: string,
  ) {
    super(message);
    this.name = "PaymentOrchestrationRefusedError";
  }
}

export interface BilletteriePaymentInput {
  provider: string;
  rawBody: string;
  signature: string | undefined;
  timestamp: string | undefined;
  /** paymentIntentId explicite (extrait par la route) ; à défaut, lu dans le payload JSON. */
  paymentIntentId?: string;
}

export type BilletteriePaymentResult =
  | { outcome: "confirmed"; reservationId: string; confirmationId: string; replayed: boolean }
  | { outcome: "orphan"; motif: string; orphanId: string; replayed: boolean };

interface IntentLike {
  id: string;
  status: string;
  amountReceivedInCents: number;
  currency: string;
  tenantId: string;
  metadata: Record<string, unknown>;
}

interface OrderLike {
  id: string;
  status: string;
  currency: string;
  lineItems?: Array<{
    quantity: number;
    unitPriceInCents?: number;
    discountInCents?: number;
  }>;
}

export interface PaymentConfirmationDeps {
  confirmHeldReservation: (
    reservationId: string,
    correlation: PaymentConfirmationCorrelation,
  ) => Promise<{ confirmation: { id: string }; replayed: boolean }>;
  recordPaymentOrphan: (
    input: RecordPaymentOrphanInput,
  ) => Promise<{ orphan: { id: string }; replayed: boolean }>;
  getPaymentIntent: (paymentIntentId: string) => Promise<IntentLike | undefined>;
  getOrder: (orderId: string) => Promise<OrderLike>;
  webhookSecretFor: (provider: string) => string | undefined;
  tenantId: string;
}

function verifyHmacSignature(secret: string, rawBody: string, timestamp: string, signature: string): boolean {
  const expected = createHmac("sha256", secret).update(rawBody + timestamp).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function stringField(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function orderSnapshotCents(order: OrderLike): number | null {
  if (!order.lineItems || order.lineItems.length === 0) return null;
  let total = 0;
  for (const line of order.lineItems) {
    if (typeof line.unitPriceInCents !== "number" || !Number.isInteger(line.quantity)) return null;
    total += line.unitPriceInCents * line.quantity - (line.discountInCents ?? 0);
  }
  return total;
}

export function createPaymentConfirmationOrchestrator(deps: PaymentConfirmationDeps) {
  async function recordOrphan(
    base: {
      provider: string;
      paymentIntentId: string;
      orderId: string | null;
      reservationId: string | null;
      providerEventId: string | null;
      amountInCents: number;
      currency: string;
    },
    motif: RecordPaymentOrphanInput["motif"],
    detail?: string,
  ): Promise<BilletteriePaymentResult> {
    const { orphan, replayed } = await deps.recordPaymentOrphan({ ...base, motif, detail });
    return { outcome: "orphan", motif, orphanId: orphan.id, replayed };
  }

  return {
    async handleBilletteriePayment(input: BilletteriePaymentInput): Promise<BilletteriePaymentResult> {
      const provider = input.provider?.trim();
      if (!provider) {
        throw new PaymentOrchestrationRefusedError("invalid_payload", "provider requis.");
      }
      // C4 — secret obligatoire sur le chemin billetterie (fail-closed).
      const secret = deps.webhookSecretFor(provider);
      if (!secret) {
        throw new PaymentOrchestrationRefusedError(
          "missing_webhook_secret",
          `Secret webhook billetterie non configuré pour le provider ${provider} (fail-closed).`,
        );
      }
      if (!input.signature || !input.timestamp) {
        throw new PaymentOrchestrationRefusedError(
          "invalid_signature",
          "Signature ou timestamp webhook manquant.",
        );
      }
      if (!verifyHmacSignature(secret, input.rawBody, input.timestamp, input.signature)) {
        throw new PaymentOrchestrationRefusedError("invalid_signature", "Signature webhook invalide.");
      }

      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(input.rawBody) as Record<string, unknown>;
      } catch {
        throw new PaymentOrchestrationRefusedError("invalid_payload", "Payload webhook JSON invalide.");
      }
      const providerEventId =
        stringField(payload, "id", "event_id", "eventId") ?? null;
      const paymentIntentId =
        input.paymentIntentId?.trim() ||
        stringField(payload, "paymentIntentId", "payment_intent_id", "intentId", "payment_intent") ||
        undefined;
      if (!paymentIntentId) {
        throw new PaymentOrchestrationRefusedError(
          "invalid_payload",
          "paymentIntentId introuvable (ni champ explicite ni payload).",
        );
      }

      const orphanBase = {
        provider,
        paymentIntentId,
        providerEventId,
        orderId: null as string | null,
        reservationId: null as string | null,
        amountInCents: 0,
        currency: "EUR",
      };

      // 1) Intention Shifty : état + montants constatés + corrélation (metadata).
      const intent = await deps.getPaymentIntent(paymentIntentId);
      if (!intent || intent.tenantId !== deps.tenantId) {
        return recordOrphan(orphanBase, "intent_not_found");
      }
      orphanBase.amountInCents = intent.amountReceivedInCents;
      orphanBase.currency = intent.currency.toUpperCase();
      if (intent.status !== "succeeded") {
        return recordOrphan(orphanBase, "intent_not_succeeded", `statut=${intent.status}`);
      }
      const reservationId =
        typeof intent.metadata["reservationId"] === "string"
          ? (intent.metadata["reservationId"] as string).trim() || null
          : typeof intent.metadata["reservation_id"] === "string"
            ? (intent.metadata["reservation_id"] as string).trim() || null
            : null;
      const orderId =
        typeof intent.metadata["orderId"] === "string"
          ? (intent.metadata["orderId"] as string).trim() || null
          : typeof intent.metadata["order_id"] === "string"
            ? (intent.metadata["order_id"] as string).trim() || null
            : null;
      orphanBase.reservationId = reservationId;
      orphanBase.orderId = orderId;
      if (!reservationId || !orderId) {
        return recordOrphan(orphanBase, "missing_correlation", "metadata reservationId/orderId absent");
      }

      // 2) Commande Commerce : payée + snapshot (C5).
      let order: OrderLike;
      try {
        order = await deps.getOrder(orderId);
      } catch (err) {
        if (err instanceof Error && err.name === "OrderNotFoundError") {
          return recordOrphan(orphanBase, "order_not_found");
        }
        throw err;
      }
      if (order.status !== "Paid") {
        return recordOrphan(orphanBase, "order_not_paid", `statut commande=${order.status}`);
      }
      const snapshotCents = orderSnapshotCents(order);
      if (snapshotCents === null) {
        return recordOrphan(orphanBase, "amount_mismatch", "snapshot commande indisponible");
      }
      if (intent.amountReceivedInCents !== snapshotCents) {
        return recordOrphan(
          orphanBase,
          "amount_mismatch",
          `reçu=${intent.amountReceivedInCents} snapshot=${snapshotCents}`,
        );
      }
      if (intent.currency.toUpperCase() !== order.currency.toUpperCase()) {
        return recordOrphan(
          orphanBase,
          "currency_mismatch",
          `intention=${intent.currency} commande=${order.currency}`,
        );
      }

      // 3) Confirmation Booking atomique (C1/C3) via le port interne (C6).
      try {
        const result = await deps.confirmHeldReservation(reservationId, {
          provider,
          paymentIntentId,
          orderId,
          providerEventId: providerEventId ?? undefined,
          amountInCents: intent.amountReceivedInCents,
          currency: intent.currency.toUpperCase(),
        });
        return {
          outcome: "confirmed",
          reservationId,
          confirmationId: result.confirmation.id,
          replayed: result.replayed,
        };
      } catch (err) {
        if (err instanceof HoldExpiredLatePaymentError) {
          return recordOrphan(orphanBase, "late_payment");
        }
        if (err instanceof PaymentConfirmationConflictError) {
          return recordOrphan(orphanBase, "correlation_conflict");
        }
        if (err instanceof ReservationNotFoundError) {
          return recordOrphan(orphanBase, "reservation_not_found");
        }
        if (err instanceof InvalidStatusTransitionError) {
          return recordOrphan(orphanBase, "reservation_not_confirmable", err.message);
        }
        throw err;
      }
    },
  };
}

function webhookSecretFromEnv(provider: string): string | undefined {
  // Strictement par provider (C4) : aucun secret générique de repli — un
  // provider sans secret dédié est refusé fail-closed (503).
  const specific = `MOSAIX_SHIFTY_WEBHOOK_SECRET_${provider.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
  return process.env[specific]?.trim() || undefined;
}

export type PaymentConfirmationOrchestrator = ReturnType<
  typeof createPaymentConfirmationOrchestrator
>;

const orchestratorCache = new WeakMap<DatabasePort, PaymentConfirmationOrchestrator>();

/** Câblage réel : services publics câblés des trois BACs, aucun import de couche interne. Mémoïsé par DatabasePort. */
export function createPaymentConfirmationOrchestratorFromDb(
  db: DatabasePort,
): PaymentConfirmationOrchestrator {
  const cached = orchestratorCache.get(db);
  if (cached) return cached;
  const booking = createBookingWiredService(db);
  const shifty = createShiftyWiredServices(db);
  const orders = createCommerceWiredOrderService(db);
  const orchestrator = createPaymentConfirmationOrchestrator({
    confirmHeldReservation: (reservationId, correlation) =>
      booking.confirmHeldReservation(reservationId, correlation),
    recordPaymentOrphan: (input) => booking.recordPaymentOrphan(input),
    getPaymentIntent: async (paymentIntentId) => {
      const intent = await shifty.paymentIntents.get(paymentIntentId);
      return intent as IntentLike | undefined;
    },
    getOrder: async (orderId) => {
      const order = await orders.getOrderById(orderId);
      return {
        id: String((order as { id: unknown }).id),
        status: order.status,
        currency: order.currency,
        lineItems: order.lineItems,
      };
    },
    webhookSecretFor: webhookSecretFromEnv,
    tenantId: resolveTenantId(),
  });
  orchestratorCache.set(db, orchestrator);
  return orchestrator;
}
