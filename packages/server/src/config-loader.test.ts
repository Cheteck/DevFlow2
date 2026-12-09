import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadAppConfig } from "./config-loader.js";

describe("loadAppConfig", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
    );
  });

  it("transmet port et host déclarés par le projet", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mosaix-config-"));
    dirs.push(dir);
    const file = join(dir, "app.config.ts");
    await writeFile(
      file,
      `export default { port: 4321, host: "127.0.0.1", defaultBacId: "home" };\n`,
      "utf8",
    );

    const config = await loadAppConfig(file);

    expect(config.platform.port).toBe(4321);
    expect(config.platform.host).toBe("127.0.0.1");
  });
});
