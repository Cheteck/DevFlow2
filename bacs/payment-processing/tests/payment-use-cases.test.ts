/**
 * Characterization tests — payment-processing hexagonal migration (Phase 2).
 *
 * Pins the historical route behaviors (formerly in `routes/*.post.ts`) at the
 * use-case level, wired on the explicit volatile in-memory adapters:
 * receipt idempotency replay, refund flow, status totals/filtering,
 * webhook signature checks and status transitions. Response DTOs, error
 * codes/messages and event payloads asserted here are the legacy shapes.
 */
import * as crypto from 'node:crypto';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createPaymentUseCases } from '../src/application/create-use-cases.js';
import type { PaymentEventPublisher, PaymentProcessingConfig } from '../src/application/ports.js';
import {
  InvalidWebhookEventError,
  InvalidWebhookSignatureError,
  MissingWebhookSignatureError,
  PaymentNotFoundError,
  TenantRequiredError,
  ValidationError,
} from '../src/domain/errors.js';
import { VolatileIdempotencyStore } from '../src/infrastructure/in-memory-idempotency-store.js';
import { VolatilePaymentRepository } from '../src/infrastructure/in-memory-payment-repository.js';
import { VolatileRefundRepository } from '../src/infrastructure/in-memory-refund-repository.js';
import { VolatileTransactionLogRepository } from '../src/infrastructure/in-memory-transaction-log-repository.js';
import { createReceiptHandler } from '../src/presentation/http/receipt.post.js';
import { createPaymentStatusHandler } from '../src/presentation/http/payment-status.get.js';
import { createWebhookHandler } from '../src/presentation/http/webhook.post.js';

const TENANT = 'tenant-1';

function makePorts(config: PaymentProcessingConfig = { defaultCurrency: 'EUR' }) {
  const payments = new VolatilePaymentRepository();
  const refunds = new VolatileRefundRepository();
  const transactionLog = new VolatileTransactionLogRepository();
  const idempotency = new VolatileIdempotencyStore();
  const deps = { payments, refunds, transactionLog, idempotency, config: () => config };
  const useCases = createPaymentUseCases(deps);
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const publisher: PaymentEventPublisher = {
    publish: (type, payload) => events.push({ type, payload }),
  };
  return { deps, useCases, payments, refunds, transactionLog, idempotency, events, publisher };
}

function sign(body: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');
}

function fakeReq(method: string, body = '', headers: Record<string, string> = {}): IncomingMessage {
  const stream = Readable.from(body ? [body] : []) as unknown as IncomingMessage;
  Object.assign(stream, { method, headers });
  return stream;
}

const fakeRes = {} as ServerResponse;

describe('ProcessReceipt (ex POST /api/payments/receipt)', () => {
  it('creates a received payment, journals it and publishes payment.received', async () => {
    const { useCases, transactionLog, events, publisher } = makePorts();

    const outcome = await useCases.processReceipt.execute(
      { tenantId: TENANT, orderId: 'order-1', amount: 2599, paymentMethod: 'card' },
      { events: publisher },
    );

    expect(outcome.replayed).toBe(false);
    expect(outcome.result.success).toBe(true);
    expect(outcome.result.paymentId).toMatch(/^pay-/);
    expect(outcome.result.orderId).toBe('order-1');
    expect(outcome.result.amount).toBe(2599);
    expect(outcome.result.currency).toBe('EUR');
    expect(outcome.result.status).toBe('received');
    expect(typeof outcome.result.processedAt).toBe('string');
    expect(outcome.result.idempotencyReplayed).toBeUndefined();

    const txns = await transactionLog.findByOrderId('order-1', TENANT);
    expect(txns).toHaveLength(1);
    expect(txns[0]?.type).toBe('receipt');
    expect(txns[0]?.paymentId).toBe(outcome.result.paymentId);
    expect(txns[0]?.status).toBe('received');

    expect(events).toEqual([
      {
        type: 'payment.received',
        payload: {
          paymentId: outcome.result.paymentId,
          orderId: 'order-1',
          tenantId: TENANT,
          amount: 2599,
          currency: 'EUR',
          processedAt: outcome.result.processedAt,
        },
      },
    ]);
  });

  it('replays with the same paymentId on repeated header idempotency key', async () => {
    const { useCases, payments, transactionLog } = makePorts();
    const command = {
      tenantId: TENANT,
      idempotencyKey: 'hdr-key-1',
      orderId: 'order-2',
      amount: 100,
    } as const;

    const first = await useCases.processReceipt.execute(command);
    const second = await useCases.processReceipt.execute(command);

    expect(second.replayed).toBe(true);
    expect(second.result.paymentId).toBe(first.result.paymentId);
    expect(second.result.idempotencyReplayed).toBe(true);
    expect(payments.getAll()).toHaveLength(1);
    expect(await transactionLog.findByOrderId('order-2', TENANT)).toHaveLength(1);
  });

  it('falls back to a derived key (receipt:order:amount:currency) when no key is provided', async () => {
    const { useCases } = makePorts();
    const command = { tenantId: TENANT, orderId: 'order-3', amount: 42 } as const;

    const first = await useCases.processReceipt.execute(command);
    const second = await useCases.processReceipt.execute(command);

    expect(second.replayed).toBe(true);
    expect(second.result.paymentId).toBe(first.result.paymentId);
  });

  it('keeps the legacy validation order and messages', async () => {
    const { useCases } = makePorts();

    await expect(useCases.processReceipt.execute({ tenantId: TENANT, amount: 10 })).rejects.toEqual(
      new ValidationError('orderId is required and must be a string'),
    );
    await expect(
      useCases.processReceipt.execute({ tenantId: TENANT, orderId: 'o', amount: 0 }),
    ).rejects.toEqual(new ValidationError('amount must be a positive number'));
    await expect(
      useCases.processReceipt.execute({ tenantId: TENANT, orderId: 'o', amount: 'x' }),
    ).rejects.toEqual(new ValidationError('amount must be a positive number'));
    // amount validation fires before the tenant check (historical order)
    await expect(useCases.processReceipt.execute({ orderId: 'o', amount: -1 })).rejects.toEqual(
      new ValidationError('amount must be a positive number'),
    );
    await expect(
      useCases.processReceipt.execute({ orderId: 'o', amount: 10 }),
    ).rejects.toEqual(new TenantRequiredError());
  });

  it('prefers the body currency over the configured default', async () => {
    const { useCases } = makePorts();
    const outcome = await useCases.processReceipt.execute({
      tenantId: TENANT,
      orderId: 'order-4',
      amount: 10,
      currency: 'USD',
    });
    expect(outcome.result.currency).toBe('USD');
  });
});

describe('ProcessRefund (ex POST /api/payments/refund)', () => {
  it('initiates a pending refund, journals the reason and publishes payment.refund.initiated', async () => {
    const { useCases, transactionLog, events, publisher } = makePorts();

    const outcome = await useCases.processRefund.execute(
      { tenantId: TENANT, orderId: 'order-5', amount: 500, reason: 'customer_request' },
      { events: publisher },
    );

    expect(outcome.replayed).toBe(false);
    expect(outcome.result.refundId).toMatch(/^ref-/);
    expect(outcome.result.status).toBe('pending');
    expect(outcome.result.amount).toBe(500);

    const txns = await transactionLog.findByOrderId('order-5', TENANT);
    expect(txns).toHaveLength(1);
    expect(txns[0]?.type).toBe('refund');
    expect(txns[0]?.reason).toBe('customer_request');

    expect(events).toEqual([
      {
        type: 'payment.refund.initiated',
        payload: {
          refundId: outcome.result.refundId,
          orderId: 'order-5',
          tenantId: TENANT,
          amount: 500,
          currency: 'EUR',
          reason: 'customer_request',
          processedAt: outcome.result.processedAt,
        },
      },
    ]);
  });

  it('omitted amount resolves to 0 everywhere except the event payload (legacy)', async () => {
    const { useCases, events, publisher } = makePorts();

    const outcome = await useCases.processRefund.execute(
      { tenantId: TENANT, orderId: 'order-6' },
      { events: publisher },
    );

    expect(outcome.result.amount).toBe(0);
    expect(events[0]?.payload.amount).toBeUndefined();
  });

  it('replays on repeated body idempotency key', async () => {
    const { useCases, refunds } = makePorts();
    const command = {
      tenantId: TENANT,
      bodyIdempotencyKey: 'refund-key-1',
      orderId: 'order-7',
      amount: 25,
    } as const;

    const first = await useCases.processRefund.execute(command);
    const second = await useCases.processRefund.execute(command);

    expect(second.replayed).toBe(true);
    expect(second.result.refundId).toBe(first.result.refundId);
    expect(second.result.idempotencyReplayed).toBe(true);
    expect(refunds.getAll()).toHaveLength(1);
  });

  it('validates amount only when provided', async () => {
    const { useCases } = makePorts();
    await expect(
      useCases.processRefund.execute({ tenantId: TENANT, orderId: 'o', amount: -5 }),
    ).rejects.toEqual(new ValidationError('amount must be a positive number if provided'));
  });
});

describe('GetPaymentStatus (ex GET /api/payments/:orderId)', () => {
  it('aggregates totals and surfaces paymentMethod/reason from the journal', async () => {
    const { useCases } = makePorts();
    await useCases.processReceipt.execute({
      tenantId: TENANT,
      orderId: 'order-8',
      amount: 100,
      metadata: { paymentMethod: 'card' },
    });
    await useCases.processRefund.execute({
      tenantId: TENANT,
      orderId: 'order-8',
      amount: 30,
      reason: 'partial',
    });

    const status = await useCases.getPaymentStatus.execute({ tenantId: TENANT, orderId: 'order-8' });

    expect(status.orderId).toBe('order-8');
    expect(status.totalReceived).toBe(100);
    expect(status.totalRefunded).toBe(30);
    expect(status.currency).toBe('EUR');
    expect(status.payments).toHaveLength(1);
    expect(status.payments[0]?.paymentMethod).toBe('card');
    expect(status.payments[0]?.status).toBe('received');
    expect(status.refunds).toHaveLength(1);
    expect(status.refunds[0]?.reason).toBe('partial');
    expect(status.refunds[0]?.status).toBe('pending');
  });

  it('404s on unknown order and is tenant-scoped', async () => {
    const { useCases } = makePorts();
    await useCases.processReceipt.execute({ tenantId: TENANT, orderId: 'order-9', amount: 10 });

    await expect(
      useCases.getPaymentStatus.execute({ tenantId: TENANT, orderId: 'nope' }),
    ).rejects.toEqual(new PaymentNotFoundError());
    await expect(
      useCases.getPaymentStatus.execute({ tenantId: 'other-tenant', orderId: 'order-9' }),
    ).rejects.toEqual(new PaymentNotFoundError());
    await expect(useCases.getPaymentStatus.execute({ orderId: 'order-9' })).rejects.toEqual(
      new TenantRequiredError(),
    );
  });
});

describe('HandleWebhook (ex POST /api/payments/webhook)', () => {
  const SECRET = 'whsec-test';

  async function setup() {
    const ports = makePorts();
    const receipt = await ports.useCases.processReceipt.execute({
      tenantId: TENANT,
      orderId: 'order-10',
      amount: 700,
    });
    const refund = await ports.useCases.processRefund.execute({
      tenantId: TENANT,
      orderId: 'order-10',
      amount: 700,
    });
    ports.events.length = 0;
    return { ...ports, paymentId: receipt.result.paymentId, refundId: refund.result.refundId };
  }

  function signedEvent(event: Record<string, unknown>, secret: string = SECRET): { rawBody: string; signature: string } {
    const rawBody = JSON.stringify(event);
    return { rawBody, signature: sign(rawBody, secret) };
  }

  it('transitions payment failed then succeeded (legacy unconditional targets)', async () => {
    const { useCases, transactionLog, paymentId, events, publisher } = await setup();
    const meta = { metadata: { tenantId: TENANT } };

    const failed = signedEvent({
      id: 'evt-1',
      type: 'charge.failed',
      created: 1,
      data: { paymentId, orderId: 'order-10', ...meta },
    });
    await useCases.handleWebhook.execute(
      { rawBody: failed.rawBody, signatureHeader: failed.signature, webhookSecret: SECRET, tenantId: TENANT },
      { events: publisher },
    );
    let [txn] = await transactionLog.findByPaymentId(paymentId, TENANT);
    expect(txn?.status).toBe('failed');
    expect(events.at(-1)).toEqual({
      type: 'payment.failed',
      payload: { paymentId, orderId: 'order-10', tenantId: TENANT, reason: undefined },
    });

    const succeeded = signedEvent({
      id: 'evt-2',
      type: 'payment_intent.succeeded',
      created: 2,
      data: { paymentId, orderId: 'order-10', amount: 700, currency: 'EUR', ...meta },
    });
    await useCases.handleWebhook.execute(
      { rawBody: succeeded.rawBody, signatureHeader: `t=1,v1=${succeeded.signature}`, webhookSecret: SECRET, tenantId: TENANT },
      { events: publisher },
    );
    [txn] = await transactionLog.findByPaymentId(paymentId, TENANT);
    expect(txn?.status).toBe('received');
    expect(events.at(-1)?.type).toBe('payment.received');
  });

  it('transitions refund processed then failed', async () => {
    const { useCases, transactionLog, refundId } = await setup();

    const ok = signedEvent({
      id: 'evt-3',
      type: 'refund.succeeded',
      created: 3,
      data: { refundId, orderId: 'order-10', metadata: { tenantId: TENANT } },
    });
    const ack = await useCases.handleWebhook.execute({
      rawBody: ok.rawBody,
      signatureHeader: `sha256=${ok.signature}`,
      webhookSecret: SECRET,
    });
    expect(ack.received).toBe(true);
    expect(ack.eventId).toBe('evt-3');
    let [txn] = await transactionLog.findByRefundId(refundId, TENANT);
    expect(txn?.status).toBe('processed');

    const ko = signedEvent({
      id: 'evt-4',
      type: 'refund.failed',
      created: 4,
      data: { refundId, metadata: { tenantId: TENANT } },
    });
    await useCases.handleWebhook.execute({
      rawBody: ko.rawBody,
      signatureHeader: ko.signature,
      webhookSecret: SECRET,
    });
    [txn] = await transactionLog.findByRefundId(refundId, TENANT);
    expect(txn?.status).toBe('failed');
  });

  it('fails closed: missing signature/secret → 401 MISSING_SIGNATURE, bad HMAC → 401 INVALID_SIGNATURE', async () => {
    const { useCases } = await setup();
    const { rawBody, signature } = signedEvent({ id: 'evt-5', type: 'charge.succeeded', created: 5, data: {} });

    await expect(
      useCases.handleWebhook.execute({ rawBody, webhookSecret: SECRET }),
    ).rejects.toEqual(new MissingWebhookSignatureError());
    await expect(
      useCases.handleWebhook.execute({ rawBody, signatureHeader: signature }),
    ).rejects.toEqual(new MissingWebhookSignatureError());
    await expect(
      useCases.handleWebhook.execute({ rawBody, signatureHeader: '00'.repeat(32), webhookSecret: SECRET }),
    ).rejects.toEqual(new InvalidWebhookSignatureError());
  });

  it('rejects malformed events with INVALID_EVENT once the signature is valid', async () => {
    const { useCases } = await setup();
    const { rawBody, signature } = signedEvent({ created: 6, data: {} });

    await expect(
      useCases.handleWebhook.execute({ rawBody, signatureHeader: signature, webhookSecret: SECRET }),
    ).rejects.toEqual(new InvalidWebhookEventError());
  });

  it('acknowledges unknown event types and still publishes when no journal entry matches', async () => {
    const { useCases, events, publisher } = await setup();

    const unknown = signedEvent({ id: 'evt-7', type: 'something.else', created: 7, data: {} });
    const ack = await useCases.handleWebhook.execute(
      { rawBody: unknown.rawBody, signatureHeader: unknown.signature, webhookSecret: SECRET },
      { events: publisher },
    );
    expect(ack.received).toBe(true);
    expect(events).toHaveLength(0);

    const orphan = signedEvent({
      id: 'evt-8',
      type: 'payment_intent.succeeded',
      created: 8,
      data: { paymentId: 'pay-unknown', orderId: 'order-x', metadata: { tenantId: TENANT } },
    });
    await useCases.handleWebhook.execute(
      { rawBody: orphan.rawBody, signatureHeader: orphan.signature, webhookSecret: SECRET },
      { events: publisher },
    );
    expect(events.at(-1)?.type).toBe('payment.received');
    expect(events.at(-1)?.payload.paymentId).toBe('pay-unknown');
  });
});

describe('HTTP handlers (presentation projection)', () => {
  it('receipt: 201 then idempotent replay 200 with identical body shape', async () => {
    const { deps } = makePorts();
    const handler = createReceiptHandler(createPaymentUseCases(deps));
    const body = JSON.stringify({ orderId: 'order-h1', amount: 999 });
    const ctx = { tenantId: TENANT, idempotencyKey: 'key-h1' };

    const first = await handler(fakeReq('POST', body), fakeRes, new URL('http://x/api/payments/receipt'), ctx);
    expect(first).not.toBe(false);
    if (first === false) return;
    expect(first.status).toBe(201);
    const firstBody = JSON.parse(first.body) as Record<string, unknown>;

    const second = await handler(fakeReq('POST', body), fakeRes, new URL('http://x/api/payments/receipt'), ctx);
    expect(second).not.toBe(false);
    if (second === false) return;
    expect(second.status).toBe(200);
    const secondBody = JSON.parse(second.body) as Record<string, unknown>;
    expect(secondBody.paymentId).toBe(firstBody.paymentId);
    expect(secondBody.idempotencyReplayed).toBe(true);
  });

  it('receipt: validation error keeps the legacy { error: { code, message } } shape', async () => {
    const { deps } = makePorts();
    const handler = createReceiptHandler(createPaymentUseCases(deps));

    const result = await handler(
      fakeReq('POST', JSON.stringify({ amount: 10 })),
      fakeRes,
      new URL('http://x/api/payments/receipt'),
      { tenantId: TENANT },
    );
    expect(result).not.toBe(false);
    if (result === false) return;
    expect(result.status).toBe(400);
    expect(JSON.parse(result.body)).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'orderId is required and must be a string' },
    });
  });

  it('status: 404 shape for an unknown order', async () => {
    const { deps } = makePorts();
    const handler = createPaymentStatusHandler(createPaymentUseCases(deps));

    const result = await handler(
      fakeReq('GET'),
      fakeRes,
      new URL('http://x/api/payments/order-unknown'),
      { tenantId: TENANT },
    );
    expect(result).not.toBe(false);
    if (result === false) return;
    expect(result.status).toBe(404);
    expect(JSON.parse(result.body)).toEqual({
      error: { code: 'NOT_FOUND', message: 'No payment transactions found for this order' },
    });
  });

  it('webhook: missing signature → 401 MISSING_SIGNATURE shape', async () => {
    const { deps } = makePorts();
    const handler = createWebhookHandler({
      handleWebhook: createPaymentUseCases(deps).handleWebhook,
      webhookSecret: () => 'whsec-test',
    });

    const result = await handler(
      fakeReq('POST', '{}'),
      fakeRes,
      new URL('http://x/api/payments/webhook'),
      {},
    );
    expect(result).not.toBe(false);
    if (result === false) return;
    expect(result.status).toBe(401);
    expect(JSON.parse(result.body)).toEqual({
      error: { code: 'MISSING_SIGNATURE', message: 'Webhook signature verification required' },
    });
  });
});
