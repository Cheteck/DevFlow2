/**
 * @mosaix/infrastructure-contracts — Configuration model (Desired / Active / Runtime).
 *
 * Three independent models must never be confused:
 *  - Desired: what an administrator wants (editable draft).
 *  - Active:  what has been validated and approved (immutable revision).
 *  - Runtime: what a given instance actually loaded (reported per instance).
 */
import type { ProviderFamily } from "./provider.js";

export interface ProviderSelection {
  /** Adapter id within the family, e.g. "redis". */
  provider: string;
  /** Provider-specific configuration (secrets as references, never plaintext). */
  config: Record<string, unknown>;
}

/** Active provider selection per family. */
export type PlatformProviders = Partial<Record<ProviderFamily, ProviderSelection>>;

export type ConfigurationState =
  | "draft"
  | "validated"
  | "testing"
  | "pending-approval"
  | "applying"
  | "active"
  | "rejected"
  | "failed"
  | "cancelled"
  | "rolled-back";

export interface InfrastructureRevision {
  id: string;
  /** Monotonic revision number. */
  version: number;
  createdAt: string;
  createdBy: string;
  state: ConfigurationState;
  providers: PlatformProviders;
}

export interface RuntimeConfiguration {
  revisionId: string;
  instanceId: string;
  activatedAt: string;
  status: "healthy" | "degraded" | "failed";
}

export interface PlatformConfigurationSnapshot {
  desired: InfrastructureRevision | null;
  active: InfrastructureRevision | null;
  runtime: RuntimeConfiguration[];
}

export interface DeploymentStrategy {
  mode: "rolling" | "canary" | "all-at-once" | "maintenance";
}

export interface ConfigurationDeploymentCommand {
  deploymentId: string;
  targetRevision: number;
  previousRevision: number | null;
  strategy: DeploymentStrategy["mode"];
  requestedAt: string;
}

export type DeploymentStatus =
  | "prepared"
  | "applying"
  | "active"
  | "failed"
  | "rolled-back";

export interface RuntimeDeploymentResult {
  runtimeId: string;
  deploymentId: string;
  revision: number;
  status: DeploymentStatus;
  errors?: string[];
}
