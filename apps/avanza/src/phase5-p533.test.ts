import { describe, expect, it } from "vitest";
import { AvanzaService } from "./application/avanza.service.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import type { BookingSessionPort } from "./application/ports/booking-session.port.js";
import type { ActorReference, CreateEventInput } from "./domain/avanza.model.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };

function fakePort(opts: {
  paymentCount?: number;
  paymentCountFails?: boolean;
  exposePaymentMethod?: boolean;
}): BookingSessionPort {
  const port: BookingSessionPort = {
    async declareSessionResource() {
      return { resourceId: "bkres-1", version: 1 };
    },
    async suspendResource() {},
    async ensureSessionSlot() {
      return { slotId: "slot-1" };
    },
    async listSlotReservationsForProvider() {
      return [
        { id: "res-1", customerId: "user-bob", status: "confirmed", createdAt: "2027-01-01T00:00:00Z" },
        { id: "res-2", customerId: "user-carol", status: "held", createdAt: "2027-01-01T00:00:00Z" },
      ];
    },
    async listMySlotReservations() {
      return [];
    },
    async cancelSlot() {},
    async withdrawResource() {},
    async cancelReservation() {},
  };
  if (opts.exposePaymentMethod !== false) {
    port.countPaymentConfirmationsBySlot = async () => {
      if (opts.paymentCountFails) throw new Error("Booking down (paiements)");
      return opts.paymentCount ?? 0;
    };
  }
  return port;
}

async function setupDelegated(port: BookingSessionPort) {
  const service = new AvanzaService(new InMemoryAvanzaRepository(), { bookingSessionPort: port });
  const input: CreateEventInput = {
    title: "Congrès paiements",
    category: "conference",
    format: "in_person",
    startsAt: "2027-01-04T08:00:00Z",
    endsAt: "2027-01-04T18:00:00Z",
    timezone: "Africa/Algiers",
  };
  const event = await service.createEvent(input, { actor: alice });
  await service.publishEvent(event.id, { actor: alice });
  const session = await service.createSession(
    event.id,
    { title: "Atelier payant", startsAt: "2027-01-04T09:00:00Z", endsAt: "2027-01-04T10:00:00Z", capacity: 5 },
    { actor: alice },
  );
  await service.delegateSession(session.id, { providerId: "user-alice" }, { actor: alice });
  await service.publishSession(session.id, { actor: alice });
  return { service, event, session };
}

describe("Phase 5 P5.3.3 — état de paiement dans le reporting (source Booking uniquement)", () => {
  it("confirmations comptées via le port : paymentConfirmedCount + source booking-payments ok, réservations inchangées", async () => {
    const { service, event } = await setupDelegated(fakePort({ paymentCount: 1 }));
    const report = await service.getEventReport(event.id, { actor: alice });
    expect(report.sessions[0]?.authority).toBe("booking");
    expect(report.sessions[0]?.paymentConfirmedCount).toBe(1);
    expect(report.sessions[0]?.countsByStatus.confirmed).toBe(1);
    expect(report.sessions[0]?.countsByStatus.held).toBe(1);
    expect(report.sources.find((s) => s.source === "booking-payments")).toEqual({
      source: "booking-payments",
      status: "ok",
    });
    expect(report.sources.find((s) => s.source === "booking-reservations")?.status).toBe("ok");
  });

  it("comptage paiements en panne : count null + source booking-payments unavailable, réservations toujours comptées", async () => {
    const { service, event } = await setupDelegated(fakePort({ paymentCountFails: true }));
    const report = await service.getEventReport(event.id, { actor: alice });
    expect(report.sessions[0]?.paymentConfirmedCount).toBeNull();
    expect(report.sessions[0]?.countsByStatus.confirmed).toBe(1);
    const paymentSource = report.sources.find((s) => s.source === "booking-payments");
    expect(paymentSource?.status).toBe("unavailable");
    expect(report.sources.find((s) => s.source === "booking-reservations")?.status).toBe("ok");
  });

  it("port sans lecture paiements : count null + unavailable explicite (jamais un zéro simulé)", async () => {
    const { service, event } = await setupDelegated(fakePort({ exposePaymentMethod: false }));
    const report = await service.getEventReport(event.id, { actor: alice });
    expect(report.sessions[0]?.paymentConfirmedCount).toBeNull();
    const paymentSource = report.sources.find((s) => s.source === "booking-payments");
    expect(paymentSource?.status).toBe("unavailable");
    expect(paymentSource?.detail).toMatch(/absente du port/);
  });

  it("périmètre (réserve P1 revue) : non-organisateur ⇒ refus, aucun comptage de slot énumérable hors événement", async () => {
    const { service, event } = await setupDelegated(fakePort({ paymentCount: 1 }));
    await expect(service.getEventReport(event.id, { actor: bob })).rejects.toThrowError(
      expect.objectContaining({ name: "ForbiddenEventActionError" }),
    );
  });

  it("session interne : aucun champ paiement inventé (undefined), aucune source booking-payments", async () => {
    const service = new AvanzaService(new InMemoryAvanzaRepository());
    const event = await service.createEvent(
      {
        title: "Congrès interne",
        category: "community",
        format: "in_person",
        startsAt: "2027-01-04T08:00:00Z",
        endsAt: "2027-01-04T18:00:00Z",
        timezone: "Africa/Algiers",
      },
      { actor: alice },
    );
    await service.publishEvent(event.id, { actor: alice });
    await service.createSession(
      event.id,
      { title: "Atelier interne", startsAt: "2027-01-04T09:00:00Z", endsAt: "2027-01-04T10:00:00Z", capacity: 5 },
      { actor: alice },
    );
    const report = await service.getEventReport(event.id, { actor: alice });
    expect(report.sessions[0]?.paymentConfirmedCount).toBeUndefined();
    expect(report.sources.find((s) => s.source === "booking-payments")).toBeUndefined();
  });
});
