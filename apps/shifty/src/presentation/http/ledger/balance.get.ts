/**
 * GET /api/shifty/ledger/balance — GetWalletBalancesUseCase -> serialize.
 */
import { GetWalletBalancesUseCase } from "../../../application/ledger.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  queryValue,
  successResult,
  toFlowContext,
  type ShiftyRouteHandler,
} from "../http-context.js";

export function createGetWalletBalanceHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (_req, _res, parsedUrl, context) => {
    const useCase = new GetWalletBalancesUseCase(getServices());
    return executeRoute(
      context,
      () =>
        useCase.execute(
          {
            ownerType: queryValue(parsedUrl, "ownerType"),
            ownerId: queryValue(parsedUrl, "ownerId"),
          },
          toFlowContext(context),
        ),
      (balances) => successResult(200, balances, context),
    );
  };
}
