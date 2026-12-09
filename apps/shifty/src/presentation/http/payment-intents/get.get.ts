/**
 * GET /api/shifty/payment-intents/:id — GetPaymentIntentUseCase -> serialize.
 */
import { GetPaymentIntentUseCase } from "../../../application/payment-intents.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  resourceIdFromPath,
  successResult,
  toFlowContext,
  type ShiftyRouteHandler,
} from "../http-context.js";

export function createGetPaymentIntentHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (_req, _res, parsedUrl, context) => {
    const paymentIntentId = resourceIdFromPath(parsedUrl);
    const useCase = new GetPaymentIntentUseCase(getServices());
    return executeRoute(
      context,
      () => useCase.execute(paymentIntentId, toFlowContext(context)),
      (intent) => successResult(200, intent, context),
    );
  };
}
