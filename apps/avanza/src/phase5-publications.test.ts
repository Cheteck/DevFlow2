import { describe, expect, it } from "vitest";
import { Router } from "@mosaix/http";
import { AvanzaService } from "./application/avanza.service.js";
import { InMemoryAvanzaRepository } from "./infrastructure/in-memory-avanza-repository.js";
import {
  AvanzaController,
  mountAvanzaControllerRoutes,
} from "./presentation/http/avanza-controller.js";
import type { AvanzaPublicationReaderPort } from "./application/ports/avanza-publication-reader.port.js";
import type { ActorReference, CreateEventInput } from "./domain/avanza.model.js";
import { createAvenzaDescriptor } from "./presentation/avanza-view.js";
import type { BacExecutionContext } from "@mosaix/contracts";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };

const reader: AvanzaPublicationReaderPort = {
  async listPublicationsForEvent() {
    return [
      {
        id: "post-1",
        actorType: "user",
        actorId: "user-alice",
        publicationType: "event_announcement",
        targetType: "event",
        content: "Ouverture <script>alert(1)</script> des inscriptions",
        metadata: { official: true },
        createdAt: "2027-01-01T00:00:00Z",
      },
      {
        id: "post-2",
        actorType: "user",
        actorId: "user-bob",
        publicationType: "text",
        targetType: "event",
        content: "Bravo pour l'organisation !",
        createdAt: "2027-01-02T00:00:00Z",
      },
    ];
  },
};

async function setup() {
  const service = new AvanzaService(new InMemoryAvanzaRepository(), {
    publicationReader: reader,
  });
  const input: CreateEventInput = {
    title: "Congrès publications",
    category: "conference",
    format: "in_person",
    startsAt: "2027-01-04T08:00:00Z",
    endsAt: "2027-01-04T18:00:00Z",
    timezone: "Africa/Algiers",
  };
  const event = await service.createEvent(input, { actor: alice });
  await service.publishEvent(event.id, { actor: alice });
  const router = new Router();
  mountAvanzaControllerRoutes(router, new AvanzaController(service));
  const get = (headers: Record<string, string>) =>
    router.handle({
      method: "GET",
      path: `/avanza/events/${event.id}/publications`,
      headers,
      query: {},
      params: {},
      principal: {
        sub: "user-alice",
        tenantId: "default",
        roles: [],
        permissions: ["avanza:event:read:tenant"],
      },
    } as never);
  return { event, get };
}

describe("Publications événement — réponse HTML pour le navigateur, JSON pour l'API", () => {
  it("Accept: text/html ⇒ page HTML lisible, contenu échappé, badge annonce officielle", async () => {
    const { get } = await setup();
    const res = await get({ accept: "text/html,application/xhtml+xml" });
    expect(res.statusCode).toBe(200);
    expect(res.headers?.["content-type"]).toContain("text/html");
    const body = String(res.body);
    expect(body).toContain("<!DOCTYPE html>");
    expect(body).toContain("Publications de l'événement");
    expect(body).toContain("Annonce officielle");
    expect(body).toContain("Ouverture &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(body).not.toContain("<script>alert(1)</script>");
    expect(body).toContain("Bravo pour l'organisation");
  });

  it("Accept: application/json (défaut API) ⇒ JSON inchangé", async () => {
    const { get } = await setup();
    const res = await get({ accept: "application/json" });
    expect(res.statusCode).toBe(200);
    expect(res.headers?.["content-type"]).toContain("application/json");
    const body = res.body as { success: boolean; publications: Array<{ id: string }> };
    expect(body.success).toBe(true);
    expect(body.publications).toHaveLength(2);
    expect(body.publications[0]?.id).toBe("post-1");
  });

  it("page intégrée au layout (descripteur) : path /avanza/events/:id/publications rendu en fragment Shell", async () => {
    const descriptor = createAvenzaDescriptor({
      publicationsService: {
        listEventPublications: (eventId) => reader.listPublicationsForEvent(eventId),
      },
    });
    const context = {
      tenantId: "default",
      spaceId: null,
      user: { id: "user-alice", roles: [], permissions: [], isAuthenticated: true },
      theme: { mode: "dark" },
      request: { path: "/avanza/events/ev-1/publications", query: {}, headers: {} },
    } as unknown as BacExecutionContext;
    const result = await descriptor.render(context);
    expect(result.contentHtml).toContain("Publications de l'événement");
    expect(result.contentHtml).toContain("Annonce officielle");
    expect(result.contentHtml).toContain("Ouverture &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(result.contentHtml).not.toContain("<!DOCTYPE html>");
    expect(result.pageTitle).toBe("Publications — Avenza");
  });

  it("descripteur sans service de publications : dégradation explicite, jamais de liste inventée", async () => {
    const descriptor = createAvenzaDescriptor({});
    const context = {
      tenantId: "default",
      spaceId: null,
      user: { id: "user-alice", roles: [], permissions: [], isAuthenticated: false },
      theme: { mode: "dark" },
      request: { path: "/avanza/events/ev-1/publications", query: {}, headers: {} },
    } as unknown as BacExecutionContext;
    const result = await descriptor.render(context);
    expect(result.contentHtml).toContain("Publications indisponibles");
    expect(result.contentHtml).not.toContain("Ouverture");
  });

  it("descripteur + événement invisible : erreur générique sans fuite d'existence", async () => {
    const descriptor = createAvenzaDescriptor({
      publicationsService: {
        async listEventPublications() {
          const err = new Error("Événement introuvable : ev-secret");
          err.name = "EventNotVisibleError";
          throw err;
        },
      },
    });
    const context = {
      tenantId: "default",
      spaceId: null,
      user: { id: "user-alice", roles: [], permissions: [], isAuthenticated: true },
      theme: { mode: "dark" },
      request: { path: "/avanza/events/ev-secret/publications", query: {}, headers: {} },
    } as unknown as BacExecutionContext;
    const result = await descriptor.render(context);
    expect(result.contentHtml).toContain("Événement introuvable ou non visible.");
    expect(result.contentHtml).not.toContain("ev-secret");
  });

  it("page détail intégrée : événement visible + sessions + inscription pour connecté, login pour anonyme", async () => {
    const fakeEvent = {
      id: "ev-1",
      title: "Congrès détail",
      category: "conference",
      format: "in_person",
      startsAt: "2027-01-04T08:00:00.000Z",
      endsAt: "2027-01-04T18:00:00.000Z",
      timezone: "Africa/Algiers",
      status: "published",
      description: "Description du congrès",
      capacity: 100,
    } as never;
    const descriptor = createAvenzaDescriptor({
      detailService: {
        async getEventVisible() {
          return fakeEvent;
        },
        async listSessionsVisible() {
          return [{ title: "Atelier ouverture", startsAt: "2027-01-04T09:00:00Z", status: "published" }];
        },
      },
    });
    const ctxFor = (isAuthenticated: boolean) =>
      ({
        tenantId: "default",
        spaceId: null,
        user: { id: "user-alice", roles: [], permissions: [], isAuthenticated },
        theme: { mode: "dark" },
        request: { path: "/avanza/events/ev-1", query: {}, headers: {} },
      }) as unknown as BacExecutionContext;
    const auth = await descriptor.render(ctxFor(true));
    expect(auth.contentHtml).toContain("Congrès détail");
    expect(auth.contentHtml).toContain("Atelier ouverture");
    expect(auth.contentHtml).toContain("S'inscrire à cet événement");
    expect(auth.pageTitle).toContain("Congrès détail");
    const anon = await descriptor.render(ctxFor(false));
    expect(anon.contentHtml).toContain("Se connecter pour participer");
    expect(anon.contentHtml).not.toContain("avz-register-btn");
  });

  it("vue création : formulaire pour connecté, login sinon ; collaborations sans session dégradée proprement", async () => {
    const descriptor = createAvenzaDescriptor({});
    const ctxFor = (view: string, isAuthenticated: boolean) =>
      ({
        tenantId: "default",
        spaceId: null,
        user: { id: "user-alice", roles: [], permissions: [], isAuthenticated },
        theme: { mode: "dark" },
        request: { path: "/avanza", query: { view }, headers: {} },
      }) as unknown as BacExecutionContext;
    const createAuth = await descriptor.render(ctxFor("create", true));
    expect(createAuth.contentHtml).toContain("Créer un événement");
    expect(createAuth.contentHtml).toContain("avz-create-form");
    const createAnon = await descriptor.render(ctxFor("create", false));
    expect(createAnon.contentHtml).toContain("Se connecter");
    expect(createAnon.contentHtml).not.toContain("avz-create-form");
    const collabs = await descriptor.render(ctxFor("collaborations", true));
    expect(collabs.contentHtml).toContain("Publications indisponibles");
  });

  it("cartes : connecté ⇒ Voir l'événement (lien détail), anonyme ⇒ Se connecter", async () => {
    const events = [
      {
        id: "ev-9",
        title: "Congrès cartes",
        category: "community",
        format: "in_person",
        startsAt: "2027-01-04T08:00:00.000Z",
        endsAt: "2027-01-04T18:00:00.000Z",
        timezone: "Africa/Algiers",
        status: "published",
      },
    ] as never[];
    const descriptor = createAvenzaDescriptor({
      eventSource: { async listEvents() { return events; } },
    });
    const ctxFor = (isAuthenticated: boolean) =>
      ({
        tenantId: "default",
        spaceId: null,
        user: { id: "user-alice", roles: [], permissions: [], isAuthenticated },
        theme: { mode: "dark" },
        request: { path: "/avanza", query: {}, headers: {} },
      }) as unknown as BacExecutionContext;
    const auth = await descriptor.render(ctxFor(true));
    expect(auth.contentHtml).toContain("Voir l'événement");
    expect(auth.contentHtml).not.toContain("Se connecter pour participer");
    expect(auth.contentHtml).toContain("/avanza?view=create");
    expect(auth.contentHtml).toContain("/avanza?view=collaborations");
    const anon = await descriptor.render(ctxFor(false));
    expect(anon.contentHtml).toContain("Se connecter pour participer");
  });

  it("événement inconnu + navigation HTML ⇒ page d'erreur HTML 404 ; en JSON ⇒ problem 404", async () => {
    const { event } = await setup();
    const service = new AvanzaService(new InMemoryAvanzaRepository(), {
      publicationReader: reader,
    });
    const router = new Router();
    mountAvanzaControllerRoutes(router, new AvanzaController(service));
    const htmlRes = await router.handle({
      method: "GET",
      path: `/avanza/events/${event.id}/publications`,
      headers: { accept: "text/html" },
      query: {},
      params: {},
      principal: {
        sub: "user-alice",
        tenantId: "default",
        roles: [],
        permissions: ["avanza:event:read:tenant"],
      },
    } as never);
    expect(htmlRes.statusCode).toBe(404);
    expect(htmlRes.headers?.["content-type"]).toContain("text/html");
    expect(String(htmlRes.body)).toContain("Publications indisponibles");
  });

  it("découverte connectée : « Mes brouillons » alimentée par listOwnDraftEvents, avant « Événements à venir »", async () => {
    const draft = {
      id: "ev-draft-1",
      title: "Congrès brouillon perso",
      category: "conference",
      format: "in_person",
      startsAt: "2027-01-04T08:00:00.000Z",
      endsAt: "2027-01-04T18:00:00.000Z",
      timezone: "Africa/Algiers",
      status: "draft",
    } as never;
    const descriptor = createAvenzaDescriptor({
      eventSource: {
        async listEvents() {
          return [];
        },
      },
      detailService: {
        async getEventVisible() {
          return draft;
        },
        async listOwnDraftEvents() {
          return [draft];
        },
      },
    });
    const ctxFor = (isAuthenticated: boolean) =>
      ({
        tenantId: "default",
        spaceId: null,
        user: { id: "user-alice", roles: [], permissions: [], isAuthenticated },
        theme: { mode: "dark" },
        request: { path: "/avanza", query: {}, headers: {} },
      }) as unknown as BacExecutionContext;
    const auth = await descriptor.render(ctxFor(true));
    expect(auth.contentHtml).toContain("Mes brouillons");
    expect(auth.contentHtml).toContain("Congrès brouillon perso");
    expect(auth.contentHtml).toContain("/avanza/events/ev-draft-1");
    expect(auth.contentHtml.indexOf("Mes brouillons")).toBeLessThan(
      auth.contentHtml.indexOf("Événements à venir"),
    );
    const anon = await descriptor.render(ctxFor(false));
    expect(anon.contentHtml).not.toContain("Mes brouillons");
    expect(anon.contentHtml).not.toContain("Congrès brouillon perso");
  });

  it("découverte : brouillon tiers dans eventSource mais listOwnDraftEvents vide ⇒ jamais affiché", async () => {
    const otherDraft = {
      id: "ev-draft-autre",
      title: "Brouillon secret d'un tiers",
      category: "conference",
      format: "in_person",
      startsAt: "2027-01-04T08:00:00.000Z",
      endsAt: "2027-01-04T18:00:00.000Z",
      timezone: "Africa/Algiers",
      status: "draft",
    } as never;
    const descriptor = createAvenzaDescriptor({
      eventSource: {
        async listEvents() {
          return [otherDraft];
        },
      },
      detailService: {
        async getEventVisible() {
          return otherDraft;
        },
        async listOwnDraftEvents() {
          return [];
        },
      },
    });
    const context = {
      tenantId: "default",
      spaceId: null,
      user: { id: "user-alice", roles: [], permissions: [], isAuthenticated: true },
      theme: { mode: "dark" },
      request: { path: "/avanza", query: {}, headers: {} },
    } as unknown as BacExecutionContext;
    const result = await descriptor.render(context);
    expect(result.contentHtml).not.toContain("Brouillon secret d'un tiers");
    expect(result.contentHtml).not.toContain("ev-draft-autre");
    expect(result.contentHtml).not.toContain("Mes brouillons");
  });

  it("détail brouillon du propriétaire : Publier/Annuler remplacent l'inscription, badge Brouillon", async () => {
    const aliceRef = { actorType: "individual", actorId: "user-alice" };
    const draft = {
      id: "ev-draft-2",
      title: "Congrès brouillon détail",
      category: "conference",
      format: "in_person",
      startsAt: "2027-01-04T08:00:00.000Z",
      endsAt: "2027-01-04T18:00:00.000Z",
      timezone: "Africa/Algiers",
      status: "draft",
      owner: aliceRef,
      organizers: [aliceRef],
    } as never;
    const descriptor = createAvenzaDescriptor({
      detailService: {
        async getEventVisible() {
          return draft;
        },
        async listSessionsVisible() {
          return [];
        },
      },
    });
    const context = {
      tenantId: "default",
      spaceId: null,
      user: { id: "user-alice", roles: [], permissions: [], isAuthenticated: true },
      theme: { mode: "dark" },
      request: { path: "/avanza/events/ev-draft-2", query: {}, headers: {} },
    } as unknown as BacExecutionContext;
    const result = await descriptor.render(context);
    expect(result.contentHtml).toContain("Publier l'événement");
    expect(result.contentHtml).toContain("Annuler le brouillon");
    expect(result.contentHtml).toContain("/api/avanza/events/ev-draft-2/publish");
    expect(result.contentHtml).toContain("/api/avanza/events/ev-draft-2/cancel");
    expect(result.contentHtml).not.toContain("S'inscrire à cet événement");
    expect(result.contentHtml).toContain(">Brouillon</span>");
  });

  it("détail publié du propriétaire : inscription conservée, aucun bouton Publier", async () => {
    const aliceRef = { actorType: "individual", actorId: "user-alice" };
    const published = {
      id: "ev-pub-1",
      title: "Congrès publié détail",
      category: "conference",
      format: "in_person",
      startsAt: "2027-01-04T08:00:00.000Z",
      endsAt: "2027-01-04T18:00:00.000Z",
      timezone: "Africa/Algiers",
      status: "published",
      owner: aliceRef,
      organizers: [aliceRef],
    } as never;
    const descriptor = createAvenzaDescriptor({
      detailService: {
        async getEventVisible() {
          return published;
        },
        async listSessionsVisible() {
          return [];
        },
      },
    });
    const context = {
      tenantId: "default",
      spaceId: null,
      user: { id: "user-alice", roles: [], permissions: [], isAuthenticated: true },
      theme: { mode: "dark" },
      request: { path: "/avanza/events/ev-pub-1", query: {}, headers: {} },
    } as unknown as BacExecutionContext;
    const result = await descriptor.render(context);
    expect(result.contentHtml).toContain("S'inscrire à cet événement");
    expect(result.contentHtml).not.toContain("Publier l'événement");
    expect(result.contentHtml).not.toContain(">Brouillon</span>");
  });

  it("détail publié + viewer inscrit (confirmed) : « Inscrit » + Se désinscrire (route cancel existante), aucun bouton d'inscription", async () => {
    const fakeEvent = {
      id: "ev-reg-1",
      title: "Congrès inscrit viewer",
      category: "conference",
      format: "in_person",
      startsAt: "2027-01-04T08:00:00.000Z",
      endsAt: "2027-01-04T18:00:00.000Z",
      timezone: "Africa/Algiers",
      status: "published",
      capacity: 100,
    } as never;
    const descriptor = createAvenzaDescriptor({
      detailService: {
        async getEventVisible() {
          return fakeEvent;
        },
        async listSessionsVisible() {
          return [];
        },
        async getViewerRegistration() {
          return { id: "part-123", status: "confirmed" as const, intention: "going" as const };
        },
      },
    });
    const context = {
      tenantId: "default",
      spaceId: null,
      user: { id: "user-alice", roles: [], permissions: [], isAuthenticated: true },
      theme: { mode: "dark" },
      request: { path: "/avanza/events/ev-reg-1", query: {}, headers: {} },
    } as unknown as BacExecutionContext;
    const result = await descriptor.render(context);
    expect(result.contentHtml).toContain("Inscrit — confirmed");
    expect(result.contentHtml).toContain('role="status"');
    expect(result.contentHtml).toContain("Se désinscrire");
    expect(result.contentHtml).toContain(
      "/api/avanza/events/ev-reg-1/registrations/part-123/cancel",
    );
    expect(result.contentHtml).not.toContain("S'inscrire à cet événement");
    expect(result.contentHtml).not.toContain("avz-register-btn");
  });

  it("détail publié + aucune inscription viewer (null) : flux S'inscrire inchangé, aucun « Inscrit »", async () => {
    const fakeEvent = {
      id: "ev-reg-2",
      title: "Congrès non inscrit viewer",
      category: "conference",
      format: "in_person",
      startsAt: "2027-01-04T08:00:00.000Z",
      endsAt: "2027-01-04T18:00:00.000Z",
      timezone: "Africa/Algiers",
      status: "published",
      capacity: 100,
    } as never;
    const descriptor = createAvenzaDescriptor({
      detailService: {
        async getEventVisible() {
          return fakeEvent;
        },
        async listSessionsVisible() {
          return [];
        },
        async getViewerRegistration() {
          return null;
        },
      },
    });
    const context = {
      tenantId: "default",
      spaceId: null,
      user: { id: "user-alice", roles: [], permissions: [], isAuthenticated: true },
      theme: { mode: "dark" },
      request: { path: "/avanza/events/ev-reg-2", query: {}, headers: {} },
    } as unknown as BacExecutionContext;
    const result = await descriptor.render(context);
    expect(result.contentHtml).toContain("S'inscrire à cet événement");
    expect(result.contentHtml).not.toContain("Inscrit —");
    expect(result.contentHtml).not.toContain("Se désinscrire");
  });

  it("régression Lot 3 : brouillon de l'organisateur + inscription viewer factice ⇒ Publier/Annuler gagnent toujours", async () => {
    const aliceRef = { actorType: "individual", actorId: "user-alice" };
    const draft = {
      id: "ev-reg-draft",
      title: "Congrès brouillon inscrit factice",
      category: "conference",
      format: "in_person",
      startsAt: "2027-01-04T08:00:00.000Z",
      endsAt: "2027-01-04T18:00:00.000Z",
      timezone: "Africa/Algiers",
      status: "draft",
      owner: aliceRef,
      organizers: [aliceRef],
    } as never;
    const descriptor = createAvenzaDescriptor({
      detailService: {
        async getEventVisible() {
          return draft;
        },
        async listSessionsVisible() {
          return [];
        },
        async getViewerRegistration() {
          return { id: "part-999", status: "confirmed" as const, intention: "going" as const };
        },
      },
    });
    const context = {
      tenantId: "default",
      spaceId: null,
      user: { id: "user-alice", roles: [], permissions: [], isAuthenticated: true },
      theme: { mode: "dark" },
      request: { path: "/avanza/events/ev-reg-draft", query: {}, headers: {} },
    } as unknown as BacExecutionContext;
    const result = await descriptor.render(context);
    expect(result.contentHtml).toContain("Publier l'événement");
    expect(result.contentHtml).toContain("Annuler le brouillon");
    expect(result.contentHtml).not.toContain("Inscrit —");
    expect(result.contentHtml).not.toContain("Se désinscrire");
    expect(result.contentHtml).not.toContain("S'inscrire à cet événement");
  });
});
