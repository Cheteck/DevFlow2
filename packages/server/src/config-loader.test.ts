import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadAppConfig, resolveEnvPort } from "./config-loader.js";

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
