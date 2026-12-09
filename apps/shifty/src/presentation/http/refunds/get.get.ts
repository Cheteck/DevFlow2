/**
 * GET /api/shifty/refunds/:id — GetRefundUseCase -> serialize.
 */
import { GetRefundUseCase } from "../../../application/refunds.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  resourceIdFromPath,
  successResult,
  toFlowContext,
  type ShiftyRouteHandler,
} from "../http-context.js";

export function createGetRefundHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (_req, _res, parsedUrl, context) => {
    const refundId = resourceIdFromPath(parsedUrl);
    const useCase = new GetRefundUseCase(getServices());
    return executeRoute(
      context,
      () => useCase.execute(refundId, toFlowContext(context)),
      (refund) => successResult(200, refund, context),
    );
  };
}
