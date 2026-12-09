/**
 * @mosaix/server — Discovery convention 3 (apps/<id>/mosaix.json) validation.
 *
 * Fail-closed contract (M-006 B1): an invalid ApplicationManifest, or an
 * id diverging from the folder/config id, aborts discovery with an
 * explicit error naming the file. A missing file keeps the historical
 * warn-and-skip behaviour.
 */
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { discoverAndLoadBacs } from "./bac-discovery.js";

const VALID_MANIFEST = {
  id: "@ijideals/demo",
  name: "Demo App",
  version: "1.0.0",
  runtime: { entrypoint: "./src/index.ts", isolation: "trusted" },
  capabilities: [{ id: "demo.ping", version: "1.0.0" }],
  permissions: ["demo:ping:run:tenant"],
  events: [],
  experience: { appCard: { description: "Demo" } },
};

let baseDir: string | undefined;

async function makeWorkspace(manifest: unknown): Promise<string> {
  baseDir = await mkdtemp(join(tmpdir(), "bac-discovery-"));
  const appDir = join(baseDir, "apps", "demo");
  await mkdir(appDir, { recursive: true });
  await writeFile(join(appDir, "mosaix.json"), JSON.stringify(manifest), "utf-8");
  return baseDir;
}

afterEach(async () => {
  if (baseDir) {
    await rm(baseDir, { recursive: true, force: true });
    baseDir = undefined;
  }
});

const config = { bacs: [{ id: "demo", enabled: true }] };

describe("discoverAndLoadBacs — convention mosaix.json (M-006 B1)", () => {
  it("loads a valid manifest and synthesizes the BacManifest", async () => {
    const base = await makeWorkspace(VALID_MANIFEST);

    const results = await discoverAndLoadBacs(base, config);

    expect(results).toHaveLength(1);
    expect(results[0]!.manifest.id).toBe("demo");
    expect(results[0]!.manifest.version).toBe("1.0.0");
    expect(results[0]!.manifest.displayName).toBe("Demo App");
    expect(results[0]!.manifest.provides).toEqual(["demo.ping"]);
  });

  it("rejects an invalid manifest fail-closed, naming the file", async () => {
    const base = await makeWorkspace({
      ...VALID_MANIFEST,
      version: "not-semver",
      runtime: {},
    });

    await expect(discoverAndLoadBacs(base, config)).rejects.toThrow(
      /Invalid ApplicationManifest in apps\/demo\/mosaix\.json/,
    );
  });

  it("rejects a manifest id diverging from the folder id", async () => {
    const base = await makeWorkspace({ ...VALID_MANIFEST, id: "@ijideals/other" });

    await expect(discoverAndLoadBacs(base, config)).rejects.toThrow(/diverges/);
  });

  it("keeps the historical warn-and-skip when the file is absent", async () => {
    baseDir = await mkdtemp(join(tmpdir(), "bac-discovery-"));

    const results = await discoverAndLoadBacs(baseDir, config);

    expect(results).toEqual([]);
  });
});
