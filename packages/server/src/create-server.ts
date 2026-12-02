/**
 * @mosaix/server — Orchestrateur HTTP.
 *
 * Ne connaît que ShellModule (contrat public). Le Shell est fourni par le
 * projet ; le moteur ne l'importe jamais directement.
 */

import { MiddlewarePipeline } from "@mosaix/api-runtime";
import type {
  CompositionContext,
  ShellModule,
  ShellRequestContext,
  ShellResponse,
} from "@mosaix/contracts";
import { createServerKernel, type ServerKernel } from "@mosaix/http";

export interface ServerLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta: Record<string, unknown>): void;
}

export interface CreateServerOptions {
  readonly port: number;
  readonly host?: string;
  readonly shell: ShellModule;
  readonly apiRuntime?: MiddlewarePipeline;
  readonly apiContext?: unknown;
  readonly composition?: CompositionContext;
  readonly logger?: ServerLogger;
  readonly requestTimeoutMs?: number;
}

export interface MosaixServer {
  start(): Promise<void>;
  stop(): Promise<void>;
  getKernel(): ServerKernel;
}

export function createServer(options: CreateServerOptions): MosaixServer {
  const apiRuntime = options.apiRuntime ?? new MiddlewarePipeline();
  const kernel = createServerKernel(
    {
      port: options.port,
      host: options.host ?? "0.0.0.0",
      requestTimeoutMs: options.requestTimeoutMs ?? 30_000,
    },
    options.logger
      ? { info: (m, meta) => options.logger!.info(m, meta), error: (m, meta) => options.logger!.error(m, meta) }
      : undefined,
  );

  kernel.onRequest(async (req, res, requestId, signal) => {
    const url = new URL(req.url ?? "/", "http://localhost");

    if (url.pathname === "/healthz") {
      writeResponse(res, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ status: "ok" }) });
      return;
    }

    // Délégation HTTP brute : le Shell du projet possède le pipeline complet.
    if (options.shell.handleHttp) {
      const handled = await options.shell.handleHttp(req, res, requestId);
      if (handled) return;
    }

    const context: ShellRequestContext = {
      requestId,
      pathname: url.pathname,
      url,
      signal,
      composition: options.composition ?? { tenant: { id: "local" } },
    };

    const shellResponse = await options.shell.handleRequest(context);
    if (shellResponse) {
      writeResponse(res, shellResponse);
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      const apiContext = createApiContext(req, res, url, options.apiContext ?? {});
      await apiRuntime.execute(apiContext, createResponse(res), async () => {
        const fallbackResponse = { 
          status: 404, 
          headers: { "Content-Type": "application/problem+json; charset=utf-8" }, 
          body: JSON.stringify({
            type: "https://mosaix.dev/problems/endpoint-not-found",
            title: "Endpoint Not Found",
            status: 404,
            detail: `La ressource d'API ${url.pathname} n'est pas définie.`,
            instance: url.pathname,
          })
        };
        writeResponse(res, fallbackResponse);
        return fallbackResponse;
      });
      return;
    }

    writeResponse(res, { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" }, body: "Not Found" });
  });

  let started = false;
  return {
    async start(): Promise<void> {
      if (started) return;
      await options.shell.initialize?.();
      await kernel.start();
      started = true;
    },
    async stop(): Promise<void> {
      if (!started) return;
      await kernel.stop();
      await options.shell.shutdown?.();
      started = false;
    },
    getKernel(): ServerKernel {
      return kernel;
    },
  };
}

function writeResponse(
  res: import("node:http").ServerResponse,
  response: ShellResponse,
): void {
  if (response.headers) {
    for (const [name, value] of Object.entries(response.headers)) {
      res.setHeader(name, value);
    }
  }
  res.writeHead(response.status);
  res.end(response.body);
}

function createApiContext(req: any, res: any, url: URL, apiContext: unknown) {
  return {
    requestId: crypto.randomUUID(),
    method: req.method,
    pathname: url.pathname,
    url,
    headers: req.headers,
    query: Object.fromEntries(url.searchParams),
    params: {},
    body: undefined,
    user: undefined,
    tenant: { id: "local" },
    config: apiContext as Record<string, unknown>,
    services: {},
    state: {},
    signal: new AbortSignal(),
  };
}

function createResponse(res: any) {
  return {
    status: 200,
    headers: {} as Record<string, string>,
    body: undefined,
    setHeader(name: string, value: string) { this.headers[name] = value; },
    writeHead(status: number) { this.status = status; },
    end(body?: any) { this.body = body; },
  };
}
