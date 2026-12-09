import {
  createServerControl,
  startMosaix,
  withServerControl,
} from "@mosaix/server";
import { container } from "@mosaix/container";
import { createProjectShell } from "./shell/shell.js";
import { experienceResolver } from "./server/experience-bootstrap.js";

const logger = {
  info: (message: string, meta?: Record<string, unknown>) =>
    console.info(message, meta ?? ""),
  warn: (message: string, meta?: Record<string, unknown>) =>
    console.warn(message, meta ?? ""),
  error: (message: string, meta: Record<string, unknown>) =>
    console.error(message, meta),
  debug: (message: string, meta?: Record<string, unknown>) =>
    console.debug(message, meta ?? ""),
  child: () => logger,
};

const control = createServerControl();
const server = await startMosaix({
  shellModule: withServerControl(createProjectShell(), control),
  logger,
  container,
  experienceResolver,
});
control.bind({
  start: () => server.start(),
  stop: () => server.stop(),
  isRunning: () => server.getKernel().getServer().listening,
});

await server.start();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await server.stop();
    process.exit(0);
  });
}

// Arrêt propre demandé par le DevSupervisor (IPC) : sans cela, le port 3000
// reste tenu par un processus orphelin après un redémarrage du superviseur.
process.on("message", (message: unknown) => {
  if (
    typeof message === "object" &&
    message !== null &&
    (message as { type?: string }).type === "shutdown"
  ) {
    void server.stop().finally(() => process.exit(0));
  }
});
