/**
 * Payment-processing middlewares — explicit typed rejections (Phase 2b).
 *
 * Exercises the REAL route-shaped middlewares (no mocks of the handlers
 * under test), both directly and through the real api-runtime adapter
 * (`adaptLoadedMiddleware` + `MiddlewarePipeline`) fed with the real
 * loader registrations (`BacRuntimeDescriptor.loadMiddlewares()`):
 *
 * - idempotency: absent/blank/duplicated key -> `{ continue: false,
 *   status: 400 }`, adapted to a terminal 400 application/problem+json;
 *   valid key -> continuation (true / final handler reached).
 * - tenant-isolation: absent/blank tenant -> `{ continue: false,
 *   status: 403 }`, adapted to a terminal 403 application/problem+json
 *   (no longer the bare-false generic fallback); valid tenant ->
 *   continuation.
 *
 * Fake req/container/context are the minimal honest shapes the existing
 * BAC tests use (Readable.from stream + assigned headers; a Map-backed
 * container serving the `payment-processing.config` entry).
 */
import { Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  MiddlewarePipeline,
  adaptLoadedMiddleware,
  type MiddlewareContext,
  type MiddlewareResponse,
} from '@mosaix/api-runtime';
import type { BacContainer } from '@mosaix/contracts/bac';
import { idempotencyMiddleware } from '../middlewares/idempotency.middleware.js';
import { tenantIsolationMiddleware } from '../middlewares/tenant-isolation.middleware.js';
import { BacRuntimeDescriptor } from '../loader.js';
import type { PaymentProcessingConfig } from '../src/application/ports.js';

const RECEIPT_URL = new URL('http://x/api/payments/receipt');

const HANDLER_RESPONSE: MiddlewareResponse = {
  status: 201,
  headers: { 'x-handler': 'reached' },
  body: 'handler-body',
};

/** Real minimal BacContainer backed by a Map (get/has/set actually work). */
function fakeContainer(config: PaymentProcessingConfig = {}): BacContainer {
  const values = new Map<string, unknown>([['payment-processing.config', config]]);
  return {
    get: <T>(token: string | symbol) => values.get(String(token)) as T | undefined,
    has: (token: string | symbol) => values.has(String(token)),
    set: (token: string | symbol, value: unknown) => {
      values.set(String(token), value);
    },
  };
}

function fakeReq(headers: Record<string, string | string[]> = {}): IncomingMessage {
  const stream = Readable.from([]) as unknown as IncomingMessage;
  Object.assign(stream, { method: 'POST', headers });
  return stream;
}

function directContext() {
  return {
    container: fakeContainer(),
    logger: {
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    },
  };
}

describe('idempotencyMiddleware — direct (real handler)', () => {
  it('absent key -> { continue: false, status: 400 }', async () => {
    const context = directContext();
    const result = await idempotencyMiddleware(fakeReq(), undefined, RECEIPT_URL, context);
    expect(result).toEqual({ continue: false, status: 400 });
    expect(context).not.toHaveProperty('idempotencyKey');
  });

  it.each([
    ['blank key', { 'x-idempotency-key': '   ' }],
    ['duplicated (array) key', { 'x-idempotency-key': ['k1', 'k2'] }],
  ])('%s -> { continue: false, status: 400 }', async (_label, headers) => {
    const result = await idempotencyMiddleware(fakeReq(headers), undefined, RECEIPT_URL, directContext());
    expect(result).toEqual({ continue: false, status: 400 });
  });

  it('valid key -> true and key stored on the context', async () => {
    const context = directContext();
    const result = await idempotencyMiddleware(
      fakeReq({ 'x-idempotency-key': 'key-1' }),
      undefined,
      RECEIPT_URL,
      context,
    );
    expect(result).toBe(true);
    expect(context).toMatchObject({ idempotencyKey: 'key-1' });
  });
});

describe('tenantIsolationMiddleware — direct (real handler)', () => {
  it('missing tenant -> { continue: false, status: 403 }', async () => {
    const context = directContext();
    const result = await tenantIsolationMiddleware(fakeReq(), undefined, RECEIPT_URL, context);
    expect(result).toEqual({ continue: false, status: 403 });
    expect(context).not.toHaveProperty('tenantId');
  });

  it.each([
    ['blank tenant', { 'x-tenant-id': '  ' }],
    ['duplicated (array) tenant', { 'x-tenant-id': ['t1', 't2'] }],
  ])('%s -> { continue: false, status: 403 }', async (_label, headers) => {
    const result = await tenantIsolationMiddleware(fakeReq(headers), undefined, RECEIPT_URL, directContext());
    expect(result).toEqual({ continue: false, status: 403 });
  });

  it('valid tenant -> true and tenantId stored on the context', async () => {
    const context = directContext();
    const result = await tenantIsolationMiddleware(
      fakeReq({ 'x-tenant-id': 'tenant-1' }),
      undefined,
      RECEIPT_URL,
      context,
    );
    expect(result).toBe(true);
    expect(context).toMatchObject({ tenantId: 'tenant-1' });
  });
});

describe('loader registrations — explicit route-shaped invocation', () => {
  it('both registrations declare invocation "route-shaped" and keep phase/priority/match', async () => {
    const registrations = await BacRuntimeDescriptor.loadMiddlewares();
    expect(registrations).toHaveLength(2);
    expect(registrations.every((r) => r.invocation === 'route-shaped')).toBe(true);

    const idempotency = registrations.find((r) => r.handler === idempotencyMiddleware);
    expect(idempotency?.phase).toBe('request');
    expect(idempotency?.priority).toBe(100);
    expect(idempotency?.match).toEqual({
      paths: ['/api/payments/receipt', '/api/payments/refund'],
      methods: ['POST'],
    });

    const tenant = registrations.find((r) => r.handler === tenantIsolationMiddleware);
    expect(tenant?.phase).toBe('request');
    expect(tenant?.priority).toBe(50);
    expect(tenant?.match).toBeUndefined();
  });
});

/**
 * Runs one real loader registration through the real adapter + pipeline.
 * The adapter projects `container` from `services` only when absent, so
 * the honest Map container is installed on the context beforehand (and
 * the middleware reads the config entry from it, as in production).
 */
async function runThroughPipeline(
  target: typeof idempotencyMiddleware | typeof tenantIsolationMiddleware,
  headers: Record<string, string | undefined>,
): Promise<{ result: MiddlewareResponse; handlerCalls: number; context: MiddlewareContext }> {
  const registrations = await BacRuntimeDescriptor.loadMiddlewares();
  const registration = registrations.find((r) => r.handler === target);
  if (!registration) throw new Error('real loader registration not found for target middleware');

  const pipeline = new MiddlewarePipeline();
  pipeline.registerMiddleware(adaptLoadedMiddleware(registration));

  const context: MiddlewareContext = {
    requestId: 'req-payment-mw',
    method: 'POST',
    pathname: '/api/payments/receipt',
    url: RECEIPT_URL,
    headers,
    query: {},
    params: {},
    tenant: { id: 'local' },
    config: {},
    services: {},
    state: {},
    signal: new AbortController().signal,
  };
  (context as MiddlewareContext & { container?: BacContainer }).container = fakeContainer();

  let handlerCalls = 0;
  const result = await pipeline.execute(context, { status: 200, headers: {} }, async () => {
    handlerCalls += 1;
    return HANDLER_RESPONSE;
  });
  return { result, handlerCalls, context };
}

describe('adaptLoadedMiddleware(payment registrations) — terminal problem+json', () => {
  it('idempotency without key -> terminal 400 application/problem+json, final handler not reached', async () => {
    const { result, handlerCalls } = await runThroughPipeline(idempotencyMiddleware, {});
    expect(handlerCalls).toBe(0);
    expect(result.status).toBe(400);
    expect(result.headers['Content-Type']).toBe('application/problem+json');
    expect(JSON.parse(result.body as string)).toEqual({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
    });
  });

  it('idempotency with a valid key -> continuation, final handler reached, key visible downstream', async () => {
    const { result, handlerCalls, context } = await runThroughPipeline(idempotencyMiddleware, {
      'x-idempotency-key': 'key-1',
    });
    expect(handlerCalls).toBe(1);
    expect(result).toBe(HANDLER_RESPONSE);
    expect((context as MiddlewareContext & { idempotencyKey?: string }).idempotencyKey).toBe('key-1');
  });

  it('tenant refused -> terminal 403 application/problem+json, final handler not reached', async () => {
    const { result, handlerCalls } = await runThroughPipeline(tenantIsolationMiddleware, {});
    expect(handlerCalls).toBe(0);
    expect(result.status).toBe(403);
    expect(result.headers['Content-Type']).toBe('application/problem+json');
    expect(JSON.parse(result.body as string)).toEqual({
      type: 'about:blank',
      title: 'Forbidden',
      status: 403,
    });
  });

  it('tenant valid -> continuation, final handler reached, tenantId visible downstream', async () => {
    const { result, handlerCalls, context } = await runThroughPipeline(tenantIsolationMiddleware, {
      'x-tenant-id': 'tenant-1',
    });
    expect(handlerCalls).toBe(1);
    expect(result).toBe(HANDLER_RESPONSE);
    expect((context as MiddlewareContext & { tenantId?: string }).tenantId).toBe('tenant-1');
  });
});
