/**
 * GET /api/shifty/ledger/entries — ListLedgerEntriesUseCase -> serialize.
 */
import { ListLedgerEntriesUseCase } from "../../../application/ledger.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  paginatedResult,
  queryValue,
  toFlowContext,
  type ShiftyRouteHandler,
} from "../http-context.js";

export function createListLedgerEntriesHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (_req, _res, parsedUrl, context) => {
    const limit = Math.min(Number.parseInt(queryValue(parsedUrl, "limit") ?? "") || 100, 500);
    const cursorRaw = queryValue(parsedUrl, "cursor");
    const cursor = cursorRaw ? Number.parseInt(cursorRaw) : 0;
    const useCase = new ListLedgerEntriesUseCase(getServices());
    return executeRoute(
      context,
      () =>
        useCase.execute(
          {
            walletId: queryValue(parsedUrl, "walletId"),
            type: queryValue(parsedUrl, "type"),
            referenceType: queryValue(parsedUrl, "referenceType"),
            referenceId: queryValue(parsedUrl, "referenceId"),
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
