/**
 * Test BAC Middleware — Custom middleware adding test header
 */

import type { MiddlewareContext, MiddlewareResponse, MiddlewareResult } from "@mosaix/contracts/bac";

export async function testHeader(
  context: MiddlewareContext,
  response: MiddlewareResponse,
  next: () => Promise<MiddlewareResult>,
) {
  // Add custom header
  response.headers["X-Test-BAC-Middleware"] = "test-bac-middleware-active";
  response.headers["X-Request-ID"] = context.requestId;
  
  return next();
}