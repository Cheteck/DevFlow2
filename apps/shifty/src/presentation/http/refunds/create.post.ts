/**
 * POST /api/shifty/refunds — parse -> CreateRefundUseCase -> serialize.
 */
import { CreateRefundUseCase } from "../../../application/refunds.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  idempotencyHeaders,
  parseJsonBody,
  readBodyText,
  successResult,
  toFlowContext,
  validationError,
  type ShiftyRouteHandler,
} from "../http-context.js";

export function createCreateRefundHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (req, _res, _parsedUrl, context) => {
    const text = await readBodyText(req);
    let input: Record<string, unknown>;
    try {
      input = parseJsonBody<Record<string, unknown>>(text);
    } catch {
      return validationError("Invalid JSON body", context);
    }
    if (!input["paymentIntentId"] || !input["amountInCents"] || !input["reason"]) {
      return validationError("Missing required fields: paymentIntentId, amountInCents, reason", context);
    }

    const ctx = toFlowContext(context);
    const useCase = new CreateRefundUseCase(getServices());
    return executeRoute(
      context,
      () =>
        useCase.execute(
          {
            paymentIntentId: String(input["paymentIntentId"]),
            amountInCents: Number(input["amountInCents"]),
            reason: String(input["reason"]),
            metadata: (input["metadata"] as Record<string, unknown> | undefined) ?? {},
          },
          ctx,
        ),
      (refund) => successResult(201, refund, context, idempotencyHeaders(ctx.idempotencyKey)),
      ctx.idempotencyKey,
    );
  };
}
