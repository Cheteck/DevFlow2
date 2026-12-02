/**
 * @mosaix/server — Types du plan de contrôle HTTP du serveur.
 *
 * Ces types sont indépendants du kernel : le contrôleur reçoit un adaptateur
 * `ServerLifecycle` injecté (DIP) et ne connaît aucune implémentation concrète.
 */

export type ServerStatus = "stopped" | "starting" | "running" | "stopping";
export type ServerProfile = "dev" | "production";

export interface ServerControlConfig {
  readonly port: number;
  readonly host: string;
  readonly requestTimeoutMs: number;
  readonly profile: ServerProfile;
}

export const DEFAULT_SERVER_CONTROL_CONFIG: ServerControlConfig = {
  port: 3000,
  host: "0.0.0.0",
  requestTimeoutMs: 30_000,
  profile: "dev",
};

/** Contrat minimal attendu du serveur contrôlé (injecté au bind). */
export interface ServerLifecycle {
  start(): Promise<void>;
  stop(): Promise<void>;
  isRunning?(): boolean;
}

export interface StartParams {
  readonly profile?: ServerProfile;
  readonly port?: number;
  readonly host?: string;
  readonly requestTimeoutMs?: number;
}

export interface StopParams {
  readonly graceful?: boolean;
  readonly timeoutMs?: number;
}

export interface ConfigureParams extends StartParams {}

export type ControlAction = "start" | "stop" | "configure";

export interface ControlSuccessBody {
  readonly success: true;
  readonly action: ControlAction;
  readonly status: ServerStatus;
  readonly config: ServerControlConfig;
  readonly restartRequired: boolean;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export interface ControlErrorBody {
  readonly success: false;
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: readonly string[];
  };
}

export type ControlBody = ControlSuccessBody | ControlErrorBody;

export interface ControlResult {
  readonly statusCode: number;
  readonly body: ControlBody;
  /** Action différée jusqu'à la fin de la réponse (évite de couper le flux HTTP). */
  readonly afterResponse?: () => Promise<void>;
}
