/**
 * @mosaix/server — Capability HTTP surface (ADR-0043, G3).
 *
 * Delegates an HTTP route to `RuntimeKernel.executeCapability()` through the
 * transport-neutral `CapabilitySurfaceAdapter`. The binding only:
 *
 *  1. matches method + path,
 *  2. builds the capability input from the request,
 *  3. resolves the authenticated principal and tenant from the host context,
 *  4. writes the normalized surface result.
 *
 * It never authorizes: the kernel decides (declared capability permissions +
 * `PermissionRegistry`). No `Guard`, no local permission table — that would be
 * the second authority ADR-0040/ADR-0043 forbid.
 */

import type { IncomingMessage } from "node:http";
import type { URL } from "node:url";
import {
  CapabilitySurfaceAdapter,
  type CapabilityExecutionDelegate,
  type CapabilitySurfaceRequest,
  type CapabilitySurfaceResult,
} from "@mosaix/core";

export type CapabilityHttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface CapabilityHttpRouteInput {
  readonly body: unknown;
  readonly params: Readonly<Record<string, string>>;
  readonly query: Readonly<Record<string, string>>;
  readonly url: URL;
}

export interface CapabilityHttpRoute {
  readonly method: CapabilityHttpMethod;
  /** Exact pathname or a RegExp; named groups and positional captures become params. */
  readonly path: string | RegExp;
  readonly capabilityId: string;
  /** Label forwarded to the kernel. Never an identity proof. */
  readonly callerApp: string;
  readonly buildInput: (request: CapabilityHttpRouteInput) => unknown;
}

export interface CapabilityHttpSurfaceOptions<TContext> {
  /** `kernel.executeCapability.bind(kernel)` — the single execution entry point. */
  readonly executeCapability: CapabilityExecutionDelegate;
  readonly routes: readonly CapabilityHttpRoute[];
  readonly resolveTenant: (
    context: TContext,
  ) => CapabilitySurfaceRequest["tenant"];
  readonly resolvePrincipal: (
    context: TContext,
  ) => CapabilitySurfaceRequest["principal"];
}

/** Structural response contract: the host may pass a real ServerResponse. */
export interface CapabilityHttpResponseLike {
  setHeader(name: string, value: string): void;
  writeHead(status: number, headers?: Record<string, string>): void;
  end(body?: unknown): void;
}

export type CapabilityHttpHandler<TContext> = (
  req: IncomingMessage,
  res: CapabilityHttpResponseLike,
  parsedUrl: URL,
  context: TContext,
) => Promise<boolean>;

export function createCapabilityHttpHandler<TContext>(
  options: CapabilityHttpSurfaceOptions<TContext>,
): CapabilityHttpHandler<TContext> {
  const adapter = new CapabilitySurfaceAdapter(options.executeCapability);

  return async (req, res, parsedUrl, context) => {
    const method = (req.method ?? "GET").toUpperCase() as CapabilityHttpMethod;
    for (const route of options.routes) {
      if (route.method !== method) continue;

      const params = matchPath(parsedUrl.pathname, route.path);
      if (!params) continue;

      const body = await readJsonBody(req);
      const input = route.buildInput({
        body,
        params,
        query: Object.fromEntries(parsedUrl.searchParams),
        url: parsedUrl,
      });

      const result = await adapter.execute({
        capabilityId: route.capabilityId,
        callerApp: route.callerApp,
        tenant: options.resolveTenant(context),
        principal: options.resolvePrincipal(context),
        input,
      });

      writeSurfaceResult(res, parsedUrl.pathname, result);
      return true;
    }

    return false;
  };
}

function matchPath(
  pathname: string,
  pattern: string | RegExp,
): Record<string, string> | null {
  if (typeof pattern === "string") {
    return pathname === pattern ? {} : null;
  }
  const match = pattern.exec(pathname);
  if (!match) return null;

  const params: Record<string, string> = {};
  if (match.groups) {
    for (const [name, value] of Object.entries(match.groups)) {
      if (value !== undefined) params[name] = value;
    }
  }
  match.slice(1).forEach((value, index) => {
    params[String(index)] = value ?? "";
  });
  return params;
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  if (req.method === "GET" || req.method === "DELETE") return Promise.resolve(undefined);

  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk: Buffer | string) => {
      raw += chunk.toString();
    });
    req.on("end", () => {
      if (!raw) return resolve(undefined);
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(undefined);
      }
    });
    req.on("error", () => resolve(undefined));
  });
}

function writeSurfaceResult(
  res: CapabilityHttpResponseLike,
  pathname: string,
  result: CapabilitySurfaceResult,
): void {
  if (result.ok) {
    if (result.value === undefined) {
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(result.status, {
      "Content-Type": "application/json; charset=utf-8",
    });
    res.end(JSON.stringify(result.value));
    return;
  }

  res.writeHead(result.status, {
    "Content-Type": "application/problem+json; charset=utf-8",
  });
  res.end(
    JSON.stringify({
      type: `https://mosaix.dev/problems/${(result.code ?? "execution-failed")
        .toLowerCase()
        .replaceAll("_", "-")}`,
      title: result.code ?? "EXECUTION_FAILED",
      status: result.status,
      detail: result.message ?? "Capability execution failed.",
      instance: pathname,
    }),
  );
}
