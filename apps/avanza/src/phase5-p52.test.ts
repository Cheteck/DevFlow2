import { describe, expect, it } from "vitest";
import { Router } from "@mosaix/http";
import { AvanzaService } from "./application/avanza.service.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import {
  AvanzaController,
  mountAvanzaControllerRoutes,
} from "./presentation/http/avanza-controller.js";
import type { GeonPlacePort } from "./application/ports/geon-place.port.js";
import type { ActorReference, CreateEventInput } from "./domain/avanza.model.js";
import { GeonUnavailableError } from "./domain/avanza.errors.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };

type FakeGeonMode = "usable" | "unusable" | "down";

function fakeGeon(mode: () => FakeGeonMode): GeonPlacePort {
  return {
    async getPlaceForActor(placeId) {
      if (mode() === "down") throw new GeonUnavailableError("Geon indisponible (simulé)");
      if (mode() === "unusable") return null;
      return { id: placeId, name: "Salle des fêtes", visibility: "public" };
    },
    async assertPlaceUsable() {
      return mode() === "usable";
    },
  };
}

function makeService(port?: GeonPlacePort) {
  const repo = new InMemoryAvanzaRepository();
  return { service: new AvanzaService(repo, port ? { geonPlacePort: port } : {}), repo };
}

const REF = { geonPlaceId: "place-1" };

function eventInput(overrides: Partial<CreateEventInput> = {}): CreateEventInput {
  return {
    title: "Événement géolocalisé",
    category: "community",
    format: "in_person",
    startsAt: "2027-01-04T08:00:00Z",
    endsAt: "2027-01-04T18:00:00Z",
    timezone: "Africa/Algiers",
    locationRef: REF,
    ...overrides,
  };
}

describe("Phase 5 P5.2 — validation Geon à l'écriture (fail-closed)", () => {
  it("lieu utilisable : événement créé avec référence conservée", async () => {
    const { service } = makeService(fakeGeon(() => "usable"));
    const event = await service.createEvent(eventInput(), { actor: alice });
    expect(event.locationRef?.geonPlaceId).toBe("place-1");
  });

  it("lieu inutilisable pour l'acteur ⇒ rejet typé sans création", async () => {
    const { service, repo } = makeService(fakeGeon(() => "unusable"));
    await expect(service.createEvent(eventInput(), { actor: alice })).rejects.toThrow(
      /introuvable ou non autorisé/,
    );
    expect(await repo.listEvents()).toEqual([]);
  });

  it("port absent + référence fournie ⇒ rejet fail-closed ; sans référence ⇒ inchangé", async () => {
    const { service } = makeService();
    await expect(service.createEvent(eventInput(), { actor: alice })).rejects.toThrow(
      /Port Geon indisponible/,
    );
    const ok = await service.createEvent(eventInput({ locationRef: undefined }), { actor: alice });
    expect(ok.locationRef).toBeUndefined();
  });

  it("session : référence inutilisable ⇒ rejet à la création de session", async () => {
    const { service } = makeService(fakeGeon(() => "unusable"));
    const event = await service.createEvent(eventInput({ locationRef: undefined }), { actor: alice });
    await service.publishEvent(event.id, { actor: alice });
    await expect(
      service.createSession(
        event.id,
        {
          title: "Atelier",
          startsAt: "2027-01-04T09:00:00Z",
          endsAt: "2027-01-04T10:00:00Z",
          locationRef: REF,
        },
        { actor: alice },
      ),
    ).rejects.toThrow(/introuvable ou non autorisé/);
  });
});

describe("Phase 5 P5.2 — résolution filtrée à la lecture", () => {
  it("résumé visible pour l'acteur ; null indistinct sinon ; port absent ⇒ degraded explicite", async () => {
    let mode: FakeGeonMode = "usable";
    const { service } = makeService(fakeGeon(() => mode));
    const event = await service.createEvent(eventInput(), { actor: alice });
    await service.publishEvent(event.id, { actor: alice });

    const visible = await service.resolveEventLocation(event, bob);
    expect(visible.summary?.name).toBe("Salle des fêtes");
    expect(visible.degraded).toBe(false);

    mode = "unusable";
    const hidden = await service.resolveEventLocation(event, bob);
    expect(hidden.summary).toBeNull();
    expect(hidden.degraded).toBe(false);

    const noPort = makeService();
    const noPortEvent = await noPort.service.createEvent(eventInput({ locationRef: undefined }), {
      actor: alice,
    });
    // Référence forcée après coup pour tester le dégradé sans port.
    const withRef = { ...noPortEvent, locationRef: REF };
    const degraded = await noPort.service.resolveEventLocation(withRef, alice);
    expect(degraded).toEqual({ summary: null, degraded: true });
  });

  it("panne du port en résolution ⇒ GeonUnavailableError propagée (jamais de résumé inventé)", async () => {
    const { service } = makeService(fakeGeon(() => "down"));
    // L'événement sans référence puis référence forcée (le port down rejette déjà l'écriture).
    const event = await service.createEvent(eventInput({ locationRef: undefined }), { actor: alice });
    await expect(
      service.resolveEventLocation({ ...event, locationRef: REF }, alice),
    ).rejects.toBeInstanceOf(GeonUnavailableError);
  });
});

describe("Phase 5 P5.2 — HTTP (location dans GET event, 503 sur panne)", () => {
  it("GET event inclut location résolue ; panne Geon ⇒ 503", async () => {
    let mode: FakeGeonMode = "usable";
    const { service } = makeService(fakeGeon(() => mode));
    const event = await service.createEvent(eventInput(), { actor: alice });
    await service.publishEvent(event.id, { actor: alice });
    const router = new Router();
    mountAvanzaControllerRoutes(router, new AvanzaController(service));
    const get = () =>
      router.handle({
        method: "GET",
        path: `/avanza/events/${event.id}`,
        headers: {},
        query: {},
        params: {},
        principal: {
          sub: "user-bob",
          tenantId: "default",
          roles: [],
          permissions: ["avanza:event:read:tenant"],
        },
      } as never);
    const ok = await get();
    expect(ok.statusCode).toBe(200);
    const body = ok.body as { location?: { name?: string } | null; locationDegraded?: boolean };
    expect(body.location?.name).toBe("Salle des fêtes");
    expect(body.locationDegraded).toBe(false);

    mode = "down";
    expect((await get()).statusCode).toBe(503);
  });
});
