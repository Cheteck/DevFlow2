/**
 * @mosaix/server — Routage HTTP du noyau (ADR-0040 U2).
 *
 * Module focalisé, sans dépendance à la configuration, aux BAC ou au chargeur
 * de plugins : il ne connaît que `ShellModule`, le registre de routes du
 * framework et le middleware pipeline. Cette séparation (SRP) le rend testable
 * sans booter l'application et prouve que le pipeline du moteur est
 * effectivement atteignable.
 *
 * Ordre de résolution :
 * 1. `/healthz` (vivant) — autorité du moteur ;
 * 2. `ShellModule.handleHttp` : `true` = traité, `false` = continuer ;
 * 3. `ShellModule.handleRequest` (fallback sans accès HTTP brut) ;
 * 4. registre de routes API du framework + middleware pipeline ;
 * 5. 404.
 */

import type * as http from "node:http";
import { apiRouteRegistry, type MiddlewarePipeline } from "@mosaix/api-runtime";
import type {
  CompositionContext,
  ExperienceResolverLike,
  ShellHttpContext,
  ShellModule,
  ShellRequestContext,
  ShellResponse,
} from "@mosaix/contracts";

export interface KernelRequestDeps {
  readonly shell: ShellModule;
  readonly apiRuntime: MiddlewarePipeline;
  readonly composition: CompositionContext;
  readonly experienceResolver?: ExperienceResolverLike;
  readonly bacInitContext: {
    readonly config?: unknown;
    readonly container?: unknown;
  };
}

export async function handleKernelRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  requestId: string,
  signal: AbortSignal,
  deps: KernelRequestDeps,
): Promise<void> {
  const url = new URL(req.url ?? "/", `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname;

  // 1. Health check (vivant) — autorité unique côté moteur.
  if (pathname === "/healthz") {
    writeResponse(res, {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ status: "ok" }),
    });
    return;
  }

  // 2. Contrat ShellModule.handleHttp : booléen explicite. Un Shell qui ne gère
  // pas la requête renvoie `false` et laisse le pipeline du moteur agir.
  // L'expérience est résolue UNE fois ici (M-007) : le Shell reçoit le résultat
  // discriminé (resolved/failed) ou rien si aucun résolveur n'est injecté —
  // jamais une seconde résolution dans le pipeline HTTP du Shell.
  if (deps.shell.handleHttp) {
    let experienceContext: ShellHttpContext["experience"];
    if (deps.experienceResolver) {
      try {
        const experience = await deps.experienceResolver.resolve({
          composition: deps.composition,
          pathname,
        });
        experienceContext = { state: "resolved", experience };
      } catch {
        experienceContext = { state: "failed" };
      }
    }
    const handled = await deps.shell.handleHttp(req, res, requestId, {
      composition: deps.composition,
      ...(experienceContext ? { experience: experienceContext } : {}),
    });
    if (handled || res.writableEnded || res.headersSent) return;
  }

  // 3. Shell haut niveau (runtimes sans accès HTTP brut).
  const shellContext: ShellRequestContext = {
    requestId,
    pathname,
    url,
    signal,
    composition: deps.composition,
    experience: deps.experienceResolver,
    request: req,
    response: res,
  };
  const shellResponse = await deps.shell.handleRequest(shellContext);
  // `writableEnded` reste faux tant qu'un stream (asset statique) n'a pas fini
  // d'être pompé : `headersSent` est la seule preuve fiable que la réponse est
  // déjà engagée par le Shell.
  if (res.writableEnded || res.headersSent) return;
  if (shellResponse) {
    writeResponse(res, shellResponse);
    return;
  }

  // 4. API routes via route registry with middleware pipeline
  if (pathname.startsWith("/api/")) {
    const apiContext = createApiContext(req, url, shellContext, deps.bacInitContext);

    // Selection then single execution: an entry with `match` is filtered
    // without running its handler (ADR-0040 - no double execution).
    const sharedResponse = createMiddlewareResponse();
    const mwResponse = await deps.apiRuntime.execute(
      apiContext,
      sharedResponse,
      async () => {
        for (const entry of apiRouteRegistry.getEntries()) {
          if (entry.match && !entry.match(req.method, pathname)) continue;
          const handled = await entry.handler(req, sharedResponse, url, apiContext);
          if (handled) return sharedResponse;
        }
        return apiNotFoundResponse(pathname);
      },
    );

    res.writeHead(mwResponse.status, mwResponse.headers);
    if (mwResponse.body !== undefined) res.end(mwResponse.body);
    else res.end();
    return;
  }

  // 5. Not found
  writeResponse(res, {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
    body: "Not Found",
  });
}

function apiNotFoundResponse(pathname: string) {
  return {
    status: 404,
    headers: { "Content-Type": "application/problem+json; charset=utf-8" },
    body: JSON.stringify({
      type: "https://mosaix.dev/problems/endpoint-not-found",
      title: "Endpoint Not Found",
      status: 404,
      detail: `La ressource d'API ${pathname} n'est pas définie.`,
      instance: pathname,
    }),
  };
}

function createApiContext(
  req: http.IncomingMessage,
  url: URL,
  shellContext: ShellRequestContext,
  initContext: KernelRequestDeps["bacInitContext"],
) {
  return {
    requestId: shellContext.requestId,
    method: req.method ?? "",
    pathname: url.pathname,
    url,
    headers: Object.fromEntries(
      Object.entries(req.headers).map(([name, value]) => [
        name,
        Array.isArray(value) ? value.join(", ") : value,
      ]),
    ),
    query: Object.fromEntries(url.searchParams),
    params: {},
    body: undefined,
    user: undefined,
    tenant: shellContext.composition.tenant,
    config: initContext.config as Record<string, unknown>,
    services: initContext.container as Record<string, unknown>,
    state: {},
    signal: shellContext.signal,
  };
}

function createMiddlewareResponse() {
  // Collecte la réponse sans écrire immédiatement ; l'appelant l'écrit ensuite
  // sur la vraie ServerResponse.
  const mwResponse = {
    status: 200,
    headers: {} as Record<string, string>,
    body: undefined as string | Uint8Array | ReadableStream | null | undefined,

    setHeader(name: string, value: string) {
      mwResponse.headers[name] = value;
    },
    writeHead(status: number, headers?: Record<string, string>) {
      mwResponse.status = status;
      if (headers) Object.assign(mwResponse.headers, headers);
    },
    end(body?: string | Uint8Array | ReadableStream | null) {
      mwResponse.body = body;
    },
    getHeader(name: string) {
      return mwResponse.headers[name];
    },
    hasHeader(name: string) {
      return name in mwResponse.headers;
    },
    removeHeader(name: string) {
      delete mwResponse.headers[name];
    },
  };

  return mwResponse;
}

function writeResponse(res: http.ServerResponse, response: ShellResponse) {
  // Une réponse déjà engagée (stream d'asset statique, handler natif) ne peut
  // plus recevoir d'en-têtes : écrire ici lèverait ERR_HTTP_HEADERS_SENT.
  if (res.headersSent || res.writableEnded) return;
  if (response.headers) {
    for (const [name, value] of Object.entries(response.headers)) {
      res.setHeader(name, value);
    }
  }
  res.writeHead(response.status);
  res.end(response.body);
}
