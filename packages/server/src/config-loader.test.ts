import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadAllConfig,
  loadAppConfig,
  resolveEnvPort,
  type BacConfig,
  type ShellConfiguration,
} from "./config-loader.js";

const PORT_KEYS = ["MOSAIX_PORT", "APP_PORT", "PORT"] as const;

describe("loadAppConfig", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    vi.unstubAllEnvs();
    await Promise.all(
      dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
    );
  });

  async function writeConfig(port: number): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "mosaix-config-"));
    dirs.push(dir);
    const file = join(dir, "app.config.ts");
    await writeFile(
      file,
      `export default { port: ${port}, host: "127.0.0.1", defaultBacId: "home" };\n`,
      "utf8",
    );
    return file;
  }

  it("transmet port et host déclarés par le projet", async () => {
    for (const key of PORT_KEYS) vi.stubEnv(key, "");
    const file = await writeConfig(4321);

    const config = await loadAppConfig(file);

    expect(config.platform.port).toBe(4321);
    expect(config.platform.host).toBe("127.0.0.1");
  });

  it("MOSAIX_PORT env explicite gagne sur le fichier", async () => {
    vi.stubEnv("MOSAIX_PORT", "3217");
    const file = await writeConfig(3000);

    const config = await loadAppConfig(file);

    expect(config.platform.port).toBe(3217);
  });

  it("alias APP_PORT/PORT utilisés quand MOSAIX_PORT absent", async () => {
    vi.stubEnv("MOSAIX_PORT", "");
    vi.stubEnv("APP_PORT", "4100");
    const file = await writeConfig(3000);

    expect((await loadAppConfig(file)).platform.port).toBe(4100);
  });

  it("valeur env explicite invalide : erreur explicite, pas de repli", async () => {
    vi.stubEnv("MOSAIX_PORT", "not-a-port");
    vi.stubEnv("APP_PORT", "4100");
    const file = await writeConfig(3000);

    await expect(loadAppConfig(file)).rejects.toThrow(/MOSAIX_PORT.*not-a-port/);
  });
});

describe("resolveEnvPort", () => {
  it("aucune variable définie -> undefined (le fichier décide)", () => {
    expect(resolveEnvPort({})).toBeUndefined();
    expect(resolveEnvPort({ MOSAIX_PORT: "", APP_PORT: "  " })).toBeUndefined();
  });

  it("préséance MOSAIX_PORT > APP_PORT > PORT, bornes incluses", () => {
    expect(resolveEnvPort({ MOSAIX_PORT: "1", APP_PORT: "2", PORT: "3" })).toBe(1);
    expect(resolveEnvPort({ APP_PORT: "2", PORT: "3" })).toBe(2);
    expect(resolveEnvPort({ PORT: "65535" })).toBe(65535);
  });

  it("hors bornes ou non numérique -> throw sur la clé canonique", () => {
    expect(() => resolveEnvPort({ MOSAIX_PORT: "0" })).toThrow(/MOSAIX_PORT/);
    expect(() => resolveEnvPort({ MOSAIX_PORT: "65536" })).toThrow(/MOSAIX_PORT/);
    expect(() => resolveEnvPort({ APP_PORT: "abc" })).toThrow(/APP_PORT/);
  });
});

/**
 * M-006 Lot 2 (configuration unique) — lecture unique prouvée par le
 * comportement fichier, sans espionner loadShellConfig : loadAllConfig
 * (même module) appelle loadShellConfig directement, sans point d'injection
 * namespace espionnable proprement (un vi.mock du module lui-même serait un
 * auto-mock fragile du code testé). La preuve directe de non-lecture : avec
 * override, un fichier ABSENT puis CORROMPU est toléré (une lecture/parse
 * échouerait) et l'objet retourné est l'override lui-même (même référence) ;
 * sans override, le fichier présent est bien lu et l'absence échoue
 * (chemin historique inchangé).
 */
describe("loadAllConfig — override shellConfig (M-006 Lot 2)", () => {
  const dirs: string[] = [];

  const override: ShellConfiguration = {
    branding: { platformName: "OverrideSentinel" },
    navigation: { primary: [] },
    layouts: {},
    workspaces: {},
  };

  beforeEach(() => {
    for (const key of PORT_KEYS) vi.stubEnv(key, "");
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await Promise.all(
      dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
    );
  });

  async function writeProject(
    shellFile: string | null,
    bacsFile: string | null = `{ "bacs": [] }\n`,
  ): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "mosaix-loadall-"));
    dirs.push(dir);
    const configDir = join(dir, "config");
    await mkdir(configDir);
    await writeFile(
      join(configDir, "app.config.ts"),
      `export default { port: 0, host: "127.0.0.1" };\n`,
      "utf8",
    );
    if (bacsFile !== null) {
      await writeFile(join(configDir, "bacs.json"), bacsFile, "utf8");
    }
    if (shellFile !== null) {
      await writeFile(join(configDir, "shell.config.json"), shellFile, "utf8");
    }
    return dir;
  }

  it("avec override : fichier absent toléré, override retourné tel quel (même référence)", async () => {
    const dir = await writeProject(null);

    const config = await loadAllConfig(dir, { shellConfig: override });

    expect(config.shell).toBe(override);
  });

  it("avec override : fichier présent mais corrompu ignoré (aucune relecture)", async () => {
    const dir = await writeProject("{ ceci n'est pas du JSON");

    const config = await loadAllConfig(dir, { shellConfig: override });

    expect(config.shell).toBe(override);
    expect(config.shell.branding.platformName).toBe("OverrideSentinel");
  });

  it("sans override : le fichier shell.config.json est lu (chemin historique)", async () => {
    const dir = await writeProject(
      JSON.stringify({
        branding: { platformName: "FileSentinel" },
        navigation: { primary: [] },
        layouts: {},
        workspaces: {},
      }),
    );

    const config = await loadAllConfig(dir);

    expect(config.shell.branding.platformName).toBe("FileSentinel");
  });

  it("sans override : fichier absent -> échec historique (throw ENOENT)", async () => {
    const dir = await writeProject(null);

    await expect(loadAllConfig(dir)).rejects.toThrow(/ENOENT/);
  });
});

/**
 * Lot dédup bacs.json — même preuve comportementale que le lot 2 pour
 * shellConfig, appliquée à bacs.json : avec override `bacs`, le fichier
 * n'est pas relu (absent ou corrompu toléré, même référence retournée) ;
 * sans override, le chemin historique lit le fichier et échoue s'il est
 * absent. Le fichier shell est toujours valide ici pour isoler bacs.json.
 */
describe("loadAllConfig — override bacs (lot dédup bacs.json)", () => {
  const dirs: string[] = [];

  const bacsOverride: BacConfig = {
    bacs: [
      { id: "sentinel-bac", enabled: true, config: { customKey: "v" } },
      { id: "sentinel-off", enabled: false, config: { customKey: "off" } },
    ],
  };

  const VALID_SHELL = JSON.stringify({
    branding: { platformName: "FileSentinel" },
    navigation: { primary: [] },
    layouts: {},
    workspaces: {},
  });

  beforeEach(() => {
    for (const key of PORT_KEYS) vi.stubEnv(key, "");
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await Promise.all(
      dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
    );
  });

  async function writeProjectBacs(bacsFile: string | null): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "mosaix-loadall-bacs-"));
    dirs.push(dir);
    const configDir = join(dir, "config");
    await mkdir(configDir);
    await writeFile(
      join(configDir, "app.config.ts"),
      `export default { port: 0, host: "127.0.0.1" };\n`,
      "utf8",
    );
    await writeFile(join(configDir, "shell.config.json"), VALID_SHELL, "utf8");
    if (bacsFile !== null) {
      await writeFile(join(configDir, "bacs.json"), bacsFile, "utf8");
    }
    return dir;
  }

  it("avec override : fichier absent toléré, override retourné tel quel (même référence)", async () => {
    const dir = await writeProjectBacs(null);

    const config = await loadAllConfig(dir, { bacs: bacsOverride });

    expect(config.bacs).toBe(bacsOverride);
    // Correction HOLD : le champ `config` arbitraire par BAC et l'entrée
    // désactivée survivent intacts à l'override (même référence, donc
    // copie égale profonde par construction).
    expect(config.bacs.bacs[0]?.config).toEqual({ customKey: "v" });
    expect(config.bacs.bacs[1]).toEqual({
      id: "sentinel-off",
      enabled: false,
      config: { customKey: "off" },
    });
  });

  it("avec override : fichier présent mais corrompu ignoré (aucune relecture)", async () => {
    const dir = await writeProjectBacs("{ ceci n'est pas du JSON");

    const config = await loadAllConfig(dir, { bacs: bacsOverride });

    expect(config.bacs).toBe(bacsOverride);
    expect(config.bacs.bacs[0]?.id).toBe("sentinel-bac");
  });

  it("sans override : le fichier bacs.json est lu (chemin historique)", async () => {
    const dir = await writeProjectBacs(
      JSON.stringify({ bacs: [{ id: "file-bac", enabled: true }] }),
    );

    const config = await loadAllConfig(dir);

    expect(config.bacs.bacs).toEqual([{ id: "file-bac", enabled: true }]);
    expect(config.bacs).not.toBe(bacsOverride);
  });

  it("sans override : fichier bacs.json absent -> échec historique (throw ENOENT)", async () => {
    const dir = await writeProjectBacs(null);

    await expect(loadAllConfig(dir)).rejects.toThrow(/ENOENT/);
  });
});
