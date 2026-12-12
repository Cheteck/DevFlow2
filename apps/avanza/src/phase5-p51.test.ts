import { describe, expect, it } from "vitest";
import { AvanzaService } from "./application/avanza.service.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import type { BookingSessionPort } from "./application/ports/booking-session.port.js";
import type {
  ActorReference,
  CreateEventInput,
  CreateSeriesInput,
} from "./domain/avanza.model.js";
import { ForbiddenEventActionError } from "./domain/avanza.errors.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };
const carol: ActorReference = { actorType: "individual", actorId: "user-carol" };

function makeService(port?: BookingSessionPort) {
  const repo = new InMemoryAvanzaRepository();
  return { service: new AvanzaService(repo, port ? { bookingSessionPort: port } : {}), repo };
}

function eventInput(overrides: Partial<CreateEventInput> = {}): CreateEventInput {
  return {
    title: "Événement profil",
    category: "community",
    format: "in_person",
    startsAt: "2027-01-04T08:00:00Z",
    endsAt: "2027-01-04T18:00:00Z",
    timezone: "Africa/Algiers",
    ...overrides,
  };
}

describe("Phase 5 P5.1 — profils gouvernés effectifs à la création", () => {
  it("community par défaut : politique inchangée, profil stocké", async () => {
    const { service } = makeService();
    const event = await service.createEvent(eventInput(), { actor: alice });
    expect(event.profile).toBe("community");
    expect(event.accessPolicy.guestListVisibility).toBe("participants");
  });

  it("conference : défauts du profil appliqués (inscription requise, liste participants)", async () => {
    const { service } = makeService();
    const event = await service.createEvent(eventInput({ profile: "conference" }), { actor: alice });
    expect(event.profile).toBe("conference");
    expect(event.accessPolicy.participationPolicy).toBe("registration_required");
    expect(event.accessPolicy.guestListVisibility).toBe("participants");
  });

  it("conference : liste publique hors bornes ⇒ rejet typé", async () => {
    const { service } = makeService();
    await expect(
      service.createEvent(
        eventInput({ profile: "conference", accessPolicy: { guestListVisibility: "public" } }),
        { actor: alice },
      ),
    ).rejects.toThrow(/hors bornes du profil conference/);
  });

  it("crisis : défauts restrictifs appliqués ; tentative d'ouverture publique rejetée", async () => {
    const { service } = makeService();
    const event = await service.createEvent(eventInput({ profile: "crisis" }), { actor: alice });
    expect(event.accessPolicy.discoverability).toBe("restricted");
    expect(event.accessPolicy.guestListVisibility).toBe("organizers_only");
    await expect(
      service.createEvent(
        eventInput({ profile: "crisis", accessPolicy: { discoverability: "public" } }),
        { actor: alice },
      ),
    ).rejects.toThrow(/hors bornes du profil crisis/);
  });

  it("training : inscription libre (open) hors bornes ⇒ rejet ; upon_validation par défaut appliqué", async () => {
    const { service } = makeService();
    const event = await service.createEvent(eventInput({ profile: "training" }), { actor: alice });
    expect(event.accessPolicy.participationPolicy).toBe("upon_validation");
    await expect(
      service.createEvent(
        eventInput({ profile: "training", accessPolicy: { participationPolicy: "open" } }),
        { actor: alice },
      ),
    ).rejects.toThrow(/hors bornes du profil training/);
  });

  it("profil inconnu ⇒ rejet ; série hérite le profil sur ses occurrences", async () => {
    const { service } = makeService();
    await expect(
      service.createEvent(eventInput({ profile: "pourquoi-pas" }), { actor: alice }),
    ).rejects.toThrow(/non enregistré/);

    const seriesInput: CreateSeriesInput = {
      seriesId: "serie-conf",
      profile: "conference",
      rule: { freq: "weekly", interval: 1, count: 2 },
      timezone: "Africa/Algiers",
      firstStartsAt: "2027-01-04T08:00:00Z",
      durationMinutes: 60,
      title: "Série conférence",
      category: "conference",
      format: "in_person",
    };
    const result = await service.createSeries(seriesInput, { actor: alice });
    expect(result.series.defaults.profile).toBe("conference");
    expect(result.occurrences[0]?.profile).toBe("conference");
    expect(result.occurrences[0]?.accessPolicy.participationPolicy).toBe("registration_required");
  });
});

function fakePort(views: Array<{ id: string; customerId: string; status: string; createdAt: string }>, fail = false): BookingSessionPort {
  return {
    async declareSessionResource() {
      return { resourceId: "bkres-1", version: 1 };
    },
    async suspendResource() {},
    async ensureSessionSlot() {
      return { slotId: "slot-1" };
    },
    async listSlotReservationsForProvider() {
      if (fail) throw new Error("Booking down (liste)");
      return views;
    },
    async listMySlotReservations() {
      return views;
    },
    async cancelSlot() {},
    async withdrawResource() {},
    async cancelReservation() {},
  };
}

describe("Phase 5 P5.1 — reporting organisateur", () => {
  async function setupReported(port: BookingSessionPort) {
    const { service, repo } = makeService(port);
    const event = await service.createEvent(eventInput({ title: "Congrès rapport" }), { actor: alice });
    await service.publishEvent(event.id, { actor: alice });
    await service.register(event.id, { actor: bob });
    await service.register(event.id, { actor: carol });
    const session = await service.createSession(
      event.id,
      { title: "Atelier", startsAt: "2027-01-04T09:00:00Z", endsAt: "2027-01-04T10:00:00Z", capacity: 5 },
      { actor: alice },
    );
    await service.publishSession(session.id, { actor: alice });
    await service.registerForSession(event.id, session.id, { actor: bob });
    return { service, repo, event, session };
  }

  it("organisateur : comptages participations/sessions/collaborations/audit, sources ok", async () => {
    const { service, event } = await setupReported(fakePort([]));
    const report = await service.getEventReport(event.id, { actor: alice });
    expect(report.participationCounts.confirmed).toBe(2);
    expect(report.sessions).toHaveLength(1);
    expect(report.sessions[0]?.countsByStatus.confirmed).toBe(1);
    expect(report.sources.find((s) => s.source === "participations")?.status).toBe("ok");
    expect(report.auditCount).toBeGreaterThan(0);
  });

  it("non-organisateur ⇒ refus ; session déléguée en panne ⇒ source booking-reservations unavailable explicite, reste du rapport présent", async () => {
    const { service, event } = await setupReported(fakePort([]));
    await expect(service.getEventReport(event.id, { actor: bob })).rejects.toBeInstanceOf(
      ForbiddenEventActionError,
    );

    // Installation dédiée : session déléguée (draft) puis publiée, port en panne sur la lecture.
    const failing = makeService(fakePort([], true));
    const failingEvent = await failing.service.createEvent(eventInput({ title: "Congrès panne" }), {
      actor: alice,
    });
    await failing.service.publishEvent(failingEvent.id, { actor: alice });
    const session = await failing.service.createSession(
      failingEvent.id,
      { title: "Déléguée en panne", startsAt: "2027-01-04T09:00:00Z", endsAt: "2027-01-04T10:00:00Z", capacity: 2 },
      { actor: alice },
    );
    await failing.service.delegateSession(session.id, { providerId: "user-alice" }, { actor: alice });
    await failing.service.publishSession(session.id, { actor: alice });
    await failing.service.register(failingEvent.id, { actor: bob });
    const report = await failing.service.getEventReport(failingEvent.id, { actor: alice });
    expect(report.participationCounts.confirmed).toBe(1);
    const bookingSource = report.sources.find((s) => s.source === "booking-reservations");
    expect(bookingSource?.status).toBe("unavailable");
    expect(report.sessions[0]?.authority).toBe("booking");
    expect(report.sessions[0]?.countsByStatus).toEqual({});
  });

  it("rapport de série : agrégats + détail par occurrence, autorité de série requise", async () => {
    const { service } = makeService(fakePort([]));
    const created = await service.createSeries(
      {
        seriesId: "serie-rapport",
        rule: { freq: "weekly", interval: 1, count: 2 },
        timezone: "Africa/Algiers",
        firstStartsAt: "2027-01-04T08:00:00Z",
        durationMinutes: 60,
        publishOccurrences: true,
        title: "Série rapport",
        category: "community",
        format: "in_person",
      },
      { actor: alice },
    );
    await service.register(created.occurrences[0]!.id, { actor: bob });
    const report = await service.getSeriesReport("serie-rapport", { actor: alice });
    expect(report.occurrencesByStatus.published).toBe(2);
    expect(report.perOccurrence).toHaveLength(2);
    expect(report.perOccurrence[0]?.participationCounts.confirmed).toBe(1);
    await expect(service.getSeriesReport("serie-rapport", { actor: bob })).rejects.toBeInstanceOf(
      ForbiddenEventActionError,
    );
  });
});
