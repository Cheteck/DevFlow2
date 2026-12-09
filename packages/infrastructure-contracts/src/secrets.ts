/**
 * @mosaix/infrastructure-contracts — Secret references.
 *
 * Configuration never carries a secret in plaintext. It carries an opaque
 * reference that the runtime resolves through its secret provider at
 * activation time. This keeps configuration revisions safe to persist, audit,
 * and roll back.
 */

export interface SecretReference {
  readonly type: "secret-reference";
  /** Opaque handle, e.g. "db/main/password" or "vault:kv/db#password". */
  readonly ref: string;
}

export function isSecretReference(value: unknown): value is SecretReference {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { type?: unknown }).type === "secret-reference" &&
    typeof (value as { ref?: unknown }).ref === "string"
  );
}

/**
 * Resolves opaque secret references. Implementations back this with the
 * configured `SecretsPort` adapter (environment, Vault, …).
 */
export interface SecretResolver {
  resolve(reference: SecretReference): Promise<string>;
}

/** Raised when a reference cannot be resolved. Never include the value. */
export class SecretResolutionError extends Error {
  constructor(readonly reference: string, cause?: unknown) {
    super(`Unable to resolve secret reference "${reference}"`);
    this.name = "SecretResolutionError";
    if (cause !== undefined) this.cause = cause;
  }
}
