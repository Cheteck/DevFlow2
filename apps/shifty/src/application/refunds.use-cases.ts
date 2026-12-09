/**
 * Refund use cases (application layer), transcribed from the former
 * `routes/refunds/*` handlers preserving statuses/codes/messages,
 * idempotency keys, events and ledger entries. Retry writes (refund,
 * entries, parent intent) run in one transaction.
 */
import type { Refund } from "../domain/refund-repository.port.js";
import { canRefund, maxRefundableInCents, applyRefundToIntent } from "../domain/payment-intent.rules.js";
import { canRetryRefund } from "../domain/refund.rules.js";
import { buildRefundEntries } from "../domain/ledger.js";
import { ShiftyUseCaseError } from "./errors.js";
import { byCreatedAtDesc, paginate, type PaginatedResult } from "./payment-intents.use-cases.js";
import { ledgerId, nowIso, throwIfReplay, type ShiftyFlowContext } from "./use-case-context.js";
import type { ShiftyServices } from "./shifty-services.js";

function refundNotFound(): ShiftyUseCaseError {
  return new ShiftyUseCaseError(404, "NOT_FOUND", "Refund not found");
}

export interface CreateRefundInput {
  paymentIntentId: string;
  amountInCents: number;
  reason: string;
  metadata?: Record<string, unknown>;
}

export class CreateRefundUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(input: CreateRefundInput, ctx: ShiftyFlowContext): Promise<Refund> {
    throwIfReplay(ctx);

    const intent = await this.services.paymentIntents.get(input.paymentIntentId);
    if (!intent || intent.tenantId !== ctx.tenantId) {
      throw new ShiftyUseCaseError(404, "NOT_FOUND", "Payment intent not found");
    }
    if (!canRefund(intent)) {
      throw new ShiftyUseCaseError(
        422,
        "INVALID_STATE_TRANSITION",
        `Cannot refund payment intent in status ${intent.status}`,
      );
    }
    const maxRefundable = maxRefundableInCents(intent);
    if (input.amountInCents > maxRefundable) {
      throw new ShiftyUseCaseError(
        422,
        "CONFLICT",
        `Refund amount exceeds max refundable: ${maxRefundable}`,
      );
    }

    const refund: Refund = {
      id: ledgerId("ref"),
      paymentIntentId: input.paymentIntentId,
      amountInCents: input.amountInCents,
      currency: intent.currency,
      reason: input.reason,
      status: "pending",
      provider: intent.provider,
      providerRefundId: null,
      idempotencyKey: ctx.idempotencyKey ?? null,
      tenantId: ctx.tenantId ?? "",
      spaceId: ctx.spaceId ?? null,
      userId: ctx.userId ?? null,
      metadata: input.metadata ?? {},
      createdAt: nowIso(),
      updatedAt: nowIso(),
      processedAt: null,
      failedAt: null,
      failureReason: null,
    };

    await this.services.refunds.save(refund);
    await this.services.idempotencyStore.set(ctx.idempotencyKey ?? "", {
      processedAt: new Date(),
      result: refund,
    });
    this.services.eventBus.publish("shifty.refund.created", {
      refundId: refund.id,
      paymentIntentId: refund.paymentIntentId,
      amountInCents: refund.amountInCents,
      currency: refund.currency,
      reason: refund.reason,
      tenantId: refund.tenantId,
      spaceId: refund.spaceId,
    });
    return refund;
  }
}

export class GetRefundUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(id: string, ctx: ShiftyFlowContext): Promise<Refund> {
    const refund = await this.services.refunds.get(id);
    if (!refund || refund.tenantId !== ctx.tenantId) {
      throw refundNotFound();
    }
    return refund;
  }
}

export interface ListRefundsFilter {
  paymentIntentId?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
}

export class ListRefundsUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(
    filter: ListRefundsFilter,
    limit: number,
    cursor: number,
    ctx: ShiftyFlowContext,
  ): Promise<PaginatedResult<Refund>> {
    let filtered = await this.services.refunds.listByTenant(ctx.tenantId ?? "");
    if (filter.paymentIntentId) filtered = filtered.filter((r) => r.paymentIntentId === filter.paymentIntentId);
    if (filter.status) filtered = filtered.filter((r) => r.status === filter.status);
    if (filter.dateFrom) filtered = filtered.filter((r) => new Date(r.createdAt) >= new Date(filter.dateFrom as string));
    if (filter.dateTo) filtered = filtered.filter((r) => new Date(r.createdAt) <= new Date(filter.dateTo as string));
    return paginate(byCreatedAtDesc(filtered), cursor, limit);
  }
}

export class RetryRefundUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(id: string, ctx: ShiftyFlowContext): Promise<Refund> {
    const refund = await this.services.refunds.get(id);
    if (!refund || refund.tenantId !== ctx.tenantId) {
      throw refundNotFound();
    }
    if (!canRetryRefund(refund)) {
      throw new ShiftyUseCaseError(
        422,
        "INVALID_STATE_TRANSITION",
        `Cannot retry refund in status ${refund.status}`,
      );
    }
    throwIfReplay(ctx);

    // Simulate provider retry success (processing -> succeeded persisted
    // atomically with entries + parent intent update; the former code
    // saved the intermediate "processing" state first).
    const succeeded: Refund = {
      ...refund,
      status: "succeeded",
      providerRefundId: `${refund.provider}_ref_${Date.now()}`,
      processedAt: nowIso(),
      updatedAt: nowIso(),
    };
    const intent = await this.services.paymentIntents.get(refund.paymentIntentId);
    const entries = buildRefundEntries(succeeded, intent, nowIso(), ledgerId);
    const updatedIntent = intent
      ? applyRefundToIntent(intent, succeeded.amountInCents, nowIso())
      : undefined;

    await this.services.runInTransaction(async (stores) => {
      await stores.refunds.save(succeeded);
      for (const entry of entries) {
        await stores.financialEntries.append(entry);
      }
      if (updatedIntent) {
        await stores.paymentIntents.save(updatedIntent);
      }
    });
    await this.services.idempotencyStore.set(`${ctx.idempotencyKey ?? ""}:retry`, {
      processedAt: new Date(),
      result: succeeded,
    });
    this.services.eventBus.publish("shifty.refund.succeeded", {
      refundId: succeeded.id,
      paymentIntentId: succeeded.paymentIntentId,
      providerRefundId: succeeded.providerRefundId,
      amountRefundedInCents: succeeded.amountInCents,
      processedAt: succeeded.processedAt,
    });
    return succeeded;
  }
}
