/**
 * POST /api/shifty/wallets/:ownerType/:ownerId/escrow-release — parse -> EscrowReleaseUseCase -> serialize.
 * The ownerType check runs before the body is read (historical order).
 */
import { EscrowReleaseUseCase } from "../../../application/wallets.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  errorResult,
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

export function createEscrowReleaseHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (req, _res, parsedUrl, context) => {
    const { ownerType, ownerId } = walletOwnerFromPath(parsedUrl, true);
    if (ownerType !== "space") {
      return errorResult(422, "VALIDATION_ERROR", "Escrow releases only supported for space wallets", context);
    }

    const text = await readBodyText(req);
    let input: Record<string, unknown>;
    try {
      input = parseJsonBody<Record<string, unknown>>(text);
    } catch {
      return validationError("Invalid JSON body", context);
    }
    if (!input["holdId"] || !input["amountInCents"]) {
      return validationError("Missing required fields: holdId, amountInCents", context);
    }

    const ctx = toFlowContext(context);
    const useCase = new EscrowReleaseUseCase(getServices());
    return executeRoute(
      context,
      () =>
        useCase.execute(
          ownerType,
          ownerId,
          {
            holdId: String(input["holdId"]),
            amountInCents: Number(input["amountInCents"]),
          },
          ctx,
        ),
      (result) => successResult(200, result, context, idempotencyHeaders(ctx.idempotencyKey)),
      ctx.idempotencyKey,
    );
  };
}
