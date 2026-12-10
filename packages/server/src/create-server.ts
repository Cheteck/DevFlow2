/**
 * @mosaix/server — Orchestrateur HTTP.
 *
 * Ne connaît que ShellModule (contrat public). Le Shell est fourni par le
 * projet ; le moteur ne l'importe jamais directement.
 *
 * ADR-0040 U1 — `createServer` ne réimplémente plus le routage : il délègue au
 * même `handleKernelRequest` que `startMosaix`. Une seule autorité pour
 * `/healthz`, le request-id, le timeout, les en-têtes de sécurité et la
 * résolution des routes API ; plus de faux `ServerResponse` ni de faux
 * `ApiContext`.
 */

import { MiddlewarePipeline } from "@mosaix/api-runtime";
import type { CompositionContext, ShellModule } from "@mosaix/contracts";
import { createServerKernel, type ServerKernel } from "@mosaix/http";
import { handleKernelRequest } from "./kernel-request.js";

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

/**
 * @deprecated No production caller — use `startMosaix` via `src/start.ts`
 * (`pnpm start`) instead. Kept for API compatibility only.
 */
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

  kernel.onRequest((req, res, requestId, signal) =>
    handleKernelRequest(req, res, requestId, signal, {
      shell: options.shell,
      apiRuntime,
      composition: options.composition ?? { tenant: { id: "local" } },
      bacInitContext: {
        config: (options.apiContext ?? {}) as Record<string, unknown>,
        container: {},
      },
    }),
  );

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
