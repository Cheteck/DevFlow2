/**
 * @mosaix/server — Validation des paramètres des endpoints de contrôle.
 * Fonctions pures, sans effet de bord ni dépendance de schéma externe.
 */

import type {
  ConfigureParams,
  ServerControlConfig,
  ServerProfile,
  StartParams,
  StopParams,
} from "./types.js";

export interface Validation<T> {
  readonly value: T;
  readonly errors: readonly string[];
}

const PROFILES: readonly ServerProfile[] = ["dev", "production"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rejectUnknownKeys(
  input: Record<string, unknown>,
  allowed: readonly string[],
  errors: string[],
): void {
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) errors.push(`Paramètre inconnu : ${key}`);
  }
}

function readPort(value: unknown, errors: string[]): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 65535) {
    errors.push("port doit être un entier entre 1 et 65535");
    return undefined;
  }
  return value;
}

function readHost(value: unknown, errors: string[]): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length < 1 || value.length > 253 || /\s/.test(value)) {
    errors.push("host doit être une chaîne non vide, sans espace (max 253 caractères)");
    return undefined;
  }
  return value;
}

function readTimeout(value: unknown, errors: string[]): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 100 || value > 300_000) {
    errors.push("requestTimeoutMs doit être un entier entre 100 et 300000");
    return undefined;
  }
  return value;
}

function readProfile(value: unknown, errors: string[]): ServerProfile | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !PROFILES.includes(value as ServerProfile)) {
    errors.push("profile doit valoir 'dev' ou 'production'");
    return undefined;
  }
  return value as ServerProfile;
}

function normalize(input: unknown, allowed: readonly string[], errors: string[]): Record<string, unknown> {
  if (input === undefined || input === null || input === "") return {};
  if (!isRecord(input)) {
    errors.push("Le corps JSON doit être un objet");
    return {};
  }
  rejectUnknownKeys(input, allowed, errors);
  return input;
}

export function validateStartParams(input: unknown): Validation<StartParams> {
  const errors: string[] = [];
  const raw = normalize(input, ["profile", "port", "host", "requestTimeoutMs"], errors);
  return {
    value: {
      profile: readProfile(raw.profile, errors),
      port: readPort(raw.port, errors),
      host: readHost(raw.host, errors),
      requestTimeoutMs: readTimeout(raw.requestTimeoutMs, errors),
    },
    errors,
  };
}

export function validateStopParams(input: unknown): Validation<StopParams> {
  const errors: string[] = [];
  const raw = normalize(input, ["graceful", "timeoutMs"], errors);

  let graceful: boolean | undefined;
  if (raw.graceful !== undefined) {
    if (typeof raw.graceful !== "boolean") errors.push("graceful doit être un booléen");
    else graceful = raw.graceful;
  }

  let timeoutMs: number | undefined;
  if (raw.timeoutMs !== undefined) {
    if (typeof raw.timeoutMs !== "number" || !Number.isInteger(raw.timeoutMs) || raw.timeoutMs < 0 || raw.timeoutMs > 300_000) {
      errors.push("timeoutMs doit être un entier entre 0 et 300000");
    } else {
      timeoutMs = raw.timeoutMs;
    }
  }

  return { value: { graceful, timeoutMs }, errors };
}

export function validateConfigureParams(input: unknown): Validation<ConfigureParams> {
  const errors: string[] = [];
  const raw = normalize(input, ["profile", "port", "host", "requestTimeoutMs"], errors);
  const value = {
    profile: readProfile(raw.profile, errors),
    port: readPort(raw.port, errors),
    host: readHost(raw.host, errors),
    requestTimeoutMs: readTimeout(raw.requestTimeoutMs, errors),
  };
  if (Object.keys(raw).length > 0 && Object.values(value).every((v) => v === undefined)) {
    errors.push("Aucun paramètre de configuration valide fourni");
  }
  return { value, errors };
}

/** Fusionne les valeurs définies ; les champs absents restent inchangés. */
export function mergeConfig(
  config: ServerControlConfig,
  patch: ConfigureParams,
): ServerControlConfig {
  return {
    port: patch.port ?? config.port,
    host: patch.host ?? config.host,
    requestTimeoutMs: patch.requestTimeoutMs ?? config.requestTimeoutMs,
    profile: patch.profile ?? config.profile,
  };
}
