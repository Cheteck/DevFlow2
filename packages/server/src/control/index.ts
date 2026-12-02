/** @mosaix/server — API publique du plan de contrôle HTTP. */
export { createServerControl } from "./server-control.js";
export type { ServerControl } from "./server-control.js";
export { withServerControl } from "./with-server-control.js";
export { handleControlRequest, isLoopbackAddress } from "./control-routes.js";
export {
  validateConfigureParams,
  validateStartParams,
  validateStopParams,
  mergeConfig,
} from "./validate.js";
export type {
  ConfigureParams,
  ControlAction,
  ControlBody,
  ControlErrorBody,
  ControlResult,
  ControlSuccessBody,
  ServerControlConfig,
  ServerLifecycle,
  ServerProfile,
  ServerStatus,
  StartParams,
  StopParams,
} from "./types.js";
export { DEFAULT_SERVER_CONTROL_CONFIG } from "./types.js";
