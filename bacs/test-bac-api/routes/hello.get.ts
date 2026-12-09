/**
 * Test BAC API - Route handlers
 */
import type { IncomingMessage } from "node:http";
import type { LoadedRouteResponse } from "@mosaix/contracts/bac";

export async function helloGet(
  _req: IncomingMessage,
  _res: LoadedRouteResponse,
  _parsedUrl: URL,
  context: { requestId: string },
) {
  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      message: "Hello from test-bac-api!",
      requestId: context.requestId,
      timestamp: new Date().toISOString(),
    }),
  };
}