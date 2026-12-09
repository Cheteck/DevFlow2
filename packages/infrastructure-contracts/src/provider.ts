/**
 * @mosaix/infrastructure-contracts — Provider catalog model.
 *
 * A provider (adapter) declares its metadata, its configuration schema (used by
 * Imperia to render admin forms) and a typed factory that produces the port.
 * The catalog is descriptive: it never instantiates adapters itself, the
 * runtime calls `create()` after validation.
 */

/**
 * Families group **interchangeable operational providers**.
 * One active provider per family.
 *
 * Deliberately excluded (see `.project/constitution/code-organization.md`,
 * "Abstraction & ports"):
 *  - `clock`, `id`, `crypto`, `config`: native/injected capabilities, not
 *    operational providers. Wrapping them adds no substitutability.
 *  - `secrets`: bootstrap concern (`SecretResolver`), resolved before other
 *    providers; it cannot live in the same Desired catalog.
 */
export const PROVIDER_FAMILIES = [
  "logging",
  "cache",
  "storage",
  "database",
  "email",
  "sms",
  "events",
  "search",
  "feature-flags",
  "metrics",
  "tracing",
] as const;

export type ProviderFamily = (typeof PROVIDER_FAMILIES)[number];

export function isProviderFamily(value: unknown): value is ProviderFamily {
  return (
    typeof value === "string" &&
    (PROVIDER_FAMILIES as readonly string[]).includes(value)
  );
}

export type ConfigFieldType =
  | "string"
  | "number"
  | "boolean"
  | "select"
  | "secret-reference";

export interface ConfigField {
  key: string;
  label: string;
  type: ConfigFieldType;
  required?: boolean;
  default?: string | number | boolean;
  options?: Array<{ label: string; value: string }>;
  description?: string;
}

/** Lightweight, dependency-free description of a provider configuration. */
export interface ConfigSchema {
  fields: ConfigField[];
}

export interface ProviderRequirements {
  nodeVersion?: string;
  externalServices?: string[];
}

export interface ProviderLifecycleMeta {
  supportsHotReload: boolean;
  requiresRestart: boolean;
}

export interface AdapterMetadata {
  /** Adapter identifier, e.g. "postgres", "redis", "pino". */
  id: string;
  /** Capability family, e.g. "database", "cache". */
  family: ProviderFamily;
  version: string;
  displayName: string;
  /** Port contract versions this adapter satisfies. */
  supportedPortVersions: string[];
  /** Fine-grained capabilities advertised to the governance plane. */
  capabilities: string[];
  requirements: ProviderRequirements;
  lifecycle: ProviderLifecycleMeta;
}

/**
 * A provider definition binds a metadata record, a configuration schema and a
 * typed factory `TPort`. The type parameter is what guarantees, at compile
 * time, that the adapter returned by `create()` implements the expected port.
 */
export interface ProviderDefinition<TConfig, TPort> {
  readonly metadata: AdapterMetadata;
  readonly configSchema: ConfigSchema;
  /** Throws when the configuration is invalid. */
  validate?(config: TConfig): void | Promise<void>;
  /** Builds the adapter. Never called by the catalog itself. */
  create(config: TConfig): Promise<TPort>;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export interface AdapterCatalogPort {
  list(family?: ProviderFamily): Promise<AdapterMetadata[]>;
  get(family: ProviderFamily, adapterId: string): Promise<AdapterMetadata | null>;
}
