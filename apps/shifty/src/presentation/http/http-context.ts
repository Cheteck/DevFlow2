/**
 * Typed HTTP surface for Shifty routes (presentation layer).
 *
 * Handlers keep the runtime contract `(req, res, parsedUrl, context)`
 * returning `{ status, headers, body }`, but everything is typed and
 * dependencies arrive via factories injected by the loader — no `any`,
 * no `container.get("shifty.*")` string tokens.
 */
import type { LoadedMiddlewareRejection } from "@mosaix/contracts/bac";
import { IdempotentReplayError, ShiftyUseCaseError } from "../../application/errors.js";
import type { ShiftyFlowContext } from "../../application/use-case-context.js";

export interface ShiftyLogger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
}

export interface ShiftyAuthContext {
  userId: string;
  tenantId: string;
  spaceId: string | null;
  permissions: string[];
  roles: string[];
}

export interface ShiftyTenantContext {
  id: string;
}

export interface ShiftySpaceContext {
  id: string;
  tenantId: string;
}

/** Minimal request shape the handlers actually consume (headers + async body chunks). */
export interface ShiftyHttpRequest {
  headers: Record<string, string | string[] | undefined>;
  [Symbol.asyncIterator](): AsyncIterator<unknown>;
}

export interface ShiftyParsedUrl {
  pathname: string;
  query?: Record<string, string | string[] | undefined>;
}

/** Mutable per-request context populated by the middlewares. */
export interface ShiftyRequestContext {
  requestId?: string;
  tenantId?: string;
  spaceId?: string | null;
  auth?: ShiftyAuthContext;
  tenant?: ShiftyTenantContext;
  space?: ShiftySpaceContext;
  idempotencyKey?: string;
  idempotencyReplay?: boolean;
  cachedResponse?: unknown;
  logger?: ShiftyLogger;
}

export type ShiftyRouteHandler = (
  req: ShiftyHttpRequest,
  res: unknown,
  parsedUrl: ShiftyParsedUrl,
  context: ShiftyRequestContext,
) => Promise<ShiftyRouteResult>;

export type ShiftyMiddlewareHandler = (
  req: ShiftyHttpRequest,
  res: unknown,
  parsedUrl: ShiftyParsedUrl,
  context: ShiftyRequestContext,
) => Promise<boolean | LoadedMiddlewareRejection>;

export interface ShiftyRouteResult {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8" } as const;

export function headerValue(req: ShiftyHttpRequest, name: string): string {
  const value = req.headers[name];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export function queryValue(parsedUrl: ShiftyParsedUrl, name: string): string | undefined {
  const value = parsedUrl.query?.[name];
  if (Array.isArray(value)) return value[0];
  return value;
}

export async function readBodyText(req: ShiftyHttpRequest): Promise<string> {
  let body = "";
  for await (const chunk of req) {
    body += String(chunk);
  }
  return body;
}

/** Parse JSON body; throws SyntaxError (callers reproducing former no-catch routes let it propagate). */
export function parseJsonBody<T>(text: string): T {
  return (text ? JSON.parse(text) : {}) as T;
}

export function toFlowContext(context: ShiftyRequestContext, fallbackIdempotencyKey?: string): ShiftyFlowContext {
  return {
    tenantId: context.tenantId,
    spaceId: context.spaceId ?? null,
    userId: context.auth?.userId,
    idempotencyKey: context.idempotencyKey || fallbackIdempotencyKey,
    idempotencyReplay: context.idempotencyReplay,
    cachedResponse: context.cachedResponse,
  };
}

/**
 * Last-but-one path segment — the `:id` in `/payment-intents/:id/<action>`
 * and `/refunds/:id/retry`. (Former authorize/capture/confirm/cancel
 * handlers used `.pop()`, i.e. the action name itself: always 404. Fixed
 * during extraction; see migration report.)
 */
export function paymentIntentIdFromPath(parsedUrl: ShiftyParsedUrl): string {
  const parts = parsedUrl.pathname.split("/");
  return parts[parts.length - 2] ?? "";
}

export function resourceIdFromPath(parsedUrl: ShiftyParsedUrl): string {
  const parts = parsedUrl.pathname.split("/");
  return parts[parts.length - 1] ?? "";
}

/** Owner params from `/wallets/:ownerType/:ownerId[/<action>]`. */
export function walletOwnerFromPath(parsedUrl: ShiftyParsedUrl, withAction: boolean): { ownerType: string; ownerId: string } {
  const parts = parsedUrl.pathname.split("/");
  if (withAction) {
    return { ownerType: parts[parts.length - 3] ?? "", ownerId: parts[parts.length - 2] ?? "" };
  }
  return { ownerType: parts[parts.length - 2] ?? "", ownerId: parts[parts.length - 1] ?? "" };
}

export function successResult(
  status: number,
  data: unknown,
  context: ShiftyRequestContext,
  extraHeaders: Record<string, string> = {},
): ShiftyRouteResult {
  return {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
    body: JSON.stringify({
      data,
      meta: { requestId: context.requestId, timestamp: new Date().toISOString() },
    }),
  };
}

export function paginatedResult(
  page: unknown[],
  pagination: { cursor: string | null; hasMore: boolean; limit: number },
  context: ShiftyRequestContext,
): ShiftyRouteResult {
  return {
    status: 200,
    headers: { ...JSON_HEADERS },
    body: JSON.stringify({
      data: page,
      meta: {
        requestId: context.requestId,
        timestamp: new Date().toISOString(),
        pagination,
      },
    }),
  };
}

export function errorResult(
  status: number,
  code: string,
  message: string,
  context: ShiftyRequestContext,
): ShiftyRouteResult {
  return {
    status,
    headers: { ...JSON_HEADERS },
    body: JSON.stringify({
      error: { code, message, requestId: context.requestId, timestamp: new Date().toISOString() },
    }),
  };
}

export function validationError(message: string, context: ShiftyRequestContext): ShiftyRouteResult {
  return errorResult(400, "VALIDATION_ERROR", message, context);
}

/** Serialize a use-case outcome: replay, typed errors, or the success builder. */
export async function executeRoute<T>(
  context: ShiftyRequestContext,
  work: () => Promise<T>,
  onSuccess: (result: T) => ShiftyRouteResult,
  idempotencyKey?: string,
): Promise<ShiftyRouteResult> {
  try {
    const result = await work();
    return onSuccess(result);
  } catch (err) {
    if (err instanceof IdempotentReplayError) {
      return {
        status: 200,
        headers: {
          ...JSON_HEADERS,
          "Idempotency-Key": idempotencyKey ?? "",
          "X-Idempotency-Replay": "true",
        },
        body: JSON.stringify(err.cachedResult),
      };
    }
    if (err instanceof ShiftyUseCaseError) {
      return errorResult(err.status, err.code, err.message, context);
    }
    throw err;
  }
}

export function idempotencyHeaders(idempotencyKey: string | undefined): Record<string, string> {
  return { "Idempotency-Key": idempotencyKey ?? "" };
}
