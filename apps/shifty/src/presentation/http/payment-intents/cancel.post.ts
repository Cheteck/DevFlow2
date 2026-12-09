/**
 * POST /api/shifty/payment-intents/:id/cancel — parse -> CancelPaymentIntentUseCase -> serialize.
 * Note: the former handler did not catch JSON parse errors; preserved.
 */
import { CancelPaymentIntentUseCase } from "../../../application/payment-intents.use-cases.js";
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

export function createCancelPaymentIntentHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (req, _res, parsedUrl, context) => {
    const text = await readBodyText(req);
    const input = parseJsonBody<Record<string, unknown>>(text);

    const paymentIntentId = paymentIntentIdFromPath(parsedUrl);
    const ctx = toFlowContext(context, typeof input["idempotencyKey"] === "string" ? input["idempotencyKey"] : undefined);
    const useCase = new CancelPaymentIntentUseCase(getServices());
    return executeRoute(
      context,
      () => useCase.execute(paymentIntentId, ctx),
      (intent) => successResult(200, intent, context, idempotencyHeaders(ctx.idempotencyKey)),
      ctx.idempotencyKey,
    );
  };
}
