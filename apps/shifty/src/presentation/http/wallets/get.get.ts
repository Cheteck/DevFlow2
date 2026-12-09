/**
 * GET /api/shifty/wallets/:ownerType/:ownerId — GetWalletUseCase -> serialize.
 */
import { GetWalletUseCase } from "../../../application/wallets.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  successResult,
  toFlowContext,
  walletOwnerFromPath,
  type ShiftyRouteHandler,
} from "../http-context.js";

export function createGetWalletHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (_req, _res, parsedUrl, context) => {
    const { ownerType, ownerId } = walletOwnerFromPath(parsedUrl, false);
    const useCase = new GetWalletUseCase(getServices());
    return executeRoute(
      context,
      () => useCase.execute(ownerType, ownerId, toFlowContext(context)),
      (wallet) => successResult(200, wallet, context),
    );
  };
}
