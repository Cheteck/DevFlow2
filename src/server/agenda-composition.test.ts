import { describe, expect, it } from "vitest";
import {
  AgendaValidationError,
  buildViewerAgenda,
  resolveAgendaWindow,
  type AgendaPorts,
} from "./agenda-composition.js";

const WINDOW = { from: "2027-01-01T00:00:00Z", to: "2027-02-01T00:00:00Z" };

function fakePorts(): AgendaPorts {
  return {
    avanza: {
      async listViewerAgenda(actor) {
        expect(actor).toEqual({
          actorType: "individual",
          actorId: "user-1",
          actorOrigin: "citadelle",
        });
        return [
          {
            event: {
              id: "ev-2",
              title: "Concert",
              startsAt: "2027-01-20T20:00:00Z",
              endsAt: "2027-01-20T22:00:00Z",
              timezone: "Europe/Paris",
              status: "published",
            },
            relation: "participant" as const,
            participation: { intention: "going", registration: "confirmed" },
          },
        ];
      },
    },
    booking: {
      async listReservationsByCustomer(customerId) {
        expect(customerId).toBe("user-1");
        return [
          {
            id: "res-early",
            status: "confirmed",
            slotStartTime: "2027-01-05T09:00:00Z",
            slotEndTime: "2027-01-05T10:00:00Z",
            slotTimezone: "Africa/Algiers",
            slotServiceName: "Consultation",
          },
          {
            id: "res-cancelled",
            status: "cancelled",
            slotStartTime: "2027-01-06T09:00:00Z",
            slotServiceName: "Annulée",
          },
          {
            id: "res-outside",
            status: "confirmed",
            slotStartTime: "2027-03-01T09:00:00Z",
            slotServiceName: "Hors fenêtre",
          },
          {
            id: "res-orphan",
            status: "confirmed",
            slotServiceName: "Sans slot joint",
          },
        ];
      },
    },
  };
}

describe("agenda-composition — « Mon agenda »", () => {
  it("fusionne les deux sources, trie chronologiquement, exclut annulées/hors fenêtre/orphelines", async () => {
    const result = await buildViewerAgenda(fakePorts(), "user-1", WINDOW);
    expect(result.degradedSources).toEqual([]);
    expect(result.entries.map((e) => [e.kind, e.id])).toEqual([
      ["booking", "res-early"],
      ["event", "ev-2"],
    ]);
    const booking = result.entries[0]!;
    expect(booking.kind).toBe("booking");
    if (booking.kind === "booking") {
      expect(booking.title).toBe("Consultation");
      expect(booking.timezone).toBe("Africa/Algiers");
      expect(booking.href).toBe("/booking");
    }
    const event = result.entries[1]!;
    expect(event.kind).toBe("event");
    if (event.kind === "event") {
      expect(event.relation).toBe("participant");
      expect(event.registration).toBe("confirmed");
      expect(event.href).toBe("/avanza");
    }
  });

  it("source en échec : dégradée explicitement, l'autre source reste servie", async () => {
    const ports = fakePorts();
    ports.avanza = {
      async listViewerAgenda() {
        throw new Error("Avenza down");
      },
    };
    const result = await buildViewerAgenda(ports, "user-1", WINDOW);
    expect(result.degradedSources).toEqual(["avanza"]);
    expect(result.entries.map((e) => e.id)).toEqual(["res-early"]);
  });

  it("source absente (BAC non câblé/désactivé) : dégradée, pas omise en silence", async () => {
    const result = await buildViewerAgenda({}, "user-1", WINDOW);
    expect(result.degradedSources).toEqual(["avanza", "booking"]);
    expect(result.entries).toEqual([]);
  });

  it("fenêtre par défaut bornée et validation des paramètres", () => {
    const now = new Date("2027-01-15T12:00:00Z");
    const resolved = resolveAgendaWindow(null, null, now);
    expect(resolved.from).toBe("2027-01-14T12:00:00.000Z");
    expect(resolved.to).toBe("2027-04-15T12:00:00.000Z");

    expect(resolveAgendaWindow("2027-01-01", "2027-02-01", now)).toEqual({
      from: "2027-01-01",
      to: "2027-02-01",
    });
    expect(() => resolveAgendaWindow("pas-une-date", null, now)).toThrow(AgendaValidationError);
    expect(() =>
      resolveAgendaWindow("2027-03-01T00:00:00Z", "2027-01-01T00:00:00Z", now),
    ).toThrow(/from postérieur/);
    expect(() =>
      resolveAgendaWindow("2027-01-01T00:00:00Z", "2028-06-01T00:00:00Z", now),
    ).toThrow(/366 jours maximum/);
  });

  it("isolation entre viewers : chaque port ne reçoit que l'identité demandée", async () => {
    const seenByAvanza: string[] = [];
    const seenByBooking: string[] = [];
    const ports: AgendaPorts = {
      avanza: {
        async listViewerAgenda(actor) {
          seenByAvanza.push(actor.actorId);
          return [
            {
              event: {
                id: `ev-${actor.actorId}`,
                title: "Perso",
                startsAt: "2027-01-10T10:00:00Z",
                status: "published",
              },
              relation: "owner" as const,
            },
          ];
        },
      },
      booking: {
        async listReservationsByCustomer(customerId) {
          seenByBooking.push(customerId);
          return [
            {
              id: `res-${customerId}`,
              status: "confirmed",
              slotStartTime: "2027-01-11T10:00:00Z",
              slotServiceName: "Perso",
            },
          ];
        },
      },
    };
    const alice = await buildViewerAgenda(ports, "user-alice", WINDOW);
    const bob = await buildViewerAgenda(ports, "user-bob", WINDOW);
    expect(alice.entries.map((e) => e.id)).toEqual(["ev-user-alice", "res-user-alice"]);
    expect(bob.entries.map((e) => e.id)).toEqual(["ev-user-bob", "res-user-bob"]);
    expect(seenByAvanza).toEqual(["user-alice", "user-bob"]);
    expect(seenByBooking).toEqual(["user-alice", "user-bob"]);
  });
});
