/**
 * @mosaix/server — Décorateur ShellModule pour le plan de contrôle.
 *
 * OCP : aucun changement du kernel ni du Shell du projet. Le décorateur
 * intercepte uniquement `/api/server/*` avant la délégation au Shell.
 */

import type { ShellModule, ShellRequestContext, ShellResponse } from "@mosaix/contracts";
import { handleControlRequest } from "./control-routes.js";
import type { ServerControl } from "./server-control.js";

export function withServerControl(shell: ShellModule, control: ServerControl): ShellModule {
  return {
    async initialize(): Promise<void> {
      await shell.initialize?.();
    },

    async handleHttp(request, response, requestId): Promise<boolean> {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (url.pathname.startsWith("/api/server/")) {
        return handleControlRequest(request, response, url, control);
      }
      return shell.handleHttp ? shell.handleHttp(request, response, requestId) : false;
    },

    async handleRequest(context: ShellRequestContext): Promise<ShellResponse | null> {
      return shell.handleRequest(context);
    },

    async shutdown(): Promise<void> {
      await shell.shutdown?.();
    },
  };
}
