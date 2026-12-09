/**
 * POST /api/shifty/wallets/:ownerType/:ownerId/payout — parse -> PayoutUseCase -> serialize.
 */
import { PayoutUseCase } from "../../../application/wallets.use-cases.js";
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

export function createPayoutHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (req, _res, parsedUrl, context) => {
    const { ownerType, ownerId } = walletOwnerFromPath(parsedUrl, true);
    const text = await readBodyText(req);
    let input: Record<string, unknown>;
    try {
      input = parseJsonBody<Record<string, unknown>>(text);
    } catch {
      return validationError("Invalid JSON body", context);
    }
    if (!input["amountInCents"] || !input["currency"] || !input["destination"]) {
      return validationError("Missing required fields: amountInCents, currency, destination", context);
    }

    const ctx = toFlowContext(context);
    const useCase = new PayoutUseCase(getServices());
    return executeRoute(
      context,
      () =>
        useCase.execute(
          ownerType,
          ownerId,
          {
            amountInCents: Number(input["amountInCents"]),
            currency: String(input["currency"]),
            destination: input["destination"],
            provider: typeof input["provider"] === "string" ? input["provider"] : undefined,
            metadata: (input["metadata"] as Record<string, unknown> | undefined) ?? {},
          },
          ctx,
        ),
      (result) => successResult(201, result, context, idempotencyHeaders(ctx.idempotencyKey)),
      ctx.idempotencyKey,
    );
  };
}
