import { describe, expect, it } from "vitest";
import type {
  ActorReference,
  AvanzaEvent,
  EventSeries,
} from "./domain/avanza.model.js";
import { DEFAULT_ACCESS_POLICY } from "./domain/access-policy.js";
import { SeriesAlreadyExistsError } from "./domain/avanza.errors.js";
import {
  expandRecurrence,
  occurrenceIdFor,
  validateRecurrenceRule,
} from "./domain/recurrence.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };

describe("Phase 4 P4.0 — validation de la règle (D-P4-3/D-P4-4)", () => {
  const first = "2027-01-04T08:00:00Z"; // lundi 09:00 à Alger

  it("terminateur requis : ni until ni count ⇒ rejet", () => {
    expect(() =>
      validateRecurrenceRule({ freq: "daily", interval: 1 }, "Africa/Algiers", first),
    ).toThrow(/terminateur/);
  });

  it("count au-delà du plafond 104 ⇒ rejet explicite", () => {
    expect(() =>
      validateRecurrenceRule({ freq: "daily", interval: 1, count: 105 }, "Africa/Algiers", first),
    ).toThrow(/plafond de 104/);
  });

  it("byWeekday en daily, doublons, jour hors 1..7, interval 0 ⇒ rejets", () => {
    expect(() =>
      validateRecurrenceRule(
        { freq: "daily", interval: 1, count: 2, byWeekday: [1] },
        "Africa/Algiers",
        first,
      ),
    ).toThrow(/weekly/);
    expect(() =>
      validateRecurrenceRule(
        { freq: "weekly", interval: 1, count: 2, byWeekday: [1, 1] },
        "Africa/Algiers",
        first,
      ),
    ).toThrow(/double/);
    expect(() =>
      validateRecurrenceRule(
        { freq: "weekly", interval: 1, count: 2, byWeekday: [8] },
        "Africa/Algiers",
        first,
      ),
    ).toThrow(/1\.\.7/);
    expect(() =>
      validateRecurrenceRule({ freq: "daily", interval: 0, count: 2 }, "Africa/Algiers", first),
    ).toThrow(/interval/);
  });

  it("weekly : le jour du premier départ doit figurer dans byWeekday", () => {
    expect(() =>
      validateRecurrenceRule(
        { freq: "weekly", interval: 1, count: 2, byWeekday: [3] },
        "Africa/Algiers",
        first,
      ),
    ).toThrow(/premier départ/);
  });

  it("fuseau IANA invalide et until antérieur au premier départ ⇒ rejets", () => {
    expect(() =>
      validateRecurrenceRule({ freq: "daily", interval: 1, count: 2 }, "Not/AZone", first),
    ).toThrow(/IANA invalide/);
    expect(() =>
      validateRecurrenceRule(
        { freq: "daily", interval: 1, until: "2027-01-01T00:00:00Z" },
        "Africa/Algiers",
        first,
      ),
    ).toThrow(/antérieur au premier départ/);
  });
});

describe("Phase 4 P4.0 — expansion bornée", () => {
  it("daily interval=2 count=3 (Alger, heure fixe +01)", () => {
    const slots = expandRecurrence(
      { freq: "daily", interval: 2, count: 3 },
      "Africa/Algiers",
      "2027-01-01T08:00:00Z",
      60,
    );
    expect(slots.map((s) => s.startsAt)).toEqual([
      "2027-01-01T08:00:00.000Z",
      "2027-01-03T08:00:00.000Z",
      "2027-01-05T08:00:00.000Z",
    ]);
    expect(slots.map((s) => s.index)).toEqual([0, 1, 2]);
    expect(slots[0]?.endsAt).toBe("2027-01-01T09:00:00.000Z");
  });

  it("weekly byWeekday [1,3] count=4 à partir du lundi", () => {
    const slots = expandRecurrence(
      { freq: "weekly", interval: 1, count: 4, byWeekday: [1, 3] },
      "Africa/Algiers",
      "2027-01-04T08:00:00Z",
      90,
    );
    expect(slots.map((s) => s.startsAt.slice(0, 10))).toEqual([
      "2027-01-04",
      "2027-01-06",
      "2027-01-11",
      "2027-01-13",
    ]);
  });

  it("until inclusif ; les deux terminateurs s'arrêtent au premier atteint", () => {
    const untilOnly = expandRecurrence(
      { freq: "daily", interval: 1, until: "2027-01-03T08:00:00Z" },
      "Africa/Algiers",
      "2027-01-01T08:00:00Z",
      30,
    );
    expect(untilOnly).toHaveLength(3);
    const both = expandRecurrence(
      { freq: "daily", interval: 1, count: 50, until: "2027-01-03T08:00:00Z" },
      "Africa/Algiers",
      "2027-01-01T08:00:00Z",
      30,
    );
    expect(both).toHaveLength(3);
  });

  it("plafond de génération 104 dépassé (until lointain) ⇒ erreur, jamais de troncature", () => {
    expect(() =>
      expandRecurrence(
        { freq: "weekly", interval: 1, until: "2028-12-31T00:00:00Z", byWeekday: [1, 2, 3, 4, 5, 6, 7] },
        "Africa/Algiers",
        "2027-01-04T08:00:00Z",
        60,
      ),
    ).toThrow(/plafond de 104 occurrences par série/);
  });

  it("horizon 5 ans dépassé ⇒ erreur explicite", () => {
    expect(() =>
      expandRecurrence(
        { freq: "weekly", interval: 52, count: 104 },
        "Africa/Algiers",
        "2027-01-04T08:00:00Z",
        60,
      ),
    ).toThrow(/Horizon de série dépassé/);
  });
});

describe("Phase 4 P4.0 — politique DST Europe/Paris (D-P4-4)", () => {
  it("saut avant (28 mars 2027, 02:30 inexistante) ⇒ offset d'après-transition", () => {
    const slots = expandRecurrence(
      { freq: "weekly", interval: 1, count: 3 },
      "Europe/Paris",
      "2027-03-21T01:30:00Z", // dimanche 02:30 CET
      60,
    );
    expect(slots.map((s) => s.startsAt)).toEqual([
      "2027-03-21T01:30:00.000Z", // 02:30 CET (+01)
      "2027-03-28T00:30:00.000Z", // 02:30] inexistante → 03:30 CEST (+02)
      "2027-04-04T00:30:00.000Z", // 02:30 CEST (+02)
    ]);
  });

  it("saut arrière (31 oct. 2027, 02:30 ambiguë) ⇒ première occurrence (CEST)", () => {
    const slots = expandRecurrence(
      { freq: "weekly", interval: 1, count: 3 },
      "Europe/Paris",
      "2027-10-24T00:30:00Z", // dimanche 02:30 CEST
      60,
    );
    expect(slots.map((s) => s.startsAt)).toEqual([
      "2027-10-24T00:30:00.000Z", // 02:30 CEST (+02)
      "2027-10-31T00:30:00.000Z", // 02:30 ambiguë → première (CEST, +02)
      "2027-11-07T01:30:00.000Z", // 02:30 CET (+01)
    ]);
  });

  it("occurrenceIdFor : format déterministe, unique par index, sans slash (routage)", () => {
    expect(occurrenceIdFor("series-uuid", 0)).toBe("series-uuid:0");
    expect(occurrenceIdFor("series-uuid", 41)).toBe("series-uuid:41");
    expect(occurrenceIdFor("series-uuid", 1)).not.toBe(occurrenceIdFor("series-uuid", 2));
    expect(occurrenceIdFor("series-uuid", 3)).not.toContain("/");
  });
});

function makeSeries(id: string): EventSeries {
  return {
    id,
    status: "active",
    rule: { freq: "weekly", interval: 1, count: 2 },
    timezone: "Africa/Algiers",
    firstStartsAt: "2027-01-04T08:00:00Z",
    durationMinutes: 60,
    defaults: {
      title: "Cours hebdo",
      category: "learning",
      format: "online",
      capacity: 10,
      accessPolicy: { ...DEFAULT_ACCESS_POLICY },
      owner: alice,
      organizers: [alice],
    },
    createdBy: alice,
    createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
  };
}

function makeOccurrence(id: string, seriesId: string, index: number): AvanzaEvent {
  const startsAt = index === 0 ? "2027-01-04T08:00:00.000Z" : "2027-01-11T08:00:00.000Z";
  return {
    id,
    title: "Cours hebdo",
    category: "learning",
    format: "online",
    startsAt,
    endsAt: "2027-01-04T09:00:00.000Z",
    timezone: "Africa/Algiers",
    seriesId,
    occurrenceIndex: index,
    createdBy: alice,
    owner: alice,
    organizers: [alice],
    status: "draft",
    accessPolicy: { ...DEFAULT_ACCESS_POLICY },
    capacity: 10,
    createdAt: "2027-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
  };
}

describe("Phase 4 P4.0 — repository atomique (preuve d'idempotence, niveau port)", () => {
  it("saveSeriesWithOccurrences persiste série + occurrences + audits, lus ensuite", async () => {
    const repo = new InMemoryAvanzaRepository();
    const series = makeSeries("series-1");
    await repo.saveSeriesWithOccurrences(
      series,
      [makeOccurrence(occurrenceIdFor("series-1", 0), "series-1", 0), makeOccurrence(occurrenceIdFor("series-1", 1), "series-1", 1)],
      [
        {
          id: "audit-1",
          eventId: occurrenceIdFor("series-1", 0),
          actor: alice,
          action: "series.created",
          at: "2027-01-01T00:00:00Z",
        },
      ],
    );
    expect((await repo.getSeries("series-1"))?.id).toBe("series-1");
    const occurrences = await repo.listOccurrencesBySeries("series-1");
    expect(occurrences.map((e) => e.id)).toEqual(["series-1:0", "series-1:1"]);
    expect((await repo.listAudit("series-1:0")).map((a) => a.id)).toEqual(["audit-1"]);
  });

  it("doublon d'occurrence dans le lot ⇒ rejet complet, rien n'est persisté (atomicité)", async () => {
    const repo = new InMemoryAvanzaRepository();
    const dup = occurrenceIdFor("series-2", 0);
    await expect(
      repo.saveSeriesWithOccurrences(
        makeSeries("series-2"),
        [makeOccurrence(dup, "series-2", 0), makeOccurrence(dup, "series-2", 1)],
        [],
      ),
    ).rejects.toBeInstanceOf(SeriesAlreadyExistsError);
    expect(await repo.getSeries("series-2")).toBeNull();
    expect(await repo.listOccurrencesBySeries("series-2")).toEqual([]);
    expect(await repo.getEvent(dup)).toBeNull();
  });

  it("occurrence préexistante dans le lot ⇒ rejet, série absente (aucune matérialisation partielle)", async () => {
    const repo = new InMemoryAvanzaRepository();
    const existing = makeOccurrence("event-libre", null as unknown as string, 0);
    existing.seriesId = null;
    await repo.saveEvent(existing);
    await expect(
      repo.saveSeriesWithOccurrences(
        makeSeries("series-3"),
        [makeOccurrence("event-libre", "series-3", 0)],
        [],
      ),
    ).rejects.toBeInstanceOf(SeriesAlreadyExistsError);
    expect(await repo.getSeries("series-3")).toBeNull();
  });

  it("même seriesId rejoué ⇒ SeriesAlreadyExistsError, existant intact ; séries distinctes OK", async () => {
    const repo = new InMemoryAvanzaRepository();
    const first = makeSeries("series-4");
    await repo.saveSeriesWithOccurrences(first, [makeOccurrence("series-4:0", "series-4", 0)], []);
    await expect(
      repo.saveSeriesWithOccurrences(first, [makeOccurrence("series-4:0", "series-4", 0)], []),
    ).rejects.toBeInstanceOf(SeriesAlreadyExistsError);
    expect((await repo.listOccurrencesBySeries("series-4")).map((e) => e.id)).toEqual([
      "series-4:0",
    ]);
    await repo.saveSeriesWithOccurrences(
      makeSeries("series-5"),
      [makeOccurrence("series-5:0", "series-5", 0)],
      [],
    );
    expect((await repo.getSeries("series-5"))?.id).toBe("series-5");
  });
});
