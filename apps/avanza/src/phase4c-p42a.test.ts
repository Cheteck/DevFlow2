import { describe, expect, it } from "vitest";
import { Router } from "@mosaix/http";
import { AvanzaService } from "./application/avanza.service.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import {
  AvanzaController,
  mountAvanzaControllerRoutes,
} from "./presentation/http/avanza-controller.js";
import type {
  BookingReservationView,
  BookingSessionPort,
} from "./application/ports/booking-session.port.js";
import type { ActorReference, AvanzaEvent } from "./domain/avanza.model.js";
import { DEFAULT_ACCESS_POLICY } from "./domain/access-policy.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };
const carol: ActorReference = { actorType: "individual", actorId: "user-carol" };

interface FakeState {
  views: BookingReservationView[];
  failList: boolean;
  providerCalls: number;
  myCalls: number;
}

function fakePort(state: FakeState): BookingSessionPort {
  return {
    async declareSessionResource() {
      return { resourceId: "bkres-test-1", version: 1 };
    },
    async suspendResource() {},
    async ensureSessionSlot() {
      return { slotId: "slot-test-1" };
    },
    async listSlotReservationsForProvider(args) {
      state.providerCalls += 1;
      if (state.failList) throw new Error("Booking indisponible (liste)");
      expect(args.providerId).toBe("user-alice");
      return state.views;
    },
    async listMySlotReservations(args) {
      state.myCalls += 1;
      if (state.failList) throw new Error("Booking indisponible (liste)");
      return state.views.filter((v) => v.customerId === args.customerId);
    },
    async cancelSlot() {},
    async withdrawResource() {},
    async cancelReservation() {},
  };
}

function makeService(withPort = true) {
  const repo = new InMemoryAvanzaRepository();
  const state: FakeState = { views: [], failList: false, providerCalls: 0, myCalls: 0 };
  const service = new AvanzaService(repo, withPort ? { bookingSessionPort: fakePort(state) } : {});
  return { service, repo, state };
}

async function seedOccurrence(
  service: AvanzaService,
  overrides: Partial<AvanzaEvent> = {},
): Promise<AvanzaEvent> {
  const event: AvanzaEvent = {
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

async function delegatedPublishedSession(service: AvanzaService) {
  const session = await service.createSession(
    "ev-1",
    { title: "Atelier délégué", startsAt: "2027-01-04T09:00:00Z", endsAt: "2027-01-04T10:00:00Z", capacity: 2 },
    { actor: alice },
  );
  await service.delegateSession(session.id, { providerId: "user-alice" }, { actor: alice });
  return service.publishSession(session.id, { actor: alice });
}

const VIEWS: BookingReservationView[] = [
  { id: "res-bob", customerId: "user-bob", status: "confirmed", createdAt: "2027-01-02T00:00:00.000Z" },
  { id: "res-carol", customerId: "user-carol", status: "held", createdAt: "2027-01-02T00:01:00.000Z", holdExpiresAt: "2027-01-02T00:16:00.000Z" },
];

describe("Phase 4c P4c.2a — lecture déléguée (reader Booking, aucune écriture locale)", () => {
  it("organisateur : toutes les réservations, statuts bruts distingués (held ≠ confirmed)", async () => {
    const { service, state } = makeService();
    await seedOccurrence(service);
    const session = await delegatedPublishedSession(service);
    state.views = VIEWS;
    const result = await service.listSessionRegistrations("ev-1", session.id, alice);
    expect(result.source).toBe("booking");
    expect(result.registrations.map((r) => [r.actorId, r.status])).toEqual([
      ["user-bob", "confirmed"],
      ["user-carol", "held"],
    ]);
    expect(state.providerCalls).toBe(1);
    expect(state.myCalls).toBe(0);
  });

  it("acteur non-organisateur : seules ses réservations ; tiers sans réservation : liste vide légitime", async () => {
    const { service, state } = makeService();
    await seedOccurrence(service);
    const session = await delegatedPublishedSession(service);
    state.views = VIEWS;
    const bobView = await service.listSessionRegistrations("ev-1", session.id, bob);
    expect(bobView.registrations.map((r) => [r.id, r.mine])).toEqual([["res-bob", true]]);
    const carolView = await service.listSessionRegistrations("ev-1", session.id, carol);
    expect(carolView.registrations.map((r) => [r.id, r.status])).toEqual([["res-carol", "held"]]);
  });

  it("panne du port ⇒ erreur propagée, jamais de liste vide simulée ; port absent ⇒ erreur explicite", async () => {
    const { service, state } = makeService();
    await seedOccurrence(service);
    const session = await delegatedPublishedSession(service);
    state.failList = true;
    await expect(service.listSessionRegistrations("ev-1", session.id, alice)).rejects.toThrow(
      /Booking indisponible/,
    );

    const noPort = makeService(false);
    await seedOccurrence(noPort.service);
    // Délégation impossible sans port : on force l'autorité via repository pour tester le garde-fou lecture.
    const internal = await noPort.service.createSession(
      "ev-1",
      { title: "X", startsAt: "2027-01-04T09:00:00Z", endsAt: "2027-01-04T10:00:00Z" },
      { actor: alice },
    );
    const repo = (noPort.service as unknown as { repository: InMemoryAvanzaRepository }).repository;
    await repo.saveSession({ ...internal, capacityAuthority: "booking", capacity: null });
    await expect(noPort.service.listSessionRegistrations("ev-1", internal.id, alice)).rejects.toThrow(
      /Commitment introuvable/,
    );
  });

  it("scope : session d'une autre occurrence ⇒ 404 scopé ; occurrence invisible ⇒ refus", async () => {
    const { service } = makeService();
    await seedOccurrence(service);
    const session = await delegatedPublishedSession(service);
    await expect(service.listSessionRegistrations("ev-autre", session.id, alice)).rejects.toThrow(
      /introuvable/,
    );
  });

  it("mode interne inchangé : organisateur voit tout, acteur voit les siennes", async () => {
    const { service } = makeService();
    await seedOccurrence(service);
    const session = await service.createSession(
      "ev-1",
      { title: "Interne", startsAt: "2027-01-04T09:00:00Z", endsAt: "2027-01-04T10:00:00Z" },
      { actor: alice },
    );
    await service.publishSession(session.id, { actor: alice });
    await service.register("ev-1", { actor: bob });
    await service.registerForSession("ev-1", session.id, { actor: bob });
    const orgView = await service.listSessionRegistrations("ev-1", session.id, alice);
    expect(orgView.source).toBe("internal");
    expect(orgView.registrations).toHaveLength(1);
    const bobView = await service.listSessionRegistrations("ev-1", session.id, bob);
    expect(bobView.registrations).toHaveLength(1);
    const carolView = await service.listSessionRegistrations("ev-1", session.id, carol);
    expect(carolView.registrations).toEqual([]);
  });
});

describe("Phase 4c P4c.2a — HTTP lecture déléguée", () => {
  it("401 anonyme, 403 sans event:read, 200 organisateur avec registrations", async () => {
    const { service, state } = makeService();
    await seedOccurrence(service);
    const session = await delegatedPublishedSession(service);
    state.views = VIEWS;
    const router = new Router();
    mountAvanzaControllerRoutes(router, new AvanzaController(service));
    const get = (principal?: unknown) =>
      router.handle({
        method: "GET",
        path: `/avanza/events/ev-1/sessions/${session.id}/registrations`,
        headers: {},
        query: {},
        params: {},
        principal,
      } as never);
    expect((await get(undefined)).statusCode).toBe(401);
    expect(
      (
        await get({
          sub: "user-alice",
          tenantId: "default",
          roles: [],
          permissions: ["avanza:event:create:tenant"],
        })
      ).statusCode,
    ).toBe(403);
    const ok = await get({
      sub: "user-alice",
      tenantId: "default",
      roles: [],
      permissions: ["avanza:event:read:tenant"],
    });
    expect(ok.statusCode).toBe(200);
    const body = ok.body as { source?: string; registrations?: unknown[] };
    expect(body.source).toBe("booking");
    expect(body.registrations).toHaveLength(2);
  });
});
