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
  CreateSeriesInput,
} from "./domain/avanza.model.js";
import {
  EventNotFoundError,
  ForbiddenEventActionError,
  SeriesNotFoundError,
} from "./domain/avanza.errors.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };

const DAY_MS = 24 * 3600_000;
const daysFromNow = (n: number): string => new Date(Date.now() + n * DAY_MS).toISOString();

function makeService() {
  const repo = new InMemoryAvanzaRepository();
  return { service: new AvanzaService(repo), repo };
}

/** Série hebdo publiée : occurrences à -13j, -6j (passé), +1j, +8j (futur). */
function dynInput(overrides: Partial<CreateSeriesInput> = {}): CreateSeriesInput {
  return {
    seriesId: "serie-dyn",
    rule: { freq: "weekly", interval: 1, count: 4 },
    timezone: "Africa/Algiers",
    firstStartsAt: daysFromNow(-13),
    durationMinutes: 60,
    publishOccurrences: true,
    title: "Série dynamique",
    category: "learning",
    format: "online",
    ...overrides,
  };
}

describe("Phase 4 P4.2 — cancelSeries borné aux occurrences futures", () => {
  it("annule seulement les futures (draft/published/postponed) ; passé, participations et agenda préservés", async () => {
    const { service, repo } = makeService();
    await service.createSeries(dynInput(), { actor: alice });
    await service.setIntention("serie-dyn:2", { actor: bob }, "interested");

    const result = await service.cancelSeries("serie-dyn", { actor: alice });
    expect(result.alreadyCancelled).toBe(false);
    expect(result.series.status).toBe("cancelled");
    expect(result.series.cancelledAt).toBeDefined();
    expect(result.cancelledOccurrences.map((o) => o.id)).toEqual(["serie-dyn:2", "serie-dyn:3"]);

    expect((await repo.getEvent("serie-dyn:0"))?.status).toBe("published");
    expect((await repo.getEvent("serie-dyn:1"))?.status).toBe("published");
    expect((await repo.getEvent("serie-dyn:2"))?.status).toBe("cancelled");
    expect((await repo.getEvent("serie-dyn:2"))?.cancelledAt).toBeDefined();

    // Participations conservées (historique), agenda : passés présents, futurs annulés absents.
    expect(await repo.getParticipationByActor("serie-dyn:2", "individual:user-bob")).not.toBeNull();
    const agenda = await service.listViewerAgenda(alice, {
      from: daysFromNow(-20),
      to: daysFromNow(20),
    });
    expect(agenda.map((e) => e.event.id)).toEqual(["serie-dyn:0", "serie-dyn:1"]);

    const types = service.getRecordedEvents().map((e) => e.type);
    expect(types.filter((t) => t === "avanza.event.cancelled")).toHaveLength(2);
    expect(types.filter((t) => t === "avanza.series.cancelled")).toHaveLength(1);
  });

  it("occurrence ongoing commencée avant now : intacte même si la série est annulée", async () => {
    const { service, repo } = makeService();
    await service.createSeries(dynInput(), { actor: alice });
    await service.startEvent("serie-dyn:1", { actor: alice }); // -6j → ongoing
    const result = await service.cancelSeries("serie-dyn", { actor: alice });
    expect(result.cancelledOccurrences.map((o) => o.id)).toEqual(["serie-dyn:2", "serie-dyn:3"]);
    expect((await repo.getEvent("serie-dyn:1"))?.status).toBe("ongoing");
  });

  it("rejeu sur série déjà annulée : alreadyCancelled, aucune écriture ni fait", async () => {
    const { service } = makeService();
    await service.createSeries(dynInput(), { actor: alice });
    await service.cancelSeries("serie-dyn", { actor: alice });
    const facts = service.getRecordedEvents().length;
    const replay = await service.cancelSeries("serie-dyn", { actor: alice });
    expect(replay.alreadyCancelled).toBe(true);
    expect(replay.cancelledOccurrences).toEqual([]);
    expect(service.getRecordedEvents()).toHaveLength(facts);
  });

  it("série inconnue ⇒ SeriesNotFoundError", async () => {
    const { service } = makeService();
    await expect(service.cancelSeries("serie-absente", { actor: alice })).rejects.toBeInstanceOf(
      SeriesNotFoundError,
    );
  });
});

describe("Phase 4 P4.2 — exceptions individuelles (déplacer/annuler une occurrence)", () => {
  it("exception annulée préservée telle quelle ; fait d'annulation émis une seule fois", async () => {
    const { service, repo } = makeService();
    await service.createSeries(dynInput(), { actor: alice });
    const cancelledOnce = await service.cancelEvent("serie-dyn:2", { actor: alice });

    const result = await service.cancelSeries("serie-dyn", { actor: alice });
    expect(result.cancelledOccurrences.map((o) => o.id)).toEqual(["serie-dyn:3"]);
    const occ2 = await repo.getEvent("serie-dyn:2");
    expect(occ2?.status).toBe("cancelled");
    expect(occ2?.cancelledAt).toBe(cancelledOnce.cancelledAt);
    const factsForOcc2 = service
      .getRecordedEvents()
      .filter((e) => e.aggregateId === "serie-dyn:2" && e.type === "avanza.event.cancelled");
    expect(factsForOcc2).toHaveLength(1);
  });

  it("déplacer une occurrence dans le passé la préserve ; déplacer dans le futur la rend annulable par la série ; règle inchangée", async () => {
    const { service, repo } = makeService();
    const created = await service.createSeries(dynInput(), { actor: alice });
    // occ3 (+8j) déplacée dans le passé (-2j) : exception locale, règle intacte.
    await service.postponeEvent(
      "serie-dyn:3",
      { actor: alice },
      daysFromNow(-2),
      new Date(Date.now() - 2 * DAY_MS + 3600_000).toISOString(),
    );
    // occ2 (+1j) déplacée à +30j : toujours future au moment de l'annulation.
    await service.postponeEvent(
      "serie-dyn:2",
      { actor: alice },
      daysFromNow(30),
      new Date(Date.now() + 30 * DAY_MS + 3600_000).toISOString(),
    );
    expect((await repo.getSeries("serie-dyn"))?.rule).toEqual(created.series.rule);

    const result = await service.cancelSeries("serie-dyn", { actor: alice });
    expect(result.cancelledOccurrences.map((o) => o.id)).toEqual(["serie-dyn:2"]);
    expect((await repo.getEvent("serie-dyn:3"))?.status).toBe("postponed");
  });
});

describe("Phase 4 P4.2 — autorité de série distincte de l'autorité d'occurrence", () => {
  it("participant tiers ⇒ refus ; transfert de propriété d'occurrence ⇒ aucun transfert de contrôle de série (bidirectionnel)", async () => {
    const { service } = makeService();
    await service.createSeries(dynInput(), { actor: alice });
    await service.setIntention("serie-dyn:2", { actor: bob }, "interested");

    await expect(service.cancelSeries("serie-dyn", { actor: bob })).rejects.toBeInstanceOf(
      ForbiddenEventActionError,
    );

    // Bob devient propriétaire de l'occurrence : pas d'autorité de série acquise.
    await service.transferOwnership("serie-dyn:2", { actor: alice }, bob);
    await service.acceptOwnershipTransfer("serie-dyn:2", { actor: bob });
    await expect(service.cancelSeries("serie-dyn", { actor: bob })).rejects.toBeInstanceOf(
      ForbiddenEventActionError,
    );

    // Alice, toujours autorité de série (mais plus propriétaire de :2), annule la série.
    const result = await service.cancelSeries("serie-dyn", { actor: alice });
    expect(result.alreadyCancelled).toBe(false);
    expect(result.cancelledOccurrences.map((o) => o.id)).toContain("serie-dyn:2");
  });

  it("organisateur des défauts de série (non propriétaire) peut annuler la série", async () => {
    const { service } = makeService();
    const carol: ActorReference = { actorType: "individual", actorId: "user-carol" };
    await service.createSeries(dynInput({ organizers: [alice, carol] }), { actor: alice });
    const result = await service.cancelSeries("serie-dyn", { actor: carol });
    expect(result.series.status).toBe("cancelled");
  });
});

describe("Phase 4 P4.2 — atomicité repository", () => {
  it("applySeriesCancellation avec occurrence absente ⇒ rejet, série toujours active", async () => {
    const { service, repo } = makeService();
    const created = await service.createSeries(dynInput(), { actor: alice });
    const ghost = { ...(await repo.getEvent("serie-dyn:2"))!, id: "serie-dyn:fantome" };
    await expect(
      repo.applySeriesCancellation(created.series, [ghost], []),
    ).rejects.toBeInstanceOf(EventNotFoundError);
    expect((await repo.getSeries("serie-dyn"))?.status).toBe("active");
  });
});

describe("Phase 4 P4.2 — HTTP (401/403/200, rejeu idempotent)", () => {
  it("garde event:manage, principal du contexte, second appel alreadyCancelled", async () => {
    const { service } = makeService();
    await service.createSeries(dynInput({ seriesId: "serie-http" }), { actor: alice });
    const router = new Router();
    mountAvanzaControllerRoutes(router, new AvanzaController(service));
    const call = (principal?: unknown) =>
      ({
        method: "POST",
        path: "/avanza/series/serie-http/cancel",
        headers: {},
        query: {},
        params: {},
        body: {},
        principal,
      }) as never;

    expect((await router.handle(call(undefined))).statusCode).toBe(401);
    expect(
      (
        await router.handle(
          call({ sub: "user-alice", tenantId: "default", roles: [], permissions: ["avanza:event:create:tenant"] }),
        )
      ).statusCode,
    ).toBe(403);
    const ok = await router.handle(
      call({ sub: "user-alice", tenantId: "default", roles: [], permissions: ["avanza:event:manage:tenant"] }),
    );
    expect(ok.statusCode).toBe(200);
    expect((ok.body as { alreadyCancelled?: boolean }).alreadyCancelled).toBe(false);
    const replay = await router.handle(
      call({ sub: "user-alice", tenantId: "default", roles: [], permissions: ["avanza:event:manage:tenant"] }),
    );
    expect(replay.statusCode).toBe(200);
    expect((replay.body as { alreadyCancelled?: boolean }).alreadyCancelled).toBe(true);
    const missing = await router.handle({
      method: "POST",
      path: "/avanza/series/serie-absente/cancel",
      headers: {},
      query: {},
      params: {},
      body: {},
      principal: { sub: "user-alice", tenantId: "default", roles: [], permissions: ["avanza:event:manage:tenant"] },
    } as never);
    expect(missing.statusCode).toBe(404);
  });
});
