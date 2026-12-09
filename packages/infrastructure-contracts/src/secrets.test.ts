/**
 * @mosaix/infrastructure-contracts — secret reference guards and errors.
 *
 * Pins the executable surface of the secrets contract: reference shape
 * detection and a typed resolution error that never embeds a secret value.
 */
import { describe, expect, it } from "vitest";
import { SecretResolutionError, isSecretReference } from "./secrets.js";

describe("isSecretReference", () => {
  it("accepts a well-formed reference", () => {
    expect(isSecretReference({ type: "secret-reference", ref: "db/main/password" })).toBe(true);
  });

  it("rejects non-objects and malformed shapes", () => {
    expect(isSecretReference(null)).toBe(false);
    expect(isSecretReference("db/main/password")).toBe(false);
    expect(isSecretReference({ ref: "db/main/password" })).toBe(false);
    expect(isSecretReference({ type: "other", ref: "db/main/password" })).toBe(false);
    expect(isSecretReference({ type: "secret-reference" })).toBe(false);
    expect(isSecretReference({ type: "secret-reference", ref: 42 })).toBe(false);
  });
});

describe("SecretResolutionError", () => {
  it("names the reference and preserves the cause without leaking values", () => {
    const cause = new Error("vault unreachable");
    const error = new SecretResolutionError("db/main/password", cause);

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("SecretResolutionError");
    expect(error.reference).toBe("db/main/password");
    expect(error.message).toContain("db/main/password");
    expect(error.cause).toBe(cause);
  });

  it("works without a cause", () => {
    const error = new SecretResolutionError("db/main/password");
    expect(error.cause).toBeUndefined();
  });
});
