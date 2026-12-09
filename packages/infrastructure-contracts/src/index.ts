/**
 * @mosaix/infrastructure-contracts
 * Infrastructure composition contracts for MosaiX.
 *
 * This package is the stable vocabulary shared by the three actors of the
 * infrastructure plane:
 *   - Imperia (Control Plane): describes, validates and approves providers;
 *   - the composition root: resolves and instantiates adapters;
 *   - the adapter catalog: declares typed provider definitions.
 *
 * It is intentionally dependency-free (foundation layer): it references no
 * concrete port here. Typed per-family factories live in the runtime package,
 * which is allowed to depend on both ports and these contracts.
 */

export * from "./lifecycle.js";
export {
  LifecycleError,
  collectHealth,
  startWithRollback,
  stopAll,
  type LifecycleRunnerOptions,
} from "./lifecycle-runner.js";
export * from "./provider.js";
export * from "./configuration.js";
export * from "./secrets.js";
