import { describe, expect, it } from "vitest";
import { Container, Router } from "@mosaix/sdk";
import { AvanzaService } from "./application/avanza.service.js";
import { AvanzaAppServiceProvider } from "./avanza-service-provider.js";
import type {
  ActorReference,
  CreateEventInput,
  CreateSeriesInput,
} from "./domain/avanza.model.js";

const alice: ActorReference = { actorType: "individual", actorId: "user-alice" };

const alicePrincipal = {
  sub: "user-alice",
  tenantId: "default",
  roles: [],
  permissions: [
    "avanza:event:create:tenant",
    "avanza:event:read:tenant",
    "avanza:event:manage:tenant",
    "avanza:participation:register:tenant",
    "avanza:participation:manage:tenant",
  ],
};

function makeHarness() {
  // Composition via le provider (patron de avanza-boot.test.ts) : évite de
  // reconstruire le repo ici — le port AvanzaRepository a une dérive de type
  // préexistante (applySeriesCancellation) qui coûte 1 erreur TS2345 à chaque
  // harness direct ; ce fichier doit rester à zéro erreur typecheck.
  const provider = new AvanzaAppServiceProvider();
  const container = new Container();
  provider.register(container);
  const service = container.resolve<AvanzaService>("avanzaService");
  const router = new Router();
  provider.boot(container, router);
  return { service, router };
}

function seriesInput(overrides: Partial<CreateSeriesInput> = {}): CreateSeriesInput {
  return {
    seriesId: "serie-navigateur-p43",
    rule: { freq: "weekly", interval: 1, count: 3 },
    timezone: "Africa/Algiers",
    firstStartsAt: "2027-01-04T08:00:00Z",
    durationMinutes: 60,
    title: "Série navigateur",
    category: "learning",
    format: "online",
    capacity: 10,
    ...overrides,
  };
}

const post = (path: string) =>
  ({
    method: "POST",
    path,
    headers: {},
    query: {},
    params: {},
    body: {},
    principal: alicePrincipal,
  }) as never;

type PublishBody = { success?: boolean; event?: { id: string; status: string } };

describe("Lot 3b — décodage des ids d'occurrence contenant ':' (%3A)", () => {
  it("publish adressé avec le ':' encodé (%3A, encodeURIComponent) ⇒ 200 published", async () => {
    const { service, router } = makeHarness();
    const result = await service.createSeries(seriesInput(), { actor: alice });
    const occurrenceId = result.occurrences[0]!.id;
    expect(occurrenceId).toBe("serie-navigateur-p43:0");
    expect(result.occurrences[0]!.status).toBe("draft");

    const encodedPath = `/api/avanza/events/${encodeURIComponent(occurrenceId)}/publish`;
    expect(encodedPath).toContain("%3A");
    const res = await router.handle(post(encodedPath));
    expect(res.statusCode).toBe(200);
    const body = res.body as PublishBody;
    expect(body.success).toBe(true);
    expect(body.event?.id).toBe(occurrenceId);
    expect(body.event?.status).toBe("published");
  });

  it("publish adressé avec le ':' brut ⇒ 200 (no-op du décodage, comportement live existant)", async () => {
    const { service, router } = makeHarness();
    await service.createSeries(seriesInput(), { actor: alice });

    const res = await router.handle(post("/api/avanza/events/serie-navigateur-p43:1/publish"));
    expect(res.statusCode).toBe(200);
    const body = res.body as PublishBody;
    expect(body.event?.id).toBe("serie-navigateur-p43:1");
    expect(body.event?.status).toBe("published");
  });

  it("publish d'un événement UUID classique ⇒ 200 inchangé", async () => {
    const { service, router } = makeHarness();
    const input: CreateEventInput = {
      title: "Événement simple",
      category: "social",
      format: "in_person",
      startsAt: "2027-02-01T18:00:00Z",
      endsAt: "2027-02-01T23:00:00Z",
      timezone: "Africa/Algiers",
      locationText: "Place centrale",
    };
    const draft = await service.createEvent(input, { actor: alice });
    expect(draft.id).not.toContain("%");
    expect(draft.id).not.toContain(":");

    const res = await router.handle(post(`/api/avanza/events/${encodeURIComponent(draft.id)}/publish`));
    expect(res.statusCode).toBe(200);
    const body = res.body as PublishBody;
    expect(body.event?.id).toBe(draft.id);
    expect(body.event?.status).toBe("published");
  });

  it("séquence d'échappement malformée ⇒ repli sur le brut (404 métier, jamais 500)", async () => {
    const { router } = makeHarness();
    const res = await router.handle(post("/api/avanza/events/%E0%A4%A/publish"));
    expect(res.statusCode).toBe(404);
    expect(JSON.stringify(res.body)).toContain("%E0%A4%A");
  });
});
