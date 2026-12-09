/**
 * POST /api/shifty/wallets/:ownerType/:ownerId/recharge — parse -> RechargeWalletUseCase -> serialize.
 */
import { RechargeWalletUseCase } from "../../../application/wallets.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  idempotencyHeaders,
  parseJsonBody,
  readBodyText,
  successResult,
  toFlowContext,
  validationError,
  walletOwnerFromPath,
  type ShiftyRouteHandler,
} from "../http-context.js";

export function createRechargeWalletHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (req, _res, parsedUrl, context) => {
    const { ownerType, ownerId } = walletOwnerFromPath(parsedUrl, true);
    const text = await readBodyText(req);
    let input: Record<string, unknown>;
    try {
      input = parseJsonBody<Record<string, unknown>>(text);
    } catch {
      return validationError("Invalid JSON body", context);
    }
    if (!input["amountInCents"] || !input["currency"] || !input["paymentIntentId"]) {
      return validationError("Missing required fields: amountInCents, currency, paymentIntentId", context);
    }

    const ctx = toFlowContext(context);
    const useCase = new RechargeWalletUseCase(getServices());
    return executeRoute(
      context,
      () =>
        useCase.execute(
          ownerType,
          ownerId,
          {
            amountInCents: Number(input["amountInCents"]),
            currency: String(input["currency"]),
            paymentIntentId: String(input["paymentIntentId"]),
          },
          ctx,
        ),
      (wallet) => successResult(200, wallet, context, idempotencyHeaders(ctx.idempotencyKey)),
      ctx.idempotencyKey,
    );
  };
}
