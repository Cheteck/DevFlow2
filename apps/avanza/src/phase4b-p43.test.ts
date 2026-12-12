import { describe, expect, it } from "vitest";
import { AvanzaService } from "./application/avanza.service.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import type { ActorReference, AvanzaEvent } from "./domain/avanza.model.js";
import { DEFAULT_ACCESS_POLICY } from "./domain/access-policy.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };
const carol: ActorReference = { actorType: "individual", actorId: "user-carol" };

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

async function publishedSession(
  service: AvanzaService,
  eventId: string,
  title: string,
  startsAt = "2027-01-04T09:00:00Z",
  endsAt = "2027-01-04T10:00:00Z",
) {
  const session = await service.createSession(eventId, { title, startsAt, endsAt }, { actor: alice });
  return service.publishSession(session.id, { actor: alice });
}

describe("Phase 4b P4b.3 — cascade d'annulation d'occurrence", () => {
  it("annule occurrence + sessions actives + inscriptions ; déjà annulées ni réécrites ni réémises", async () => {
    const { service, repo } = makeService();
    await seedOccurrence(service);
    const sPub = await publishedSession(service, "ev-1", "Publiée");
    const sDraft = await service.createSession(
      "ev-1",
      { title: "Brouillon", startsAt: "2027-01-04T11:00:00Z", endsAt: "2027-01-04T12:00:00Z" },
      { actor: alice },
    );
    const sDead = await publishedSession(service, "ev-1", "Déjà annulée", "2027-01-04T13:00:00Z", "2027-01-04T14:00:00Z");
    const deadCancel = await service.cancelSession(sDead.id, { actor: alice });
    await service.register("ev-1", { actor: bob });
    const reg = await service.registerForSession("ev-1", sPub.id, { actor: bob });

    const cancelled = await service.cancelEvent("ev-1", { actor: alice });
    expect(cancelled.status).toBe("cancelled");
    expect((await repo.getSession(sPub.id))?.status).toBe("cancelled");
    expect((await repo.getSession(sDraft.id))?.status).toBe("cancelled");
    const deadAfter = await repo.getSession(sDead.id);
    expect(deadAfter?.status).toBe("cancelled");
    expect(deadAfter?.cancelledAt).toBe(deadCancel.session.cancelledAt);
    expect((await repo.getSessionRegistration(reg.registration.id))?.registration).toBe("cancelled");

    const types = service.getRecordedEvents();
    expect(types.filter((e) => e.type === "avanza.session.cancelled").map((e) => e.aggregateId).sort()).toEqual(
      [sPub.id, sDraft.id, sDead.id].sort(),
    );
    expect(types.filter((e) => e.aggregateId === sDead.id && e.type === "avanza.session.cancelled")).toHaveLength(1);
    expect(types.filter((e) => e.type === "avanza.session.registration_cancelled")).toHaveLength(1);
    expect(types.filter((e) => e.type === "avanza.event.cancelled")).toHaveLength(1);
  });

  it("cancelSeries : futures + leurs sessions annulées en cascade ; passé intact", async () => {
    const { service, repo } = makeService();
    const DAY = 24 * 3600_000;
    const daysFromNow = (n: number) => new Date(Date.now() + n * DAY).toISOString();
    const created = await service.createSeries(
      {
        seriesId: "serie-cascade",
        rule: { freq: "weekly", interval: 1, count: 4 },
        timezone: "Africa/Algiers",
        firstStartsAt: daysFromNow(-13),
        durationMinutes: 600,
        publishOccurrences: true,
        title: "Série cascade",
        category: "community",
        format: "in_person",
      },
      { actor: alice },
    );
    // Session dans l'occurrence passée :0 et dans la future :2.
    const occ0 = created.occurrences[0]!;
    const occ2 = created.occurrences[2]!;
    const sPast = await service.createSession(
      occ0.id,
      { title: "Passée", startsAt: occ0.startsAt, endsAt: occ0.endsAt },
      { actor: alice },
    );
    await service.publishSession(sPast.id, { actor: alice });
    const sFuture = await service.createSession(
      occ2.id,
      { title: "Future", startsAt: occ2.startsAt, endsAt: occ2.endsAt },
      { actor: alice },
    );
    await service.publishSession(sFuture.id, { actor: alice });
    await service.register(occ2.id, { actor: bob });
    const reg = await service.registerForSession(occ2.id, sFuture.id, { actor: bob });

    const result = await service.cancelSeries("serie-cascade", { actor: alice });
    expect(result.cancelledOccurrences.map((o) => o.id)).toEqual([occ2.id, created.occurrences[3]!.id]);
    expect((await repo.getSession(sFuture.id))?.status).toBe("cancelled");
    expect((await repo.getSessionRegistration(reg.registration.id))?.registration).toBe("cancelled");
    expect((await repo.getEvent(occ0.id))?.status).toBe("published");
    expect((await repo.getSession(sPast.id))?.status).toBe("published");
    expect(
      service.getRecordedEvents().filter((e) => e.type === "avanza.session.cancelled").map((e) => e.aggregateId),
    ).toEqual([sFuture.id]);
  });
});

describe("Phase 4b P4b.3 — garde postpone (D-B8)", () => {
  it("rejette un report excluant une session active ; accepte élargissement ; session annulée exclue du contrôle", async () => {
    const { service, repo } = makeService();
    await seedOccurrence(service);
    const session = await publishedSession(service, "ev-1", "Matin");

    await expect(
      service.postponeEvent("ev-1", { actor: alice }, "2027-01-04T10:00:00.000Z", "2027-01-04T20:00:00.000Z"),
    ).rejects.toThrow(/sessions actives sortiraient/);
    expect((await repo.getEvent("ev-1"))?.status).toBe("published");

    const widened = await service.postponeEvent(
      "ev-1",
      { actor: alice },
      "2027-01-04T07:00:00.000Z",
      "2027-01-04T19:00:00.000Z",
    );
    expect(widened.status).toBe("postponed");
    expect(widened.startsAt).toBe("2027-01-04T07:00:00.000Z");

    // Session annulée : le rétrécissement qui l'exclut n'est plus bloqué
    // (retour en published entre les deux reports — postponed→postponed est interdit).
    await service.publishEvent("ev-1", { actor: alice });
    await service.cancelSession(session.id, { actor: alice });
    await service.postponeEvent(
      "ev-1",
      { actor: alice },
      "2027-01-04T11:00:00.000Z",
      "2027-01-04T12:00:00.000Z",
    );
    expect((await repo.getEvent("ev-1"))?.startsAt).toBe("2027-01-04T11:00:00.000Z");
  });
});

describe("Phase 4b P4b.3 — concurrence en processus (invariants finaux)", () => {
  it("annulation d'occurrence contre inscription concurrente : jamais de registration active sous occurrence annulée", async () => {
    const { service, repo } = makeService();
    await seedOccurrence(service);
    const session = await publishedSession(service, "ev-1", "Concurrencée");
    await service.register("ev-1", { actor: bob });

    const settled = await Promise.allSettled([
      service.cancelEvent("ev-1", { actor: alice }),
      service.registerForSession("ev-1", session.id, { actor: bob }),
    ]);
    const occurrence = await repo.getEvent("ev-1");
    const regs = await repo.listSessionRegistrationsBySession(session.id);
    expect(occurrence?.status).toBe("cancelled");
    expect(regs.filter((r) => r.registration !== "cancelled")).toEqual([]);
    // L'inscription a soit abouti puis été annulée par la cascade, soit été refusée.
    expect(settled[1]?.status === "fulfilled" || settled[1]?.status === "rejected").toBe(true);
  });

  it("report contre création de session concurrente : sessions actives toujours ⊆ fenêtre finale", async () => {
    const { service, repo } = makeService();
    await seedOccurrence(service);
    const settled = await Promise.allSettled([
      service.postponeEvent("ev-1", { actor: alice }, "2027-01-04T10:00:00.000Z", "2027-01-04T20:00:00.000Z"),
      service.createSession(
        "ev-1",
        { title: "Zone exclue", startsAt: "2027-01-04T08:30:00Z", endsAt: "2027-01-04T09:00:00Z" },
        { actor: alice },
      ),
    ]);
    expect(settled.some((s) => s.status === "rejected")).toBe(true);
    const occurrence = await repo.getEvent("ev-1");
    const sessions = await repo.listSessionsByEvent("ev-1");
    for (const s of sessions.filter((x) => x.status !== "cancelled")) {
      expect(new Date(s.startsAt).getTime()).toBeGreaterThanOrEqual(
        new Date(occurrence!.startsAt).getTime(),
      );
      expect(new Date(s.endsAt).getTime()).toBeLessThanOrEqual(
        new Date(occurrence!.endsAt).getTime(),
      );
    }
  });
});
