/**
 * Test BAC Dependencies — Route handler checking dependencies
 */

export async function depsCheckGet(req, res, parsedUrl, context) {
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