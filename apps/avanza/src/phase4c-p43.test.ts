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
  calls: string[];
  failCancelSlot: boolean;
  views: BookingReservationView[];
}

function fakePort(state: FakeState): BookingSessionPort {
  return {
    async declareSessionResource() {
      state.calls.push("declare");
      return { resourceId: "bkres-test-1", version: 1 };
    },
    async suspendResource() {
      state.calls.push("suspend");
    },
    async ensureSessionSlot() {
      state.calls.push("slot");
      return { slotId: "slot-test-1" };
    },
    async listSlotReservationsForProvider() {
      return state.views;
    },
    async listMySlotReservations(args) {
      return state.views.filter((v) => v.customerId === args.customerId);
    },
    async cancelSlot() {
      state.calls.push("cancelSlot");
      if (state.failCancelSlot) throw new Error("Booking down (cancelSlot)");
    },
    async withdrawResource() {
      state.calls.push("withdraw");
    },
    async cancelReservation(reservationId) {
      state.calls.push(`cancelRes:${reservationId}`);
    },
  };
}

function makeService() {
  const repo = new InMemoryAvanzaRepository();
  const state: FakeState = { calls: [], failCancelSlot: false, views: [] };
  const service = new AvanzaService(repo, { bookingSessionPort: fakePort(state) });
  return { service, repo, state };
}

async function seedDelegatedPublished(service: AvanzaService) {
  const repo = (service as unknown as { repository: InMemoryAvanzaRepository }).repository;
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
  };
  await repo.saveEvent(event);
  const session = await service.createSession(
    "ev-1",
    { title: "Atelier délégué", startsAt: "2027-01-04T09:00:00Z", endsAt: "2027-01-04T10:00:00Z", capacity: 2 },
    { actor: alice },
  );
  await service.delegateSession(session.id, { providerId: "user-alice" }, { actor: alice });
  return service.publishSession(session.id, { actor: alice });
}

describe("Phase 4c P4c.3 — compensation session_release durable et reprenable", () => {
  it("happy path : étapes ordonnées, progression persistée, commitment released, compensation done", async () => {
    const { service, repo, state } = makeService();
    const session = await seedDelegatedPublished(service);
    state.views = [
      { id: "res-bob", customerId: "user-bob", status: "confirmed", createdAt: "2027-01-02T00:00:00.000Z" },
      { id: "res-carol", customerId: "user-carol", status: "held", createdAt: "2027-01-02T00:01:00.000Z", holdExpiresAt: "2027-01-02T00:16:00.000Z" },
      { id: "res-dave", customerId: "user-dave", status: "cancelled", createdAt: "2027-01-02T00:02:00.000Z" },
    ];
    state.calls = [];
    const cancelled = await service.cancelSession(session.id, { actor: alice });
    expect(cancelled.alreadyCancelled).toBe(false);
    // "suspend" absent : déjà satisfait dès la délégation (étape persistée), non répété.
    expect(state.calls).toEqual([
      "cancelSlot",
      "cancelRes:res-bob",
      "cancelRes:res-carol",
      "withdraw",
    ]);
    const commitment = await repo.getCommitmentBySession(session.id);
    expect(commitment?.status).toBe("released");
    expect(commitment?.releaseSteps).toEqual({
      resourceSuspended: true,
      slotCancelled: true,
      reservationsCancelled: true,
      resourceWithdrawn: true,
    });
    const comps = await repo.listCompensationsBySession(session.id);
    expect(comps).toHaveLength(1);
    expect(comps[0]?.status).toBe("done");
    expect(comps[0]?.attempts).toBe(1);
  });

  it("panne entre étapes : progression conservée, reprise sans répéter les étapes réussies", async () => {
    const { service, repo, state } = makeService();
    const session = await seedDelegatedPublished(service);
    state.failCancelSlot = true;
    await service.cancelSession(session.id, { actor: alice });
    let commitment = await repo.getCommitmentBySession(session.id);
    expect(commitment?.status).toBe("release_pending");
    expect(commitment?.releaseSteps).toEqual({
      resourceSuspended: true,
      slotCancelled: false,
      reservationsCancelled: false,
      resourceWithdrawn: false,
    });
    let comps = await repo.listCompensationsBySession(session.id);
    expect(comps[0]?.status).toBe("failed");
    expect(comps[0]?.attempts).toBe(1);

    state.failCancelSlot = false;
    state.calls = [];
    const run = await service.runPendingBookingCompensations({ actor: alice });
    expect(run).toEqual({ processed: 1, done: 1, failed: 0 });
    // suspend NON rappelé (étape déjà persistée), les suivantes franchies une fois.
    expect(state.calls).toEqual(["cancelSlot", "withdraw"]);
    commitment = await repo.getCommitmentBySession(session.id);
    expect(commitment?.status).toBe("released");
    comps = await repo.listCompensationsBySession(session.id);
    expect(comps[0]?.status).toBe("done");
    expect(comps[0]?.attempts).toBe(2);

    // Re-run à vide : rien à traiter, aucun double effet.
    const rerun = await service.runPendingBookingCompensations({ actor: alice });
    expect(rerun).toEqual({ processed: 0, done: 0, failed: 0 });
  });
});

describe("Phase 4c P4c.3 — cascade participation vers Booking", () => {
  it("annulation de participation : compensation participation_cancel créée durablement puis traitée", async () => {
    const { service, repo, state } = makeService();
    const session = await seedDelegatedPublished(service);
    state.views = [
      { id: "res-bob", customerId: "user-bob", status: "confirmed", createdAt: "2027-01-02T00:00:00.000Z" },
      { id: "res-carol", customerId: "user-carol", status: "confirmed", createdAt: "2027-01-02T00:01:00.000Z" },
    ];
    const bobPart = await service.register("ev-1", { actor: bob });
    state.calls = [];
    await service.cancelParticipation("ev-1", bobPart.id, { actor: bob });
    expect(state.calls).toContain("cancelRes:res-bob");
    expect(state.calls).not.toContain("cancelRes:res-carol");
    const comps = await repo.listCompensationsBySession(session.id);
    expect(comps).toHaveLength(1);
    expect(comps[0]?.kind).toBe("participation_cancel");
    expect(comps[0]?.status).toBe("done");
    expect(comps[0]?.bookingReservationId).toBe("res-bob");
  });
});

describe("Phase 4c P4c.3 — HTTP reprise des compensations", () => {
  it("401 anonyme, 403 sans event:manage, 200 avec compteurs après réparation", async () => {
    const { service, state } = makeService();
    const session = await seedDelegatedPublished(service);
    state.failCancelSlot = true;
    await service.cancelSession(session.id, { actor: alice });
    state.failCancelSlot = false;

    const router = new Router();
    mountAvanzaControllerRoutes(router, new AvanzaController(service));
    const call = (principal?: unknown) =>
      router.handle({
        method: "POST",
        path: "/avanza/booking-compensations/run",
        headers: {},
        query: {},
        params: {},
        body: {},
        principal,
      } as never);
    expect((await call(undefined)).statusCode).toBe(401);
    expect(
      (
        await call({
          sub: "user-alice",
          tenantId: "default",
          roles: [],
          permissions: ["avanza:event:read:tenant"],
        })
      ).statusCode,
    ).toBe(403);
    const ok = await call({
      sub: "user-alice",
      tenantId: "default",
      roles: [],
      permissions: ["avanza:event:manage:tenant"],
    });
    expect(ok.statusCode).toBe(200);
    const body = ok.body as { done?: number; failed?: number };
    expect(body.done).toBe(1);
    expect(body.failed).toBe(0);
  });
});
