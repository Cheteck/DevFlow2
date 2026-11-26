import { createServerKernel } from "@mosaix/http";
import { appConfig, shellConfiguration, logger, PORT, app, container } from "./shell/boot.js";
import { BacRuntime, registerBacLoader } from "@mosaix/bac-runtime.js";
import { ApiRouteRegistry, systemRouteRegistry, dispatchApiRequest } from "@mosaix/api-runtime.js";
import { buildPrimaryNavViewModel, buildSecondaryNavViewModel } from "@mosaix/navigation.js";

// ─── Initialisation du framework MosaiX ──────────────────────────────
// Configuration et container déjà bootés dans boot.ts
// Enregistrement des BAC loaders (project-specific — must be provided)
// Exemple : registerBacLoader(runtime, "solara", async () => await import("../apps/solara/src/composition-root.js").then(m => m.createSolaraDescriptor()))

// ─── Création du serveur HTTP via @mosaix/http ──────────────────────
// Le kernel gère : timeout, headers de sécurité, validation du host, shutdown graceful
const serverKernel = createServerKernel(
    {
        port: PORT,
        host: "0.0.0.0",
        requestTimeoutMs: appConfig.platform.requestTimeoutMs,
        allowedHosts: [], // Project can configure allowed hosts
        csp: {}, // Project can configure CSP
        debug: false,
    },
    {
        error: (msg, meta) => {
            logger.error("[ServerKernel]", { msg, meta });
        },
    },
);

// Enregistrement des handlers API et routes BAC
// System routes are already registered in api-dispatcher.ts via systemRouteRegistry.
// Here we add project-specific API handlers if needed.

// Start the server
await serverKernel.start();

// Log and keep process alive
logger.info(`MosaiX platform host listening on http://0.0.0.0:${PORT}`);

// Export useful types for the project composition root
export { appConfig, shellConfiguration, logger, PORT, app, container };
export type { FileShellConfigLoader };

// The server runs in the background; the process stays alive via the server.
// Project-specific route handlers can be registered via dispatchApiRequest, etc.