/**
 * @mosaix/server — Chargeur de ShellModule
 */

import { ConsoleLogger } from "@mosaix/core";
import type { ShellModule } from "@mosaix/contracts";

const logger = new ConsoleLogger("warn", { component: "ShellLoader" });

/** Charge le ShellModule depuis src/shell/shell.ts (convention) */
export async function loadShellModule(basePath: string): Promise<ShellModule> {
  const shellPath = `${basePath}/src/shell/shell.ts`;
  try {
    const mod = await import(shellPath);
    // Supporte export default, createProjectShell, ou ShellModule
    const factory = mod.default ?? mod.createProjectShell ?? mod.createShell ?? mod.ShellModule;
    if (!factory) {
      throw new Error(`No ShellModule factory found in ${shellPath}`);
    }
    return typeof factory === "function" ? factory() : factory;
  } catch (err) {
    logger.warn(`[ShellLoader] Could not load shell from ${shellPath}, using fallback:`, {
      error: err instanceof Error ? err.message : String(err),
    });
    return createFallbackShell();
  }
}

/** Shell de secours minimal */
function createFallbackShell(): ShellModule {
  return {
    async handleRequest() {
      return {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
        body: `<!DOCTYPE html><html><head><title>MosaiX</title></head><body><h1>MosaiX Platform</h1><p>Shell not configured. Create src/shell/shell.ts</p></body></html>`,
      };
    },
  };
}