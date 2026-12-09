/**
 * @server/routes — Dedicated SSE Transport for Browser Reload Signals
 * Lightweight endpoint for hot-reload / live-reload during development.
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import { distributedEventBackplane } from "../../shell/event-backplane.js";

const RELOAD_EVENT_TYPE = "browser:reload";
const RELOAD_SSE_PATH = "/api/reload/sse";
export const RELOAD_CLIENT_PATH = "/__dev/reload-client.js";

/**
 * Reload endpoints are development tooling only (Lot 1B C2): fail-closed
 * unless NODE_ENV is explicitly "development". An absent or unrecognized
 * NODE_ENV disables every reload handler below, even though the main
 * dispatcher registers them unconditionally.
 */
export function isReloadEnabled(): boolean {
  return process.env.NODE_ENV === "development";
}

/** Dev-only browser client: subscribes to the reload SSE stream and reloads the page. */
export const RELOAD_CLIENT_SCRIPT = `(() => {
  if (typeof EventSource === "undefined") return;
  const source = new EventSource("${RELOAD_SSE_PATH}");
  source.addEventListener("${RELOAD_EVENT_TYPE}", (event) => {
    try {
      const payload = JSON.parse(event.data);
      if (payload && payload.type === "reload" && payload.reason !== "connected") {
        source.close();
        window.location.reload();
      }
    } catch {
      source.close();
      window.location.reload();
    }
  });
})();\n`;

const RELOAD_SCRIPT_TAG = `<script src="${RELOAD_CLIENT_PATH}" defer></script>`;

interface ReloadPayload {
  type: "reload";
  reason?: string;
  timestamp: number;
  source?: string;
}

/**
 * Registers the dedicated reload SSE endpoint.
 * Returns true if the request was handled.
 */
export function handleReloadSseRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
): boolean {
  if (!isReloadEnabled()) return false;
  const pathname = parsedUrl.pathname;

  if (pathname === RELOAD_SSE_PATH && req.method === "GET") {
    // SSE headers
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no", // Disable nginx buffering if behind proxy
    });

    // Send initial connection event
    const welcomePayload: ReloadPayload = {
      type: "reload",
      reason: "connected",
      timestamp: Date.now(),
      source: "server",
    };
    res.write(`event: ${RELOAD_EVENT_TYPE}\ndata: ${JSON.stringify(welcomePayload)}\n\n`);

    // Register client with the event backplane for reload events only
    const unsubscribe = distributedEventBackplane.registerSseClient(
      (event, data) => {
        // Only forward reload events to this dedicated connection
        if (event === RELOAD_EVENT_TYPE) {
          try {
            res.write(`event: ${event}\ndata: ${data}\n\n`);
          } catch {
            // Client disconnected, cleanup will happen on 'close'
          }
        }
      },
    );

    // Cleanup on client disconnect
    req.on("close", () => {
      unsubscribe();
    });

    return true;
  }

  return false;
}

/**
 * Broadcasts a browser reload signal to all connected SSE clients.
 * Can be called from anywhere with access to the distributedEventBackplane.
 */
export function broadcastReloadSignal(
  reason: string = "code-change",
  source: string = "dev-server",
): void {
  const payload: ReloadPayload = {
    type: "reload",
    reason,
    timestamp: Date.now(),
    source,
  };

  distributedEventBackplane.publish(RELOAD_EVENT_TYPE, JSON.stringify(payload));
}

/**
 * Express-style middleware for manual reload trigger (e.g., from file watcher).
 * POST /api/reload/trigger with { reason?: string, source?: string }
 */
export async function handleReloadTriggerRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
): Promise<boolean> {
  if (!isReloadEnabled()) return false;
  const pathname = parsedUrl.pathname;

  if (pathname === "/api/reload/trigger" && req.method === "POST") {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
    }

    let reason = "manual";
    let source = "api";

    try {
      const parsed = JSON.parse(body);
      if (parsed.reason) reason = parsed.reason;
      if (parsed.source) source = parsed.source;
    } catch {
      // Ignore parse errors, use defaults
    }

    broadcastReloadSignal(reason, source);

    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ success: true, event: RELOAD_EVENT_TYPE, reason, source }));
    return true;
  }

  return false;
}

/** Serves the dev-only browser client used by injectReloadClient(). */
export function handleReloadClientScript(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
): boolean {
  if (!isReloadEnabled()) return false;
  if (parsedUrl.pathname !== RELOAD_CLIENT_PATH || req.method !== "GET") return false;
  res.writeHead(200, {
    "Content-Type": "application/javascript; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(RELOAD_CLIENT_SCRIPT);
  return true;
}

/** Injects the dev reload client into an HTML document, at most once. */
export function injectReloadClient(html: string): string {
  if (html.includes(RELOAD_SCRIPT_TAG)) return html;
  if (html.includes("</body>")) {
    return html.replace("</body>", `${RELOAD_SCRIPT_TAG}</body>`);
  }
  return `${html}${RELOAD_SCRIPT_TAG}`;
}