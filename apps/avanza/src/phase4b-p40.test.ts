import { describe, expect, it } from "vitest";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import type {
  ActorReference,
  EventSession,
  SessionRegistration,
} from "./domain/avanza.model.js";
import { SessionAlreadyExistsError } from "./domain/avanza.errors.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };

function makeSession(id: string, eventId: string, startsAt: string): EventSession {
  return {
    id,
    eventId,
    title: `Session ${id}`,
    startsAt,
    endsAt: startsAt,
    speakers: [],
    capacity: null,
    status: "draft",
    capacityAuthority: "internal",
    createdBy: alice,
    createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
  };
}

describe("Phase 4b P4b.0 — repository sessions (contrats)", () => {
  it("saveSessionWithAudit : roundtrip trié par départ ; doublon d'id rejeté sans écriture", async () => {
    const repo = new InMemoryAvanzaRepository();
    // Fenêtre d'occurrence seedée (validation transactionnelle P4c.3 : la
    // session doit tenir dans la fenêtre relue en transaction).
    await repo.saveEvent({
      id: "ev-1",
      title: "Congrès",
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
      accessPolicy: {
        discoverability: "public",
        contentVisibility: "public",
        participationPolicy: "open",
        guestListVisibility: "participants",
        collaborationAccess: "restricted",
        operationalAccess: "organizers_only",
      },
      capacity: 20,
      createdAt: "2027-01-01T00:00:00Z",
      updatedAt: "2027-01-01T00:00:00Z",
    });
    await repo.saveSessionWithAudit(makeSession("s2", "ev-1", "2027-01-04T10:00:00Z"), {
      id: "a2",
      eventId: "ev-1",
      actor: alice,
      action: "session.created",
      at: "2027-01-01T00:00:00Z",
    });
    await repo.saveSessionWithAudit(makeSession("s1", "ev-1", "2027-01-04T09:00:00Z"), {
      id: "a1",
      eventId: "ev-1",
      actor: alice,
      action: "session.created",
      at: "2027-01-01T00:00:00Z",
    });
    expect((await repo.listSessionsByEvent("ev-1")).map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(await repo.listSessionsByEvent("ev-autre")).toEqual([]);
    await expect(
      repo.saveSessionWithAudit(makeSession("s1", "ev-1", "2027-01-04T09:00:00Z"), {
        id: "a3",
        eventId: "ev-1",
        actor: alice,
        action: "session.created",
        at: "2027-01-01T00:00:00Z",
      }),
    ).rejects.toBeInstanceOf(SessionAlreadyExistsError);
    expect((await repo.listAudit("ev-1")).map((a) => a.id).sort()).toEqual(["a1", "a2"]);
  });

  it("registrations : lecture par acteur, FIFO (createdAt, id), périmètre occurrence", async () => {
    const repo = new InMemoryAvanzaRepository();
    const reg = (id: string, sessionId: string, eventId: string, actor: ActorReference, createdAt: string): SessionRegistration => ({
      id,
      sessionId,
      eventId,
      actor,
      registration: "waitlisted",
      createdAt,
      updatedAt: createdAt,
    });
    await repo.saveSessionRegistration(reg("r2", "s1", "ev-1", bob, "2027-01-01T00:02:00Z"));
    await repo.saveSessionRegistration(reg("r1", "s1", "ev-1", alice, "2027-01-01T00:01:00Z"));
    await repo.saveSessionRegistration(reg("r3", "s9", "ev-2", bob, "2027-01-01T00:03:00Z"));

    expect((await repo.listSessionRegistrationsBySession("s1")).map((r) => r.id)).toEqual(["r1", "r2"]);
    expect((await repo.getSessionRegistrationByActor("s1", "individual:user-bob"))?.id).toBe("r2");
    expect((await repo.listSessionRegistrationsByActorOnEvent("ev-1", "individual:user-bob")).map((r) => r.id)).toEqual(["r2"]);
    expect((await repo.listSessionRegistrationsByActorOnEvent("ev-2", "individual:user-bob")).map((r) => r.id)).toEqual(["r3"]);
    expect((await repo.getSessionRegistration("r1"))?.sessionId).toBe("s1");
  });
});
