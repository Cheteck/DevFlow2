/**
 * POST /api/shifty/payment-intents/:id/confirm — parse -> ConfirmPaymentIntentUseCase -> serialize.
 */
import { ConfirmPaymentIntentUseCase } from "../../../application/payment-intents.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  idempotencyHeaders,
  parseJsonBody,
  paymentIntentIdFromPath,
  readBodyText,
  successResult,
  toFlowContext,
  validationError,
  type ShiftyRouteHandler,
} from "../http-context.js";

export function createConfirmPaymentIntentHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (req, _res, parsedUrl, context) => {
    const text = await readBodyText(req);
    let input: Record<string, unknown>;
    try {
      input = parseJsonBody<Record<string, unknown>>(text);
    } catch {
      return validationError("Invalid JSON body", context);
    }
    if (!input["paymentMethodId"]) {
      return validationError("Missing paymentMethodId", context);
    }

    const paymentIntentId = paymentIntentIdFromPath(parsedUrl);
    const ctx = toFlowContext(context, typeof input["idempotencyKey"] === "string" ? input["idempotencyKey"] : undefined);
    const useCase = new ConfirmPaymentIntentUseCase(getServices());
    return executeRoute(
      context,
      () => useCase.execute(paymentIntentId, String(input["paymentMethodId"]), ctx),
      (intent) => successResult(200, intent, context, idempotencyHeaders(ctx.idempotencyKey)),
      ctx.idempotencyKey,
    );
  };
}
