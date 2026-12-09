/**
 * GET /api/shifty/refunds — ListRefundsUseCase -> serialize.
 */
import { ListRefundsUseCase } from "../../../application/refunds.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  paginatedResult,
  queryValue,
  toFlowContext,
  type ShiftyRouteHandler,
} from "../http-context.js";

export function createListRefundsHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (_req, _res, parsedUrl, context) => {
    const limit = Math.min(Number.parseInt(queryValue(parsedUrl, "limit") ?? "") || 50, 100);
    const cursorRaw = queryValue(parsedUrl, "cursor");
    const cursor = cursorRaw ? Number.parseInt(cursorRaw) : 0;
    const useCase = new ListRefundsUseCase(getServices());
    return executeRoute(
      context,
      () =>
        useCase.execute(
          {
            paymentIntentId: queryValue(parsedUrl, "paymentIntentId"),
            status: queryValue(parsedUrl, "status"),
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
