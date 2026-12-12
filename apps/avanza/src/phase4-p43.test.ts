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
import { SeriesNotFoundError } from "./domain/avanza.errors.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };
const carol: ActorReference = { actorType: "individual", actorId: "user-carol" };

function makeService() {
  const repo = new InMemoryAvanzaRepository();
  return { service: new AvanzaService(repo), repo };
}

function input(overrides: Partial<CreateSeriesInput> = {}): CreateSeriesInput {
  return {
    seriesId: "serie-pub",
    rule: { freq: "weekly", interval: 1, count: 3 },
    timezone: "Africa/Algiers",
    firstStartsAt: "2027-01-04T08:00:00Z",
    durationMinutes: 60,
    title: "Série publique",
    category: "learning",
    format: "online",
    ...overrides,
  };
}

describe("Phase 4 P4.3 — lecture de série filtrée occurrence par occurrence", () => {
  it("autorité de série : toutes les occurrences, drafts inclus", async () => {
    const { service } = makeService();
    await service.createSeries(input({ seriesId: "serie-draft" }), { actor: alice });
    const result = await service.getSeriesVisible("serie-draft", alice);
    expect(result.series.id).toBe("serie-draft");
    expect(result.occurrences.map((o) => o.status)).toEqual(["draft", "draft", "draft"]);
  });

  it("anonyme : série publique publiée visible ; série draft ⇒ 404 générique sans divulgation", async () => {
    const { service } = makeService();
    await service.createSeries(input({ publishOccurrences: true }), { actor: alice });
    await service.createSeries(input({ seriesId: "serie-draft" }), { actor: alice });

    const pub = await service.getSeriesVisible("serie-pub", null);
    expect(pub.occurrences.map((o) => o.id)).toEqual([
      "serie-pub:0",
      "serie-pub:1",
      "serie-pub:2",
    ]);

    const err = await service
      .getSeriesVisible("serie-draft", null)
      .then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(SeriesNotFoundError);
    expect(err instanceof Error ? err.message : "").not.toContain("Série publique");
  });

  it("série restreinte : le participant ne voit que SON occurrence — les sœurs restent invisibles", async () => {
    const { service } = makeService();
    await service.createSeries(
      input({
        seriesId: "serie-restr",
        publishOccurrences: true,
        rule: { freq: "weekly", interval: 1, count: 2 },
        accessPolicy: { discoverability: "restricted", contentVisibility: "restricted" },
      }),
      { actor: alice },
    );
    // Bob entre par invitation sur :0 uniquement.
    const invitation = await service.inviteParticipant("serie-restr:0", { actor: alice }, { invitee: bob });
    await service.respondToInvitation(invitation.id, { actor: bob }, true);

    const bobView = await service.getSeriesVisible("serie-restr", bob);
    expect(bobView.occurrences.map((o) => o.id)).toEqual(["serie-restr:0"]);

    // Tiers sans relation : 404 générique, comme si la série n'existait pas.
    await expect(service.getSeriesVisible("serie-restr", carol)).rejects.toBeInstanceOf(
      SeriesNotFoundError,
    );
    await expect(service.getSeriesVisible("serie-restr", null)).rejects.toBeInstanceOf(
      SeriesNotFoundError,
    );
    // Autorité : tout.
    const ownerView = await service.getSeriesVisible("serie-restr", alice);
    expect(ownerView.occurrences).toHaveLength(2);
  });

  it("série inconnue ⇒ même 404 générique qu'une série invisible", async () => {
    const { service } = makeService();
    await expect(service.getSeriesVisible("serie-absente", alice)).rejects.toBeInstanceOf(
      SeriesNotFoundError,
    );
  });

  it("agenda du participant restreint : seule son occurrence, relation participant", async () => {
    const { service } = makeService();
    await service.createSeries(
      input({
        seriesId: "serie-restr",
        publishOccurrences: true,
        rule: { freq: "weekly", interval: 1, count: 2 },
        accessPolicy: { discoverability: "restricted", contentVisibility: "restricted" },
      }),
      { actor: alice },
    );
    const invitation = await service.inviteParticipant("serie-restr:1", { actor: alice }, { invitee: bob });
    await service.respondToInvitation(invitation.id, { actor: bob }, true);
    const agenda = await service.listViewerAgenda(bob, {
      from: "2027-01-01T00:00:00Z",
      to: "2027-02-01T00:00:00Z",
    });
    expect(agenda.map((e) => [e.event.id, e.relation])).toEqual([["serie-restr:1", "participant"]]);
  });
});

describe("Phase 4 P4.3 — HTTP lecture série", () => {
  it("anonyme sur série draft ⇒ 404 ; authentifié autorité ⇒ 200 avec occurrences ; inconnue ⇒ 404", async () => {
    const { service } = makeService();
    await service.createSeries(input({ seriesId: "serie-http-draft" }), { actor: alice });
    const router = new Router();
    mountAvanzaControllerRoutes(router, new AvanzaController(service));
    const get = (path: string, principal?: unknown) =>
      router.handle({ method: "GET", path, headers: {}, query: {}, params: {}, principal } as never);

    expect((await get("/avanza/series/serie-http-draft")).statusCode).toBe(404);
    expect((await get("/avanza/series/serie-absente")).statusCode).toBe(404);

    const aliceP = {
      sub: "user-alice",
      tenantId: "default",
      roles: [],
      permissions: ["avanza:event:read:tenant"],
    };
    const ok = await get("/avanza/series/serie-http-draft", aliceP);
    expect(ok.statusCode).toBe(200);
    const body = ok.body as { occurrences?: { id: string }[] };
    expect(body.occurrences).toHaveLength(3);
  });
});
