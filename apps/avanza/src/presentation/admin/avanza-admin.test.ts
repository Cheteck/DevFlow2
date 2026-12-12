/**
 * Console Imperia Avenza + endpoint de supervision :
 * - service : tous les événements (brouillons inclus), tri stable
 * - contrôleur : 401 anonyme / 403 sans manage / 200 summaries avec manage
 * - vue : script parsable appelant l'endpoint admin, aucun compteur factice
 */
import { describe, expect, it } from "vitest";
import { Router } from "@mosaix/http";
import { AvanzaService } from "../../application/avanza.service.js";
import { InMemoryAvanzaRepository } from "../../infrastructure/in-memory-avanza-repository.js";
import {
  AvanzaController,
  mountAvanzaControllerRoutes,
} from "../http/avanza-controller.js";
import { renderAvenzaAdminConsole } from "./avanza-admin-view.js";
import type { ActorReference, CreateEventInput } from "../../domain/avanza.model.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };

function input(overrides: Partial<CreateEventInput> = {}): CreateEventInput {
  return {
    title: "Événement supervision",
    category: "social",
    format: "in_person",
    startsAt: "2026-09-01T18:00:00Z",
    endsAt: "2026-09-01T23:00:00Z",
    timezone: "Africa/Algiers",
    ...overrides,
  };
}

async function setup() {
  const service = new AvanzaService(new InMemoryAvanzaRepository());
  const draft = await service.createEvent(input({ title: "Brouillon A" }), { actor: alice });
  const published = await service.createEvent(
    input({ title: "Publié B", startsAt: "2026-10-01T18:00:00Z", endsAt: "2026-10-01T23:00:00Z" }),
    { actor: alice },
  );
  await service.publishEvent(published.id, { actor: alice });
  const router = new Router();
  mountAvanzaControllerRoutes(router, new AvanzaController(service));
  const get = (principal?: { sub: string; tenantId: string; roles: string[]; permissions: string[] }) =>
    router.handle({
      method: "GET",
      path: "/api/avanza/admin/events",
      headers: {},
      query: {},
      params: {},
      ...(principal ? { principal } : {}),
    } as never);
  return { service, draft, published, get };
}

describe("Avenza supervision — service", () => {
  it("liste tous les événements (brouillons inclus), tri startsAt puis id", async () => {
    const { service, draft } = await setup();
    const events = await service.listEventsForSupervision();
    expect(events.map((e) => e.id)).toHaveLength(2);
    expect(events.map((e) => e.status)).toContain("draft");
    expect(events[0]?.id).toBe(draft.id);
  });
});

describe("Avenza supervision — contrôleur", () => {
  it("401 anonyme, 403 sans la permission manage", async () => {
    const { get } = await setup();
    expect((await get()).statusCode).toBe(401);
    const noPerm = await get({
      sub: "user-x",
      tenantId: "default",
      roles: [],
      permissions: ["avanza:event:read:tenant"],
    });
    expect(noPerm.statusCode).toBe(403);
  });

  it("200 avec manage : summaries incluant le brouillon", async () => {
    const { get, draft } = await setup();
    const res = await get({
      sub: "admin-1",
      tenantId: "default",
      roles: [],
      permissions: ["avanza:event:manage:tenant"],
    });
    expect(res.statusCode).toBe(200);
    const body = res.body as {
      success: boolean;
      total: number;
      events: Array<{ id: string; status: string; ownerId: string }>;
    };
    expect(body.success).toBe(true);
    expect(body.total).toBe(2);
    expect(body.events.map((e) => e.id)).toContain(draft.id);
    expect(body.events.find((e) => e.id === draft.id)?.ownerId).toBe("user-alice");
  });
});

describe("Avenza supervision — vue console", () => {
  it("script parsable appelant l'endpoint admin, aucun compteur factice", () => {
    const html = renderAvenzaAdminConsole();
    expect(html).toContain('id="avanza-admin-events"');
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? "");
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) {
      expect(() => new Function(script)).not.toThrow();
    }
    expect(scripts.join("\n")).toContain("/api/avanza/admin/events");
    expect(html).not.toMatch(/bac-kpi-value"[^>]*>0</);
  });

  it("mxDate : fr-FR medium/short avec replis défensifs ; mxShortId tronque à 8 caractères", () => {
    const html = renderAvenzaAdminConsole();
    const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
      .map((m) => m[1] ?? "")
      .join("\n");
    expect(script).toContain(
      'new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" })',
    );
    const helpers = script.slice(
      script.indexOf("function mxDate"),
      script.indexOf("function mxEmpty"),
    );
    const { mxDate, mxShortId } = new Function(
      `${helpers}\nreturn { mxDate, mxShortId };`,
    )() as {
      mxDate: (iso?: unknown) => string;
      mxShortId: (value?: unknown) => string;
    };
    const expected = new Intl.DateTimeFormat("fr-FR", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date("2026-12-12T14:21:58.859Z"));
    expect(mxDate("2026-12-12T14:21:58.859Z")).toBe(expected);
    expect(mxDate("2026-12-12T14:21:58.859Z")).not.toContain("2026-12-12T");
    // Replis défensifs : invalide ou fuseau absent → valeur d'origine.
    expect(mxDate("nimporte-quoi")).toBe("nimporte-quoi");
    expect(mxDate("2026-12-12T14:21:58")).toBe("2026-12-12T14:21:58");
    expect(mxDate(undefined)).toBe("—");
    // Troncature des identifiants (propriétaire et événement).
    expect(mxShortId("123e4567-e89b-12d3-a456-426614174000")).toBe("123e4567…");
    expect(mxShortId("court")).toBe("court");
    expect(mxShortId(undefined)).toBe("—");
    // Aucune action ne dépend de l'UUID affiché ; l'intégral reste en title.
    expect(script).toContain("mxShortId(e.ownerId)");
    expect(script).toContain("mxShortId(e.id)");
  });
});
