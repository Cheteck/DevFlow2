/**
 * POST /api/shifty/refunds/:id/retry — parse -> RetryRefundUseCase -> serialize.
 * Note: the former handler did not catch JSON parse errors; preserved.
 */
import { RetryRefundUseCase } from "../../../application/refunds.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  idempotencyHeaders,
  parseJsonBody,
  paymentIntentIdFromPath,
  readBodyText,
  successResult,
  toFlowContext,
  type ShiftyRouteHandler,
} from "../http-context.js";

export function createRetryRefundHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (req, _res, parsedUrl, context) => {
    const text = await readBodyText(req);
    const input = parseJsonBody<Record<string, unknown>>(text);

    // :id is the segment before "retry" (same extraction as the former handler).
    const refundId = paymentIntentIdFromPath(parsedUrl);
    const ctx = toFlowContext(context, typeof input["idempotencyKey"] === "string" ? input["idempotencyKey"] : undefined);
    const useCase = new RetryRefundUseCase(getServices());
    return executeRoute(
      context,
      () => useCase.execute(refundId, ctx),
      (refund) => successResult(200, refund, context, idempotencyHeaders(ctx.idempotencyKey)),
      ctx.idempotencyKey,
    );
  };
}
