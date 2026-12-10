/**
 * Shifty — vérification de la relocation `bacs/shifty` -> `apps/shifty` et de
 * la cohérence des manifests (runtime, application, loader, Shell).
 * Aucune dépendance applicative : ce test ne lit que des fichiers sources.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(appDir, "../..");
const appPath = (...parts: string[]) => join(appDir, ...parts);
const read = (...parts: string[]) => readFileSync(join(repoRoot, ...parts), "utf-8");

interface RuntimeManifest {
  routes: { method: string; path: string; handler: string }[];
  middlewares: { phase: string; handler: string }[];
  provides: string[];
}

const runtime = JSON.parse(read("apps/shifty/bac.manifest.json")) as RuntimeManifest;
const application = JSON.parse(read("apps/shifty/mosaix.json")) as {
  id: string;
  capabilities: { id: string }[];
};
const loaderSource = read("apps/shifty/src/loader.ts");

describe("Shifty — relocation sous apps/ et cohérence des manifests", () => {
  it("n'existe plus sous bacs/ et expose ses deux manifests canoniques", () => {
    expect(existsSync(join(repoRoot, "bacs", "shifty"))).toBe(false);
    expect(existsSync(appPath("mosaix.json"))).toBe(true);
    expect(existsSync(appPath("bac.manifest.json"))).toBe(true);
    expect(application.id).toBe("@ijideals/shifty");
  });

  it("est activé dans config/bacs.json et enregistré dans le wiring Shell", () => {
    const config = JSON.parse(read("config/bacs.json")) as {
      bacs: { id: string; enabled: boolean }[];
    };
    expect(config.bacs.find((bac) => bac.id === "shifty")?.enabled).toBe(true);

    // M-006 Lot 3 : plus de liste manuelle — le wiring est généré depuis les
    // ids activés ; Shifty expose la factory standard dans son composition-root.
    const wiring = read("src/server/bac-wiring.ts");
    expect(wiring).toContain("generateBacDescriptorWirings");
    expect(wiring).toContain("createWiredDescriptor");
    expect(read("apps/shifty/src/composition-root.ts")).toContain(
      "export function createWiredDescriptor",
    );
  });

  it("résout tous les handlers déclarés dans bac.manifest.json", () => {
    for (const route of runtime.routes) {
      expect(existsSync(appPath("src", `${route.handler}.ts`))).toBe(true);
    }
    for (const middleware of runtime.middlewares) {
      expect(existsSync(appPath("src", `${middleware.handler}.ts`))).toBe(true);
    }
  });

  it("résout tous les handlers importés dynamiquement par le loader", () => {
    const imports = [...loaderSource.matchAll(/import\("\.\/([^"]+)\.js"\)/g)].map(
      (match) => match[1],
    );
    expect(imports.length).toBeGreaterThan(0);
    for (const target of imports) {
      expect(existsSync(appPath("src", `${target}.ts`))).toBe(true);
    }
  });

  it("garde les chemins du loader alignés sur le manifeste canonique", () => {
    // Une même URL peut porter GET (liste) et POST (création) : on compare des ensembles.
    const declared = [...new Set(runtime.routes.map((route) => route.path))].sort();
    const inLoader = [
      ...new Set(
        [...loaderSource.matchAll(/\/api\/shifty\/[\w/:.-]+/g)].map(
          (match) => match[0],
        ),
      ),
    ].sort();
    expect(inLoader).toEqual(declared);
  });

  it("déclare les mêmes capacités dans les deux manifests", () => {
    expect([...runtime.provides].sort()).toEqual(
      application.capabilities.map((capability) => capability.id).sort(),
    );
  });
});
