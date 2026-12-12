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
import {
  BookingUnavailableError,
  ForbiddenEventActionError,
} from "./domain/avanza.errors.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };

type FakeMode = "ok" | "slow" | "throw-raw" | "throw-forbidden" | "malformed";

function fakePort(mode: () => FakeMode): BookingSessionPort {
  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const views = async (): Promise<BookingReservationView[]> => {
    const m = mode();
    if (m === "slow") await delay(150);
    if (m === "throw-raw") throw new Error("ECONNREFUSED simule");
    if (m === "throw-forbidden") throw new ForbiddenEventActionError("refus Booking");
    if (m === "malformed") return [{ id: 42 } as unknown as BookingReservationView];
    return [
      { id: "res-1", customerId: "user-alice", status: "confirmed", createdAt: "2027-01-02T00:00:00.000Z" },
    ];
  };
  return {
    async declareSessionResource() {
      return { resourceId: "bkres-test-1", version: 1 };
    },
    async suspendResource() {},
    async ensureSessionSlot() {
      return { slotId: "slot-test-1" };
    },
    listSlotReservationsForProvider: views,
    listMySlotReservations: views,
  };
}

function makeService(mode: () => FakeMode, timeoutMs = 5000) {
  const repo = new InMemoryAvanzaRepository();
  const service = new AvanzaService(repo, {
    bookingSessionPort: fakePort(mode),
    delegationReadTimeoutMs: timeoutMs,
  });
  return { service, repo };
}

async function seedDelegated(service: AvanzaService): Promise<string> {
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
  const repo = (service as unknown as { repository: InMemoryAvanzaRepository }).repository;
  await repo.saveEvent(event);
  const session = await service.createSession(
    "ev-1",
    { title: "Atelier", startsAt: "2027-01-04T09:00:00Z", endsAt: "2027-01-04T10:00:00Z", capacity: 2 },
    { actor: alice },
  );
  await service.delegateSession(session.id, { providerId: "user-alice" }, { actor: alice });
  await service.publishSession(session.id, { actor: alice });
  return session.id;
}

describe("Phase 4c.2b — dégradation explicite des lectures déléguées", () => {
  it("timeout du port ⇒ BookingUnavailableError rapide (jamais de liste vide)", async () => {
    const { service } = makeService(() => "slow", 20);
    const sessionId = await seedDelegated(service);
    const started = Date.now();
    await expect(service.listSessionRegistrations("ev-1", sessionId, alice)).rejects.toBeInstanceOf(
      BookingUnavailableError,
    );
    expect(Date.now() - started).toBeLessThan(120);
  });

  it("réponse malformée du reader ⇒ BookingUnavailableError « invalide »", async () => {
    const { service } = makeService(() => "malformed");
    const sessionId = await seedDelegated(service);
    await expect(service.listSessionRegistrations("ev-1", sessionId, alice)).rejects.toThrow(
      /invalide/,
    );
  });

  it("erreur brute du port ⇒ convertie en BookingUnavailableError (pas de fuite brute, pas de vide)", async () => {
    const { service } = makeService(() => "throw-raw");
    const sessionId = await seedDelegated(service);
    const err = await service
      .listSessionRegistrations("ev-1", sessionId, alice)
      .then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(BookingUnavailableError);
    expect(err instanceof Error ? err.message : "").toContain("ECONNREFUSED");
  });

  it("erreur métier déjà typée (403 wiring) ⇒ propagée inchangée, pas reclassée 503", async () => {
    const { service } = makeService(() => "throw-forbidden");
    const sessionId = await seedDelegated(service);
    await expect(service.listSessionRegistrations("ev-1", sessionId, alice)).rejects.toBeInstanceOf(
      ForbiddenEventActionError,
    );
  });

  it("port nominal dans les délais ⇒ lecture normale (non-régression)", async () => {
    const { service } = makeService(() => "ok", 1000);
    const sessionId = await seedDelegated(service);
    const result = await service.listSessionRegistrations("ev-1", sessionId, alice);
    expect(result.registrations).toHaveLength(1);
    expect(result.registrations[0]?.status).toBe("confirmed");
  });
});

describe("Phase 4c.2b — HTTP 503 sur indisponibilité Booking", () => {
  it("GET registrations avec port en panne ⇒ 503 explicite", async () => {
    const { service } = makeService(() => "throw-raw");
    const sessionId = await seedDelegated(service);
    const router = new Router();
    mountAvanzaControllerRoutes(router, new AvanzaController(service));
    const res = await router.handle({
      method: "GET",
      path: `/avanza/events/ev-1/sessions/${sessionId}/registrations`,
      headers: {},
      query: {},
      params: {},
      principal: {
        sub: "user-alice",
        tenantId: "default",
        roles: [],
        permissions: ["avanza:event:read:tenant"],
      },
    } as never);
    expect(res.statusCode).toBe(503);
  });
});
