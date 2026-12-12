import { describe, expect, it, vi } from "vitest";
import { AvanzaService } from "./application/avanza.service.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import type { SolaraAnnouncementPort } from "./application/ports/solara-announcement.port.js";
import type { ActorReference, CreateEventInput } from "./domain/avanza.model.js";
import {
  AnnouncementAuditError,
  AvanzaValidationError,
  DelegationRequiredError,
  ForbiddenEventActionError,
  SolaraUnavailableError,
} from "./domain/avanza.errors.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };

function fakePort(impl?: SolaraAnnouncementPort["publishEventAnnouncement"]) {
  const calls: unknown[] = [];
  const port: SolaraAnnouncementPort = {
    async publishEventAnnouncement(args) {
      calls.push(args);
      if (impl) return impl(args);
      return { postId: "post-1" };
    },
  };
  return { port, calls };
}

function eventInput(overrides: Partial<CreateEventInput> = {}): CreateEventInput {
  return {
    title: "Congrès annonces",
    category: "conference",
    format: "in_person",
    startsAt: "2027-01-04T08:00:00Z",
    endsAt: "2027-01-04T18:00:00Z",
    timezone: "Africa/Algiers",
    ...overrides,
  };
}

async function setupPublished(port?: SolaraAnnouncementPort) {
  const repo = new InMemoryAvanzaRepository();
  const service = new AvanzaService(repo, port ? { solaraAnnouncementPort: port } : {});
  const event = await service.createEvent(eventInput(), { actor: alice });
  await service.publishEvent(event.id, { actor: alice });
  return { service, repo, event };
}

describe("Phase 5 P5.5 — annonce officielle gouvernée", () => {
  it("organisateur : post créé chez Solara (corrélation exacte) puis audit announcement.published avec postId", async () => {
    const { port, calls } = fakePort();
    const { service, repo, event } = await setupPublished(port);
    const result = await service.publishOfficialAnnouncement(
      event.id,
      { content: "  Ouverture des inscriptions !  " },
      { actor: alice },
    );
    expect(result.postId).toBe("post-1");
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      eventId: event.id,
      eventDate: event.startsAt,
      content: "Ouverture des inscriptions !",
    });
    expect((calls[0] as { actor: ActorReference }).actor.actorId).toBe("user-alice");
    const audits = await repo.listAudit(event.id);
    const announcement = audits.find((a) => a.action === "announcement.published");
    expect(announcement?.details).toMatchObject({ postId: "post-1" });
  });

  it("non-organisateur ⇒ refus sans aucun appel Solara ; brouillon ⇒ refus d'état", async () => {
    const { port, calls } = fakePort();
    const { service, event } = await setupPublished(port);
    await expect(
      service.publishOfficialAnnouncement(event.id, { content: "Annonce" }, { actor: bob }),
    ).rejects.toBeInstanceOf(ForbiddenEventActionError);
    expect(calls).toHaveLength(0);

    const draftService = new AvanzaService(new InMemoryAvanzaRepository(), {
      solaraAnnouncementPort: port,
    });
    const draft = await draftService.createEvent(eventInput({ title: "Brouillon" }), { actor: alice });
    await expect(
      draftService.publishOfficialAnnouncement(draft.id, { content: "Trop tôt" }, { actor: alice }),
    ).rejects.toThrow(/publiés ou en cours/);
    expect(calls).toHaveLength(0);
  });

  it("contenu vide ou > 5000 ⇒ validation service, aucun appel", async () => {
    const { port, calls } = fakePort();
    const { service, event } = await setupPublished(port);
    await expect(
      service.publishOfficialAnnouncement(event.id, { content: "   " }, { actor: alice }),
    ).rejects.toBeInstanceOf(AvanzaValidationError);
    await expect(
      service.publishOfficialAnnouncement(event.id, { content: "x".repeat(5001) }, { actor: alice }),
    ).rejects.toThrow(/5000/);
    expect(calls).toHaveLength(0);
  });

  it("acteur représenté sans vérificateur de délégation ⇒ DelegationRequiredError fail-closed", async () => {
    const { port, calls } = fakePort();
    const { service, event } = await setupPublished(port);
    const represented: ActorReference = {
      actorType: "individual",
      actorId: "user-alice",
      representedActor: { actorType: "space", actorId: "space-p55" },
      delegationId: "del-p55",
    };
    await expect(
      service.publishOfficialAnnouncement(event.id, { content: "Annonce" }, { actor: represented }),
    ).rejects.toBeInstanceOf(DelegationRequiredError);
    expect(calls).toHaveLength(0);
  });

  it("port absent ⇒ SolaraUnavailableError sans audit ; échec du port ⇒ propagé sans audit publié", async () => {
    const noPort = await setupPublished();
    await expect(
      noPort.service.publishOfficialAnnouncement(noPort.event.id, { content: "X" }, { actor: alice }),
    ).rejects.toBeInstanceOf(SolaraUnavailableError);
    expect(
      (await noPort.repo.listAudit(noPort.event.id)).find((a) => a.action === "announcement.published"),
    ).toBeUndefined();

    const failing = fakePort(async () => {
      throw new SolaraUnavailableError("Solara indisponible.");
    });
    const setup = await setupPublished(failing.port);
    await expect(
      setup.service.publishOfficialAnnouncement(setup.event.id, { content: "X" }, { actor: alice }),
    ).rejects.toBeInstanceOf(SolaraUnavailableError);
    expect(
      (await setup.repo.listAudit(setup.event.id)).find((a) => a.action === "announcement.published"),
    ).toBeUndefined();
  });

  it("fenêtre P1 : post créé mais audit échoué ⇒ AnnouncementAuditError portant le postId (réconciliation possible)", async () => {
    const { port } = fakePort();
    const repo = new InMemoryAvanzaRepository();
    const service = new AvanzaService(repo, { solaraAnnouncementPort: port });
    const event = await service.createEvent(eventInput(), { actor: alice });
    await service.publishEvent(event.id, { actor: alice });
    const appendAudit = repo.appendAudit.bind(repo);
    vi.spyOn(repo, "appendAudit").mockImplementation(async (record) => {
      if (record.action === "announcement.published") throw new Error("audit store down");
      return appendAudit(record);
    });
    const err = await service
      .publishOfficialAnnouncement(event.id, { content: "Annonce" }, { actor: alice })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AnnouncementAuditError);
    expect((err as AnnouncementAuditError).postId).toBe("post-1");
    expect((err as Error).message).toMatch(/post-1/);
  });
});
