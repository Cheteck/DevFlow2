/**
 * Test BAC API - Echo route handler
 */
import type { IncomingMessage } from "node:http";
import type { LoadedRouteResponse } from "@mosaix/contracts/bac";

export async function echoPost(
  req: IncomingMessage,
  _res: LoadedRouteResponse,
  _parsedUrl: URL,
  context: { requestId: string },
) {
  // Read body
  let body = "";
  for await (const chunk of req) {
    body += chunk;
  }
  let parsedBody;
  try {
    parsedBody = body ? JSON.parse(body) : {};
  } catch {
    parsedBody = { raw: body };
  }

  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      echo: parsedBody,
      method: req.method,
      requestId: context.requestId,
      timestamp: new Date().toISOString(),
    }),
  };
}