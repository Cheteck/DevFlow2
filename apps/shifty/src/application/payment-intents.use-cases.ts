/**
 * Payment-intent use cases (application layer).
 *
 * Transcribed from the former route handlers in `routes/payment-intents/*`
 * preserving statuses, error codes/messages, idempotency keys, event
 * names/payloads and ledger entries. Multi-repository writes (create:
 * intent+entry; capture: intent+entries) run in one transaction.
 */
import type { PaymentIntent } from "../domain/payment-intent-repository.port.js";
import {
  canAuthorize,
  canCancel,
  canCapture,
  canConfirm,
  applyCapture,
} from "../domain/payment-intent.rules.js";
import { computeCommission } from "../domain/commission.js";
import {
  buildCaptureEntries,
  buildPaymentIntentCreatedEntry,
} from "../domain/ledger.js";
import { ShiftyUseCaseError } from "./errors.js";
import { ledgerId, nowIso, throwIfReplay, type ShiftyFlowContext } from "./use-case-context.js";
import type { ShiftyServices } from "./shifty-services.js";

function notFound(): ShiftyUseCaseError {
  return new ShiftyUseCaseError(404, "NOT_FOUND", "Payment intent not found");
}

function invalidTransition(action: string, status: string): ShiftyUseCaseError {
  return new ShiftyUseCaseError(
    422,
    "INVALID_STATE_TRANSITION",
    `Cannot ${action} payment intent in status ${status}`,
  );
}

export interface CreatePaymentIntentInput {
  referenceId: string;
  referenceType: string;
  amountInCents: number;
  currency: string;
  provider: string;
  metadata?: Record<string, unknown>;
}

export class CreatePaymentIntentUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(input: CreatePaymentIntentInput, ctx: ShiftyFlowContext): Promise<PaymentIntent> {
    throwIfReplay(ctx);

    const intent: PaymentIntent = {
      id: ledgerId("pi"),
      referenceId: input.referenceId,
      referenceType: input.referenceType,
      amountInCents: input.amountInCents,
      currency: input.currency,
      status: "requires_payment_method",
      provider: input.provider,
      providerPaymentId: null,
      providerData: null,
      idempotencyKey: ctx.idempotencyKey ?? null,
      amountReceivedInCents: 0,
      amountRefundedInCents: 0,
      metadata: input.metadata ?? {},
      tenantId: ctx.tenantId ?? "",
      spaceId: ctx.spaceId ?? null,
      userId: ctx.userId ?? null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      capturedAt: null,
      canceledAt: null,
    };

    await this.services.runInTransaction(async (stores) => {
      await stores.paymentIntents.save(intent);
      await stores.financialEntries.append(
        buildPaymentIntentCreatedEntry(intent, nowIso(), ledgerId),
      );
    });
    await this.services.idempotencyStore.set(ctx.idempotencyKey ?? "", {
      processedAt: new Date(),
      result: intent,
    });
    this.services.eventBus.publish("shifty.payment_intent.created", {
      paymentIntentId: intent.id,
      referenceId: intent.referenceId,
      referenceType: intent.referenceType,
      amountInCents: intent.amountInCents,
      currency: intent.currency,
      provider: intent.provider,
      tenantId: intent.tenantId,
      spaceId: intent.spaceId,
      userId: intent.userId,
    });
    return intent;
  }
}

export class ConfirmPaymentIntentUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(id: string, paymentMethodId: string, ctx: ShiftyFlowContext): Promise<PaymentIntent> {
    const intent = await this.services.paymentIntents.get(id);
    if (!intent || intent.tenantId !== ctx.tenantId) {
      throw notFound();
    }
    if (!canConfirm(intent)) {
      throw invalidTransition("confirm", intent.status);
    }
    throwIfReplay(ctx);

    const updated: PaymentIntent = {
      ...intent,
      status: "requires_confirmation",
      providerData: { ...intent.providerData, paymentMethodId },
      updatedAt: nowIso(),
    };
    await this.services.paymentIntents.save(updated);
    await this.services.idempotencyStore.set(`${ctx.idempotencyKey ?? ""}:confirm`, {
      processedAt: new Date(),
      result: updated,
    });
    return updated;
  }
}

export interface AuthorizePaymentIntentResult {
  paymentIntent: PaymentIntent;
  providerPaymentId: string;
}

export class AuthorizePaymentIntentUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(id: string, ctx: ShiftyFlowContext): Promise<AuthorizePaymentIntentResult> {
    const intent = await this.services.paymentIntents.get(id);
    if (!intent || intent.tenantId !== ctx.tenantId) {
      throw notFound();
    }
    if (!canAuthorize(intent)) {
      throw invalidTransition("authorize", intent.status);
    }
    throwIfReplay(ctx);

    const providerPaymentId = `${intent.provider}_pi_${id.slice(0, 8)}_${Date.now()}`;
    const updated: PaymentIntent = {
      ...intent,
      status: "processing",
      providerPaymentId,
      updatedAt: nowIso(),
    };
    await this.services.paymentIntents.save(updated);
    await this.services.idempotencyStore.set(`${ctx.idempotencyKey ?? ""}:authorize`, {
      processedAt: new Date(),
      result: updated,
    });
    this.services.eventBus.publish("shifty.payment_intent.authorized", {
      paymentIntentId: updated.id,
      providerPaymentId,
      amountInCents: updated.amountInCents,
      clientActionRequired: false,
    });
    return { paymentIntent: updated, providerPaymentId };
  }
}

export interface CapturePaymentIntentResult {
  paymentIntent: PaymentIntent;
  capturedAmountInCents: number;
  commissionAmountInCents: number;
}

export class CapturePaymentIntentUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(
    id: string,
    amountInCents: number,
    ctx: ShiftyFlowContext,
  ): Promise<CapturePaymentIntentResult> {
    const intent = await this.services.paymentIntents.get(id);
    if (!intent || intent.tenantId !== ctx.tenantId) {
      throw notFound();
    }
    if (!canCapture(intent)) {
      throw invalidTransition("capture", intent.status);
    }
    throwIfReplay(ctx);

    const capturedAmount = amountInCents > 0 ? amountInCents : intent.amountInCents;
    const providerCaptureId = `${intent.provider}_cap_${Date.now()}`;
    const updated = applyCapture(intent, capturedAmount, providerCaptureId, nowIso());

    // Historical default: missing/0 config rate falls back to 500 bps.
    const rateBps = this.services.config.defaultCommissionRateBps || 500;
    const { commissionAmountInCents, netAmountInCents } = computeCommission(capturedAmount, rateBps);
    const entries = buildCaptureEntries(
      updated,
      capturedAmount,
      netAmountInCents,
      commissionAmountInCents,
      nowIso(),
      ledgerId,
    );

    // Atomicity improvement: intent + ledger entries commit together.
    await this.services.runInTransaction(async (stores) => {
      await stores.paymentIntents.save(updated);
      for (const entry of entries) {
        await stores.financialEntries.append(entry);
      }
    });
    await this.services.idempotencyStore.set(`${ctx.idempotencyKey ?? ""}:capture`, {
      processedAt: new Date(),
      result: updated,
    });
    this.services.eventBus.publish("shifty.payment_intent.captured", {
      paymentIntentId: updated.id,
      providerPaymentId: updated.providerPaymentId,
      amountReceivedInCents: capturedAmount,
      providerFeeInCents: commissionAmountInCents || 0,
      capturedAt: updated.capturedAt,
    });
    this.services.eventBus.publish("shifty.ledger.entry_recorded", {
      entryId: ledgerId("fe"),
      type: "payment_received",
      amountInCents: capturedAmount,
      walletId: `wal-tenant:${updated.tenantId}`,
      walletOwnerType: "tenant",
      walletOwnerId: updated.tenantId,
      referenceId: updated.id,
      referenceType: "payment_intent",
      tenantId: updated.tenantId,
      spaceId: updated.spaceId,
    });
    return { paymentIntent: updated, capturedAmountInCents: capturedAmount, commissionAmountInCents };
  }
}

export class CancelPaymentIntentUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(id: string, ctx: ShiftyFlowContext): Promise<PaymentIntent> {
    const intent = await this.services.paymentIntents.get(id);
    if (!intent || intent.tenantId !== ctx.tenantId) {
      throw notFound();
    }
    if (!canCancel(intent)) {
      throw invalidTransition("cancel", intent.status);
    }
    throwIfReplay(ctx);

    const updated: PaymentIntent = {
      ...intent,
      status: "canceled",
      canceledAt: nowIso(),
      updatedAt: nowIso(),
    };
    await this.services.paymentIntents.save(updated);
    await this.services.idempotencyStore.set(`${ctx.idempotencyKey ?? ""}:cancel`, {
      processedAt: new Date(),
      result: updated,
    });
    this.services.eventBus.publish("shifty.payment_intent.canceled", {
      paymentIntentId: updated.id,
      providerPaymentId: updated.providerPaymentId,
      canceledAt: updated.canceledAt,
    });
    return updated;
  }
}

export class GetPaymentIntentUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(id: string, ctx: ShiftyFlowContext): Promise<PaymentIntent> {
    const intent = await this.services.paymentIntents.get(id);
    if (!intent || intent.tenantId !== ctx.tenantId) {
      throw notFound();
    }
    return intent;
  }
}

export interface ListPaymentIntentsFilter {
  referenceType?: string;
  status?: string;
  provider?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export function paginate<T>(
  sorted: T[],
  cursor: number,
  limit: number,
): PaginatedResult<T> {
  const page = sorted.slice(cursor, cursor + limit);
  const hasMore = cursor + limit < sorted.length;
  return {
    items: page,
    hasMore,
    limit,
    nextCursor: hasMore ? (cursor + limit).toString() : null,
  };
}

export function byCreatedAtDesc<T extends { createdAt: string }>(items: T[]): T[] {
  return items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export class ListPaymentIntentsUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(
    filter: ListPaymentIntentsFilter,
    limit: number,
    cursor: number,
    ctx: ShiftyFlowContext,
  ): Promise<PaginatedResult<PaymentIntent>> {
    let filtered = await this.services.paymentIntents.listByTenant(ctx.tenantId ?? "");
    if (filter.referenceType) filtered = filtered.filter((pi) => pi.referenceType === filter.referenceType);
    if (filter.status) filtered = filtered.filter((pi) => pi.status === filter.status);
    if (filter.provider) filtered = filtered.filter((pi) => pi.provider === filter.provider);
    if (filter.dateFrom) filtered = filtered.filter((pi) => new Date(pi.createdAt) >= new Date(filter.dateFrom as string));
    if (filter.dateTo) filtered = filtered.filter((pi) => new Date(pi.createdAt) <= new Date(filter.dateTo as string));
    return paginate(byCreatedAtDesc(filtered), cursor, limit);
  }
}
