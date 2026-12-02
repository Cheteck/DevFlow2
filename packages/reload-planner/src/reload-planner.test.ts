import { describe, it, expect, vi } from "vitest";
import { ReloadPlanner } from "./reload-planner.js";

describe("ReloadPlanner", () => {
  const planner = new ReloadPlanner();

  it("should ignore node_modules", () => {
    const plan = planner.planReload("node_modules/lodash/index.js");
    expect(plan.action).toBe("none");
  });

  it("should ignore .git directory", () => {
    const plan = planner.planReload(".git/config");
    expect(plan.action).toBe("none");
  });

  it("should ignore .mosaix directory", () => {
    const plan = planner.planReload(".mosaix/build/output.js");
    expect(plan.action).toBe("none");
  });

  it("should ignore log files", () => {
    const plan = planner.planReload("src/app.log");
    expect(plan.action).toBe("none");
  });

  it("should trigger full-reload for critical files", () => {
    const plan = planner.planReload("package.json");
    expect(plan.action).toBe("full-reload");
  });

  it("should trigger full-reload for .env files", () => {
    const plan = planner.planReload(".env");
    expect(plan.action).toBe("full-reload");
  });

  it("should trigger update for typescript files", () => {
    const plan = planner.planReload("src/app.ts");
    expect(plan.action).toBe("update");
  });

  it("should trigger update for javascript files", () => {
    const plan = planner.planReload("src/app.js");
    expect(plan.action).toBe("update");
  });

  it("should trigger reload for json files", () => {
    const plan = planner.planReload("src/config.json");
    expect(plan.action).toBe("reload");
  });

  it("should trigger full-reload for html files", () => {
    const plan = planner.planReload("src/index.html");
    expect(plan.action).toBe("full-reload");
  });

  it("should trigger update for css files", () => {
    const plan = planner.planReload("src/styles.css");
    expect(plan.action).toBe("update");
  });

  it("should trigger full-reload for core package changes", () => {
    const plan = planner.planReload("packages/contracts/src/index.ts");
    expect(plan.action).toBe("full-reload");
  });

  it("should trigger full-reload for core package changes", () => {
    const plan = planner.planReload("packages/core/src/kernel.ts");
    expect(plan.action).toBe("full-reload");
  });

  it("should trigger full-reload for dev-session changes", () => {
    const plan = planner.planReload("packages/dev-session/src/index.ts");
    expect(plan.action).toBe("full-reload");
  });

  it("should trigger full-reload for hmr-bus changes", () => {
    const plan = planner.planReload("packages/hmr-bus/src/hmr-bus.ts");
    expect(plan.action).toBe("full-reload");
  });

  it("should return none for unknown extensions", () => {
    const plan = planner.planReload("src/random.xyz");
    expect(plan.action).toBe("none");
  });

  it("should coordinate restarts serially", async () => {
    const executionOrder: number[] = [];
    const planner = new ReloadPlanner();

    const createTask = (id: number) => async () => {
      executionOrder.push(id);
      await new Promise(r => setTimeout(r, 10));
    };

    // Start multiple restarts concurrently
    const promises = [
      planner.coordinateRestart(createTask(1)),
      planner.coordinateRestart(createTask(2)),
      planner.coordinateRestart(createTask(3)),
    ];

    await Promise.all(promises);

    // Should execute in order 1, 2, 3
    expect(executionOrder).toEqual([1, 2, 3]);
  });

  it("should support cancellation via isCancelled callback", async () => {
    const executionOrder: number[] = [];
    let cancelled = false;
    const planner = new ReloadPlanner();

    const createTask = (id: number) => async () => {
      executionOrder.push(id);
      await new Promise(r => setTimeout(r, 10));
    };

    // Start multiple restarts, cancel the second
    const promises = [
      planner.coordinateRestart(createTask(1), () => cancelled),
      planner.coordinateRestart(createTask(2), () => cancelled),
      planner.coordinateRestart(createTask(3), () => cancelled),
    ];

    // Cancel after first task starts
    setTimeout(() => { cancelled = true; }, 5);
    await Promise.all(promises);

    // Should execute only the first one (others cancelled)
    expect(executionOrder).toEqual([1]);
  });

  it("should allow custom exclude patterns", () => {
    const customPlanner = new ReloadPlanner({
      excludePatterns: [/custom-ignore/]
    });
    const plan = customPlanner.planReload("src/custom-ignore/file.ts");
    expect(plan.action).toBe("none");
  });

  it("should allow custom extension actions", () => {
    const customPlanner = new ReloadPlanner({
      extensionActions: { ".custom": "reload" }
    });
    const plan = customPlanner.planReload("src/file.custom");
    expect(plan.action).toBe("reload");
  });

  it("should allow custom full reload files", () => {
    const customPlanner = new ReloadPlanner({
      fullReloadFiles: ["custom-critical.json"]
    });
    const plan = customPlanner.planReload("custom-critical.json");
    expect(plan.action).toBe("full-reload");
  });

  it("should allow custom full reload dirs", () => {
    const customPlanner = new ReloadPlanner({
      fullReloadDirs: ["custom-core"]
    });
    const plan = customPlanner.planReload("custom-core/something.ts");
    expect(plan.action).toBe("full-reload");
  });
});
