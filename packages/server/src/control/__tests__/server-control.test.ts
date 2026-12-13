/**
 * @mosaix/server — Unit tests for the server lifecycle controller.
 *
 * The controller never opens a socket: a fake ServerLifecycle is injected
 * (DIP) so start/stop/configure semantics can be checked in isolation.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createServerControl } from "../server-control.js";
import { DEFAULT_SERVER_CONTROL_CONFIG } from "../types.js";
import type {
  ControlResult,
  ControlSuccessBody,
  ServerLifecycle,
} from "../types.js";

class FakeLifecycle implements ServerLifecycle {
  running = false;
  startCalls = 0;
  stopCalls = 0;
  startImpl?: () => Promise<void>;
  stopImpl?: () => Promise<void>;

  async start(): Promise<void> {
    this.startCalls++;
    if (this.startImpl) await this.startImpl();
    this.running = true;
  }

  async stop(): Promise<void> {
    this.stopCalls++;
    if (this.stopImpl) await this.stopImpl();
    this.running = false;
  }

  isRunning(): boolean {
    return this.running;
  }
}

function successOf(result: ControlResult): ControlSuccessBody {
  expect(result.statusCode).toBe(200);
  expect(result.body.success).toBe(true);
  return result.body as ControlSuccessBody;
}

function errorOf(result: ControlResult): { code: string; message: string; details?: readonly string[] } {
  expect(result.body.success).toBe(false);
  return (result.body as Extract<ControlResult["body"], { success: false }>).error;
}

describe("createServerControl — initial state and binding", () => {
  it("starts stopped with the default configuration and no lifecycle", () => {
    const control = createServerControl();
    expect(control.getSnapshot()).toEqual({
      status: "stopped",
      config: DEFAULT_SERVER_CONTROL_CONFIG,
    });
  });

  it("merges the initial configuration over the defaults", () => {
    const control = createServerControl({ port: 4_100, profile: "production" });
    expect(control.getSnapshot().config).toEqual({
      ...DEFAULT_SERVER_CONTROL_CONFIG,
      port: 4_100,
      profile: "production",
    });
  });
});

describe("start", () => {
  let lifecycle: FakeLifecycle;

  beforeEach(() => {
    lifecycle = new FakeLifecycle();
  });

  it("rejects invalid parameters before touching the lifecycle", async () => {
    const control = createServerControl();
    control.bind(lifecycle);
    const result = await control.start({ port: 0 });
    expect(result.statusCode).toBe(400);
    expect(errorOf(result).code).toBe("invalid-params");
    expect(errorOf(result).details).toContain("port doit être un entier entre 1 et 65535");
    expect(lifecycle.startCalls).toBe(0);
  });

  it("returns 503 when no lifecycle has been bound", async () => {
    const result = await createServerControl().start(undefined);
    expect(result.statusCode).toBe(503);
    expect(errorOf(result).code).toBe("not-bound");
  });

  it("starts the lifecycle and reports the running status", async () => {
    const control = createServerControl();
    control.bind(lifecycle);
    const body = successOf(await control.start(undefined));

    expect(lifecycle.startCalls).toBe(1);
    expect(body.action).toBe("start");
    expect(body.status).toBe("running");
    expect(body.message).toBe("Serveur démarré");
    expect(body.restartRequired).toBe(false);
    expect(control.getSnapshot().status).toBe("running");
  });

  it("applies a configuration patch and clears restartRequired after a successful start", async () => {
    const control = createServerControl();
    control.bind(lifecycle);
    const body = successOf(await control.start({ port: 4_567, host: "localhost" }));

    expect(body.config.port).toBe(4_567);
    expect(body.config.host).toBe("localhost");
    expect(body.config.profile).toBe(DEFAULT_SERVER_CONTROL_CONFIG.profile);
    expect(body.restartRequired).toBe(false);
  });

  it("is idempotent when the server is already running", async () => {
    lifecycle.running = true;
    const control = createServerControl();
    control.bind(lifecycle);

    const body = successOf(await control.start(undefined));
    expect(body.message).toBe("Serveur déjà démarré");
    expect(lifecycle.startCalls).toBe(0);
  });

  it("reports 409 while a start is in flight", async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    lifecycle.startImpl = () => pending;

    const control = createServerControl();
    control.bind(lifecycle);
    const first = control.start(undefined);
    const second = await control.start(undefined);

    expect(errorOf(second).code).toBe("already-starting");
    expect(second.statusCode).toBe(409);
    release();
    await first;
    expect(lifecycle.startCalls).toBe(1);
  });

  it("maps a lifecycle rejection to 500 and returns to the stopped state", async () => {
    lifecycle.startImpl = async () => {
      throw new Error("port already in use");
    };
    const control = createServerControl();
    control.bind(lifecycle);

    const result = await control.start(undefined);
    expect(result.statusCode).toBe(500);
    expect(errorOf(result).code).toBe("start-failed");
    expect(errorOf(result).message).toContain("port already in use");
    expect(control.getSnapshot().status).toBe("stopped");
  });

  it("rebinds to a new lifecycle without restarting explicitly", async () => {
    const control = createServerControl();
    control.bind(lifecycle);
    const replacement = new FakeLifecycle();
    control.bind(replacement);
    await control.start(undefined);

    expect(lifecycle.startCalls).toBe(0);
    expect(replacement.startCalls).toBe(1);
  });
});

describe("stop", () => {
  let lifecycle: FakeLifecycle;
  let control: ReturnType<typeof createServerControl>;

  beforeEach(() => {
    lifecycle = new FakeLifecycle();
    control = createServerControl();
    control.bind(lifecycle);
    lifecycle.running = true;
  });

  it("rejects invalid parameters without stopping the server", async () => {
    const result = await control.stop({ timeoutMs: -5 });
    expect(result.statusCode).toBe(400);
    expect(errorOf(result).code).toBe("invalid-params");
    expect(lifecycle.stopCalls).toBe(0);
  });

  it("returns 503 when no lifecycle has been bound", async () => {
    const result = await createServerControl().stop(undefined);
    expect(result.statusCode).toBe(503);
    expect(errorOf(result).code).toBe("not-bound");
  });

  it("is a no-op when the server is already stopped", async () => {
    lifecycle.running = false;
    const result = await control.stop(undefined);
    const body = successOf(result);
    expect(body.message).toBe("Serveur déjà arrêté");
    expect(result.afterResponse).toBeUndefined();
    expect(lifecycle.stopCalls).toBe(0);
  });

  it("defers the actual stop until afterResponse is invoked", async () => {
    const result = await control.stop({ graceful: false, timeoutMs: 1_000 });
    const body = successOf(result);

    expect(body.status).toBe("stopping");
    expect(body.message).toBe("Arrêt du serveur demandé");
    expect(body.details).toEqual({ graceful: false, timeoutMs: 1_000 });
    expect(lifecycle.stopCalls).toBe(0);
    expect(typeof result.afterResponse).toBe("function");

    await result.afterResponse!();
    expect(lifecycle.stopCalls).toBe(1);
    expect(control.getSnapshot().status).toBe("stopped");
  });

  it("uses the documented defaults when no stop options are supplied", async () => {
    const body = successOf(await control.stop(undefined));
    expect(body.details).toEqual({ graceful: true, timeoutMs: null });
  });

  it("reports 409 while a stop is in flight", async () => {
    const result = await control.stop(undefined);
    const second = await control.stop(undefined);
    expect(second.statusCode).toBe(409);
    expect(errorOf(second).code).toBe("already-stopping");

    await result.afterResponse!();
    expect(lifecycle.stopCalls).toBe(1);
  });

  it("restores the running state when the deferred stop fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      lifecycle.stopImpl = async () => {
        throw new Error("stop failed");
      };
      const result = await control.stop(undefined);
      await expect(result.afterResponse!()).resolves.toBeUndefined();

      expect(control.getSnapshot().status).toBe("running");
      expect(error).toHaveBeenCalledOnce();
      expect(String(error.mock.calls[0][0])).toContain("stop failed");
    } finally {
      error.mockRestore();
    }
  });
});

describe("configure", () => {
  let lifecycle: FakeLifecycle;
  let control: ReturnType<typeof createServerControl>;

  beforeEach(() => {
    lifecycle = new FakeLifecycle();
    control = createServerControl();
    control.bind(lifecycle);
  });

  it("rejects an empty patch with 400", async () => {
    const result = await control.configure({});
    expect(result.statusCode).toBe(400);
    expect(errorOf(result).code).toBe("invalid-params");
    expect(control.getSnapshot().config).toEqual(DEFAULT_SERVER_CONTROL_CONFIG);
  });

  it("rejects invalid values with 400 and leaves the config untouched", async () => {
    const result = await control.configure({ port: 70_000 });
    expect(result.statusCode).toBe(400);
    expect(errorOf(result).details).toContain("port doit être un entier entre 1 et 65535");
    expect(control.getSnapshot().config).toEqual(DEFAULT_SERVER_CONTROL_CONFIG);
  });

  it("applies a profile-only patch without requiring a restart", async () => {
    lifecycle.running = true;
    const body = successOf(await control.configure({ profile: "production" }));

    expect(body.config.profile).toBe("production");
    expect(body.restartRequired).toBe(false);
    expect(body.details?.applied).toEqual(["profile"]);
    expect(body.details?.note).toBe("Profil mis à jour.");
    expect(lifecycle.stopCalls).toBe(0);
  });

  it("flags a binding change as restartRequired only when running", async () => {
    lifecycle.running = true;
    const runningBody = successOf(await control.configure({ port: 4_300 }));
    expect(runningBody.restartRequired).toBe(true);
    expect(runningBody.details?.note).toContain("prochain démarrage");
  });

  it("keeps restartRequired false for a binding change made while stopped", async () => {
    const body = successOf(await control.configure({ port: 4_301 }));
    expect(body.restartRequired).toBe(false);
    expect(body.config.port).toBe(4_301);
  });

  it("keeps restartRequired sticky until a successful start", async () => {
    lifecycle.running = true;
    await control.configure({ port: 4_300 });
    lifecycle.running = false;
    const body = successOf(await control.configure({ port: 4_302 }));
    expect(body.restartRequired).toBe(true);

    const started = successOf(await control.start(undefined));
    expect(started.restartRequired).toBe(false);
  });

  it("accumulates successive patches and lists only applied keys", async () => {
    await control.configure({ host: "localhost" });
    const body = successOf(await control.configure({ port: 8_080, requestTimeoutMs: 1_000 }));

    expect(body.config).toEqual({
      port: 8_080,
      host: "localhost",
      requestTimeoutMs: 1_000,
      profile: "dev",
    });
    expect(body.details?.applied).toEqual(["port", "requestTimeoutMs"]);
  });

  it("never calls the lifecycle when configuring", async () => {
    await control.configure({ profile: "production" });
    expect(lifecycle.startCalls).toBe(0);
    expect(lifecycle.stopCalls).toBe(0);
  });
});
