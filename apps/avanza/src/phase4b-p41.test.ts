import { describe, expect, it } from "vitest";
import { Router } from "@mosaix/http";
import { AvanzaService } from "./application/avanza.service.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import {
  AvanzaController,
  mountAvanzaControllerRoutes,
} from "./presentation/http/avanza-controller.js";
import type {
  ActorReference,
  AvanzaEvent,
  CreateSessionInput,
} from "./domain/avanza.model.js";
import { DEFAULT_ACCESS_POLICY } from "./domain/access-policy.js";
import { ForbiddenEventActionError } from "./domain/avanza.errors.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };

function makeService() {
  const repo = new InMemoryAvanzaRepository();
  return { service: new AvanzaService(repo), repo };
}

/** Occurrence publiée 2027-01-04 08:00→12:00Z (Alger), organisateur alice. */
async function publishedOccurrence(
  service: AvanzaService,
  overrides: Partial<AvanzaEvent> = {},
): Promise<AvanzaEvent> {
  const event: AvanzaEvent = {
    id: "ev-1",
    title: "Journée portes ouvertes",
    category: "community",
    format: "in_person",
    startsAt: "2027-01-04T08:00:00.000Z",
    endsAt: "2027-01-04T12:00:00.000Z",
    timezone: "Africa/Algiers",
    seriesId: null,
    occurrenceIndex: null,
    createdBy: alice,
    owner: alice,
    organizers: [alice],
    status: "published",
    accessPolicy: { ...DEFAULT_ACCESS_POLICY },
    capacity: 20,
    createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
    ...overrides,
  };
  const repo = (service as unknown as { repository: InMemoryAvanzaRepository }).repository;
  await repo.saveEvent(event);
  return event;
}

function sessionInput(overrides: Partial<CreateSessionInput> = {}): CreateSessionInput {
  return {
    title: "Atelier découverte",
    startsAt: "2027-01-04T09:00:00Z",
    endsAt: "2027-01-04T10:00:00Z",
    ...overrides,
  };
}

describe("Phase 4b P4b.1 — création de session (droits + fenêtre)", () => {
  it("organisateur : session draft créée, autorité interne, fait post-commit", async () => {
    const { service, repo } = makeService();
    await publishedOccurrence(service);
    const session = await service.createSession("ev-1", sessionInput({ speakers: [bob] }), {
      actor: alice,
    });
    expect(session.status).toBe("draft");
    expect(session.capacityAuthority).toBe("internal");
    expect(session.capacity).toBeNull();
    expect((await repo.getSession(session.id))?.title).toBe("Atelier découverte");
    expect(service.getRecordedEvents().map((e) => e.type)).toContain("avanza.session.created");
  });

  it("non-organisateur ⇒ refus ; operationalAccess none verrouille un organisateur non-propriétaire", async () => {
    const { service } = makeService();
    await publishedOccurrence(service);
    await expect(
      service.createSession("ev-1", sessionInput(), { actor: bob }),
    ).rejects.toBeInstanceOf(ForbiddenEventActionError);

    const { service: svc2 } = makeService();
    const carol: ActorReference = { actorType: "individual", actorId: "user-carol" };
    await publishedOccurrence(svc2, {
      organizers: [alice, carol],
      accessPolicy: { ...DEFAULT_ACCESS_POLICY, operationalAccess: "none" },
    });
    await expect(
      svc2.createSession("ev-1", sessionInput(), { actor: carol }),
    ).rejects.toBeInstanceOf(ForbiddenEventActionError);
    // Le propriétaire conserve l'accès de secours.
    await expect(svc2.createSession("ev-1", sessionInput(), { actor: alice })).resolves.toBeTruthy();
  });

  it("hors fenêtre, fin<=début, intervenant inconnu, capacité invalide ⇒ rejets explicites", async () => {
    const { service } = makeService();
    await publishedOccurrence(service);
    await expect(
      service.createSession("ev-1", sessionInput({ startsAt: "2027-01-04T07:00:00Z" }), { actor: alice }),
    ).rejects.toThrow(/hors fenêtre/);
    await expect(
      service.createSession("ev-1", sessionInput({ endsAt: "2027-01-04T13:00:00Z" }), { actor: alice }),
    ).rejects.toThrow(/hors fenêtre/);
    await expect(
      service.createSession(
        "ev-1",
        sessionInput({ startsAt: "2027-01-04T10:00:00Z", endsAt: "2027-01-04T09:00:00Z" }),
        { actor: alice },
      ),
    ).rejects.toThrow(/postérieur/);
    await expect(
      service.createSession(
        "ev-1",
        sessionInput({ speakers: [{ actorType: "bac_delegate", actorId: "x" }] }),
        { actor: alice },
      ),
    ).rejects.toThrow(/non enregistré/);
    await expect(
      service.createSession("ev-1", sessionInput({ capacity: 0 }), { actor: alice }),
    ).rejects.toThrow(/capacity de session/);
  });
});

describe("Phase 4b P4b.1 — publication / annulation / replanification", () => {
  it("publication interdite sous occurrence draft ; autorisée sous published ; double publication rejetée", async () => {
    const { service } = makeService();
    await publishedOccurrence(service, { id: "ev-draft", status: "draft" });
    await publishedOccurrence(service);
    const draftSession = await service.createSession("ev-draft", sessionInput(), { actor: alice });
    await expect(service.publishSession(draftSession.id, { actor: alice })).rejects.toThrow(
      /pas publiée/,
    );

    const session = await service.createSession("ev-1", sessionInput(), { actor: alice });
    const published = await service.publishSession(session.id, { actor: alice });
    expect(published.status).toBe("published");
    await expect(service.publishSession(session.id, { actor: alice })).rejects.toThrow(/non publiable/);
    expect(
      service.getRecordedEvents().filter((e) => e.type === "avanza.session.published"),
    ).toHaveLength(1);
  });

  it("annulation idempotente ; session annulée non replanifiable ; replanification bornée à la fenêtre", async () => {
    const { service } = makeService();
    await publishedOccurrence(service);
    const session = await service.createSession("ev-1", sessionInput(), { actor: alice });
    const moved = await service.rescheduleSession(
      session.id,
      "2027-01-04T10:00:00Z",
      "2027-01-04T11:00:00Z",
      { actor: alice },
    );
    expect(moved.startsAt).toBe("2027-01-04T10:00:00Z");
    await expect(
      service.rescheduleSession(session.id, "2027-01-04T11:30:00Z", "2027-01-04T12:30:00Z", {
        actor: alice,
      }),
    ).rejects.toThrow(/hors fenêtre/);

    const cancelled = await service.cancelSession(session.id, { actor: alice });
    expect(cancelled.alreadyCancelled).toBe(false);
    expect(cancelled.session.status).toBe("cancelled");
    const replay = await service.cancelSession(session.id, { actor: alice });
    expect(replay.alreadyCancelled).toBe(true);
    await expect(
      service.rescheduleSession(session.id, "2027-01-04T09:00:00Z", "2027-01-04T10:00:00Z", {
        actor: alice,
      }),
    ).rejects.toThrow(/annulée non replanifiable/);
    expect(
      service.getRecordedEvents().filter((e) => e.type === "avanza.session.cancelled"),
    ).toHaveLength(1);
  });

  it("non-organisateur : publication/annulation/replanification refusées", async () => {
    const { service } = makeService();
    await publishedOccurrence(service);
    const session = await service.createSession("ev-1", sessionInput(), { actor: alice });
    await expect(service.publishSession(session.id, { actor: bob })).rejects.toBeInstanceOf(
      ForbiddenEventActionError,
    );
    await expect(service.cancelSession(session.id, { actor: bob })).rejects.toBeInstanceOf(
      ForbiddenEventActionError,
    );
    await expect(
      service.rescheduleSession(session.id, "2027-01-04T10:00:00Z", "2027-01-04T11:00:00Z", {
        actor: bob,
      }),
    ).rejects.toBeInstanceOf(ForbiddenEventActionError);
  });
});

describe("Phase 4b P4b.1 — lecture filtrée des sessions", () => {
  it("organisateur : tous statuts ; tiers : publiées seulement ; occurrence restreinte invisible ⇒ erreur", async () => {
    const { service } = makeService();
    await publishedOccurrence(service);
    const draft = await service.createSession("ev-1", sessionInput({ title: "Brouillon" }), {
      actor: alice,
    });
    const pub = await service.createSession("ev-1", sessionInput({ title: "Publiée" }), {
      actor: alice,
    });
    await service.publishSession(pub.id, { actor: alice });

    expect((await service.listSessionsVisible("ev-1", alice)).map((s) => s.id).sort()).toEqual(
      [draft.id, pub.id].sort(),
    );
    expect((await service.listSessionsVisible("ev-1", bob)).map((s) => s.id)).toEqual([pub.id]);
    expect((await service.listSessionsVisible("ev-1", null)).map((s) => s.id)).toEqual([pub.id]);

    const { service: svc2 } = makeService();
    await publishedOccurrence(svc2, {
      id: "ev-restr",
      accessPolicy: { ...DEFAULT_ACCESS_POLICY, discoverability: "restricted", contentVisibility: "restricted" },
    });
    await expect(svc2.listSessionsVisible("ev-restr", bob)).rejects.toThrow(/non visible/);
  });
});

describe("Phase 4b P4b.1 — HTTP (401/403/201, lecture)", () => {
  it("création gardée event:manage ; lecture filtrée publiée pour anonyme authentifié sans droit", async () => {
    const { service } = makeService();
    await publishedOccurrence(service, { id: "ev-http" });
    const router = new Router();
    mountAvanzaControllerRoutes(router, new AvanzaController(service));
    const aliceP = {
      sub: "user-alice",
      tenantId: "default",
      roles: [],
      permissions: ["avanza:event:manage:tenant"],
    };
    const post = (path: string, principal?: unknown, body: unknown = sessionInput()) =>
      router.handle({ method: "POST", path, headers: {}, query: {}, params: {}, body, principal } as never);

    expect((await post("/avanza/events/ev-http/sessions", undefined)).statusCode).toBe(401);
    expect(
      (
        await post("/avanza/events/ev-http/sessions", {
          sub: "user-bob",
          tenantId: "default",
          roles: [],
          permissions: ["avanza:event:read:tenant"],
        })
      ).statusCode,
    ).toBe(403);
    const created = await post("/avanza/events/ev-http/sessions", aliceP);
    expect(created.statusCode).toBe(201);
    const sessionId = (created.body as { session: { id: string } }).session.id;

    const published = await post(`/avanza/events/ev-http/sessions/${sessionId}/publish`, aliceP, {});
    expect(published.statusCode).toBe(200);

    const list = await router.handle({
      method: "GET",
      path: "/avanza/events/ev-http/sessions",
      headers: {},
      query: {},
      params: {},
    } as never);
    expect(list.statusCode).toBe(200);
    expect((list.body as { sessions: unknown[] }).sessions).toHaveLength(1);

    const missing = await post("/avanza/events/ev-http/sessions/inexistante/publish", aliceP, {});
    expect(missing.statusCode).toBe(404);
  });
});
