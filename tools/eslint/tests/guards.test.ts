import { RuleTester } from "eslint";
import { describe, expect, it } from "vitest";
import plugin from "../index.mjs";

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 2022, sourceType: "module" },
});

describe("mosaix/no-process-env", () => {
  it("interdit process.env hors bootstrap/config/outillage", () => {
    ruleTester.run("no-process-env", plugin.rules["no-process-env"]!, {
      valid: [
        { code: `const url = process.env.DATABASE_URL;`, filename: "/repo/bootstrap/app.ts", options: [{ rootPath: "/repo" }] },
        { code: `const key = process.env.SECRET;`, filename: "/repo/packages/adapters/secrets-env/src/index.ts", options: [{ rootPath: "/repo" }] },
        { code: `const x = process.env.X;`, filename: "/repo/packages/cli/src/run.ts", options: [{ rootPath: "/repo" }] },
      ],
      invalid: [
        { code: `const env = process.env;`, filename: "/repo/apps/imperia/src/domain/platform-settings.service.ts", options: [{ rootPath: "/repo" }], errors: [{ messageId: "processEnv" }] },
        { code: `const v = process.env[key];`, filename: "/repo/apps/commerce/src/infrastructure/satim-payment.adapter.ts", options: [{ rootPath: "/repo" }], errors: [{ messageId: "processEnv" }] },
        { code: `const v = process["env"].FOO;`, filename: "/repo/src/shell/rate-limiter.ts", options: [{ rootPath: "/repo" }], errors: [{ messageId: "processEnv" }] },
      ],
    });
    expect(true).toBe(true);
  });
});

describe("mosaix/no-memory-store", () => {
  it("signale Memory* et les fabriques mémoire (sévérité portée par la config)", () => {
    ruleTester.run("no-memory-store", plugin.rules["no-memory-store"]!, {
      valid: [
        { code: `const p = new PostgresThingStore(db);`, filename: "/repo/apps/commerce/src/domain/order.ts", options: [{ rootPath: "/repo" }] },
        { code: `const m = new InMemoryThingStore();`, filename: "/repo/apps/commerce/src/domain/order.ts", options: [{ rootPath: "/repo" }] },
      ],
      invalid: [
        { code: `const c = new MemoryCacheAdapter();`, filename: "/repo/apps/commerce/src/domain/order.ts", options: [{ rootPath: "/repo" }], errors: [{ messageId: "memoryStore" }] },
        { code: `const f = new ns.MemoryFeatureFlagsAdapter();`, filename: "/repo/src/shell/feature-flags.ts", options: [{ rootPath: "/repo" }], errors: [{ messageId: "memoryStore" }] },
        { code: `const r = createInMemoryRepository();`, filename: "/repo/apps/commerce/src/application/x.ts", options: [{ rootPath: "/repo" }], errors: [{ messageId: "memoryStore" }] },
        { code: `const r = createMemoryStorage();`, filename: "/repo/packages/core/src/x.ts", options: [{ rootPath: "/repo" }], errors: [{ messageId: "memoryStore" }] },
      ],
    });
    expect(true).toBe(true);
  });
});

describe("mosaix/no-direct-container", () => {
  it("new Container() et singleton réservés aux composition roots", () => {
    ruleTester.run("no-direct-container", plugin.rules["no-direct-container"]!, {
      valid: [
        { code: `const c = parent ? parent.createChild() : new Container();`, filename: "/repo/apps/beam/src/composition-root.ts", options: [{ rootPath: "/repo" }] },
        { code: `const c = new Container();`, filename: "/repo/packages/server/src/start-mosaix.ts", options: [{ rootPath: "/repo" }] },
        { code: `import { container } from "@mosaix/container";`, filename: "/repo/bootstrap/app.ts", options: [{ rootPath: "/repo" }] },
        { code: `container.resolve("x");`, filename: "/repo/src/shell/theme/theme-bridge.ts", options: [{ rootPath: "/repo" }] },
      ],
      invalid: [
        { code: `const container = new Container(); container.resolve(x);`, filename: "/repo/src/server/routes/mcp-routes.ts", options: [{ rootPath: "/repo" }], errors: [{ messageId: "newContainer" }] },
        { code: `const c = new Container();`, filename: "/repo/apps/commerce/src/domain/order.ts", options: [{ rootPath: "/repo" }], errors: [{ messageId: "newContainer" }] },
        { code: `import { container } from "@mosaix/container";`, filename: "/repo/src/shell/theme/theme-bridge.ts", options: [{ rootPath: "/repo" }], errors: [{ messageId: "containerSingleton" }] },
        { code: `import { container } from "@mosaix/container";`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: [{ rootPath: "/repo" }], errors: [{ messageId: "containerSingleton" }] },
      ],
    });
    expect(true).toBe(true);
  });
});
