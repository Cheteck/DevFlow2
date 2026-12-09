/**
 * Test BAC Dependencies - Route handler checking dependencies
 */
import type { IncomingMessage } from "node:http";
import type { LoadedRouteResponse } from "@mosaix/contracts/bac";

export async function depsCheckGet(
  _req: IncomingMessage,
  _res: LoadedRouteResponse,
  _parsedUrl: URL,
  context: { requestId: string; services?: { has(token: string): boolean } },
) {
  // Check if test-bac-api capability is available via container
  const hasTestApi = context.services?.has("test-api") ?? false;

  return {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      message: "Dependency check",
      hasTestApiCapability: hasTestApi,
      requestId: context.requestId,
      timestamp: new Date().toISOString(),
    }),
  };
}