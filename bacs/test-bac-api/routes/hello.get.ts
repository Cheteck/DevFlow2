/**
 * Test BAC API — Route handlers
 */

export async function helloGet(req, res, parsedUrl, context) {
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