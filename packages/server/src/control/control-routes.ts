/**
 * @mosaix/server — Routes HTTP du plan de contrôle du serveur.
 *
 * Trois endpoints : POST /api/server/start, POST /api/server/stop,
 * PUT /api/server/config. Handlers purs : aucune dépendance au Shell.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { ConsoleLogger } from "@mosaix/core";
import type { ControlAction, ControlBody, ControlResult } from "./types.js";
import type { ServerControl } from "./server-control.js";

const logger = new ConsoleLogger("warn", { component: "ServerControl" });

const MAX_BODY_BYTES = 8_192;
const JSON_HEADERS: Readonly<Record<string, string>> = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

interface Endpoint {
  readonly action: ControlAction;
  readonly method: string;
  readonly path: string;
}

const ENDPOINTS: readonly Endpoint[] = [
  { action: "start", method: "POST", path: "/api/server/start" },
  { action: "stop", method: "POST", path: "/api/server/stop" },
  { action: "configure", method: "PUT", path: "/api/server/config" },
];

/** Seules les connexions locales peuvent piloter le serveur (MVP). */
export function isLoopbackAddress(remoteAddress: string | undefined): boolean {
  if (!remoteAddress) return false;
  const address = remoteAddress.replace(/^::ffff:/, "");
  return address === "127.0.0.1" || address === "::1" || address === "localhost";
}

function writeJson(res: ServerResponse, statusCode: number, body: ControlBody): void {
  res.writeHead(statusCode, JSON_HEADERS);
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<{ input: unknown; error?: string }> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > MAX_BODY_BYTES) return { input: undefined, error: "Corps JSON trop volumineux (8 Ko max)" };
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return { input: undefined };
  try {
    return { input: JSON.parse(text) as unknown };
  } catch {
    return { input: undefined, error: "Corps JSON invalide" };
  }
}

/**
 * Traite une requête de contrôle. Retourne false si le chemin ne concerne pas
 * ce plan de contrôle, pour laisser le Shell du projet continuer son pipeline.
 */
export async function handleControlRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  control: ServerControl,
): Promise<boolean> {
  const endpoint = ENDPOINTS.find((item) => item.path === url.pathname);
  if (!endpoint) return false;

  if (!isLoopbackAddress(req.socket?.remoteAddress)) {
    writeJson(res, 403, {
      success: false,
      error: {
        code: "forbidden",
        message: "Les endpoints de contrôle sont réservés aux connexions loopback",
      },
    });
    return true;
  }

  const method = req.method ?? "GET";
  if (method !== endpoint.method) {
    res.setHeader("Allow", endpoint.method);
    writeJson(res, 405, {
      success: false,
      error: { code: "method-not-allowed", message: `${endpoint.path} accepte uniquement ${endpoint.method}` },
    });
    return true;
  }

  const { input, error: bodyError } = await readJsonBody(req);
  if (bodyError) {
    writeJson(res, 400, {
      success: false,
      error: { code: "invalid-body", message: bodyError },
    });
    return true;
  }

  let result: ControlResult;
  try {
    result = await control[endpoint.action](input);
  } catch (cause) {
    result = {
      statusCode: 500,
      body: {
        success: false,
        error: {
          code: "internal-error",
          message: cause instanceof Error ? cause.message : String(cause),
        },
      },
    };
  }

  if (result.afterResponse) {
    res.once("finish", () => {
      void result.afterResponse!().catch((cause: unknown) => {
        logger.error("[ServerControl] Action post-réponse échouée :", {
          error: cause instanceof Error ? cause.message : String(cause),
        });
      });
    });
  }
  writeJson(res, result.statusCode, result.body);
  return true;
}
