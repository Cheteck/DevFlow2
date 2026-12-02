/**
 * Test BAC Middleware — Custom middleware adding test header
 */

export async function testHeader(context, response, next) {
  // Add custom header
  response.headers["X-Test-BAC-Middleware"] = "test-bac-middleware-active";
  response.headers["X-Request-ID"] = context.requestId;
  
  return next();
}