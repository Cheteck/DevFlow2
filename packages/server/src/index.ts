/** @mosaix/server — API publique du moteur HTTP MosaiX. */
export { createServer } from "./create-server.js";
export { startMosaix } from "./start-mosaix.js";
export { createCapabilityHttpHandler } from "./capability-http-surface.js";
export type {
  CapabilityHttpHandler,
  CapabilityHttpMethod,
  CapabilityHttpResponseLike,
  CapabilityHttpRoute,
  CapabilityHttpRouteInput,
  CapabilityHttpSurfaceOptions,
} from "./capability-http-surface.js";
export {
  applyCapabilityGrants,
  CapabilityGrantConfigError,
  loadCapabilityGrants,
  parseCapabilityGrants,
} from "./capability-grants.js";
export type {
  CapabilityGrant,
  CapabilityGrantSink,
} from "./capability-grants.js";
export type {
  CreateServerOptions,
  MosaixServer,
  ServerLogger,
} from "./create-server.js";
export type { StartMosaixOptions } from "./start-mosaix.js";
export * from "./services/index.js";
export * from "./control/index.js";
export type {
  AppConfig,
  ShellConfiguration,
  BacConfig,
  BacEntry,
  PluginConfigEntry,
  DevConfig,
  EnvConfig,
} from "./config-loader.js";
