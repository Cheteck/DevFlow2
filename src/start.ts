import {
  createServerControl,
  startMosaix,
  withServerControl,
} from "@mosaix/server";
import { container } from "@mosaix/container";
import { createProjectShell } from "./shell/shell.js";
import {
  getBacsConfig,
  initializeShell,
} from "./shell/http-pipeline.js";
import { experienceResolver } from "./server/experience-bootstrap.js";
import {
  captureBacToggleLoadedBacs,
  reconcileActiveBacToggleAtBoot,
} from "./server/bac-toggle-physical.js";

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
// Initialisation explicite du Shell (M-006 Lot 1, ADR-0056 §Décision 1-2) :
// DB + garde migrations fail-fast AVANT startMosaix — importer le Shell ne
// monte plus rien. startMosaix seul (hôte tiers) reste un mode sans DB.
// M-006 Lot 2 (configuration unique) : l'instance retournée par
// initializeShell — même référence que celle des composants Shell — est
// transmise à startMosaix : shell.config.json n'est lu qu'une seule fois.
const shellConfiguration = await initializeShell();
// Lot dédup bacs.json (lecture unique, correction HOLD) : la BacConfig
// COMPLÈTE déjà lue une fois par initializeShell (readActivatedBacsConfig
// pour wireBacDescriptors) est transmise telle quelle à startMosaix —
// champs `config` par BAC, entrées désactivées et extensions conservés ;
// loadAllConfig ne relit plus config/bacs.json.
const server = await startMosaix({
  shellConfig: shellConfiguration,
  bacsConfig: getBacsConfig(),
  shellModule: withServerControl(createProjectShell(), control),
  logger,
  container,
  experienceResolver,
  // M-006 T2-2 lot B (flux d'instance exact) : capture de l'instance
  // BacRuntime unique portée par les résultats de discovery (posée sur le
  // coordinateur actif créé par initializeShell — aucun second BacRuntime),
  // puis réconciliation persisté vs monté AVANT kernel.start() (un échec
  // fait échouer le boot : aucun trafic sur état incohérent).
  onBacsLoaded: (results) => captureBacToggleLoadedBacs(results),
  onBeforeStart: async () => {
    await reconcileActiveBacToggleAtBoot();
  },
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
