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
} from "./domain/avanza.model.js";
import { DEFAULT_ACCESS_POLICY } from "./domain/access-policy.js";
import {
  ForbiddenEventActionError,
  SessionNotFoundError,
  SessionRegistrationNotFoundError,
} from "./domain/avanza.errors.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };
const carol: ActorReference = { actorType: "individual", actorId: "user-carol" };
const dave: ActorReference = { actorType: "individual", actorId: "user-dave" };

function makeService() {
  const repo = new InMemoryAvanzaRepository();
  return { service: new AvanzaService(repo), repo };
}

async function seedOccurrence(
  service: AvanzaService,
  overrides: Partial<AvanzaEvent> = {},
): Promise<AvanzaEvent> {
  const event: AvanzaEvent = {
    id: "ev-1",
    title: "Journée congrès",
    category: "community",
    format: "in_person",
    startsAt: "2027-01-04T08:00:00.000Z",
    endsAt: "2027-01-04T18:00:00.000Z",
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

async function confirmedSession(
  service: AvanzaService,
  eventId: string,
  capacity: number | null,
  title = "Atelier",
) {
  const session = await service.createSession(
    eventId,
    {
      title,
      startsAt: "2027-01-04T09:00:00Z",
      endsAt: "2027-01-04T10:00:00Z",
      capacity,
    },
    { actor: alice },
  );
  return service.publishSession(session.id, { actor: alice });
}

describe("Phase 4b P4b.2 — prérequis d'inscription (D-B4)", () => {
  it("intention seule refusée ; après inscription confirmée à l'occurrence, acceptée", async () => {
    const { service } = makeService();
    await seedOccurrence(service);
    const session = await confirmedSession(service, "ev-1", null);
    await service.setIntention("ev-1", { actor: bob }, "going");
    await expect(service.registerForSession("ev-1", session.id, { actor: bob })).rejects.toBeInstanceOf(
      ForbiddenEventActionError,
    );
    await service.register("ev-1", { actor: bob });
    const result = await service.registerForSession("ev-1", session.id, { actor: bob });
    expect(result.registration.registration).toBe("confirmed");
    expect(result.replayed).toBe(false);
  });

  it("upon_validation : pending refusé (pas de double pending), accepté après confirmation organisateur", async () => {
    const { service } = makeService();
    await seedOccurrence(service, {
      accessPolicy: { ...DEFAULT_ACCESS_POLICY, participationPolicy: "upon_validation" },
    });
    const session = await confirmedSession(service, "ev-1", null);
    const pending = await service.register("ev-1", { actor: bob });
    expect(pending.registration).toBe("pending");
    await expect(service.registerForSession("ev-1", session.id, { actor: bob })).rejects.toBeInstanceOf(
      ForbiddenEventActionError,
    );
    await service.confirmRegistration("ev-1", pending.id, { actor: alice });
    const result = await service.registerForSession("ev-1", session.id, { actor: bob });
    expect(result.registration.registration).toBe("confirmed");
  });

  it("session/occurrence non publiées ou hors périmètre ⇒ refus/404 scopés", async () => {
    const { service } = makeService();
    await seedOccurrence(service);
    const draftSession = await service.createSession(
      "ev-1",
      { title: "Brouillon", startsAt: "2027-01-04T09:00:00Z", endsAt: "2027-01-04T10:00:00Z" },
      { actor: alice },
    );
    await service.register("ev-1", { actor: bob });
    await expect(
      service.registerForSession("ev-1", draftSession.id, { actor: bob }),
    ).rejects.toThrow(/non publiée/);
    await expect(
      service.registerForSession("ev-autre", draftSession.id, { actor: bob }),
    ).rejects.toBeInstanceOf(SessionNotFoundError);
  });
});

describe("Phase 4b P4b.2 — capacité, waitlist FIFO, promotion, rejeu", () => {
  it("capacité 1 : confirmé, waitlist FIFO, annulation ⇒ promotion unique, rejeu sans effet", async () => {
    const { service, repo } = makeService();
    await seedOccurrence(service);
    const session = await confirmedSession(service, "ev-1", 1);
    for (const actor of [bob, carol, dave]) await service.register("ev-1", { actor });

    const rBob = await service.registerForSession("ev-1", session.id, { actor: bob });
    const rCarol = await service.registerForSession("ev-1", session.id, { actor: carol });
    const rDave = await service.registerForSession("ev-1", session.id, { actor: dave });
    expect(rBob.registration.registration).toBe("confirmed");
    expect([rCarol.registration.registration, rDave.registration.registration]).toEqual([
      "waitlisted",
      "waitlisted",
    ]);

    // Rejeu bob : même ligne, replayed, aucune écriture.
    const replay = await service.registerForSession("ev-1", session.id, { actor: bob });
    expect(replay.replayed).toBe(true);
    expect(replay.registration.id).toBe(rBob.registration.id);

    const cancelled = await service.cancelSessionRegistration("ev-1", session.id, rBob.registration.id, {
      actor: bob,
    });
    expect(cancelled.promoted?.id).toBe(rCarol.registration.id);
    expect((await repo.getSessionRegistration(rCarol.registration.id))?.registration).toBe("confirmed");
    expect((await repo.getSessionRegistration(rDave.registration.id))?.registration).toBe("waitlisted");

    // Rejeu d'annulation : pas de double promotion.
    const factsBefore = service.getRecordedEvents().length;
    const replayCancel = await service.cancelSessionRegistration("ev-1", session.id, rBob.registration.id, {
      actor: bob,
    });
    expect(replayCancel.alreadyCancelled).toBe(true);
    expect(replayCancel.promoted).toBeNull();
    expect(service.getRecordedEvents()).toHaveLength(factsBefore);
    expect(
      service.getRecordedEvents().filter((e) => e.type === "avanza.session.promoted"),
    ).toHaveLength(1);
  });

  it("réinscription après annulation : même ligne réactivée en fin de file (waitlist si pleine)", async () => {
    const { service, repo } = makeService();
    await seedOccurrence(service);
    const session = await confirmedSession(service, "ev-1", 1);
    await service.register("ev-1", { actor: bob });
    await service.register("ev-1", { actor: carol });
    const rBob = await service.registerForSession("ev-1", session.id, { actor: bob });
    const rCarol = await service.registerForSession("ev-1", session.id, { actor: carol });
    await service.cancelSessionRegistration("ev-1", session.id, rBob.registration.id, { actor: bob });
    // Carol promue ; bob se réinscrit ⇒ waitlisted (même ligne).
    const again = await service.registerForSession("ev-1", session.id, { actor: bob });
    expect(again.registration.id).toBe(rBob.registration.id);
    expect(again.registration.registration).toBe("waitlisted");
    expect(again.replayed).toBe(false);
    expect((await repo.getSessionRegistration(rCarol.registration.id))?.registration).toBe("confirmed");
  });

  it("concurrence en processus (capacité 2, 4 acteurs) : exactement 2 confirmés", async () => {
    const { service } = makeService();
    await seedOccurrence(service);
    const session = await confirmedSession(service, "ev-1", 2);
    const actors = [bob, carol, dave, alice];
    for (const actor of actors) await service.register("ev-1", { actor });
    const results = await Promise.all(
      actors.map((actor) => service.registerForSession("ev-1", session.id, { actor })),
    );
    expect(results.filter((r) => r.registration.registration === "confirmed")).toHaveLength(2);
    expect(results.filter((r) => r.registration.registration === "waitlisted")).toHaveLength(2);
  });
});

describe("Phase 4b P4b.2 — annulation scopée et droits tiers", () => {
  it("registrationId hors session de l'URL ⇒ 404 scopé ; tiers non-organisateur ⇒ refus ; organisateur ⇒ OK", async () => {
    const { service } = makeService();
    await seedOccurrence(service);
    const s1 = await confirmedSession(service, "ev-1", null, "S1");
    const s2 = await confirmedSession(service, "ev-1", null, "S2");
    await service.register("ev-1", { actor: bob });
    const reg = await service.registerForSession("ev-1", s1.id, { actor: bob });

    await expect(
      service.cancelSessionRegistration("ev-1", s2.id, reg.registration.id, { actor: bob }),
    ).rejects.toBeInstanceOf(SessionRegistrationNotFoundError);
    await expect(
      service.cancelSessionRegistration("ev-1", s1.id, reg.registration.id, { actor: carol }),
    ).rejects.toBeInstanceOf(ForbiddenEventActionError);
    const byOrg = await service.cancelSessionRegistration("ev-1", s1.id, reg.registration.id, {
      actor: alice,
    });
    expect(byOrg.alreadyCancelled).toBe(false);
  });
});

describe("Phase 4b P4b.2 — cascade annulation de participation (D-B6)", () => {
  it("retrait auto des inscriptions actives + promotions, historique conservé", async () => {
    const { service, repo } = makeService();
    await seedOccurrence(service);
    const s1 = await confirmedSession(service, "ev-1", 1, "S1");
    const s2 = await confirmedSession(service, "ev-1", 1, "S2");
    const bobPart = await service.register("ev-1", { actor: bob });
    await service.register("ev-1", { actor: carol });
    const bobS1 = await service.registerForSession("ev-1", s1.id, { actor: bob });
    const bobS2 = await service.registerForSession("ev-1", s2.id, { actor: bob });
    const carolS1 = await service.registerForSession("ev-1", s1.id, { actor: carol });
    expect(carolS1.registration.registration).toBe("waitlisted");

    await service.cancelParticipation("ev-1", bobPart.id, { actor: bob });

    expect((await repo.getSessionRegistration(bobS1.registration.id))?.registration).toBe("cancelled");
    expect((await repo.getSessionRegistration(bobS2.registration.id))?.registration).toBe("cancelled");
    expect((await repo.getSessionRegistration(carolS1.registration.id))?.registration).toBe("confirmed");
    const bobFacts = service
      .getRecordedEvents()
      .filter((e) => e.type === "avanza.session.registration_cancelled" && e.payload["cascade"] === "participation_cancelled");
    expect(bobFacts).toHaveLength(2);
  });
});

describe("Phase 4b P4b.2 — HTTP (401/403/201/200, scope 404)", () => {
  it("inscription gardée participation:register ; rejeu 200 ; annulation hors scope 404", async () => {
    const { service } = makeService();
    await seedOccurrence(service);
    const session = await confirmedSession(service, "ev-1", null);
    await service.register("ev-1", { actor: bob });
    const router = new Router();
    mountAvanzaControllerRoutes(router, new AvanzaController(service));
    const bobP = {
      sub: "user-bob",
      tenantId: "default",
      roles: [],
      permissions: ["avanza:participation:register:tenant"],
    };
    const call = (path: string, principal?: unknown, body: unknown = {}) =>
      router.handle({ method: "POST", path, headers: {}, query: {}, params: {}, body, principal } as never);

    expect((await call(`/avanza/events/ev-1/sessions/${session.id}/registrations`, undefined)).statusCode).toBe(401);
    expect(
      (
        await call(`/avanza/events/ev-1/sessions/${session.id}/registrations`, {
          sub: "user-bob",
          tenantId: "default",
          roles: [],
          permissions: [],
        })
      ).statusCode,
    ).toBe(403);
    const created = await call(`/avanza/events/ev-1/sessions/${session.id}/registrations`, bobP);
    expect(created.statusCode).toBe(201);
    const replay = await call(`/avanza/events/ev-1/sessions/${session.id}/registrations`, bobP);
    expect(replay.statusCode).toBe(200);
    expect((replay.body as { replayed?: boolean }).replayed).toBe(true);

    const regId = (created.body as { registration: { id: string } }).registration.id;
    const wrongScope = await call(
      `/avanza/events/ev-1/sessions/autre-session/registrations/${regId}/cancel`,
      bobP,
    );
    expect(wrongScope.statusCode).toBe(404);
    const ok = await call(
      `/avanza/events/ev-1/sessions/${session.id}/registrations/${regId}/cancel`,
      bobP,
    );
    expect(ok.statusCode).toBe(200);
  });
});
