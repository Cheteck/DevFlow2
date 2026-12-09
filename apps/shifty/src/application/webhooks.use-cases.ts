/**
 * Provider webhook use case (application layer), transcribed from the
 * former `routes/webhooks/provider.post.ts`: optional HMAC signature
 * verification (hex HMAC-SHA256 of `body + timestamp`), payload parse,
 * idempotent event storage, and provider-event routing. Signature
 * semantics are unchanged (verification only enforced when a secret is
 * configured AND a signature is presented — historical behavior).
 */
import type { WebhookEvent } from "../domain/webhook-event-repository.port.js";
import { ShiftyUseCaseError } from "./errors.js";
import { nowIso, type ShiftyFlowContext } from "./use-case-context.js";
import type { ShiftyServices } from "./shifty-services.js";

export interface ProviderWebhookInput {
  provider: string;
  rawBody: string;
  signature: string;
  timestamp: string;
}

export type ProviderWebhookResult = { received: true };

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export class ProviderWebhookUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(input: ProviderWebhookInput, ctx: ShiftyFlowContext): Promise<ProviderWebhookResult> {
    const { provider, rawBody, signature, timestamp } = input;

    const webhookSecret = this.services.config.webhooks?.[provider]?.secret;
    if (webhookSecret && signature) {
      const encoder = new TextEncoder();
      const keyData = encoder.encode(webhookSecret);
      const key = await crypto.subtle.importKey("raw", keyData, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
      const messageData = encoder.encode(rawBody + timestamp);
      const signatureBuffer = await crypto.subtle.sign("HMAC", key, messageData);
      const expectedSignature = Array.from(new Uint8Array(signatureBuffer))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      if (signature !== expectedSignature) {
        throw new ShiftyUseCaseError(401, "INVALID_SIGNATURE", "Invalid webhook signature");
      }
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody) as unknown;
    } catch {
      throw new ShiftyUseCaseError(400, "VALIDATION_ERROR", "Invalid webhook payload");
    }
    const payloadRecord = asRecord(payload);

    const eventId = str(payloadRecord["id"]) ?? str(payloadRecord["event_id"]) ?? crypto.randomUUID();
    const idempotencyKey = `webhook:${provider}:${eventId}`;

    if (await this.services.idempotencyStore.has(idempotencyKey)) {
      return { received: true };
    }

    const webhookEvent: WebhookEvent = {
      id: eventId,
      provider,
      type: str(payloadRecord["type"]) ?? str(payloadRecord["event_type"]),
      payload,
      signature,
      verified: true,
      processedAt: nowIso(),
      tenantId: ctx.tenantId ?? "",
      spaceId: ctx.spaceId ?? null,
    };
    await this.services.webhookEvents.save(webhookEvent);
    await this.services.idempotencyStore.set(idempotencyKey, {
      processedAt: new Date(),
      result: webhookEvent,
    });

    const eventType = webhookEvent.type;
    const dataRecord = asRecord(payloadRecord["data"]);
    const dataObject = asRecord(dataRecord["object"]);
    switch (eventType) {
      case "payment_intent.succeeded":
      case "charge.succeeded":
      case "payment_intent.payment_failed":
      case "charge.failed":
        this.services.eventBus.publish("shifty.payment_intent.provider_event", {
          provider,
          eventType,
          providerEventId: eventId,
          paymentIntentId: dataObject["id"] ?? dataObject["payment_intent"],
          payload,
        });
        break;
      case "refund.succeeded":
      case "refund.failed":
        this.services.eventBus.publish("shifty.refund.provider_event", {
          provider,
          eventType,
          providerEventId: eventId,
          refundId: dataObject["id"],
          payload,
        });
        break;
      case "payout.paid":
      case "payout.failed":
        this.services.eventBus.publish("shifty.payout.provider_event", {
          provider,
          eventType,
          providerEventId: eventId,
          payoutId: dataObject["id"],
          payload,
        });
        break;
      default:
        this.services.eventBus.publish("shifty.webhook.received", {
          provider,
          eventType,
          providerEventId: eventId,
          payload,
        });
    }
    return { received: true };
  }
}
