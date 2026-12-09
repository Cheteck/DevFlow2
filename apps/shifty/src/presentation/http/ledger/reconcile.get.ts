/**
 * GET /api/shifty/ledger/reconcile — ReconcileLedgerUseCase -> serialize.
 */
import { ReconcileLedgerUseCase } from "../../../application/ledger.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  successResult,
  toFlowContext,
  type ShiftyRouteHandler,
} from "../http-context.js";

export function createReconcileLedgerHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (_req, _res, _parsedUrl, context) => {
    const useCase = new ReconcileLedgerUseCase(getServices());
    return executeRoute(
      context,
      () => useCase.execute(toFlowContext(context)),
      (result) => successResult(200, result, context),
    );
  };
}
