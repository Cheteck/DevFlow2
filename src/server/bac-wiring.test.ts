/**
 * @server — Génération des wirings BAC (M-006 Lot 3, ADR-0056 option 1).
 *
 * Honnêteté sur ce qui est simulé :
 * - la plupart des cas injectent un importateur factice qui SIMULE la forme
 *   des composition-roots publics (export `createWiredDescriptor`) : seule la
 *   logique de génération/recoupement fail-closed est exercée ici ;
 * - un cas exerce un VRAI import dynamique ESM sur des fixtures temporaires
 *   écrites par le test (aucun fichier `apps/` réel n'est écrit ni modifié) ;
 * - l'import dynamique des vrais composition-roots BAC est prouvé hors suite
 *   (script de preuve réel, voir le rapport du lot).
 */
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import type { BacDescriptor, BacDescriptorWiringContext } from "@mosaix/contracts";
import {
  buildBacDescriptorWiringContext,
  generateBacDescriptorWirings,
  readActivatedBacIds,
  type BacCompositionRootImporter,
} from "./bac-wiring.js";

function fakeDb() {
  return {
    capabilities: { dialect: "postgres", transactions: true, lock: {} },
    query: async () => [],
    execute: async () => 0,
    transaction: async (fn: (tx: never) => Promise<never>) => fn({} as never),
    acquireMigrationLock: async () => ({ release: async () => {} }),
  };
}

function fakeDescriptor(id: string): BacDescriptor {
  return {
    id,
    name: id,
    version: "1.0.0",
    routePrefix: `/${id}`,
    icon: "apps",
    isEnabled: true,
    isAvailable: async () => true,
    render: async () => ({ contentHtml: "" }),
  };
}

const SENTINEL_CONTEXT: BacDescriptorWiringContext = {
  publicationsReader: { marker: "publications" },
};

describe("generateBacDescriptorWirings — génération nominale", () => {
  it("génère depuis les ids activés, factory exécutée une fois, loader rejoue le descripteur validé", async () => {
    const db = fakeDb();
    const imported: string[] = [];
    const calls: Array<{ id: string; db: unknown; ctx: unknown }> = [];
    const importer: BacCompositionRootImporter = async (bacId) => {
      imported.push(bacId);
      return {
        createWiredDescriptor: async (factoryDb: unknown, ctx: unknown) => {
          calls.push({ id: bacId, db: factoryDb, ctx });
          return fakeDescriptor(bacId);
        },
      };
    };

    const wirings = await generateBacDescriptorWirings(
      db as never,
      ["alpha", "beta", "inventory", "payment-processing"],
      { importCompositionRoot: importer, wiringContext: SENTINEL_CONTEXT },
    );

    // Ordre d'activation préservé, allowlist jamais importée, aucun orphelin.
    expect(wirings.map((w) => w.id)).toEqual(["alpha", "beta"]);
    expect(imported).toEqual(["alpha", "beta"]);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.db).toBe(db);
    expect(calls[0]?.ctx).toBe(SENTINEL_CONTEXT);

    const alpha = wirings[0] as (typeof wirings)[number];
    const first = await alpha.load();
    const second = await alpha.load();
    expect(first.id).toBe("alpha");
    expect(second).toBe(first);
    expect(calls.filter((c) => c.id === "alpha")).toHaveLength(1);
  });

  it("nettoie les préfixes @ijideals/ et déduplique les ids activés", async () => {
    const imported: string[] = [];
    const importer: BacCompositionRootImporter = async (bacId) => {
      imported.push(bacId);
      return { createWiredDescriptor: () => fakeDescriptor(bacId) };
    };
    const wirings = await generateBacDescriptorWirings(
      fakeDb() as never,
      ["@ijideals/alpha", "alpha"],
      { importCompositionRoot: importer, wiringContext: SENTINEL_CONTEXT },
    );
    expect(wirings.map((w) => w.id)).toEqual(["alpha"]);
    expect(imported).toEqual(["alpha"]);
  });

  it("allowlist seule : inventory/payment-processing acceptés sans aucun import", async () => {
    const importer: BacCompositionRootImporter = async () => {
      throw new Error("l'importateur ne doit jamais être appelé pour l'allowlist");
    };
    const wirings = await generateBacDescriptorWirings(
      fakeDb() as never,
      ["inventory", "payment-processing"],
      { importCompositionRoot: importer, wiringContext: SENTINEL_CONTEXT },
    );
    expect(wirings).toEqual([]);
  });
});

describe("generateBacDescriptorWirings — échecs fail-closed nommés", () => {
  it("factory absente → erreur nommée citant le BAC et le factory attendu", async () => {
    const importer: BacCompositionRootImporter = async () => ({});
    await expect(
      generateBacDescriptorWirings(fakeDb() as never, ["gamma"], {
        importCompositionRoot: importer,
        wiringContext: SENTINEL_CONTEXT,
      }),
    ).rejects.toThrow(/"gamma".*createWiredDescriptor.*absente/s);
  });

  it("factory présente mais non-fonction → erreur nommée", async () => {
    const importer: BacCompositionRootImporter = async () => ({
      createWiredDescriptor: "pas-une-fonction",
    });
    await expect(
      generateBacDescriptorWirings(fakeDb() as never, ["gamma"], {
        importCompositionRoot: importer,
        wiringContext: SENTINEL_CONTEXT,
      }),
    ).rejects.toThrow(/"gamma".*createWiredDescriptor/s);
  });

  it("import en échec → erreur nommée, cause d'origine conservée", async () => {
    const original = new Error("Cannot find module apps/gamma");
    const importer: BacCompositionRootImporter = async () => {
      throw original;
    };
    const failure = await generateBacDescriptorWirings(fakeDb() as never, ["gamma"], {
      importCompositionRoot: importer,
      wiringContext: SENTINEL_CONTEXT,
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    const message = (failure as Error).message;
    expect(message).toContain('"gamma"');
    expect(message).toContain("import");
    expect(message).toContain("en échec");
    // Chaîne de causes : recoupement → échec nommé → erreur d'origine.
    const perBac = (failure as Error).cause as Error;
    expect(perBac).toBeInstanceOf(Error);
    expect(perBac.message).toContain("Cannot find module");
  });

  it("factory qui lève → erreur nommée", async () => {
    const importer: BacCompositionRootImporter = async () => ({
      createWiredDescriptor: () => {
        throw new Error("boom interne du BAC");
      },
    });
    await expect(
      generateBacDescriptorWirings(fakeDb() as never, ["gamma"], {
        importCompositionRoot: importer,
        wiringContext: SENTINEL_CONTEXT,
      }),
    ).rejects.toThrow(/"gamma".*en échec.*boom interne du BAC/s);
  });

  it("factory sans descripteur produit → erreur nommée", async () => {
    const importer: BacCompositionRootImporter = async () => ({
      createWiredDescriptor: () => undefined,
    });
    await expect(
      generateBacDescriptorWirings(fakeDb() as never, ["gamma"], {
        importCompositionRoot: importer,
        wiringContext: SENTINEL_CONTEXT,
      }),
    ).rejects.toThrow(/"gamma".*aucun descripteur/s);
  });

  it("recoupement : tout activé sans wiring hors allowlist est listé, les générés non", async () => {
    const importer: BacCompositionRootImporter = async (bacId) => {
      if (bacId === "alpha") {
        return { createWiredDescriptor: () => fakeDescriptor(bacId) };
      }
      if (bacId === "gamma") return {};
      throw new Error("module introuvable");
    };
    const failure = await generateBacDescriptorWirings(
      fakeDb() as never,
      ["alpha", "gamma", "delta", "inventory"],
      { importCompositionRoot: importer, wiringContext: SENTINEL_CONTEXT },
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    const message = (failure as Error).message;
    expect(message).toContain("Recoupement fail-closed");
    const missingSegment = message.split("— détails")[0] ?? "";
    expect(missingSegment).toContain('"gamma"');
    expect(missingSegment).toContain('"delta"');
    expect(missingSegment).not.toContain('"alpha"');
    expect(missingSegment).not.toContain('"inventory"');
    // Les raisons par BAC restent visibles dans les détails.
    expect(message).toContain('"gamma"');
    expect(message).toContain("createWiredDescriptor");
    expect(message).toContain('"delta"');
  });
});

describe("generateBacDescriptorWirings — vrai import dynamique (fixture temporaire)", () => {
  it("importe réellement un module ESM temporaire exposant le factory standard", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bac-wiring-fixture-"));
    try {
      const moduleDir = join(dir, "apps", "fixture-bac", "src");
      await mkdir(moduleDir, { recursive: true });
      const modulePath = join(moduleDir, "composition-root.mjs");
      await writeFile(
        modulePath,
        [
          "export function createWiredDescriptor(db, ctx) {",
          "  return { fixtureMarker: 'fixture-bac', receivedCtx: ctx };",
          "}",
          "",
        ].join("\n"),
        "utf8",
      );
      // Importateur de test : VRAI import dynamique du fichier fixture.
      const importer: BacCompositionRootImporter = async (bacId) =>
        (await import(
          pathToFileURL(join(dir, "apps", bacId, "src", "composition-root.mjs")).href
        )) as Record<string, unknown>;

      const wirings = await generateBacDescriptorWirings(fakeDb() as never, ["fixture-bac"], {
        importCompositionRoot: importer,
        wiringContext: SENTINEL_CONTEXT,
      });
      expect(wirings.map((w) => w.id)).toEqual(["fixture-bac"]);
      const descriptor = (await wirings[0]?.load()) as unknown as {
        fixtureMarker?: string;
        receivedCtx?: unknown;
      };
      expect(descriptor.fixtureMarker).toBe("fixture-bac");
      expect(descriptor.receivedCtx).toBe(SENTINEL_CONTEXT);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("buildBacDescriptorWiringContext", () => {
  it("assemble actorResolver une fois ; readers absents quand leurs consommateurs ne sont pas activés", async () => {
    const context = await buildBacDescriptorWiringContext(fakeDb() as never, ["alpha"]);
    expect(typeof context.actorResolver?.resolve).toBe("function");
    expect(typeof context.actorResolver?.checkOwnership).toBe("function");
    expect(context.publicationsReader).toBeUndefined();
    expect(context.suggestionsReader).toBeUndefined();
  });
});

describe("readActivatedBacIds", () => {
  it("lit config/bacs.json : enabled seuls, préfixes nettoyés, dédupliqués, ordre préservé", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bac-wiring-bacs-"));
    try {
      await mkdir(join(dir, "config"), { recursive: true });
      await writeFile(
        join(dir, "config", "bacs.json"),
        JSON.stringify({
          bacs: [
            { id: "@ijideals/alpha", enabled: true },
            { id: "beta", enabled: false },
            { id: "alpha", enabled: true },
            { id: "gamma", enabled: true },
          ],
        }),
        "utf8",
      );
      await expect(readActivatedBacIds(dir)).resolves.toEqual(["alpha", "gamma"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("fichier absent → erreur nommée citant le chemin", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bac-wiring-bacs-absent-"));
    try {
      await expect(readActivatedBacIds(dir)).rejects.toThrow(/bacs\.json/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("format invalide → erreur nommée", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bac-wiring-bacs-format-"));
    try {
      await mkdir(join(dir, "config"), { recursive: true });
      await writeFile(join(dir, "config", "bacs.json"), "{[", "utf8");
      await expect(readActivatedBacIds(dir)).rejects.toThrow(/JSON invalide/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("lit le vrai config/bacs.json du dépôt (même source que la discovery)", async () => {
    const content = await readFile(join(process.cwd(), "config", "bacs.json"), "utf8");
    const expected = (JSON.parse(content) as { bacs: Array<{ id: string; enabled: boolean }> })
      .bacs.filter((b) => b.enabled)
      .map((b) => b.id.replace(/^@(?:apps|ijideals)\//, ""));
    await expect(readActivatedBacIds(process.cwd())).resolves.toEqual(expected);
  });
});
