import { describe, expect, it } from "vitest";
import { AvanzaService } from "./application/avanza.service.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import type { ActorReference, CreateEventInput } from "./domain/avanza.model.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };
const bob: ActorReference = { actorType: "individual", actorId: "user-bob" };
const carol: ActorReference = { actorType: "individual", actorId: "user-carol" };
const spaceOrg: ActorReference = { actorType: "space", actorId: "space-1" };

function makeService(options?: ConstructorParameters<typeof AvanzaService>[1]) {
  const repo = new InMemoryAvanzaRepository();
  return { service: new AvanzaService(repo, options), repo };
}

function baseInput(overrides: Partial<CreateEventInput> = {}): CreateEventInput {
  return {
    title: "Fête de quartier",
    category: "social",
    format: "in_person",
    startsAt: "2026-09-01T18:00:00Z",
    endsAt: "2026-09-01T23:00:00Z",
    timezone: "Africa/Algiers",
    locationText: "Place centrale",
    ...overrides,
  };
}

async function publishedEvent(
  service: AvanzaService,
  actor: ActorReference = alice,
  overrides: Partial<CreateEventInput> = {},
) {
  const event = await service.createEvent(baseInput(overrides), { actor });
  return service.publishEvent(event.id, { actor });
}

describe("Avenza — création et registre d'acteurs", () => {
  it("crée un événement draft avec les défauts d'AccessPolicy (liste jamais publique)", async () => {
    const { service } = makeService();
    const event = await service.createEvent(baseInput(), { actor: alice });
    expect(event.status).toBe("draft");
    expect(event.accessPolicy.guestListVisibility).toBe("participants");
    expect(event.accessPolicy.discoverability).toBe("public");
    expect(event.owner.actorId).toBe("user-alice");
    expect(event.createdBy.actorId).toBe("user-alice");
  });

  it("rejette un type d'acteur inconnu (registre gouverné)", async () => {
    const { service } = makeService();
    await expect(
      service.createEvent(baseInput(), {
        actor: { actorType: "bac_delegate", actorId: "x" },
      }),
    ).rejects.toThrow(/non enregistré/);
  });

  it("accepte une organisation externe comme créatrice", async () => {
    const { service } = makeService();
    const ext: ActorReference = { actorType: "external_organization", actorId: "ext-42" };
    const event = await service.createEvent(baseInput(), { actor: ext });
    expect(event.owner.actorId).toBe("ext-42");
  });

  it("fail-closed : acteur représenté sans vérificateur de délégation → refus", async () => {
    const { service } = makeService();
    const delegate: ActorReference = {
      actorType: "platform",
      actorId: "bac-solidarity",
      representedActor: { actorType: "platform", actorId: "ijideals" },
      delegationId: "del-1",
    };
    await expect(service.createEvent(baseInput(), { actor: delegate })).rejects.toThrow(
      /fail-closed/,
    );
  });

  it("acteur représenté accepté si le vérificateur de délégation confirme", async () => {
    const { service } = makeService({ delegationChecker: async () => true });
    const delegate: ActorReference = {
      actorType: "platform",
      actorId: "bac-solidarity",
      representedActor: { actorType: "platform", actorId: "ijideals" },
      delegationId: "del-1",
    };
    const event = await service.createEvent(baseInput(), { actor: delegate });
    expect(event.owner).toEqual({ actorType: "platform", actorId: "ijideals" });
    expect(event.createdBy.actorId).toBe("bac-solidarity");
  });

  it("valide dates et fuseau horaire", async () => {
    const { service } = makeService();
    await expect(
      service.createEvent(baseInput({ endsAt: "2026-09-01T17:00:00Z" }), { actor: alice }),
    ).rejects.toThrow(/strictement postérieur/);
    await expect(
      service.createEvent(baseInput({ timezone: "Not/AZone" }), { actor: alice }),
    ).rejects.toThrow(/Fuseau horaire/);
  });
});

describe("Avenza — cycle de vie", () => {
  it("happy path draft → published → ongoing → completed → archived", async () => {
    const { service } = makeService();
    const draft = await service.createEvent(baseInput(), { actor: alice });
    expect((await service.publishEvent(draft.id, { actor: alice })).status).toBe("published");
    expect((await service.startEvent(draft.id, { actor: alice })).status).toBe("ongoing");
    expect((await service.completeEvent(draft.id, { actor: alice })).status).toBe("completed");
    expect((await service.archiveEvent(draft.id, { actor: alice })).status).toBe("archived");
  });

  it("rejette les transitions interdites", async () => {
    const { service } = makeService();
    const draft = await service.createEvent(baseInput(), { actor: alice });
    await expect(service.startEvent(draft.id, { actor: alice })).rejects.toThrow(/interdite/);
    await service.publishEvent(draft.id, { actor: alice });
    await expect(service.completeEvent(draft.id, { actor: alice })).rejects.toThrow(/interdite/);
  });

  it("non-organisateur ne peut ni publier ni annuler", async () => {
    const { service } = makeService();
    const draft = await service.createEvent(baseInput(), { actor: alice });
    await expect(service.publishEvent(draft.id, { actor: bob })).rejects.toThrow(/propriétaire/);
  });

  it("postpone puis republication (POSTPONED → PUBLISHED) avec nouvelles dates", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service);
    const postponed = await service.postponeEvent(
      event.id,
      { actor: alice },
      "2026-09-08T18:00:00Z",
      "2026-09-08T23:00:00Z",
    );
    expect(postponed.status).toBe("postponed");
    expect(postponed.startsAt).toBe("2026-09-08T18:00:00Z");
    expect((await service.publishEvent(event.id, { actor: alice })).status).toBe("published");
  });

  it("transfert en deux temps : demande du propriétaire puis acceptation du nouveau", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service);
    await expect(
      service.transferOwnership(event.id, { actor: bob }, spaceOrg),
    ).rejects.toThrow(/propriétaire/);
    const requested = await service.transferOwnership(event.id, { actor: alice }, spaceOrg);
    // Pas encore transféré : l'acceptation du nouveau propriétaire est requise.
    expect(requested.owner.actorId).toBe("user-alice");
    expect(requested.pendingOwnerTransfer?.newOwner.actorId).toBe("space-1");
    await expect(
      service.acceptOwnershipTransfer(event.id, { actor: alice }),
    ).rejects.toThrow(/nouveau propriétaire/);
    const accepted = await service.acceptOwnershipTransfer(event.id, { actor: spaceOrg });
    expect(accepted.owner.actorId).toBe("space-1");
    expect(accepted.pendingOwnerTransfer).toBeNull();
  });
});

describe("Avenza — visibilité", () => {
  it("événement privé restricted : invisible et hors découverte pour un tiers", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service, alice, {
      accessPolicy: {
        discoverability: "restricted",
        contentVisibility: "restricted",
        guestListVisibility: "organizers_only",
      },
    });
    await expect(service.getEventVisible(event.id, bob)).rejects.toThrow(/non visible/);
    expect(await service.listDiscoverable({ actor: bob })).toEqual([]);
    expect((await service.listDiscoverable({ actor: alice })).map((e) => e.id)).toEqual([
      event.id,
    ]);
    await expect(service.listParticipants(event.id, bob)).rejects.toThrow(/non visible/);
  });

  it("événement public : liste visible par les participants, pas par un tiers", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service);
    await service.register(event.id, { actor: bob });
    await expect(service.listParticipants(event.id, carol)).rejects.toThrow(/non visible/);
    const participants = await service.listParticipants(event.id, bob);
    expect(participants).toHaveLength(1);
  });
});

describe("Avenza — participation, capacité, liste d'attente", () => {
  it("intérêt ≠ inscription : aucune place consommée", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service, alice, { capacity: 1 });
    const interest = await service.setIntention(event.id, { actor: bob }, "interested");
    expect(interest.intention).toBe("interested");
    expect(interest.registration).toBe("none");
    const registered = await service.register(event.id, { actor: carol });
    expect(registered.registration).toBe("confirmed");
  });

  it("capacité atteinte → waitlisted ; annulation → promotion FIFO du premier", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service, alice, { capacity: 1 });
    const first = await service.register(event.id, { actor: bob });
    const second = await service.register(event.id, { actor: carol });
    expect(first.registration).toBe("confirmed");
    expect(second.registration).toBe("waitlisted");
    await service.cancelParticipation(event.id, first.id, { actor: bob });
    const participants = await service.listParticipants(event.id, alice);
    const promoted = participants.find((p) => p.id === second.id);
    expect(promoted?.registration).toBe("confirmed");
    expect(service.getRecordedEvents().map((e) => e.type)).toContain(
      "avanza.participation.promoted",
    );
  });

  it("upon_validation : pending puis confirmation organisateur uniquement", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service, alice, {
      accessPolicy: { participationPolicy: "upon_validation" },
    });
    const pending = await service.register(event.id, { actor: bob });
    expect(pending.registration).toBe("pending");
    await expect(
      service.confirmRegistration(event.id, pending.id, { actor: bob }),
    ).rejects.toThrow(/propriétaire/);
    const confirmed = await service.confirmRegistration(event.id, pending.id, { actor: alice });
    expect(confirmed.registration).toBe("confirmed");
  });

  it("getViewerRegistration (Lot 6b) : inscrit → résumé, tiers/anonyme → null, après annulation → null", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service, alice);
    const registered = await service.register(event.id, { actor: bob });
    expect(await service.getViewerRegistration(event.id, bob)).toEqual({
      id: registered.id,
      status: "confirmed",
      intention: "going",
    });
    expect(await service.getViewerRegistration(event.id, carol)).toBeNull();
    expect(await service.getViewerRegistration(event.id, null)).toBeNull();
    expect(await service.getViewerRegistration(event.id)).toBeNull();
    // Intention seule ≠ inscription : toujours null tant qu'aucune inscription.
    await service.setIntention(event.id, { actor: carol }, "interested");
    expect(await service.getViewerRegistration(event.id, carol)).toBeNull();
    await service.cancelParticipation(event.id, registered.id, { actor: bob });
    expect(await service.getViewerRegistration(event.id, bob)).toBeNull();
    await expect(
      service.getViewerRegistration(event.id, { actorType: "inconnu", actorId: "x" }),
    ).rejects.toThrow(/non enregistré/);
  });

  it("concurrence : 5 inscriptions simultanées, capacité 2 → exactement 2 confirmed", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service, alice, { capacity: 2 });
    const actors: ActorReference[] = ["u1", "u2", "u3", "u4", "u5"].map((id) => ({
      actorType: "individual",
      actorId: id,
    }));
    const results = await Promise.all(actors.map((actor) => service.register(event.id, { actor })));
    expect(results.filter((p) => p.registration === "confirmed")).toHaveLength(2);
    expect(results.filter((p) => p.registration === "waitlisted")).toHaveLength(3);
  });
});

describe("Avenza — durcissements (revue conformité)", () => {
  it("P0 : un draft à politique publique n'est pas lisible anonymement ni par un tiers", async () => {
    const { service } = makeService();
    const draft = await service.createEvent(baseInput(), { actor: alice });
    await expect(service.getEventVisible(draft.id, null)).rejects.toThrow(/non visible/);
    await expect(service.getEventVisible(draft.id, bob)).rejects.toThrow(/non visible/);
    expect((await service.getEventVisible(draft.id, alice)).id).toBe(draft.id);
  });

  it("anti-spoofing : owner tiers arbitraire refusé à la création", async () => {
    const { service } = makeService();
    await expect(
      service.createEvent(baseInput({ owner: spaceOrg }), { actor: alice }),
    ).rejects.toThrow(/owner doit être/);
  });

  it("report avec dates invalides (fin ≤ début) refusé", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service);
    await expect(
      service.postponeEvent(
        event.id,
        { actor: alice },
        "2026-09-08T23:00:00Z",
        "2026-09-08T18:00:00Z",
      ),
    ).rejects.toThrow(/strictement postérieur/);
  });

  it("operationalAccess=none bloque un organisateur non-propriétaire, pas le propriétaire", async () => {
    const { service } = makeService();
    const coOrg: ActorReference = { actorType: "individual", actorId: "user-coorg" };
    const event = await service.createEvent(
      baseInput({
        organizers: [alice, coOrg],
        accessPolicy: { operationalAccess: "none" },
      }),
      { actor: alice },
    );
    await expect(service.publishEvent(event.id, { actor: coOrg })).rejects.toThrow(
      /opérationnel désactivé/,
    );
    expect((await service.publishEvent(event.id, { actor: alice })).status).toBe("published");
  });
});

describe("Avenza Phase 2 — découverte complète", () => {
  async function seeded(service: AvanzaService) {
    const a = await publishedEvent(service, alice, {
      title: "Fête de quartier",
      category: "social",
      startsAt: "2026-09-01T18:00:00Z",
      endsAt: "2026-09-01T23:00:00Z",
    });
    const b = await publishedEvent(service, spaceOrg, {
      title: "Forum culture",
      category: "culture",
      format: "online",
      startsAt: "2026-09-05T10:00:00Z",
      endsAt: "2026-09-05T12:00:00Z",
    });
    const c = await publishedEvent(service, alice, {
      title: "Atelier jardin",
      category: "social",
      startsAt: "2026-09-10T09:00:00Z",
      endsAt: "2026-09-10T11:00:00Z",
    });
    return { a, b, c };
  }

  it("filtres texte/catégorie/format/période/organisateur + pagination et total", async () => {
    const { service } = makeService();
    const { a, b } = await seeded(service);
    const byText = await service.listDiscoverablePage({ query: "quartier" });
    expect(byText.events.map((e) => e.id)).toEqual([a.id]);
    const byCategory = await service.listDiscoverablePage({ category: "culture" });
    expect(byCategory.events.map((e) => e.id)).toEqual([b.id]);
    const byFormat = await service.listDiscoverablePage({ format: "online" });
    expect(byFormat.events.map((e) => e.id)).toEqual([b.id]);
    const byOrganizer = await service.listDiscoverablePage({
      organizerActorKey: "space:space-1",
    });
    expect(byOrganizer.events.map((e) => e.id)).toEqual([b.id]);
    const byPeriod = await service.listDiscoverablePage({
      from: "2026-09-04T00:00:00Z",
      to: "2026-09-06T00:00:00Z",
    });
    expect(byPeriod.events.map((e) => e.id)).toEqual([b.id]);
    const page = await service.listDiscoverablePage({ limit: 2, offset: 2 });
    expect(page.total).toBe(3);
    expect(page.events).toHaveLength(1);
    expect(page.limit).toBe(2);
    const capped = await service.listDiscoverablePage({ limit: 500 });
    expect(capped.limit).toBe(100);
  });
});

describe("Avenza Phase 2 — invitations individuelles", () => {
  it("cycle complet : invite organisateur, acceptation = inscription confirmée, idempotent", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service);
    await expect(
      service.inviteParticipant(event.id, { actor: bob }, { invitee: carol }),
    ).rejects.toThrow(/propriétaire/);
    await expect(
      service.inviteParticipant(event.id, { actor: alice }, {
        invitee: { actorType: "inconnu", actorId: "x" },
      }),
    ).rejects.toThrow(/non enregistré/);
    const invitation = await service.inviteParticipant(event.id, { actor: alice }, { invitee: bob });
    expect(invitation.status).toBe("pending");
    const duplicate = await service.inviteParticipant(event.id, { actor: alice }, { invitee: bob });
    expect(duplicate.id).toBe(invitation.id);
    await expect(
      service.respondToInvitation(invitation.id, { actor: alice }, true),
    ).rejects.toThrow(/Seul l'invité/);
    const accepted = await service.respondToInvitation(invitation.id, { actor: bob }, true);
    expect(accepted.status).toBe("accepted");
    const participants = await service.listParticipants(event.id, alice);
    expect(participants.find((p) => p.actor.actorId === "user-bob")?.registration).toBe("confirmed");
    const again = await service.respondToInvitation(invitation.id, { actor: bob }, true);
    expect(again.status).toBe("accepted");
  });

  it("decline ne crée aucune inscription ; révocation bloque la réponse", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service);
    const inv1 = await service.inviteParticipant(event.id, { actor: alice }, { invitee: bob });
    const declined = await service.respondToInvitation(inv1.id, { actor: bob }, false);
    expect(declined.status).toBe("declined");
    expect(await service.listParticipants(event.id, alice)).toEqual([]);
    const inv2 = await service.inviteParticipant(event.id, { actor: alice }, { invitee: carol });
    await service.revokeInvitation(inv2.id, { actor: alice });
    await expect(service.respondToInvitation(inv2.id, { actor: carol }, true)).rejects.toThrow(
      /non répondable/,
    );
  });

  it("upon_validation : l'acceptation produit une inscription pending", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service, alice, {
      accessPolicy: { participationPolicy: "upon_validation" },
    });
    const invitation = await service.inviteParticipant(event.id, { actor: alice }, { invitee: bob });
    await service.respondToInvitation(invitation.id, { actor: bob }, true);
    const participants = await service.listParticipants(event.id, alice);
    expect(participants[0]?.registration).toBe("pending");
  });

  it("invitation expirée : réponse refusée et statut expired", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service);
    const invitation = await service.inviteParticipant(event.id, { actor: alice }, {
      invitee: bob,
      expiresAt: "2020-01-01T00:00:00Z",
    });
    await expect(service.respondToInvitation(invitation.id, { actor: bob }, true)).rejects.toThrow(
      /expirée/,
    );
    const all = await service.listInvitations(event.id, alice);
    expect(all[0]?.status).toBe("expired");
  });
});

describe("Avenza Phase 2 — follow et publications", () => {
  it("follow refusé sur événement non découvrable ; idempotent sur public", async () => {
    const { service } = makeService();
    const priv = await publishedEvent(service, alice, {
      accessPolicy: { discoverability: "restricted", contentVisibility: "restricted" },
    });
    await expect(service.followEvent(priv.id, { actor: bob })).rejects.toThrow(/non visible/);
    const pub = await publishedEvent(service);
    const f1 = await service.followEvent(pub.id, { actor: bob });
    const f2 = await service.followEvent(pub.id, { actor: bob });
    expect(f2.id).toBe(f1.id);
    expect((await service.listFollowedEvents(bob)).map((e) => e.id)).toEqual([pub.id]);
    expect(await service.unfollowEvent(pub.id, { actor: bob })).toBe(true);
    expect(await service.unfollowEvent(pub.id, { actor: bob })).toBe(false);
    expect(await service.listFollowedEvents(bob)).toEqual([]);
  });

  it("un événement annulé reste suivi jusqu'à unfollow explicite", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service);
    await service.followEvent(event.id, { actor: bob });
    await service.cancelEvent(event.id, { actor: alice });
    expect((await service.listFollowedEvents(bob)).map((e) => e.status)).toEqual(["cancelled"]);
  });

  it("publications : lecteur par défaut vide, lecteur injecté délégué sans copie", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service);
    expect(await service.listEventPublications(event.id, null)).toEqual([]);
    service.setPublicationReader({
      async listPublicationsForEvent(eventId) {
        return [{ id: "post-1", eventId, targetType: "event" }];
      },
    });
    const pubs = await service.listEventPublications(event.id, null);
    expect(pubs).toHaveLength(1);
  });
});

describe("Avenza — agenda personnel du viewer (Mon agenda)", () => {
  const window2027 = { from: "2027-01-01T00:00:00Z", to: "2027-02-01T00:00:00Z" };
  const inWindow = {
    startsAt: "2027-01-10T18:00:00Z",
    endsAt: "2027-01-10T23:00:00Z",
  };

  it("relations owner/organizer/participant/following, brouillon réservé à l'organisateur", async () => {
    const { service } = makeService();
    const owned = await publishedEvent(service, alice, inWindow);
    const draft = await service.createEvent(baseInput(inWindow), { actor: alice });
    const coOrgInput = baseInput({ ...inWindow, organizers: [alice] });
    const coOrg = await publishedEvent(service, spaceOrg, coOrgInput);
    await service.setIntention(owned.id, { actor: bob }, "interested");
    await service.followEvent(owned.id, { actor: carol });

    const aliceAgenda = await service.listViewerAgenda(alice, window2027);
    expect(aliceAgenda.map((e) => [e.event.id, e.relation])).toEqual(
      expect.arrayContaining([
        [owned.id, "owner"],
        [draft.id, "owner"],
        [coOrg.id, "organizer"],
      ]),
    );
    expect(aliceAgenda).toHaveLength(3);

    const bobAgenda = await service.listViewerAgenda(bob, window2027);
    expect(bobAgenda.map((e) => [e.event.id, e.relation, e.participation?.intention])).toEqual([
      [owned.id, "participant", "interested"],
    ]);

    const carolAgenda = await service.listViewerAgenda(carol, window2027);
    expect(carolAgenda.map((e) => [e.event.id, e.relation])).toEqual([[owned.id, "following"]]);
  });

  it("événement restricted consultable par le participant : présent ; tiers : absent", async () => {
    const { service } = makeService();
    const priv = await publishedEvent(service, alice, {
      ...inWindow,
      accessPolicy: { discoverability: "restricted", contentVisibility: "restricted" },
    });
    // Entrée légitime sur un événement restreint : invitation explicite acceptée.
    const invitation = await service.inviteParticipant(priv.id, { actor: alice }, { invitee: bob });
    // Porte stricte (revue ChatGPT P1) : l'inscription directe ne bénéficie
    // pas de l'invitation — seul respondToInvitation transmet la preuve.
    await expect(service.register(priv.id, { actor: bob })).rejects.toThrow(/non visible/);
    await service.respondToInvitation(invitation.id, { actor: bob }, true);

    expect((await service.listViewerAgenda(bob, window2027)).map((e) => e.event.id)).toEqual([
      priv.id,
    ]);
    expect(await service.listViewerAgenda(carol, window2027)).toEqual([]);
  });

  it("suivi sans droit de consultation conservé : absent de l'agenda", async () => {
    const { service } = makeService();
    const hidden = await publishedEvent(service, alice, {
      ...inWindow,
      accessPolicy: { discoverability: "public", contentVisibility: "organizers_only" },
    });
    await service.followEvent(hidden.id, { actor: bob });
    expect(await service.listViewerAgenda(bob, window2027)).toEqual([]);
    // L'organisateur, lui, conserve le droit de consultation.
    expect((await service.listViewerAgenda(alice, window2027)).map((e) => e.event.id)).toEqual([
      hidden.id,
    ]);
  });

  it("inscription annulée et événement annulé : exclus de l'agenda", async () => {
    const { service } = makeService();
    const event = await publishedEvent(service, alice, inWindow);
    const registration = await service.register(event.id, { actor: bob });
    await service.cancelParticipation(event.id, registration.id, { actor: bob });
    expect(await service.listViewerAgenda(bob, window2027)).toEqual([]);

    await service.setIntention(event.id, { actor: carol }, "going");
    await service.cancelEvent(event.id, { actor: alice });
    expect(await service.listViewerAgenda(carol, window2027)).toEqual([]);
    expect(await service.listViewerAgenda(alice, window2027)).toEqual([]);
  });

  it("fenêtre bornée : hors fenêtre exclu, bornes invalides rejetées", async () => {
    const { service } = makeService();
    await publishedEvent(service, alice, inWindow);
    expect(
      await service.listViewerAgenda(alice, {
        from: "2027-02-01T00:00:00Z",
        to: "2027-03-01T00:00:00Z",
      }),
    ).toEqual([]);
    await expect(
      service.listViewerAgenda(alice, { from: "pas-une-date" }),
    ).rejects.toThrow(/ISO valides/);
    await expect(
      service.listViewerAgenda(alice, {
        from: "2027-02-01T00:00:00Z",
        to: "2027-01-01T00:00:00Z",
      }),
    ).rejects.toThrow(/from postérieur/);
    await expect(
      service.listViewerAgenda(alice, {
        from: "2027-01-01T00:00:00Z",
        to: "2028-06-01T00:00:00Z",
      }),
    ).rejects.toThrow(/366 jours maximum/);
  });
});

describe("Avenza — brouillons de l'organisateur (Mes brouillons)", () => {
  it("propriétaire liste ses brouillons triés (startsAt, id), tiers et publiés exclus, sans fenêtre temporelle", async () => {
    const { service } = makeService();
    const draft = await service.createEvent(baseInput(), { actor: alice });
    const pastDraft = await service.createEvent(
      baseInput({
        title: "Ancien brouillon",
        startsAt: "2020-01-01T18:00:00Z",
        endsAt: "2020-01-01T23:00:00Z",
      }),
      { actor: alice },
    );
    const published = await publishedEvent(service, alice, { title: "Publié" });
    const bobDraft = await service.createEvent(baseInput({ title: "Brouillon de Bob" }), {
      actor: bob,
    });

    const aliceDrafts = await service.listOwnDraftEvents(alice);
    expect(aliceDrafts.map((e) => e.id)).toEqual([pastDraft.id, draft.id]);
    expect(aliceDrafts.map((e) => e.id)).not.toContain(published.id);
    expect((await service.listOwnDraftEvents(bob)).map((e) => e.id)).toEqual([bobDraft.id]);
    expect(await service.listOwnDraftEvents(carol)).toEqual([]);
  });

  it("co-organisateur déclaré liste le brouillon ; acteur non enregistré rejeté", async () => {
    const { service } = makeService();
    const draft = await service.createEvent(baseInput({ organizers: [alice, bob] }), {
      actor: alice,
    });
    expect((await service.listOwnDraftEvents(bob)).map((e) => e.id)).toEqual([draft.id]);
    await expect(
      service.listOwnDraftEvents({ actorType: "bac_delegate", actorId: "x" }),
    ).rejects.toThrow(/non enregistré/);
  });
});

describe("Avenza Phase 3 — collaboration inter-Spaces", () => {
  const space1: ActorReference = { actorType: "space", actorId: "space-partner" };
  const bobRep: ActorReference = {
    actorType: "individual",
    actorId: "user-bob",
    representedActor: { actorType: "space", actorId: "space-partner" },
    delegationId: "del-bob",
  };
  const bobPlain: ActorReference = { actorType: "individual", actorId: "user-bob" };

  function collaborationService() {
    return makeService({
      delegationChecker: async () => true,
      spaceMembershipReader: {
        async checkMembership({ subjectId }) {
          return subjectId === "user-bob" || subjectId === "user-carol"
            ? ({ state: "active" } as const)
            : ({ state: "not_member" } as const);
        },
      },
    });
  }

  it("invite → acceptation par représentant vérifié (délégation + appartenance) → droits co-organizer", async () => {
    const { service } = collaborationService();
    const event = await publishedEvent(service);
    const collaboration = await service.inviteSpace(event.id, { actor: alice }, {
      space: space1,
      kind: "co_organizer",
    });
    expect(collaboration.status).toBe("pending_invitation");
    const duplicate = await service.inviteSpace(event.id, { actor: alice }, {
      space: space1,
      kind: "co_organizer",
    });
    expect(duplicate.id).toBe(collaboration.id);
    // Réponse par un tiers non habilité : refusée.
    await expect(
      service.respondToCollaboration(collaboration.id, { actor: carol }, true, [bobPlain]),
    ).rejects.toThrow(/non habilité/);
    const accepted = await service.respondToCollaboration(
      collaboration.id,
      { actor: bobRep },
      true,
      [bobPlain],
    );
    expect(accepted.status).toBe("accepted");
    expect(accepted.representatives).toHaveLength(1);
    // Le représentant déclaré exerce les droits de gestion contextuels.
    const draft2 = await service.createEvent(baseInput({ title: "Second événement" }), { actor: alice });
    // Contexte : bob (représentant accepté sur `event`) publie l'événement
    // où il est co-organisateur — on vérifie sur `event` déjà publié via
    // une transition organisateur (cancel interdit ici, on utilise postpone).
    const postponed = await service.postponeEvent(event.id, { actor: bobPlain });
    expect(postponed.status).toBe("postponed");
    expect(draft2.status).toBe("draft");
  });

  it("sans vérificateur de délégation, la réponse représentée échoue (fail-closed)", async () => {
    const { service } = makeService({
      spaceMembershipReader: {
        async checkMembership() {
          return { state: "active" } as const;
        },
      },
    });
    const event = await publishedEvent(service);
    const collaboration = await service.inviteSpace(event.id, { actor: alice }, {
      space: space1,
      kind: "partner",
    });
    await expect(
      service.respondToCollaboration(collaboration.id, { actor: bobRep }, true, [bobPlain]),
    ).rejects.toThrow(/fail-closed/);
  });

  it("représentant non membre actif refusé à l'acceptation (SpaceMembershipReader)", async () => {
    const { service } = collaborationService();
    const event = await publishedEvent(service);
    const collaboration = await service.inviteSpace(event.id, { actor: alice }, {
      space: space1,
      kind: "partner",
    });
    await expect(
      service.respondToCollaboration(collaboration.id, { actor: bobRep }, true, [
        { actorType: "individual", actorId: "user-intrus" },
      ]),
    ).rejects.toThrow(/Appartenance Space non active/);
  });

  it("partner accepté : aucun droit d'organisateur pour ses représentants", async () => {
    const { service } = collaborationService();
    const event = await publishedEvent(service);
    const collaboration = await service.inviteSpace(event.id, { actor: alice }, {
      space: space1,
      kind: "partner",
    });
    await service.respondToCollaboration(collaboration.id, { actor: bobRep }, true, [bobPlain]);
    await expect(service.postponeEvent(event.id, { actor: bobPlain })).rejects.toThrow(
      /propriétaire/,
    );
  });

  it("demande spontanée du Space : pending_request distinct, aucun droit avant acceptation", async () => {
    const { service } = collaborationService();
    const event = await publishedEvent(service);
    const collaboration = await service.requestCollaboration(event.id, { actor: space1 }, {
      space: space1,
      kind: "partner",
    });
    expect(collaboration.status).toBe("pending_request");
    await expect(service.postponeEvent(event.id, { actor: bobPlain })).rejects.toThrow(/propriétaire/);
  });

  it("révocation et retrait de représentant retirent immédiatement les droits", async () => {
    const { service } = collaborationService();
    const event = await publishedEvent(service);
    const collaboration = await service.inviteSpace(event.id, { actor: alice }, {
      space: space1,
      kind: "co_organizer",
    });
    await service.respondToCollaboration(collaboration.id, { actor: bobRep }, true, [bobPlain]);
    expect((await service.postponeEvent(event.id, { actor: bobPlain })).status).toBe("postponed");
    await service.publishEvent(event.id, { actor: alice });
    await service.removeRepresentative(collaboration.id, { actor: alice }, "individual:user-bob");
    await expect(service.postponeEvent(event.id, { actor: bobPlain })).rejects.toThrow(/propriétaire/);
    await service.revokeCollaboration(collaboration.id, { actor: alice });
    const collaborations = await service.listCollaborations(event.id, alice);
    expect(collaborations[0]?.status).toBe("revoked");
  });
});

describe("Avenza — publication d'événements (dogfooding bus)", () => {
  it("émet les faits post-commit via le publisher injecté", async () => {
    const published: Array<{ type: string; version: string }> = [];
    const { service } = makeService();
    service.setEventPublisher({
      async publish(type, version) {
        published.push({ type, version });
      },
    });
    const event = await publishedEvent(service);
    await service.register(event.id, { actor: bob });
    expect(published.map((p) => p.type)).toContain("avanza.event.created");
    expect(published.map((p) => p.type)).toContain("avanza.event.published");
    expect(published.map((p) => p.type)).toContain("avanza.participation.registered");
    expect(published.every((p) => p.version === "1.0.0")).toBe(true);
  });

  it("échec de publication tracé sans faire échouer la commande persistée", async () => {
    const { service } = makeService();
    service.setEventPublisher({
      async publish(): Promise<never> {
        throw new Error("bus down");
      },
    });
    const event = await service.createEvent(baseInput(), { actor: alice });
    expect(event.status).toBe("draft");
    expect(service.getPublicationFailures()).toHaveLength(1);
    expect(service.getPublicationFailures()[0].type).toBe("avanza.event.created");
  });
});
