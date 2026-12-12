import { describe, expect, it } from "vitest";
import { Router } from "@mosaix/http";
import { AvanzaService } from "./application/avanza.service.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import { mountAvanzaControllerRoutes, AvanzaController } from "./presentation/http/avanza-controller.js";
import type {
  ActorReference,
  CreateSeriesInput,
} from "./domain/avanza.model.js";
import {
  ForbiddenEventActionError,
  SeriesIdempotencyConflictError,
} from "./domain/avanza.errors.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };
const carol: ActorReference = { actorType: "individual", actorId: "user-carol" };

function makeService() {
  const repo = new InMemoryAvanzaRepository();
  return { service: new AvanzaService(repo), repo };
}

function seriesInput(overrides: Partial<CreateSeriesInput> = {}): CreateSeriesInput {
  return {
    seriesId: "serie-cours",
    rule: { freq: "weekly", interval: 1, count: 3 },
    timezone: "Africa/Algiers",
    firstStartsAt: "2027-01-04T08:00:00Z",
    durationMinutes: 60,
    title: "Cours de rattrapage hebdo",
    category: "learning",
    format: "online",
    capacity: 10,
    ...overrides,
  };
}

describe("Phase 4 P4.1 — createSeries : matérialisation bornée et héritage", () => {
  it("draft par défaut : occurrences déterministes, défauts copiés, quotas indépendants", async () => {
    const { service, repo } = makeService();
    const result = await service.createSeries(seriesInput(), { actor: alice });
    expect(result.replayed).toBe(false);
    expect(result.series.status).toBe("active");
    expect(result.series.defaults.owner.actorId).toBe("user-alice");
    expect(result.occurrences.map((o) => o.id)).toEqual([
      "serie-cours:0",
      "serie-cours:1",
      "serie-cours:2",
    ]);
    expect(result.occurrences.map((o) => o.status)).toEqual(["draft", "draft", "draft"]);
    expect(result.occurrences.map((o) => o.capacity)).toEqual([10, 10, 10]);
    expect(result.occurrences.map((o) => o.occurrenceIndex)).toEqual([0, 1, 2]);
    expect(result.occurrences[0]?.accessPolicy.guestListVisibility).toBe("participants");
    expect((await repo.listOccurrencesBySeries("serie-cours")).length).toBe(3);
    const types = service.getRecordedEvents().map((e) => e.type);
    expect(types).toContain("avanza.series.created");
    expect(types.filter((t) => t === "avanza.event.created")).toHaveLength(3);
    expect(types).not.toContain("avanza.event.published");
  });

  it("publishOccurrences explicite : occurrences published avec publishedAt et faits émis", async () => {
    const { service } = makeService();
    const result = await service.createSeries(seriesInput({ publishOccurrences: true }), {
      actor: alice,
    });
    expect(result.occurrences.map((o) => o.status)).toEqual([
      "published",
      "published",
      "published",
    ]);
    expect(result.occurrences[0]?.publishedAt).toBeDefined();
    const types = service.getRecordedEvents().map((e) => e.type);
    expect(types.filter((t) => t === "avanza.event.published")).toHaveLength(3);
  });

  it("sans seriesId client : UUID serveur généré, occurrences liées", async () => {
    const { service } = makeService();
    const { seriesId: _omit, ...rest } = seriesInput();
    const result = await service.createSeries(rest, { actor: alice });
    expect(result.series.id).toBeTruthy();
    expect(result.occurrences[0]?.seriesId).toBe(result.series.id);
    expect(result.occurrences[0]?.id).toBe(`${result.series.id}:0`);
  });
});

describe("Phase 4 P4.1 — idempotence (rejeu, concurrence, conflits)", () => {
  it("rejeu identique : replayed=true, aucune écriture ni fait supplémentaire", async () => {
    const { service, repo } = makeService();
    const first = await service.createSeries(seriesInput(), { actor: alice });
    const eventsAfterFirst = service.getRecordedEvents().length;
    const replay = await service.createSeries(seriesInput(), { actor: alice });
    expect(replay.replayed).toBe(true);
    expect(replay.series.id).toBe(first.series.id);
    expect(replay.occurrences.map((o) => o.id)).toEqual(first.occurrences.map((o) => o.id));
    expect((await repo.listOccurrencesBySeries("serie-cours")).length).toBe(3);
    expect(service.getRecordedEvents()).toHaveLength(eventsAfterFirst);
  });

  it("rejeu à paramètres divergents (même propriétaire) ⇒ conflit explicite, existant intact", async () => {
    const { service, repo } = makeService();
    await service.createSeries(seriesInput(), { actor: alice });
    await expect(
      service.createSeries(seriesInput({ rule: { freq: "weekly", interval: 1, count: 4 } }), {
        actor: alice,
      }),
    ).rejects.toBeInstanceOf(SeriesIdempotencyConflictError);
    expect((await repo.getSeries("serie-cours"))?.rule.count).toBe(3);
    expect((await repo.listOccurrencesBySeries("serie-cours")).length).toBe(3);
  });

  it("rejeu par un autre propriétaire ⇒ refus générique sans divulgation", async () => {
    const { service } = makeService();
    await service.createSeries(seriesInput(), { actor: alice });
    const err = await service
      .createSeries(seriesInput(), { actor: bob })
      .then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(ForbiddenEventActionError);
    expect(err instanceof Error ? err.message : "").not.toContain("Cours de rattrapage");
  });

  it("concurrence même commande : un créateur, un rejeu, zéro doublon", async () => {
    const { service, repo } = makeService();
    const results = await Promise.all([
      service.createSeries(seriesInput(), { actor: alice }),
      service.createSeries(seriesInput(), { actor: alice }),
    ]);
    expect(results.map((r) => r.replayed).sort()).toEqual([false, true]);
    const ids = (await repo.listOccurrencesBySeries("serie-cours")).map((o) => o.id);
    expect(ids).toEqual(["serie-cours:0", "serie-cours:1", "serie-cours:2"]);
  });

  it("concurrence identifiants distincts : deux séries indépendantes créées", async () => {
    const { service, repo } = makeService();
    const results = await Promise.all([
      service.createSeries(seriesInput({ seriesId: "serie-a" }), { actor: alice }),
      service.createSeries(seriesInput({ seriesId: "serie-b" }), { actor: bob }),
    ]);
    expect(results.map((r) => r.replayed)).toEqual([false, false]);
    expect(await repo.getSeries("serie-a")).not.toBeNull();
    expect(await repo.getSeries("serie-b")).not.toBeNull();
  });
});

describe("Phase 4 P4.1 — validations et anti-spoofing", () => {
  it("rejette : timezone absente, seriesId avec séparateurs, règle non bornée, count > plafond", async () => {
    const { service } = makeService();
    const { timezone: _tz, ...noTz } = seriesInput();
    await expect(service.createSeries(noTz as CreateSeriesInput, { actor: alice })).rejects.toThrow(
      /timezone requis/,
    );
    await expect(
      service.createSeries(seriesInput({ seriesId: "a/b" }), { actor: alice }),
    ).rejects.toThrow(/seriesId client invalide/);
    await expect(
      service.createSeries(seriesInput({ seriesId: "a:b" }), { actor: alice }),
    ).rejects.toThrow(/seriesId client invalide/);
    await expect(
      service.createSeries(seriesInput({ rule: { freq: "daily", interval: 1 } } as never), {
        actor: alice,
      }),
    ).rejects.toThrow(/terminateur/);
    await expect(
      service.createSeries(seriesInput({ rule: { freq: "daily", interval: 1, count: 105 } }), {
        actor: alice,
      }),
    ).rejects.toThrow(/plafond de 104/);
  });

  it("owner tiers déclaré par l'acteur ⇒ refus (anti-spoofing hérité de createEvent)", async () => {
    const { service } = makeService();
    await expect(
      service.createSeries(seriesInput({ owner: carol }), { actor: alice }),
    ).rejects.toThrow(/owner doit être l'acteur/);
  });
});

describe("Phase 4 P4.1 — surfaces inchangées (découverte, agenda, participation par occurrence)", () => {
  it("occurrences publiées : découvertes et dans l'agenda du propriétaire sans connaître la série", async () => {
    const { service } = makeService();
    await service.createSeries(seriesInput({ publishOccurrences: true }), { actor: alice });
    const discovered = await service.listDiscoverable({ actor: null });
    expect(discovered.map((e) => e.id).sort()).toEqual([
      "serie-cours:0",
      "serie-cours:1",
      "serie-cours:2",
    ]);
    const agenda = await service.listViewerAgenda(alice, {
      from: "2027-01-01T00:00:00Z",
      to: "2027-02-01T00:00:00Z",
    });
    expect(agenda.map((e) => [e.event.id, e.relation])).toEqual([
      ["serie-cours:0", "owner"],
      ["serie-cours:1", "owner"],
      ["serie-cours:2", "owner"],
    ]);
  });

  it("participation strictement par occurrence : l'intérêt sur :1 ne couvre ni :0 ni :2", async () => {
    const { service } = makeService();
    await service.createSeries(seriesInput({ publishOccurrences: true }), { actor: alice });
    await service.setIntention("serie-cours:1", { actor: bob }, "interested");
    const bobAgenda = await service.listViewerAgenda(bob, {
      from: "2027-01-01T00:00:00Z",
      to: "2027-02-01T00:00:00Z",
    });
    expect(bobAgenda.map((e) => [e.event.id, e.relation])).toEqual([["serie-cours:1", "participant"]]);
  });

  it("occurrences draft invisibles en découverte publique", async () => {
    const { service } = makeService();
    await service.createSeries(seriesInput(), { actor: alice });
    expect(await service.listDiscoverable({ actor: null })).toEqual([]);
  });
});

describe("Phase 4 P4.1 — HTTP : garde d'autorisation (401/403/409, rejeu 200)", () => {
  function httpHarness() {
    const { service } = makeService();
    const router = new Router();
    mountAvanzaControllerRoutes(router, new AvanzaController(service));
    return router;
  }
  const body = seriesInput();
  const post = (principal?: unknown) =>
    ({
      method: "POST",
      path: "/avanza/series",
      headers: {},
      query: {},
      params: {},
      body,
      principal,
    }) as never;

  it("sans principal ⇒ 401 ; principal sans permission ⇒ 403", async () => {
    const router = httpHarness();
    const anon = await router.handle(post(undefined));
    expect(anon.statusCode).toBe(401);
    const noPerm = await router.handle(
      post({ sub: "user-alice", tenantId: "default", roles: [], permissions: [] }),
    );
    expect(noPerm.statusCode).toBe(403);
  });

  it("avec event:create ⇒ 201 puis rejeu 200 ; paramètres divergents ⇒ 409 ; autre propriétaire ⇒ 403 sans fuite", async () => {
    const router = httpHarness();
    const aliceP = { sub: "user-alice", tenantId: "default", roles: [], permissions: ["avanza:event:create:tenant"] };
    const created = await router.handle(post(aliceP));
    expect(created.statusCode).toBe(201);
    const createdBody = created.body as { replayed?: boolean; occurrences?: unknown[] };
    expect(createdBody.replayed).toBe(false);
    expect(createdBody.occurrences).toHaveLength(3);

    const replay = await router.handle(post(aliceP));
    expect(replay.statusCode).toBe(200);
    expect((replay.body as { replayed?: boolean }).replayed).toBe(true);

    const divergent = await router.handle({
      method: "POST",
      path: "/avanza/series",
      headers: {},
      query: {},
      params: {},
      body: seriesInput({ rule: { freq: "weekly", interval: 1, count: 4 } }),
      principal: aliceP,
    } as never);
    expect(divergent.statusCode).toBe(409);

    const bobP = { sub: "user-bob", tenantId: "default", roles: [], permissions: ["avanza:event:create:tenant"] };
    const foreign = await router.handle(post(bobP));
    expect(foreign.statusCode).toBe(403);
    expect(JSON.stringify(foreign.body)).not.toContain("Cours de rattrapage hebdo");
  });
});
