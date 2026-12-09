/**
 * POST /api/shifty/wallets/:ownerType/:ownerId/escrow-hold — parse -> EscrowHoldUseCase -> serialize.
 * The ownerType check runs before the body is read (historical order).
 */
import { EscrowHoldUseCase } from "../../../application/wallets.use-cases.js";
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

export function createEscrowHoldHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (req, _res, parsedUrl, context) => {
    const { ownerType, ownerId } = walletOwnerFromPath(parsedUrl, true);
    if (ownerType !== "space") {
      return errorResult(422, "VALIDATION_ERROR", "Escrow holds only supported for space wallets", context);
    }

    const text = await readBodyText(req);
    let input: Record<string, unknown>;
    try {
      input = parseJsonBody<Record<string, unknown>>(text);
    } catch {
      return validationError("Invalid JSON body", context);
    }
    if (!input["amountInCents"] || !input["referenceType"] || !input["referenceId"]) {
      return validationError("Missing required fields: amountInCents, referenceType, referenceId", context);
    }

    const ctx = toFlowContext(context);
    const useCase = new EscrowHoldUseCase(getServices());
    return executeRoute(
      context,
      () =>
        useCase.execute(
          ownerType,
          ownerId,
          {
            amountInCents: Number(input["amountInCents"]),
            referenceType: String(input["referenceType"]),
            referenceId: String(input["referenceId"]),
          },
          ctx,
        ),
      (result) => successResult(200, result, context, idempotencyHeaders(ctx.idempotencyKey)),
      ctx.idempotencyKey,
    );
  };
}
