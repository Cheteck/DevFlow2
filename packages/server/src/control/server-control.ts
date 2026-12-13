/**
 * @mosaix/server — Contrôleur de cycle de vie du serveur.
 *
 * Le contrôleur ne démarre jamais de processus : il délègue à un
 * `ServerLifecycle` injecté et expose des résultats HTTP-sérialisables.
 */

import { ConsoleLogger } from "@mosaix/core";
import {
  DEFAULT_SERVER_CONTROL_CONFIG,
  type ConfigureParams,
  type ControlResult,
  type ServerControlConfig,
  type ServerLifecycle,
  type ServerStatus,
} from "./types.js";
import {
  mergeConfig,
  validateConfigureParams,
  validateStartParams,
  validateStopParams,
} from "./validate.js";

const logger = new ConsoleLogger("warn", { component: "ServerControl" });

export interface ServerControl {
  /** Injecte le serveur à contrôler. Idempotent. */
  bind(lifecycle: ServerLifecycle): void;
  getSnapshot(): { status: ServerStatus; config: ServerControlConfig };
  start(input: unknown): Promise<ControlResult>;
  stop(input: unknown): Promise<ControlResult>;
  configure(input: unknown): Promise<ControlResult>;
}

function error(statusCode: number, code: string, message: string, details?: readonly string[]): ControlResult {
  return { statusCode, body: { success: false, error: { code, message, details } } };
}

function describeError(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function createServerControl(initialConfig: Partial<ServerControlConfig> = {}): ServerControl {
  let config: ServerControlConfig = { ...DEFAULT_SERVER_CONTROL_CONFIG, ...initialConfig };
  let lifecycle: ServerLifecycle | undefined;
  let status: ServerStatus = "stopped";
  let restartRequired = false;

  const observeStatus = (): ServerStatus => {
    if (status === "starting" || status === "stopping") return status;
    const running = lifecycle?.isRunning?.();
    return typeof running === "boolean" ? (running ? "running" : "stopped") : status;
  };

  const success = (
    action: "start" | "stop" | "configure",
    message: string,
    details?: Readonly<Record<string, unknown>>,
    afterResponse?: () => Promise<void>,
  ): ControlResult => ({
    statusCode: 200,
    body: {
      success: true,
      action,
      status: observeStatus(),
      config,
      restartRequired,
      message,
      ...(details ? { details } : {}),
    },
    ...(afterResponse ? { afterResponse } : {}),
  });

  return {
    bind(nextLifecycle: ServerLifecycle): void {
      lifecycle = nextLifecycle;
    },

    getSnapshot(): { status: ServerStatus; config: ServerControlConfig } {
      return { status: observeStatus(), config };
    },

    async start(input: unknown): Promise<ControlResult> {
      const validation = validateStartParams(input);
      if (validation.errors.length > 0) {
        return error(400, "invalid-params", "Paramètres de démarrage invalides", validation.errors);
      }
      if (!lifecycle) return error(503, "not-bound", "Aucun serveur n'est lié au contrôleur");

      const patch: ConfigureParams = validation.value;
      if (patch.port !== undefined || patch.host !== undefined || patch.requestTimeoutMs !== undefined || patch.profile !== undefined) {
        config = mergeConfig(config, patch);
        restartRequired = true;
      }

      const current = observeStatus();
      if (current === "starting") return error(409, "already-starting", "Le serveur est en cours de démarrage");
      if (current === "running") return success("start", "Serveur déjà démarré");

      status = "starting";
      try {
        await lifecycle.start();
        status = "running";
        restartRequired = false;
        return success("start", "Serveur démarré");
      } catch (cause) {
        status = "stopped";
        return error(500, "start-failed", `Démarrage impossible : ${describeError(cause)}`);
      }
    },

    async stop(input: unknown): Promise<ControlResult> {
      const validation = validateStopParams(input);
      if (validation.errors.length > 0) {
        return error(400, "invalid-params", "Paramètres d'arrêt invalides", validation.errors);
      }
      if (!lifecycle) return error(503, "not-bound", "Aucun serveur n'est lié au contrôleur");
      const activeLifecycle = lifecycle;

      const current = observeStatus();
      if (current === "stopping") return error(409, "already-stopping", "Le serveur est en cours d'arrêt");
      if (current === "stopped") return success("stop", "Serveur déjà arrêté");

      const { graceful, timeoutMs } = validation.value;
      status = "stopping";
      return success(
        "stop",
        "Arrêt du serveur demandé",
        { graceful: graceful ?? true, timeoutMs: timeoutMs ?? null },
        async () => {
          try {
            await activeLifecycle.stop();
            status = "stopped";
          } catch (cause) {
            status = "running";
            // Le serveur reste joignable : l'échec est journalisé sans casser la réponse déjà envoyée.
            logger.error("[ServerControl] Échec de l'arrêt :", {
              error: describeError(cause),
            });
          }
        },
      );
    },

    async configure(input: unknown): Promise<ControlResult> {
      const validation = validateConfigureParams(input);
      if (validation.errors.length > 0 || Object.values(validation.value).every((v) => v === undefined)) {
        return error(400, "invalid-params", "Configuration invalide", validation.errors);
      }

      const patch: ConfigureParams = validation.value;
      const changesBinding =
        patch.port !== undefined || patch.host !== undefined || patch.requestTimeoutMs !== undefined;
      config = mergeConfig(config, patch);
      if (changesBinding && observeStatus() === "running") restartRequired = true;

      return success("configure", "Configuration enregistrée", {
        applied: Object.keys(patch).filter((key) => (patch as Record<string, unknown>)[key] !== undefined),
        note: changesBinding
          ? "Les paramètres de liaison sont appliqués au prochain démarrage effectif du kernel."
          : "Profil mis à jour.",
      });
    },
  };
}
