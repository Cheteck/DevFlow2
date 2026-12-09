/**
 * POST /api/shifty/payment-intents/:id/capture — parse -> CapturePaymentIntentUseCase -> serialize.
 * Note: the former handler did not catch JSON parse errors; preserved.
 */
import { CapturePaymentIntentUseCase } from "../../../application/payment-intents.use-cases.js";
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

export function createCapturePaymentIntentHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (req, _res, parsedUrl, context) => {
    const text = await readBodyText(req);
    const input = parseJsonBody<Record<string, unknown>>(text);

    const paymentIntentId = paymentIntentIdFromPath(parsedUrl);
    const ctx = toFlowContext(context, typeof input["idempotencyKey"] === "string" ? input["idempotencyKey"] : undefined);
    const amountInCents = typeof input["amountInCents"] === "number" ? input["amountInCents"] : 0;
    const useCase = new CapturePaymentIntentUseCase(getServices());
    return executeRoute(
      context,
      () => useCase.execute(paymentIntentId, amountInCents, ctx),
      (result) => successResult(200, result.paymentIntent, context, idempotencyHeaders(ctx.idempotencyKey)),
      ctx.idempotencyKey,
    );
  };
}
