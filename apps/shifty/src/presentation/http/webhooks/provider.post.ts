/**
 * POST /api/shifty/webhooks/:provider — read raw body -> ProviderWebhookUseCase -> serialize.
 */
import { ProviderWebhookUseCase } from "../../../application/webhooks.use-cases.js";
import type { ShiftyServicesResolver } from "../../../application/shifty-services.js";
import {
  executeRoute,
  headerValue,
  readBodyText,
  resourceIdFromPath,
  toFlowContext,
  type ShiftyRouteHandler,
  type ShiftyRouteResult,
} from "../http-context.js";

export function createProviderWebhookHandler(getServices: ShiftyServicesResolver): ShiftyRouteHandler {
  return async (req, _res, parsedUrl, context) => {
    const provider = resourceIdFromPath(parsedUrl);
    const rawBody = await readBodyText(req);
    const signature = headerValue(req, "x-webhook-signature") || headerValue(req, "stripe-signature");
    const timestamp = headerValue(req, "x-webhook-timestamp");

    const useCase = new ProviderWebhookUseCase(getServices());
    return executeRoute(
      context,
      () => useCase.execute({ provider, rawBody, signature, timestamp }, toFlowContext(context)),
      (_result): ShiftyRouteResult => ({
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ received: true }),
      }),
    );
  };
}
