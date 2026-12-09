/**
 * @server — MCP gateway composition helpers.
 *
 * Container creation lives here (composition root) so route builders
 * receive ready containers instead of instantiating their own. Each BAC
 * client gets a FRESH container: providers register overlapping tokens
 * and must stay isolated per client, exactly as before.
 */
import type { Container } from "@mosaix/sdk";

/** Creates one fresh DI container for a single MCP BAC client wiring. */
export async function createMcpClientContainer(): Promise<Container> {
  const { Container: ContainerImpl } = await import("@mosaix/sdk");
  return new ContainerImpl();
}
