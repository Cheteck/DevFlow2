/**
 * @mosaix/server — Unit tests for HTTP control parameter validation.
 *
 * Covers valid inputs, boundary values, malformed bodies, unknown keys and
 * non-mutating config merging. The validators are pure: no server is started.
 */

import { describe, expect, it } from "vitest";
import {
  mergeConfig,
  validateConfigureParams,
  validateStartParams,
  validateStopParams,
} from "../validate.js";
import { DEFAULT_SERVER_CONTROL_CONFIG } from "../types.js";

describe("validateStartParams", () => {
  it("accepts an absent, null or empty body as an empty patch", () => {
    for (const input of [undefined, null, ""]) {
      const result = validateStartParams(input);
      expect(result.errors).toEqual([]);
      expect(result.value).toEqual({
        profile: undefined,
        port: undefined,
        host: undefined,
        requestTimeoutMs: undefined,
      });
    }
  });

  it("accepts a fully valid payload", () => {
    const result = validateStartParams({
      profile: "production",
      port: 8080,
      host: "127.0.0.1",
      requestTimeoutMs: 1_000,
    });
    expect(result.errors).toEqual([]);
    expect(result.value).toEqual({
      profile: "production",
      port: 8080,
      host: "127.0.0.1",
      requestTimeoutMs: 1_000,
    });
  });

  it("accepts the documented boundaries (port 1..65535, timeout 100..300000)", () => {
    expect(validateStartParams({ port: 1, requestTimeoutMs: 100 }).errors).toEqual([]);
    expect(validateStartParams({ port: 65_535, requestTimeoutMs: 300_000 }).errors).toEqual([]);
  });

  it.each([
    [0, "port doit être un entier entre 1 et 65535"],
    [65_536, "port doit être un entier entre 1 et 65535"],
    [-1, "port doit être un entier entre 1 et 65535"],
    [1.5, "port doit être un entier entre 1 et 65535"],
    ["3000", "port doit être un entier entre 1 et 65535"],
    [Number.NaN, "port doit être un entier entre 1 et 65535"],
  ])("rejects invalid port %s", (port, message) => {
    const result = validateStartParams({ port });
    expect(result.errors).toContain(message);
    expect(result.value.port).toBeUndefined();
  });

  it.each([
    [99, "requestTimeoutMs doit être un entier entre 100 et 300000"],
    [300_001, "requestTimeoutMs doit être un entier entre 100 et 300000"],
    [1_000.5, "requestTimeoutMs doit être un entier entre 100 et 300000"],
    [true, "requestTimeoutMs doit être un entier entre 100 et 300000"],
  ])("rejects invalid requestTimeoutMs %s", (requestTimeoutMs, message) => {
    expect(validateStartParams({ requestTimeoutMs }).errors).toContain(message);
  });

  it.each([
    ["", "host doit être une chaîne non vide, sans espace (max 253 caractères)"],
    ["a b", "host doit être une chaîne non vide, sans espace (max 253 caractères)"],
    ["a".repeat(254), "host doit être une chaîne non vide, sans espace (max 253 caractères)"],
    [42, "host doit être une chaîne non vide, sans espace (max 253 caractères)"],
  ])("rejects invalid host %s", (host, message) => {
    expect(validateStartParams({ host }).errors).toContain(message);
  });

  it("rejects an unknown profile and an unknown key", () => {
    const result = validateStartParams({ profile: "staging", port: 3000, surprise: true });
    expect(result.errors).toContain("profile doit valoir 'dev' ou 'production'");
    expect(result.errors).toContain("Paramètre inconnu : surprise");
  });

  it("reports every error at once and keeps valid fields", () => {
    const result = validateStartParams({
      profile: "bad",
      port: 0,
      host: "bad host",
      requestTimeoutMs: 1,
    });
    expect(result.errors).toHaveLength(4);
    expect(result.value.port).toBeUndefined();
  });

  it("rejects non-object bodies", () => {
    for (const input of [[], 42, true, "not-json-object"]) {
      const result = validateStartParams(input);
      expect(result.errors).toContain("Le corps JSON doit être un objet");
    }
  });
});

describe("validateStopParams", () => {
  it("accepts an empty body and defaults both options to undefined", () => {
    const result = validateStopParams(undefined);
    expect(result.errors).toEqual([]);
    expect(result.value).toEqual({ graceful: undefined, timeoutMs: undefined });
  });

  it("accepts graceful and the timeout boundaries", () => {
    const result = validateStopParams({ graceful: false, timeoutMs: 0 });
    expect(result.errors).toEqual([]);
    expect(result.value).toEqual({ graceful: false, timeoutMs: 0 });
    expect(validateStopParams({ timeoutMs: 300_000 }).errors).toEqual([]);
  });

  it.each([
    [{ graceful: "yes" }, "graceful doit être un booléen"],
    [{ timeoutMs: -1 }, "timeoutMs doit être un entier entre 0 et 300000"],
    [{ timeoutMs: 300_001 }, "timeoutMs doit être un entier entre 0 et 300000"],
    [{ timeoutMs: 12.5 }, "timeoutMs doit être un entier entre 0 et 300000"],
    [{ extraneous: 1 }, "Paramètre inconnu : extraneous"],
  ])("rejects invalid stop payload %s", (input, message) => {
    const result = validateStopParams(input);
    expect(result.errors).toContain(message);
  });
});

describe("validateConfigureParams", () => {
  it("returns no validator error for an empty patch, but no defined value", () => {
    const result = validateConfigureParams({});
    expect(result.errors).toEqual([]);
    expect(Object.values(result.value).every((value) => value === undefined)).toBe(true);
  });

  it("accepts a partial configuration", () => {
    const result = validateConfigureParams({ profile: "dev", port: 4_432 });
    expect(result.errors).toEqual([]);
    expect(result.value).toEqual({
      profile: "dev",
      port: 4_432,
      host: undefined,
      requestTimeoutMs: undefined,
    });
  });

  it("flags a body that contains only unknown keys", () => {
    const result = validateConfigureParams({ nope: 1 });
    expect(result.errors).toContain("Paramètre inconnu : nope");
    expect(result.errors).toContain("Aucun paramètre de configuration valide fourni");
  });

  it("flags invalid values and rejects the whole patch", () => {
    const result = validateConfigureParams({ port: 0 });
    expect(result.errors).toContain("port doit être un entier entre 1 et 65535");
  });
});

describe("mergeConfig", () => {
  it("overrides only the defined fields", () => {
    const merged = mergeConfig(DEFAULT_SERVER_CONTROL_CONFIG, { port: 5_000 });
    expect(merged).toEqual({ ...DEFAULT_SERVER_CONTROL_CONFIG, port: 5_000 });
  });

  it("supports a full patch", () => {
    const patch = {
      port: 9_000,
      host: "localhost",
      requestTimeoutMs: 500,
      profile: "production" as const,
    };
    expect(mergeConfig(DEFAULT_SERVER_CONTROL_CONFIG, patch)).toEqual(patch);
  });

  it("does not mutate the source configuration", () => {
    const original = { ...DEFAULT_SERVER_CONTROL_CONFIG };
    mergeConfig(original, { port: 1 });
    expect(original).toEqual(DEFAULT_SERVER_CONTROL_CONFIG);
  });
});
