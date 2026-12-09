import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, afterEach } from "vitest";
import {
  ApplicationBuilder,
  applicationProviders,
  closeDatabase,
  createApplication,
  createCliApplication,
} from "./index.js";

function memoryOptions() {
  return {
    rootDir: process.cwd(),
    env: {
      DB_CONNECTION: "sqlite",
      DB_DATABASE: ":memory:",
      MOSAIX_ENV: "development",
    } as Record<string, string | undefined>,
    envFiles: [] as string[],
    skipSecurity: true,
    skipComposition: true,
    skipTheme: true,
  };
}

afterEach(async () => {
  await closeDatabase();
});

describe("bootstrap/app (Laravel-style composition root)", () => {
  it("exposes an explicit provider registry in boot order", () => {
    const names = applicationProviders.map((p) => p.name);
    expect(names).toContain("database");
    expect(names.indexOf("env")).toBeLessThan(names.indexOf("database"));
    expect(names.indexOf("database")).toBeLessThan(
      names.indexOf("migrations-check"),
    );
  });

  it("createCliApplication connects on :memory: without migrating", async () => {
    const app = await createCliApplication(memoryOptions());
    expect(app.config.connection).toBe("sqlite");
    expect(app.env.resolvedDbConnection).toBe("sqlite");
    expect(app.dbAdapter).toBeDefined();
    expect(app.identityStore).toBeDefined();
    // Connect hook awaited: PRAGMAs applied, writable.
    await expect(
      app.dbAdapter.execute(
        "CREATE TABLE bootstrap_smoke (id INTEGER PRIMARY KEY)",
      ),
    ).resolves.toBeDefined();
    // Application-owned shutdown is idempotent.
    await expect(app.close()).resolves.toBeUndefined();
    await expect(app.close()).resolves.toBeUndefined();
  });

  it("createApplication fails fast when migrations are pending", async () => {
    await expect(createApplication(memoryOptions())).rejects.toThrow(
      /database not migrated/,
    );
  });

  it("builder runs steps in canonical order regardless of call order", async () => {
    const app = await new ApplicationBuilder({
      ...memoryOptions(),
      skipMigrationsCheck: true,
    })
      .withTheme()
      .withDatabase()
      .withEnv()
      .build();
    expect(app.dbAdapter).toBeDefined();
    expect(app.compositionOverrideManager).toBeDefined();
  });

  // Lot 2B — real dotenv files through the canonical boot chain.
  // loadEnvFile (core) is the runtime loader; these tests prove the
  // bootstrap wiring end to end: system env wins, .env.local refines
  // keys injected from .env, and invalid env fails fast at validation.
  describe("dotenv loading (Lot 2B)", () => {
    const touchedKeys = [
      "LOT2B_PRIORITY",
      "LOT2B_SYSTEM",
      "DB_CONNECTION",
      "DB_DATABASE",
      "MOSAIX_ENV",
    ] as const;

    function snapshotEnv(): Record<string, string | undefined> {
      return Object.fromEntries(touchedKeys.map((k) => [k, process.env[k]]));
    }

    function restoreEnv(snap: Record<string, string | undefined>): void {
      for (const k of touchedKeys) {
        if (snap[k] === undefined) delete process.env[k];
        else process.env[k] = snap[k];
      }
    }

    function writeEnvDir(files: Record<string, string>): string {
      const dir = mkdtempSync(join(tmpdir(), "mosaix-lot2b-"));
      for (const [name, content] of Object.entries(files)) {
        writeFileSync(join(dir, name), content);
      }
      return dir;
    }

    it("loads real files: .env.local refines keys injected from .env", async () => {
      const snap = snapshotEnv();
      const dir = writeEnvDir({
        ".env": [
          "DB_CONNECTION=sqlite",
          "DB_DATABASE=:memory:",
          "MOSAIX_ENV=development",
          "LOT2B_PRIORITY=from-base",
          "",
        ].join("\n"),
        ".env.local": "LOT2B_PRIORITY=from-local\n",
      });
      delete process.env.LOT2B_PRIORITY;
      try {
        const app = await createCliApplication({
          rootDir: dir,
          envFiles: [join(dir, ".env"), join(dir, ".env.local")],
          skipSecurity: true,
          skipComposition: true,
        });
        expect(process.env.LOT2B_PRIORITY).toBe("from-local");
        expect(app.config.connection).toBe("sqlite");
        await app.close();
      } finally {
        restoreEnv(snap);
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("never overwrites a pre-existing system variable", async () => {
      const snap = snapshotEnv();
      const dir = writeEnvDir({
        ".env": [
          "DB_CONNECTION=sqlite",
          "DB_DATABASE=:memory:",
          "MOSAIX_ENV=development",
          "LOT2B_SYSTEM=from-file",
          "",
        ].join("\n"),
      });
      process.env.LOT2B_SYSTEM = "from-system";
      try {
        const app = await createCliApplication({
          rootDir: dir,
          envFiles: [join(dir, ".env")],
          skipSecurity: true,
          skipComposition: true,
        });
        expect(process.env.LOT2B_SYSTEM).toBe("from-system");
        await app.close();
      } finally {
        restoreEnv(snap);
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("fails fast when a dotenv file provides an invalid DB_CONNECTION", async () => {
      const snap = snapshotEnv();
      const dir = writeEnvDir({
        ".env": "DB_CONNECTION=oracle\nDB_DATABASE=:memory:\nMOSAIX_ENV=development\n",
      });
      delete process.env.DB_CONNECTION;
      try {
        await expect(
          createCliApplication({
            rootDir: dir,
            envFiles: [join(dir, ".env")],
            skipSecurity: true,
            skipComposition: true,
          }),
        ).rejects.toThrow();
      } finally {
        restoreEnv(snap);
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
});
