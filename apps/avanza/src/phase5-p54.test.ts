import { describe, expect, it } from "vitest";
import { Router } from "@mosaix/http";
import { AvanzaService } from "./application/avanza.service.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import {
  AvanzaController,
  mountAvanzaControllerRoutes,
} from "./presentation/http/avanza-controller.js";
import type { SolidarityIncidentPort } from "./application/ports/solidarity-incident.port.js";
import type { ActorReference, CreateEventInput } from "./domain/avanza.model.js";
import {
  ForbiddenEventActionError,
  IncidentLinkNotFoundError,
} from "./domain/avanza.errors.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };

function fakePort(known: Set<string>, mode: () => "up" | "down" = () => "up"): SolidarityIncidentPort {
  return {
    async incidentExists(ref) {
      if (mode() === "down") throw new Error("Solidarity indisponible (simulé)");
      return known.has(ref);
    },
  };
}

function makeService(port?: SolidarityIncidentPort, repo = new InMemoryAvanzaRepository()) {
  return {
    service: new AvanzaService(repo, port ? { solidarityIncidentPort: port } : {}),
    repo,
  };
}

function eventInput(overrides: Partial<CreateEventInput> = {}): CreateEventInput {
  return {
    title: "Événement lié solidarité",
    category: "community",
    format: "in_person",
    startsAt: "2027-01-04T08:00:00Z",
    endsAt: "2027-01-04T18:00:00Z",
    timezone: "Africa/Algiers",
    ...overrides,
  };
}

async function setupPublished(port?: SolidarityIncidentPort) {
  const made = makeService(port);
  const event = await made.service.createEvent(eventInput(), { actor: alice });
  await made.service.publishEvent(event.id, { actor: alice });
  return { ...made, event };
}

describe("Phase 5 P5.4 — création de lien validée (fail-closed)", () => {
  it("incident existant : lien créé ; rejeu de la même paire idempotent (même id, replayed)", async () => {
    const { service, repo, event } = await setupPublished(fakePort(new Set(["inc-1"])));
    const created = await service.createIncidentLink(
      event.id,
      { incidentRef: "inc-1", kind: "response" },
      { actor: alice },
    );
    expect(created.replayed).toBe(false);
    expect(created.link.incidentRef).toBe("inc-1");

    const replay = await service.createIncidentLink(
      event.id,
      { incidentRef: "inc-1" },
      { actor: alice },
    );
    expect(replay.replayed).toBe(true);
    expect(replay.link.id).toBe(created.link.id);
    expect(await repo.listIncidentLinksByEvent(event.id)).toHaveLength(1);
  });

  it("incident inconnu ⇒ rejet typé sans persistance", async () => {
    const { service, repo, event } = await setupPublished(fakePort(new Set(["inc-1"])));
    await expect(
      service.createIncidentLink(event.id, { incidentRef: "inc-inconnu" }, { actor: alice }),
    ).rejects.toThrow(/Incident introuvable/);
    expect(await repo.listIncidentLinksByEvent(event.id)).toEqual([]);
  });

  it("port absent ou en panne ⇒ création refusée fail-closed", async () => {
    const noPort = await setupPublished();
    await expect(
      noPort.service.createIncidentLink(noPort.event.id, { incidentRef: "inc-1" }, { actor: alice }),
    ).rejects.toThrow(/Port Solidarity indisponible/);
    expect(await noPort.repo.listIncidentLinksByEvent(noPort.event.id)).toEqual([]);

    const down = await setupPublished(fakePort(new Set(["inc-1"]), () => "down"));
    await expect(
      down.service.createIncidentLink(down.event.id, { incidentRef: "inc-1" }, { actor: alice }),
    ).rejects.toThrow(/Incident introuvable ou Solidarity indisponible/);
    expect(await down.repo.listIncidentLinksByEvent(down.event.id)).toEqual([]);
  });

  it("non-organisateur ⇒ refus ; référence vide ⇒ rejet", async () => {
    const { service, event } = await setupPublished(fakePort(new Set(["inc-1"])));
    await expect(
      service.createIncidentLink(event.id, { incidentRef: "inc-1" }, { actor: bob }),
    ).rejects.toBeInstanceOf(ForbiddenEventActionError);
    await expect(
      service.createIncidentLink(event.id, { incidentRef: "  " }, { actor: alice }),
    ).rejects.toThrow(/incidentRef requis/);
  });
});

describe("Phase 5 P5.4 — lecture dégradée explicite et désassociation", () => {
  it("référence devenue morte : resolved:false, historique conservé ; port absent : degraded:true", async () => {
    const known = new Set(["inc-1"]);
    const { service, repo, event } = await setupPublished(fakePort(known));
    await service.createIncidentLink(event.id, { incidentRef: "inc-1" }, { actor: alice });

    known.delete("inc-1");
    const dead = await service.listIncidentLinks(event.id, bob);
    expect(dead.degraded).toBe(false);
    expect(dead.links).toHaveLength(1);
    expect(dead.links[0]?.resolved).toBe(false);
    // L'historique n'est jamais purgé silencieusement.
    expect(await repo.listIncidentLinksByEvent(event.id)).toHaveLength(1);

    const noPortService = makeService(undefined, repo).service;
    const degraded = await noPortService.listIncidentLinks(event.id, bob);
    expect(degraded.degraded).toBe(true);
    expect(degraded.links[0]?.resolved).toBe(false);
  });

  it("visibilité de l'événement fait foi : événement privé invisible pour un tiers", async () => {
    const { service, event } = await setupPublished(fakePort(new Set(["inc-1"])));
    await service.createIncidentLink(event.id, { incidentRef: "inc-1" }, { actor: alice });
    // L'événement de test est public : bob le voit. Un acteur sans lien sur un
    // événement restreint est couvert par getEventVisible (même gate que les
    // sessions) — ici on vérifie au moins qu'un id inconnu est rejeté.
    await expect(service.listIncidentLinks("ev-inexistant", bob)).rejects.toThrow();
  });

  it("désassociation : organisateur OK ; mauvais scope ⇒ IncidentLinkNotFoundError ; tiers ⇒ refus", async () => {
    const { service, event } = await setupPublished(fakePort(new Set(["inc-1"])));
    const other = await service.createEvent(eventInput({ title: "Autre événement" }), {
      actor: alice,
    });
    const { link } = await service.createIncidentLink(
      event.id,
      { incidentRef: "inc-1" },
      { actor: alice },
    );
    await expect(
      service.unlinkIncidentLink(other.id, link.id, { actor: alice }),
    ).rejects.toBeInstanceOf(IncidentLinkNotFoundError);
    await expect(
      service.unlinkIncidentLink(event.id, link.id, { actor: bob }),
    ).rejects.toBeInstanceOf(ForbiddenEventActionError);

    await service.unlinkIncidentLink(event.id, link.id, { actor: alice });
    expect((await service.listIncidentLinks(event.id, alice)).links).toEqual([]);
  });
});

describe("Phase 5 P5.4 — HTTP", () => {
  it("POST 201 puis rejeu 200 ; incident inconnu 400 ; GET liste ; POST unlink", async () => {
    const { service, event } = await setupPublished(fakePort(new Set(["inc-9"])));
    const router = new Router();
    mountAvanzaControllerRoutes(router, new AvanzaController(service));
    const req = (method: string, path: string, body?: unknown) =>
      router.handle({
        method,
        path,
        headers: {},
        query: {},
        params: {},
        body,
        principal: {
          sub: "user-alice",
          tenantId: "default",
          roles: [],
          permissions: ["avanza:event:manage:tenant", "avanza:event:read:tenant"],
        },
      } as never);

    const created = await req("POST", `/avanza/events/${event.id}/incident-links`, {
      incidentRef: "inc-9",
      kind: "support",
    });
    expect(created.statusCode).toBe(201);
    const linkId = (created.body as { link: { id: string } }).link.id;

    const replay = await req("POST", `/avanza/events/${event.id}/incident-links`, {
      incidentRef: "inc-9",
    });
    expect(replay.statusCode).toBe(200);
    expect((replay.body as { replayed: boolean }).replayed).toBe(true);

    const unknown = await req("POST", `/avanza/events/${event.id}/incident-links`, {
      incidentRef: "inc-inconnu",
    });
    expect(unknown.statusCode).toBe(400);

    const listed = await req("GET", `/avanza/events/${event.id}/incident-links`);
    expect(listed.statusCode).toBe(200);
    const links = (listed.body as { links: Array<{ resolved: boolean }> }).links;
    expect(links).toHaveLength(1);
    expect(links[0]?.resolved).toBe(true);

    const unlinked = await req(
      "POST",
      `/avanza/events/${event.id}/incident-links/${linkId}/unlink`,
    );
    expect(unlinked.statusCode).toBe(200);
    expect((await req("GET", `/avanza/events/${event.id}/incident-links`)).body).toMatchObject({
      links: [],
    });
  });
});
