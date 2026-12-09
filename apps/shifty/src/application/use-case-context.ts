import { IdempotentReplayError } from "./errors.js";

/** Per-request flow context handed from presentation to use cases. */
export interface ShiftyFlowContext {
  tenantId?: string;
  spaceId?: string | null;
  userId?: string;
  idempotencyKey?: string;
  /** Set by the idempotency middleware when the key was already processed. */
  idempotencyReplay?: boolean;
  cachedResponse?: unknown;
}

/**
 * Reproduces the former inline replay check
 * (`if (context.idempotencyReplay && context.cachedResponse)`) at the
 * exact same point in each flow.
 */
export function throwIfReplay(ctx: ShiftyFlowContext): void {
  if (ctx.idempotencyReplay && ctx.cachedResponse) {
    throw new IdempotentReplayError(ctx.cachedResponse);
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function ledgerId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}
