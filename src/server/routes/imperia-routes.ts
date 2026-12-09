/**
 * @server/routes — Imperia governance API surface.
 *
 * Exposes the controller owned by `@ijideals/imperia` under `/api/imperia/*`
 * without importing its internals: the controller instance is provided by the
 * BAC's public composition root (see `src/server/imperia-api-wiring.ts`).
 *
 * The shell forwards the resolved session as the request principal so the
 * controller's own `adminPolicy` evaluation sees the caller's role. A route
 * level guard additionally refuses every endpoint to non-admins: these are
 * platform administration routes, not end-user APIs.
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import type { HttpRequest, HttpResponse } from "@mosaix/http";
import type { UserProfile } from "../../shell/profiles.js";
import type { ImperiaGovernanceController } from "../../../apps/imperia/src/composition-root.js";
import { readLimitedJson } from "../utils/safe-body-parser.js";

export interface ImperiaRouteDeps {
  currentUser: UserProfile;
  tenantId?: string;
  controller: ImperiaGovernanceController;
}

function isImperiaAdmin(user: UserProfile): boolean {
  return (
    user.role === "admin" ||
    user.permissions.includes("imperia:governance:manage:platform")
  );
}

function sendJson(res: http.ServerResponse, response: HttpResponse): void {
  const headers: Record<string, string | number> = {
    "Content-Type": "application/json; charset=utf-8",
    ...(response.headers ?? {}),
  };
  const data =
    response.body === undefined
      ? ""
      : JSON.stringify(response.body);
  headers["Content-Length"] = Buffer.byteLength(data, "utf-8");
  res.writeHead(response.statusCode, headers);
  res.end(data);
}

async function toHttpRequest(
  req: http.IncomingMessage,
  parsedUrl: URL,
  deps: ImperiaRouteDeps,
): Promise<HttpRequest> {
  const method = req.method ?? "GET";
  const body =
    method === "GET" || method === "HEAD"
      ? undefined
      : await readLimitedJson(req).catch(() => undefined);

  return {
    method,
    path: parsedUrl.pathname,
    headers: req.headers as Record<string, string>,
    query: Object.fromEntries(parsedUrl.searchParams),
    params: {},
    body,
    principal: {
      sub: deps.currentUser.id,
      tenantId: deps.tenantId ?? "default",
      roles: [deps.currentUser.role],
      permissions: deps.currentUser.permissions,
    },
  };
}

/**
 * Dispatches one `/api/imperia/*` request.
 * Returns `false` when the path is not an Imperia endpoint so the registry can
 * continue with the next handler.
 */
export async function handleImperiaRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: ImperiaRouteDeps,
): Promise<boolean> {
  const path = parsedUrl.pathname;
  if (!path.startsWith("/api/imperia/")) {
    return false;
  }

  if (!isImperiaAdmin(deps.currentUser)) {
    sendJson(res, {
      statusCode: 403,
      body: {
        error:
          "Forbidden: rôle administrateur plateforme requis pour la gouvernance Imperia.",
      },
    });
    return true;
  }

  const httpReq = await toHttpRequest(req, parsedUrl, deps);
  const method = httpReq.method;
  const controller = deps.controller;

  try {
    let response: HttpResponse | null = null;

    if (method === "GET" && path === "/api/imperia/health") {
      response = await controller.getHealth(httpReq);
    } else if (method === "GET" && path === "/api/imperia/topology") {
      response = await controller.getTopologySummary(httpReq);
    } else if (method === "GET" && path === "/api/imperia/policies") {
      response = await controller.listPolicies(httpReq);
    } else if (method === "POST" && path === "/api/imperia/policies") {
      response = await controller.createPolicy(httpReq);
    } else if (method === "GET" && path === "/api/imperia/settings") {
      response = httpReq.query?.["category"]
        ? await controller.getSettingsByCategory(httpReq)
        : await controller.listSettings(httpReq);
    } else if (method === "PUT" && path === "/api/imperia/settings") {
      response = await controller.updateSetting(httpReq);
    } else if (method === "POST" && path === "/api/imperia/settings/batch") {
      response = await controller.updateBatchSettings(httpReq);
    } else if (method === "GET" && path === "/api/imperia/audit-logs") {
      response = await controller.listAuditLogs(httpReq);
    } else if (method === "GET" && path === "/api/imperia/dlq") {
      response = await controller.listDLQItems(httpReq);
    } else if (method === "POST" && path === "/api/imperia/dlq/replay") {
      response = await controller.replayDLQItem(httpReq);
    } else if (method === "GET" && path === "/api/imperia/circuit-breakers") {
      response = await controller.listCircuitBreakers(httpReq);
    } else if (
      method === "POST" &&
      path === "/api/imperia/circuit-breakers/reset"
    ) {
      response = await controller.resetCircuitBreaker(httpReq);
    } else if (method === "GET" && path === "/api/imperia/migrations/status") {
      response = await controller.listMigrations(httpReq);
    } else if (
      method === "POST" &&
      path === "/api/imperia/migrations/preview"
    ) {
      response = await controller.previewMigrationSQL(httpReq);
    } else if (method === "GET" && path === "/api/imperia/feature-flags") {
      response = await controller.listFeatureFlags(httpReq);
    } else if (method === "POST" && path === "/api/imperia/feature-flags") {
      response = await controller.setFeatureFlag(httpReq);
    } else if (
      method === "POST" &&
      path === "/api/imperia/feature-flags/toggle"
    ) {
      response = await controller.toggleFeatureFlag(httpReq);
    }

    if (!response) {
      return false;
    }
    sendJson(res, response);
    return true;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    sendJson(res, {
      statusCode: 500,
      body: { error: message },
    });
    return true;
  }
}
