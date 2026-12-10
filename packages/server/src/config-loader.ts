/**
 * @mosaix/server — Chargeur de configuration
 */

import type { PlatformConfig } from "@mosaix/core";
import type { CompositionContext } from "@mosaix/contracts";
import { loadJsonFile } from "./utils.js";

/**
 * Platform config as consumed by the server boot: core PlatformConfig plus
 * the optional fields app.config.ts may declare (name, request cap).
 * Passed through by the loader when present in the raw config file.
 */
export interface PlatformConfigExt extends PlatformConfig {
  readonly name?: string;
  readonly maxConcurrentRequests?: number;
}

export interface ShellConfiguration {
  readonly branding: { readonly platformName: string; readonly logo?: string };
  // M-006 Lot 2 : `navigation` décrit les deux formes réelles — brute
  // historique (`primary`, absente du fichier actuel) et normalisée du loader
  // pipeline (`groups`/`globalItems`/`defaultAfterLoginRoute`, transmise en
  // override par l'hôte). `layouts`/`workspaces` sont optionnels : ni la
  // forme normalisée ni le fichier brut actuel ne les portent. Le chemin
  // sans override conserve sa forme brute telle quelle.
  readonly navigation: {
    readonly primary?: readonly unknown[];
    readonly groups?: readonly unknown[];
    readonly globalItems?: readonly unknown[];
    readonly defaultAfterLoginRoute?: string;
  };
  readonly layouts?: Record<string, unknown>;
  readonly workspaces?: Record<string, unknown>;
}

export interface AppConfig {
  readonly platform: PlatformConfigExt;
  readonly shell: ShellConfiguration;
  readonly bacs: BacConfig;
  readonly plugins: readonly PluginConfigEntry[];
  readonly dev?: DevConfig;
  readonly env?: EnvConfig;
  readonly composition?: CompositionContext;
}

export interface BacConfig {
  readonly bacs: readonly BacEntry[];
}

export interface BacEntry {
  readonly id: string;
  readonly enabled: boolean;
  readonly config?: Record<string, unknown>;
}

/** Plugin configuration entry from config/app.config.ts */
export interface PluginConfigEntry {
  readonly name: string;
  readonly enabled?: boolean;
  readonly config?: Record<string, unknown>;
  readonly basePath?: string;
}

/** Development configuration */
export interface DevConfig {
  readonly hmr?: { readonly enabled: boolean; readonly port: number; readonly websocketPath: string };
  readonly tui?: { readonly enabled: boolean; readonly theme: "dark" | "light"; readonly refreshRate: number };
  readonly mcp?: { readonly enabled: boolean; readonly stdio: boolean; readonly port?: number };
  readonly watch?: { readonly paths: readonly string[]; readonly debounceMs: number; readonly ignored: readonly string[] };
  readonly diagnostics?: { readonly enabled: boolean; readonly conformance: boolean; readonly exportPath?: string };
}

/** Environment validation schema */
export interface EnvConfig {
  readonly required: readonly string[];
  readonly optional: Record<string, unknown>;
}
function toFileUrl(path: string): string {
  if (path.startsWith("file://")) return path;
  const normalized = path.replace(/\\/g, "/");
  return `file:///${normalized.replace(/^\/+/, "")}`;
}

const PORT_ENV_KEYS = ["MOSAIX_PORT", "APP_PORT", "PORT"] as const;

/**
 * Port explicite depuis l'environnement canonique (MOSAIX_PORT, alias
 * APP_PORT/PORT — même précédence que le schéma env core et le supervisor).
 * Vide/blancs = absent (sémantique dotenv emptyAsUnset). Une valeur explicite
 * invalide échoue explicitement : jamais de repli silencieux sur le fichier.
 * Retourne undefined quand aucune variable n'est définie.
 */
export function resolveEnvPort(env: Record<string, string | undefined> = process.env): number | undefined {
  for (const key of PORT_ENV_KEYS) {
    const raw = env[key];
    if (raw === undefined || raw.trim() === "") continue;
    const trimmed = raw.trim();
    if (!/^\d{1,5}$/.test(trimmed) || Number(trimmed) < 1 || Number(trimmed) > 65535) {
      throw new Error(
        `[config-loader] Valeur invalide pour ${key} "${raw}" : entier 1-65535 attendu.`,
      );
    }
    return Number(trimmed);
  }
  return undefined;
}

/** Charge app.config.ts (ESM) */
export async function loadAppConfig(configPath: string): Promise<AppConfig> {
  const fileUrl = toFileUrl(configPath);
  const mod = await import(fileUrl);
  const config = mod.default ?? mod.config ?? mod;

  // Ensure plugins array exists with defaults
  const plugins: PluginConfigEntry[] = config.plugins ?? [
    { name: "config", enabled: true },
    { name: "hmr", enabled: true, config: {} },
    { name: "mcp", enabled: true, config: {} },
    { name: "tui", enabled: true, config: {} },
    { name: "diagnostics", enabled: true, config: {} },
    { name: "auth-local", enabled: true, config: {} },
    { name: "theme", enabled: true, config: {} },
  ];

  return {
      platform: {
        defaultBacId: config.defaultBacId ?? "home",
        fallbackBacId: config.fallbackBacId ?? "home",
        compositionId: config.compositionId ?? "default",
        defaultThemeId: config.defaultThemeId ?? "default",
        maintenanceMode: config.maintenanceMode ?? false,
        requestTimeoutMs: config.requestTimeoutMs ?? 30000,
        csp: config.csp,
        port: resolveEnvPort() ?? config.port,
        host: config.host,
        name: config.name,
        maxConcurrentRequests: config.maxConcurrentRequests,
      },
      composition: config.composition,
    shell: config.shell ?? { branding: { platformName: "Mosaix" }, navigation: { primary: [] }, layouts: {}, workspaces: {} },
    bacs: config.bacs ?? { bacs: [] },
    plugins,
    dev: config.dev,
    env: config.env,
  };
}

/** Charge shell.config.json */
export async function loadShellConfig(configPath: string): Promise<ShellConfiguration> {
  return loadJsonFile(configPath);
}

/** Charge bacs.json */
export async function loadBacsConfig(configPath: string): Promise<BacConfig> {
  return loadJsonFile(configPath);
}

/**
 * Charge tous les fichiers de config.
 *
 * M-006 Lot 2 (configuration unique) : si `options.shellConfig` est fourni
 * (ShellConfiguration déjà chargée et normalisée par l'hôte — même instance
 * que celle utilisée par les composants Shell), shell.config.json n'est PAS
 * relu. Fallback fichier absent : avec override, un fichier absent (ou
 * illisible) est toléré — l'override fait foi (le loader pipeline retombe
 * alors sur la configuration minimale) ; sans override, le chemin historique
 * relit le fichier brut via loadShellConfig et échoue s'il est absent. Les
 * hôtes tiers sans override conservent donc le comportement historique.
 *
 * Lot dédup bacs.json : même mécanique pour `options.bacs` — si fourni
 * (BacConfig complète transmise telle quelle par l'hôte depuis sa lecture
 * unique de config/bacs.json), bacs.json n'est PAS relu ; avec override, un fichier
 * absent ou corrompu est toléré (l'override fait foi) ; sans override, le
 * chemin historique relit le fichier brut via loadBacsConfig et échoue
 * s'il est absent, octet-pour-octet.
 */
export async function loadAllConfig(
  basePath: string,
  options?: { readonly shellConfig?: ShellConfiguration; readonly bacs?: BacConfig },
): Promise<AppConfig> {
  const config = await loadAppConfig(`${basePath}/config/app.config.ts`);
  const [shell, bacs] = await Promise.all([
    options?.shellConfig ?? loadShellConfig(`${basePath}/config/shell.config.json`),
    options?.bacs ?? loadBacsConfig(`${basePath}/config/bacs.json`),
  ]);
  return { ...config, shell, bacs };
}