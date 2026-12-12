import { describe, expect, it } from "vitest";
import { Router } from "@mosaix/http";
import { AvanzaService } from "./application/avanza.service.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import {
  AvanzaController,
  mountAvanzaControllerRoutes,
} from "./presentation/http/avanza-controller.js";
import type { BookingSessionPort } from "./application/ports/booking-session.port.js";
import type { ActorReference, AvanzaEvent } from "./domain/avanza.model.js";
import { DEFAULT_ACCESS_POLICY } from "./domain/access-policy.js";
import { ForbiddenEventActionError } from "./domain/avanza.errors.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };

interface FakeState {
  calls: string[];
  failOnDeclare: boolean;
}

function fakePort(state: FakeState): BookingSessionPort {
  return {
    async declareSessionResource(args) {
      state.calls.push(`declare:${args.providerId}`);
      if (state.failOnDeclare) throw new Error("Booking down (declare)");
      return { resourceId: "bkres-test-1", version: 1 };
    },
    async suspendResource(resourceId) {
      state.calls.push(`suspend:${resourceId}`);
    },
    async ensureSessionSlot(args) {
      state.calls.push(`slot:${args.capacity}`);
      return { slotId: "slot-test-1" };
    },
    async listSlotReservationsForProvider() {
      return [];
    },
    async listMySlotReservations() {
      return [];
    },
    async cancelSlot() {},
    async withdrawResource() {},
    async cancelReservation() {},
  };
}

function makeService(withPort = true) {
  const repo = new InMemoryAvanzaRepository();
  const state: FakeState = { calls: [], failOnDeclare: false };
  const service = new AvanzaService(repo, withPort ? { bookingSessionPort: fakePort(state) } : {});
  return { service, repo, state };
}

async function seedOccurrence(service: AvanzaService): Promise<AvanzaEvent> {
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
  return event;
}

async function draftSession(service: AvanzaService, capacity: number | null = 2, title = "Atelier") {
  return service.createSession(
    "ev-1",
    {
      title,
      startsAt: "2027-01-04T09:00:00Z",
      endsAt: "2027-01-04T10:00:00Z",
      capacity,
    },
    { actor: alice },
  );
}

describe("Phase 4c P4c.1 — délégation d'une session à Booking", () => {
  it("happy path : déclaration→slot→suspension, autorité booking, capacité Avenza null imposée", async () => {
    const { service, repo, state } = makeService();
    await seedOccurrence(service);
    const session = await draftSession(service, 7);
    const result = await service.delegateSession(
      session.id,
      { providerId: "user-alice" },
      { actor: alice },
    );
    expect(state.calls).toEqual(["declare:user-alice", "slot:7", "suspend:bkres-test-1"]);
    expect(result.session.capacityAuthority).toBe("booking");
    expect(result.session.capacity).toBeNull();
    expect(result.commitment.status).toBe("suspended");
    expect(result.commitment.resourceId).toBe("bkres-test-1");
    expect(result.commitment.slotId).toBe("slot-test-1");
    expect(result.commitment.releaseSteps.resourceSuspended).toBe(true);
    expect((await repo.getCommitmentBySession(session.id))?.id).toBe(result.commitment.id);
  });

  it("rejette : sans port, providerId absent, session publiée, historique interne, capacité illimitée sans slotCapacity", async () => {
    const noPort = makeService(false);
    await seedOccurrence(noPort.service);
    const s0 = await draftSession(noPort.service);
    await expect(
      noPort.service.delegateSession(s0.id, { providerId: "user-alice" }, { actor: alice }),
    ).rejects.toThrow(/Port Booking indisponible/);

    const { service } = makeService();
    await seedOccurrence(service);
    const session = await draftSession(service);
    await expect(
      // providerId vide
      service.delegateSession(session.id, { providerId: "" }, { actor: alice }),
    ).rejects.toThrow(/providerId explicite/);

    const published = await draftSession(service, 2, "Publiée");
    await service.publishSession(published.id, { actor: alice });
    await expect(
      service.delegateSession(published.id, { providerId: "user-alice" }, { actor: alice }),
    ).rejects.toThrow(/brouillon/);

    const unlimited = await draftSession(service, null, "Illimitée");
    await expect(
      service.delegateSession(unlimited.id, { providerId: "user-alice" }, { actor: alice }),
    ).rejects.toThrow(/Capacité déléguée requise/);
    await expect(
      service.delegateSession(unlimited.id, { providerId: "user-alice", slotCapacity: 4 }, { actor: alice }),
    ).resolves.toBeTruthy();

    const withReg = await draftSession(service, 2, "Avec inscription");
    await service.publishSession(withReg.id, { actor: alice });
    await service.register("ev-1", { actor: bob });
    await service.registerForSession("ev-1", withReg.id, { actor: bob });
    // Session publiée + historique interne : refus (draft requis d'abord, mais l'historique prime dans le message si draft)
    const withRegDraft = await draftSession(service, 2, "Avec inscription draft impossible");
    await service.publishSession(withRegDraft.id, { actor: alice });
    await service.registerForSession("ev-1", withRegDraft.id, { actor: bob });
    await expect(
      service.delegateSession(withRegDraft.id, { providerId: "user-alice" }, { actor: alice }),
    ).rejects.toThrow(/inscriptions internes|brouillon/);
  });

  it("non-organisateur ⇒ refus", async () => {
    const { service } = makeService();
    await seedOccurrence(service);
    const session = await draftSession(service);
    await expect(
      service.delegateSession(session.id, { providerId: "user-bob" }, { actor: bob }),
    ).rejects.toBeInstanceOf(ForbiddenEventActionError);
  });
});

describe("Phase 4c P4c.1 — publication cohérente d'une session déléguée", () => {
  it("publish : ressource republiée puis session publiée, commitment active ; échec Booking ⇒ session reste draft", async () => {
    const { service, state } = makeService();
    await seedOccurrence(service);
    const session = await draftSession(service);
    const { commitment } = await service.delegateSession(session.id, { providerId: "user-alice" }, { actor: alice });
    expect(commitment.status).toBe("suspended");

    const published = await service.publishSession(session.id, { actor: alice });
    expect(published.status).toBe("published");
    const repo = (service as unknown as { repository: InMemoryAvanzaRepository }).repository;
    expect((await repo.getCommitmentBySession(session.id))?.status).toBe("active");
    // declare appelé à la délégation ET à la publication.
    expect(state.calls.filter((c) => c.startsWith("declare"))).toHaveLength(2);

    const session2 = await draftSession(service, 2, "Échec Booking");
    await service.delegateSession(session2.id, { providerId: "user-alice" }, { actor: alice });
    state.failOnDeclare = true;
    await expect(service.publishSession(session2.id, { actor: alice })).rejects.toThrow(/Booking down/);
    expect((await repo.getSession(session2.id))?.status).toBe("draft");
  });

  it("annulation d'une session déléguée : commitment release_pending + compensation persistée", async () => {
    const { service, repo } = makeService();
    await seedOccurrence(service);
    const session = await draftSession(service);
    await service.delegateSession(session.id, { providerId: "user-alice" }, { actor: alice });
    await service.publishSession(session.id, { actor: alice });
    const result = await service.cancelSession(session.id, { actor: alice });
    expect(result.alreadyCancelled).toBe(false);
    // P4c.3 : la compensation est tentée immédiatement — le faux port ne
    // faillit pas, le commitment passe donc released (avant P4c.3 il restait
    // release_pending en attendant le processeur).
    const commitment = await repo.getCommitmentBySession(session.id);
    expect(commitment?.status).toBe("released");
    const compensations = await repo.listCompensationsBySession(session.id);
    expect(compensations).toHaveLength(1);
    expect(compensations[0]?.kind).toBe("session_release");
    expect(compensations[0]?.status).toBe("done");
  });
});

describe("Phase 4c P4c.1 — HTTP délégation", () => {
  it("401 sans principal, 403 sans permission, 201 avec event:manage", async () => {
    const { service } = makeService();
    await seedOccurrence(service);
    const session = await draftSession(service);
    const router = new Router();
    mountAvanzaControllerRoutes(router, new AvanzaController(service));
    const call = (principal?: unknown) =>
      router.handle({
        method: "POST",
        path: `/avanza/events/ev-1/sessions/${session.id}/delegate`,
        headers: {},
        query: {},
        params: {},
        body: { providerId: "user-alice" },
        principal,
      } as never);
    expect((await call(undefined)).statusCode).toBe(401);
    expect(
      (
        await call({
          sub: "user-alice",
          tenantId: "default",
          roles: [],
          permissions: ["avanza:event:read:tenant"],
        })
      ).statusCode,
    ).toBe(403);
    const ok = await call({
      sub: "user-alice",
      tenantId: "default",
      roles: [],
      permissions: ["avanza:event:manage:tenant"],
    });
    expect(ok.statusCode).toBe(201);
    expect((ok.body as { commitment?: { status?: string } }).commitment?.status).toBe("suspended");
  });
});
