/**
 * GET /api/shifty/payment-intents — ListPaymentIntentsUseCase -> serialize.
 */
import { ListPaymentIntentsUseCase } from "../../../application/payment-intents.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  paginatedResult,
  queryValue,
  toFlowContext,
  type ShiftyRouteHandler,
} from "../http-context.js";

export function createListPaymentIntentsHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (_req, _res, parsedUrl, context) => {
    const limit = Math.min(Number.parseInt(queryValue(parsedUrl, "limit") ?? "") || 50, 100);
    const cursorRaw = queryValue(parsedUrl, "cursor");
    const cursor = cursorRaw ? Number.parseInt(cursorRaw) : 0;
    const useCase = new ListPaymentIntentsUseCase(getServices());
    return executeRoute(
      context,
      () =>
        useCase.execute(
          {
            referenceType: queryValue(parsedUrl, "referenceType"),
            status: queryValue(parsedUrl, "status"),
            provider: queryValue(parsedUrl, "provider"),
            dateFrom: queryValue(parsedUrl, "dateFrom"),
            dateTo: queryValue(parsedUrl, "dateTo"),
          },
          limit,
          cursor,
          toFlowContext(context),
        ),
      (page) =>
        paginatedResult(page.items, { cursor: page.nextCursor, hasMore: page.hasMore, limit: page.limit }, context),
    );
  };
}
