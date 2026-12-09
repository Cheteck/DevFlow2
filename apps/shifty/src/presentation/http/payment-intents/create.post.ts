/**
 * POST /api/shifty/payment-intents — parse -> CreatePaymentIntentUseCase -> serialize.
 */
import { CreatePaymentIntentUseCase } from "../../../application/payment-intents.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  idempotencyHeaders,
  parseJsonBody,
  readBodyText,
  successResult,
  toFlowContext,
  validationError,
  type ShiftyRouteHandler,
} from "../http-context.js";

const REQUIRED_FIELDS = ["referenceId", "referenceType", "amountInCents", "currency", "provider", "returnUrl", "customerEmail"] as const;

export function createPaymentIntentHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (req, _res, _parsedUrl, context) => {
    const text = await readBodyText(req);
    let input: Record<string, unknown>;
    try {
      input = parseJsonBody<Record<string, unknown>>(text);
    } catch {
      return validationError("Invalid JSON body", context);
    }
    for (const field of REQUIRED_FIELDS) {
      if (!input[field]) {
        return validationError(`Missing required field: ${field}`, context);
      }
    }

    const ctx = toFlowContext(context);
    const useCase = new CreatePaymentIntentUseCase(getServices());
    return executeRoute(
      context,
      () =>
        useCase.execute(
          {
            referenceId: String(input["referenceId"]),
            referenceType: String(input["referenceType"]),
            amountInCents: Number(input["amountInCents"]),
            currency: String(input["currency"]),
            provider: String(input["provider"]),
            metadata: (input["metadata"] as Record<string, unknown> | undefined) ?? {},
          },
          ctx,
        ),
      (intent) => {
        context.logger?.info("[shifty] Payment intent created", {
          paymentIntentId: intent.id,
          amount: intent.amountInCents,
        });
        return successResult(201, intent, context, idempotencyHeaders(ctx.idempotencyKey));
      },
      ctx.idempotencyKey,
    );
  };
}
