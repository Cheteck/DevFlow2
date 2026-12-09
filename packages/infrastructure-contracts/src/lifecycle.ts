/**
 * @mosaix/infrastructure-contracts — Lifecycle primitives.
 *
 * A lifecycle-aware component can be started and stopped by the runtime in a
 * deterministic order. `health()` is optional: only components holding live
 * resources (network connections, pools) are expected to implement it.
 */

export interface ComponentHealth {
  healthy: boolean;
  /** Human-readable detail (e.g. latency, connection state). */
  details?: Record<string, unknown>;
}

export interface Lifecycle {
  /** Acquire resources. Must be idempotent when called twice. */
  start?(): Promise<void> | void;
  /** Release resources. Must never throw for an already-stopped component. */
  stop?(): Promise<void> | void;
  /** Optional runtime probe. */
  health?(): ComponentHealth | Promise<ComponentHealth>;
}

export interface NamedLifecycle extends Lifecycle {
  readonly name: string;
}
