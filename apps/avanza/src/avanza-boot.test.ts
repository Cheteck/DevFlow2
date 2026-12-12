import { describe, expect, it } from "vitest";
import { Container, Router, RuntimeKernel } from "@mosaix/sdk";
import { AvanzaServiceProvider, MANIFEST } from "./index.js";
import { createWiredDescriptor } from "./composition-root.js";
import type { AvanzaService } from "./application/avanza.service.js";

const ALICE = { actorType: "individual", actorId: "user-alice" };

describe("Avenza — boot kernel (dogfooding bootstrap)", () => {
  it("démarre via createBoundedAppBootstrap indirect, capabilities et routes HTTP", async () => {
    const kernel = new RuntimeKernel();
    const container = new Container();
    const router = new Router();
    const tenant = { organizationId: "tenant-org-1", spaceId: "space-1" };
    container.bind("kernel", () => kernel);
    container.bind("tenant", () => tenant);

    const provider = new AvanzaServiceProvider();
    provider.register(container);
    const app = await provider.boot(container, router);

    expect(app).toBeDefined();
    expect(app.manifest.id).toBe(MANIFEST.id);

    kernel.permissions.grant("avanza:event:create:tenant", tenant, "@ijideals/avanza");
    kernel.permissions.grant("avanza:event:manage:tenant", tenant, "@ijideals/avanza");
    kernel.permissions.grant("avanza:event:read:tenant", tenant, "@ijideals/avanza");

    const created = (await app.executeCapability("avanza.event.create", {
      event: {
        title: "Boot test event",
        category: "culture",
        format: "in_person",
        startsAt: "2026-10-01T18:00:00Z",
        endsAt: "2026-10-01T23:00:00Z",
        timezone: "Africa/Algiers",
      },
      actor: ALICE,
    })) as { id: string; status: string };
    expect(created.id).toBeDefined();
    expect(created.status).toBe("draft");

    const published = (await app.executeCapability("avanza.event.publish", {
      eventId: created.id,
      actor: ALICE,
    })) as { status: string };
    expect(published.status).toBe("published");

    const listed = (await app.executeCapability("avanza.event.list", {
      actor: null,
    })) as Array<{ id: string }>;
    expect(listed.map((e) => e.id)).toContain(created.id);

    // Route HTTP publique de découverte (préfixe /api du Shell).
    const res = await router.handle({ method: "GET", path: "/api/avanza/events", headers: {} });
    expect(res.statusCode).toBe(200);
    const body = (
      typeof res.body === "string" ? JSON.parse(res.body || "{}") : res.body ?? {}
    ) as { success: boolean; events: Array<{ id: string }> };
    expect(body.success).toBe(true);
    expect(body.events.map((e) => e.id)).toContain(created.id);

    // Faits métier tracés par le service (publisher NOOP sans bus câblé ici :
    // le boot production branche MosaixApp.publish dans index.ts).
    const service = container.resolve<AvanzaService>("avanzaService");
    expect(service.getRecordedEvents().map((e) => e.type)).toContain("avanza.event.created");
    expect(service.getRecordedEvents().map((e) => e.type)).toContain("avanza.event.published");
  });

  it("descripteur câblé (composition-root) : backed ORM factice, rendu SSR minimal", async () => {
    const fakeDb = {
      capabilities: { dialect: "postgres", transactions: true, lock: {} },
      execute: async () => 1,
      query: async () => [],
      transaction: async (fn: (tx: never) => Promise<never>) => fn({} as never),
      acquireMigrationLock: async () => ({ release: async () => {} }),
    };
    const descriptor = createWiredDescriptor(fakeDb as never);
    expect(descriptor.id).toBe("@ijideals/avanza");
    expect(descriptor.routePrefix).toBe("/avanza");
    const rendered = await descriptor.render({
      user: { id: "anon", isAuthenticated: false },
    } as never);
    expect(rendered.pageTitle).toContain("Avenza");
    expect(rendered.contentHtml).toContain("Avenza");
  });
});
