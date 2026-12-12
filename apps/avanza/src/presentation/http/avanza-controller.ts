/**
 * @ijideals/avanza — HTTP Controller with authorization (présentation).
 *
 * Patron dogfoodé sur @ijideals/solidarity : `Controller` de @mosaix/http,
 * `Guard.authorize` de @mosaix/security sur le principal forwardé par le
 * Gateway, erreurs métier mappées par classe (404/409/400/403), jamais par
 * préfixe de message — seuls les refus du Guard restent préfixés (401/403).
 *
 * Lectures publiques (découverte/page) non gardées mais filtrées par les
 * AccessPolicy dans le service : un événement privé n'est jamais exposé.
 * Toutes les mutations exigent un principal authentifié + permission.
 * L'identité d'acteur domaine dérive du principal (sub) ; le type
 * d'acteur et la représentation optionnelle viennent des en-têtes
 * `x-avanza-actor-type`, `x-avanza-represented-*`, `x-avanza-delegation-id`
 * (établis par le Gateway en production, surchargeables en dev/test).
 */
import {
  Controller,
  type HttpRequest,
  type HttpResponse,
  type Router,
} from "@mosaix/http";
import { Guard, type UserContext } from "@mosaix/security";
import type { AvanzaService } from "../../application/avanza.service.js";
import type {
  ActorReference,
  CreateEventInput,
  CreateIncidentLinkInput,
  CreateSeriesInput,
  CreateSessionInput,
  DelegateSessionInput,
  Intention,
  Presence,
} from "../../domain/avanza.model.js";
import {
  AvanzaValidationError,
  CollaborationNotFoundError,
  DelegationRequiredError,
  EventNotFoundError,
  EventNotVisibleError,
  ForbiddenEventActionError,
  InvalidEventTransitionError,
  InvitationNotFoundError,
  IncidentLinkNotFoundError,
  ParticipationNotFoundError,
  SeriesIdempotencyConflictError,
  SeriesNotFoundError,
  BookingUnavailableError,
  GeonUnavailableError,
  SolaraUnavailableError,
  SessionAlreadyExistsError,
  SessionNotFoundError,
  SessionRegistrationNotFoundError,
} from "../../application/avanza-application-errors.js";

export const AVANZA_EVENT_CREATE = "avanza:event:create:tenant";
export const AVANZA_EVENT_READ = "avanza:event:read:tenant";
export const AVANZA_EVENT_MANAGE = "avanza:event:manage:tenant";
export const AVANZA_PARTICIPATION_REGISTER = "avanza:participation:register:tenant";
export const AVANZA_PARTICIPATION_MANAGE = "avanza:participation:manage:tenant";

function toUserContext(req: HttpRequest): UserContext | null {
  const principal = req.principal;
  if (!principal) return null;
  return {
    sub: principal.sub,
    roles: principal.roles ?? [],
    permissions: principal.permissions ?? [],
  };
}

function header(req: HttpRequest, name: string): string | undefined {
  const value = req.headers?.[name];
  return value && value.trim() ? value.trim() : undefined;
}

function actorOf(req: HttpRequest): ActorReference {
  const representedType = header(req, "x-avanza-represented-type");
  const representedId = header(req, "x-avanza-represented-id");
  return {
    actorType: header(req, "x-avanza-actor-type") ?? "individual",
    actorId: req.principal?.sub ?? header(req, "x-avanza-actor-id") ?? "anonymous",
    actorOrigin: req.principal ? "citadelle" : header(req, "x-avanza-actor-origin"),
    representedActor:
      representedType && representedId
        ? { actorType: representedType, actorId: representedId }
        : undefined,
    delegationId: header(req, "x-avanza-delegation-id"),
  };
}

function escapeHtmlPublications(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function publicationField(post: unknown, key: string): string {
  if (post === null || typeof post !== "object") return "";
  const value = (post as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

const PUBLICATIONS_PAGE_CSS = [
  "body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#161616;color:#f5f5f5;margin:0;padding:2rem 1rem}",
  "main{max-width:56rem;margin:0 auto}",
  "h1{font-size:1.5rem;margin:0 0 .25rem}",
  ".sub{color:rgba(255,255,255,.6);font-size:.875rem;margin:0 0 1.5rem}",
  ".card{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.1);border-radius:.75rem;padding:1rem 1.25rem;margin-bottom:1rem}",
  ".badge{display:inline-block;border-radius:9999px;background:rgba(16,185,129,.15);color:#6ee7b7;font-size:.75rem;font-weight:500;padding:.125rem .5rem;margin-right:.5rem}",
  ".badge-announcement{background:rgba(14,165,233,.15);color:#7dd3fc}",
  ".meta{color:rgba(255,255,255,.55);font-size:.8rem;margin-top:.5rem}",
  ".content{white-space:pre-wrap;line-height:1.6;margin:.5rem 0 0}",
  ".empty{border:1px dashed rgba(255,255,255,.15);border-radius:.75rem;padding:2rem;text-align:center;color:rgba(255,255,255,.55)}",
  "a{color:#38bdf8}",
].join("");

function renderEventPublicationsPage(eventId: string, publications: readonly unknown[]): string {
  const cards =
    publications.length === 0
      ? '<p class="empty">Aucune publication pour cet événement pour le moment.</p>'
      : publications
          .map((post) => {
            const type = publicationField(post, "publicationType") || "publication";
            const isAnnouncement = type === "event_announcement";
            const actor = [publicationField(post, "actorType"), publicationField(post, "actorId")]
              .filter(Boolean)
              .join(" · ");
            const createdAt = publicationField(post, "createdAt");
            return [
              '<article class="card">',
              `<span class="badge${isAnnouncement ? " badge-announcement" : ""}">${escapeHtmlPublications(isAnnouncement ? "Annonce officielle" : type)}</span>`,
              `<p class="content">${escapeHtmlPublications(publicationField(post, "content"))}</p>`,
              `<p class="meta">${escapeHtmlPublications([actor, createdAt].filter(Boolean).join(" — "))}</p>`,
              "</article>",
            ].join("");
          })
          .join("");
  return [
    "<!DOCTYPE html>",
    '<html lang="fr"><head><meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<title>Publications — événement ${escapeHtmlPublications(eventId)}</title>`,
    `<style>${PUBLICATIONS_PAGE_CSS}</style></head><body><main>`,
    "<h1>Publications de l'événement</h1>",
    '<p class="sub">Annonces et publications sociales lues chez Solara (aucune copie locale). <a href="/avanza">← Retour à Avenza</a></p>',
    cards,
    "</main></body></html>",
  ].join("");
}

function renderPublicationsErrorPage(message: string): string {
  return [
    "<!DOCTYPE html>",
    '<html lang="fr"><head><meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    "<title>Publications — erreur</title>",
    `<style>${PUBLICATIONS_PAGE_CSS}</style></head><body><main>`,
    "<h1>Publications indisponibles</h1>",
    `<p class="sub">${escapeHtmlPublications(message)}</p>`,
    '<p><a href="/avanza">← Retour à Avenza</a></p>',
    "</main></body></html>",
  ].join("");
}

function bodyOf<T>(req: HttpRequest): Partial<T> {
  const body = req.body;
  if (typeof body === "string") {
    try {
      return JSON.parse(body) as Partial<T>;
    } catch {
      return {};
    }
  }
  return (body ?? {}) as Partial<T>;
}

/**
 * Décodage sûr d'un segment de chemin : le routeur (@mosaix/http) ne
 * décode pas les paramètres capturés, or les identifiants d'occurrence
 * de série contiennent ':' (ex. `serie:0`) que les clients envoient
 * légitimement encodés (`%3A` via encodeURIComponent). Décodage unique :
 * sans '%' c'est un no-op (UUID, ':' brut déjà fonctionnels) ; sur
 * séquence malformée, repli sur le segment brut (404 métier, pas 500).
 */
function pathParam(req: HttpRequest, name: string): string | undefined {
  const raw = req.params?.[name];
  if (raw === undefined) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export class AvanzaController extends Controller {
  private readonly guard = new Guard();

  constructor(private readonly service: AvanzaService) {
    super();
  }

  private errorResponse(err: unknown): HttpResponse<{ error: string }> {
    if (
      err instanceof EventNotFoundError ||
      err instanceof ParticipationNotFoundError ||
      err instanceof CollaborationNotFoundError ||
      err instanceof InvitationNotFoundError ||
      err instanceof SeriesNotFoundError ||
      err instanceof IncidentLinkNotFoundError ||
      err instanceof SessionNotFoundError ||
      err instanceof SessionRegistrationNotFoundError ||
      err instanceof EventNotVisibleError
    ) {
      // EventNotVisible → 404 : ne pas révéler l'existence d'un événement privé.
      return this.notFound(err instanceof EventNotVisibleError ? "Not Found" : err.message);
    }
    if (err instanceof InvalidEventTransitionError) return this.json({ error: err.message }, 409);
    if (err instanceof SeriesIdempotencyConflictError) return this.json({ error: err.message }, 409);
    if (err instanceof SessionAlreadyExistsError) return this.json({ error: err.message }, 409);
    if (err instanceof BookingUnavailableError) return this.json({ error: err.message }, 503);
    if (err instanceof GeonUnavailableError) return this.json({ error: err.message }, 503);
    if (err instanceof SolaraUnavailableError) return this.json({ error: err.message }, 503);
    if (err instanceof AvanzaValidationError) return this.badRequest(err.message);
    if (err instanceof ForbiddenEventActionError || err instanceof DelegationRequiredError) {
      return this.json({ error: err.message }, 403);
    }
    const message = err instanceof Error ? err.message : String(err);
    if (message.startsWith("Unauthorized")) return this.json({ error: message }, 401);
    if (message.startsWith("Forbidden")) return this.json({ error: message }, 403);
    return this.internalError(message);
  }

  private async guarded(
    req: HttpRequest,
    permission: string,
    fn: () => Promise<HttpResponse>,
  ): Promise<HttpResponse> {
    try {
      await this.guard.authorize(toUserContext(req), permission);
      return await fn();
    } catch (err) {
      return this.errorResponse(err);
    }
  }

  private async unguarded(fn: () => Promise<HttpResponse>): Promise<HttpResponse> {
    try {
      return await fn();
    } catch (err) {
      return this.errorResponse(err);
    }
  }

  async listEvents(req: HttpRequest): Promise<HttpResponse> {
    return this.unguarded(async () => {
      const q = req.query ?? {};
      const result = await this.service.listDiscoverablePage({
        actor: req.principal ? actorOf(req) : null,
        query: q["q"] || undefined,
        category: q["category"] || undefined,
        format: (q["format"] as never) || undefined,
        organizerActorKey: q["organizer"] || undefined,
        from: q["from"] || undefined,
        to: q["to"] || undefined,
        sort: q["sort"] === "recentlyPublished" ? "recentlyPublished" : "startsAt",
        limit: q["limit"] ? Number(q["limit"]) : undefined,
        offset: q["offset"] ? Number(q["offset"]) : undefined,
      });
      return this.json({ success: true, ...result });
    });
  }

  async getEvent(req: HttpRequest): Promise<HttpResponse> {
    return this.unguarded(async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const actor = req.principal ? actorOf(req) : null;
      const event = await this.service.getEventVisible(id, actor);
      const location = await this.service.resolveEventLocation(event, actor);
      return this.json({
        success: true,
        event,
        location: location.summary,
        locationDegraded: location.degraded,
      });
    });
  }

  async listParticipants(req: HttpRequest): Promise<HttpResponse> {
    return this.unguarded(async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const participants = await this.service.listParticipants(
        id,
        req.principal ? actorOf(req) : null,
      );
      return this.json({ success: true, participants });
    });
  }

  async createEvent(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_CREATE, async () => {
      const input = bodyOf<CreateEventInput>(req);
      const event = await this.service.createEvent(input as CreateEventInput, {
        actor: actorOf(req),
      });
      return this.json({ success: true, event }, 201);
    });
  }

  /**
   * Création de série récurrente (Phase 4 P4.1) : principal dérivé du
   * contexte authentifié (jamais du payload), permission event:create.
   * Rejeu idempotent ⇒ 200 sans écriture ; création ⇒ 201 ; conflit
   * d'idempotence (paramètres divergents) ⇒ 409.
   */
  async createSeries(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_CREATE, async () => {
      const input = bodyOf<CreateSeriesInput>(req);
      const result = await this.service.createSeries(input as CreateSeriesInput, {
        actor: actorOf(req),
      });
      return this.json(
        { success: true, series: result.series, occurrences: result.occurrences, replayed: result.replayed },
        result.replayed ? 200 : 201,
      );
    });
  }

  /**
   * Lecture de série (P4.3) : filtrée occurrence par occurrence par le
   * service (même patron non gardé que la découverte publique) ; 404
   * générique si rien n'est visible pour cet acteur et sans autorité.
   */
  async getSeries(req: HttpRequest): Promise<HttpResponse> {
    return this.unguarded(async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const result = await this.service.getSeriesVisible(
        id,
        req.principal ? actorOf(req) : null,
      );
      return this.json({ success: true, series: result.series, occurrences: result.occurrences });
    });
  }

  /** Annulation de série (P4.2) : autorité de série, permission event:manage. */
  async cancelSeries(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const result = await this.service.cancelSeries(id, { actor: actorOf(req) });
      return this.json({
        success: true,
        series: result.series,
        cancelledOccurrences: result.cancelledOccurrences,
        alreadyCancelled: result.alreadyCancelled,
      });
    });
  }

  /** Création de session sous une occurrence (P4b.1) : organisateur, event:manage. */
  async createSession(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const input = bodyOf<CreateSessionInput>(req);
      const session = await this.service.createSession(id, input as CreateSessionInput, {
        actor: actorOf(req),
      });
      return this.json({ success: true, session }, 201);
    });
  }

  /** Lecture des sessions d'une occurrence (P4b.1) : filtrée par visibilité, patron découverte. */
  async listSessions(req: HttpRequest): Promise<HttpResponse> {
    return this.unguarded(async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const sessions = await this.service.listSessionsVisible(
        id,
        req.principal ? actorOf(req) : null,
      );
      return this.json({ success: true, sessions });
    });
  }

  /** Publication d'une session (P4b.1) : organisateur, event:manage. */
  async publishSession(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const sessionId = pathParam(req, "sessionId");
      if (!sessionId) return this.badRequest("Paramètre sessionId manquant");
      const session = await this.service.publishSession(sessionId, { actor: actorOf(req) });
      return this.json({ success: true, session });
    });
  }

  /** Annulation d'une session (P4b.1) : organisateur, event:manage, idempotente. */
  async cancelSession(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const sessionId = pathParam(req, "sessionId");
      if (!sessionId) return this.badRequest("Paramètre sessionId manquant");
      const result = await this.service.cancelSession(sessionId, { actor: actorOf(req) });
      return this.json({ success: true, session: result.session, alreadyCancelled: result.alreadyCancelled });
    });
  }

  /** Replanification d'une session bornée à la fenêtre de l'occurrence (P4b.1). */
  async rescheduleSession(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const sessionId = pathParam(req, "sessionId");
      if (!sessionId) return this.badRequest("Paramètre sessionId manquant");
      const body = bodyOf<{ startsAt?: string; endsAt?: string }>(req);
      if (!body.startsAt || !body.endsAt) return this.badRequest("startsAt et endsAt requis");
      const session = await this.service.rescheduleSession(sessionId, body.startsAt, body.endsAt, {
        actor: actorOf(req),
      });
      return this.json({ success: true, session });
    });
  }

  /** Inscription à une session (P4b.2) : participation:register ; rejeu ⇒ 200. */
  async registerForSession(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const id = pathParam(req, "id");
      const sessionId = pathParam(req, "sessionId");
      if (!id || !sessionId) return this.badRequest("Paramètres id/sessionId manquants");
      const result = await this.service.registerForSession(id, sessionId, { actor: actorOf(req) });
      return this.json(
        { success: true, registration: result.registration, replayed: result.replayed },
        result.replayed ? 200 : 201,
      );
    });
  }

  /** Annulation d'inscription de session (P4b.2) : soi-même ou organisateur (vérifié au service). */
  async cancelSessionRegistration(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const id = pathParam(req, "id");
      const sessionId = pathParam(req, "sessionId");
      const registrationId = pathParam(req, "registrationId");
      if (!id || !sessionId || !registrationId) {
        return this.badRequest("Paramètres id/sessionId/registrationId manquants");
      }
      const result = await this.service.cancelSessionRegistration(id, sessionId, registrationId, {
        actor: actorOf(req),
      });
      return this.json({
        success: true,
        registration: result.registration,
        alreadyCancelled: result.alreadyCancelled,
        promotedRegistration: result.promoted,
      });
    });
  }

  /** Délégation d'une session à Booking (P4c.1) : organisateur, event:manage. */
  async delegateSession(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const sessionId = pathParam(req, "sessionId");
      if (!sessionId) return this.badRequest("Paramètre sessionId manquant");
      const body = bodyOf<DelegateSessionInput>(req);
      const result = await this.service.delegateSession(sessionId, body as DelegateSessionInput, {
        actor: actorOf(req),
      });
      return this.json({ success: true, session: result.session, commitment: result.commitment }, 201);
    });
  }

  /** Lecture des inscriptions d'une session (P4c.2a) : gardée event:read, filtrage au service. */
  async listSessionRegistrations(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_READ, async () => {
      const id = pathParam(req, "id");
      const sessionId = pathParam(req, "sessionId");
      if (!id || !sessionId) return this.badRequest("Paramètres id/sessionId manquants");
      const result = await this.service.listSessionRegistrations(id, sessionId, actorOf(req));
      return this.json({ success: true, session: result.session, source: result.source, registrations: result.registrations });
    });
  }

  /** Reprise organisée des compensations Booking en attente (P4c.3) : event:manage. */
  async runBookingCompensations(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const body = bodyOf<{ limit?: number }>(req);
      const result = await this.service.runPendingBookingCompensations(
        { actor: actorOf(req) },
        typeof body.limit === "number" ? body.limit : undefined,
      );
      return this.json({ success: true, ...result });
    });
  }

  /** Rapport organisateur d'une occurrence (P5.1) : event:read au bord, droits organisateur au service. */
  async getEventReport(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_READ, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const report = await this.service.getEventReport(id, { actor: actorOf(req) });
      return this.json({ success: true, report });
    });
  }

  /**
   * Création d'un lien événement↔incident Solidarity (P5.4) : organisateur
   * vérifié au service (existence de l'incident validée fail-closed via le
   * port Solidarity) ; rejeu de la même paire ⇒ 200 sans écriture.
   */
  async createIncidentLink(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const input = bodyOf<CreateIncidentLinkInput>(req);
      if (!input.incidentRef?.trim()) return this.badRequest("incidentRef requis");
      const result = await this.service.createIncidentLink(
        id,
        input as CreateIncidentLinkInput,
        { actor: actorOf(req) },
      );
      return this.json(
        { success: true, link: result.link, replayed: result.replayed },
        result.replayed ? 200 : 201,
      );
    });
  }

  /**
   * Lecture des liens incident (P5.4) : gate de visibilité de l'événement au
   * service ; références mortes/indisponibles signalées `resolved:false`
   * (historique conservé), dégradation explicite si le port est absent.
   */
  async listIncidentLinks(req: HttpRequest): Promise<HttpResponse> {
    return this.unguarded(async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const result = await this.service.listIncidentLinks(
        id,
        req.principal ? actorOf(req) : null,
      );
      return this.json({ success: true, links: result.links, degraded: result.degraded });
    });
  }

  /** Désassociation d'un incident (P5.4) : organisateur vérifié au service, scope événement contrôlé. */
  async unlinkIncidentLink(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const id = pathParam(req, "id");
      const linkId = pathParam(req, "linkId");
      if (!id || !linkId) return this.badRequest("Paramètres id/linkId manquants");
      await this.service.unlinkIncidentLink(id, linkId, { actor: actorOf(req) });
      return this.json({ success: true, unlinked: true });
    });
  }

  /** Rapport organisateur de série (P5.1) : autorité de série vérifiée au service. */
  async getSeriesReport(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_READ, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const report = await this.service.getSeriesReport(id, { actor: actorOf(req) });
      return this.json({ success: true, report });
    });
  }

  private transition(to: string) {
    return async (req: HttpRequest): Promise<HttpResponse> =>
      this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
        const id = pathParam(req, "id");
        if (!id) return this.badRequest("Paramètre id manquant");
        const body = bodyOf<{ newStartsAt?: string; newEndsAt?: string }>(req);
        const context = { actor: actorOf(req) };
        const event =
          to === "publish"
            ? await this.service.publishEvent(id, context)
            : to === "start"
              ? await this.service.startEvent(id, context)
              : to === "complete"
                ? await this.service.completeEvent(id, context)
                : to === "cancel"
                  ? await this.service.cancelEvent(id, context)
                  : to === "postpone"
                    ? await this.service.postponeEvent(id, context, body.newStartsAt, body.newEndsAt)
                    : await this.service.archiveEvent(id, context);
        return this.json({ success: true, event });
      });
  }

  async publishEvent(req: HttpRequest): Promise<HttpResponse> {
    return this.transition("publish")(req);
  }
  async startEvent(req: HttpRequest): Promise<HttpResponse> {
    return this.transition("start")(req);
  }
  async completeEvent(req: HttpRequest): Promise<HttpResponse> {
    return this.transition("complete")(req);
  }
  async cancelEvent(req: HttpRequest): Promise<HttpResponse> {
    return this.transition("cancel")(req);
  }
  async postponeEvent(req: HttpRequest): Promise<HttpResponse> {
    return this.transition("postpone")(req);
  }
  async archiveEvent(req: HttpRequest): Promise<HttpResponse> {
    return this.transition("archive")(req);
  }

  async transferOwnership(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const body = bodyOf<{ newOwner?: ActorReference }>(req);
      if (!body.newOwner?.actorType || !body.newOwner?.actorId) {
        return this.badRequest("newOwner {actorType, actorId} requis");
      }
      const event = await this.service.transferOwnership(id, { actor: actorOf(req) }, body.newOwner);
      return this.json({ success: true, event });
    });
  }

  async acceptTransferOwnership(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const event = await this.service.acceptOwnershipTransfer(id, { actor: actorOf(req) });
      return this.json({ success: true, event });
    });
  }

  async setIntention(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const body = bodyOf<{ intention?: Intention }>(req);
      if (!body.intention) return this.badRequest("intention requise");
      const participation = await this.service.setIntention(id, { actor: actorOf(req) }, body.intention);
      return this.json({ success: true, participation });
    });
  }

  async register(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const participation = await this.service.register(id, { actor: actorOf(req) });
      return this.json({ success: true, participation }, 201);
    });
  }

  async confirmRegistration(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_MANAGE, async () => {
      const id = pathParam(req, "id");
      const participantId = pathParam(req, "participantId");
      if (!id || !participantId) return this.badRequest("Paramètres id/participantId manquants");
      const participation = await this.service.confirmRegistration(id, participantId, {
        actor: actorOf(req),
      });
      return this.json({ success: true, participation });
    });
  }

  async cancelParticipation(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const id = pathParam(req, "id");
      const participantId = pathParam(req, "participantId");
      if (!id || !participantId) return this.badRequest("Paramètres id/participantId manquants");
      const participation = await this.service.cancelParticipation(id, participantId, {
        actor: actorOf(req),
      });
      return this.json({ success: true, participation });
    });
  }

  async markAttendance(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_MANAGE, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const body = bodyOf<{ participantId?: string; presence?: Presence }>(req);
      if (!body.participantId || !body.presence) {
        return this.badRequest("participantId et presence requis");
      }
      const participation = await this.service.markAttendance(
        id,
        body.participantId,
        { actor: actorOf(req) },
        body.presence,
      );
      return this.json({ success: true, participation });
    });
  }

  async inviteParticipant(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_MANAGE, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const body = bodyOf<{ invitee?: ActorReference; message?: string; expiresAt?: string }>(req);
      if (!body.invitee?.actorType || !body.invitee?.actorId) {
        return this.badRequest("invitee {actorType, actorId} requis");
      }
      const invitation = await this.service.inviteParticipant(id, { actor: actorOf(req) }, {
        invitee: body.invitee,
        message: body.message,
        expiresAt: body.expiresAt,
      });
      return this.json({ success: true, invitation }, 201);
    });
  }

  async listInvitations(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const invitations = await this.service.listInvitations(id, actorOf(req));
      return this.json({ success: true, invitations });
    });
  }

  async respondToInvitation(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const invitationId = pathParam(req, "invitationId");
      if (!invitationId) return this.badRequest("Paramètre invitationId manquant");
      const body = bodyOf<{ accept?: boolean }>(req);
      if (typeof body.accept !== "boolean") return this.badRequest("accept (boolean) requis");
      const invitation = await this.service.respondToInvitation(invitationId, { actor: actorOf(req) }, body.accept);
      return this.json({ success: true, invitation });
    });
  }

  async revokeInvitation(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_MANAGE, async () => {
      const invitationId = pathParam(req, "invitationId");
      if (!invitationId) return this.badRequest("Paramètre invitationId manquant");
      const invitation = await this.service.revokeInvitation(invitationId, { actor: actorOf(req) });
      return this.json({ success: true, invitation });
    });
  }

  async followEvent(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const follow = await this.service.followEvent(id, { actor: actorOf(req) });
      return this.json({ success: true, follow }, 201);
    });
  }

  async unfollowEvent(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const following = await this.service.unfollowEvent(id, { actor: actorOf(req) });
      return this.json({ success: true, following });
    });
  }

  /** Agenda personnel du viewer (lecture, fenêtre bornée from/to ISO). */
  async listViewerAgenda(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_READ, async () => {
      const q = req.query ?? {};
      const entries = await this.service.listViewerAgenda(actorOf(req), {
        from: q["from"] || undefined,
        to: q["to"] || undefined,
      });
      return this.json({ success: true, entries });
    });
  }

  async listFollowedEvents(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const events = await this.service.listFollowedEvents(actorOf(req));
      return this.json({ success: true, events });
    });
  }

  /**
   * Annonce officielle chez Solara (P5.5) : organisateur vérifié au service
   * (délégation comprise), permission event:manage au bord. Le post est
   * créé chez Solara avant l'audit Avenza (fenêtre documentée §9).
   */
  async publishOfficialAnnouncement(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const result = await this.service.publishOfficialAnnouncement(
        id,
        bodyOf<{ content?: string }>(req) as { content: string },
        { actor: actorOf(req) },
      );
      return this.json({ success: true, postId: result.postId }, 201);
    });
  }

  /**
   * Publications d'un événement (Solara, lecture seule). Négociation de
   * contenu : navigation navigateur (`Accept: text/html`) ⇒ page HTML
   * lisible rendue serveur ; clients API ⇒ JSON inchangé. Les erreurs
   * suivent le même mode (page d'erreur HTML ou problem JSON).
   */
  async listEventPublications(req: HttpRequest): Promise<HttpResponse> {
    const wantsHtml = (header(req, "accept") ?? "").includes("text/html");
    const htmlResponse = (html: string, statusCode = 200): HttpResponse<string> => ({
      statusCode,
      headers: { "content-type": "text/html; charset=utf-8" },
      body: html,
    });
    try {
      const id = pathParam(req, "id");
      if (!id) {
        return wantsHtml
          ? htmlResponse(renderPublicationsErrorPage("Paramètre id manquant"), 400)
          : this.badRequest("Paramètre id manquant");
      }
      const publications = await this.service.listEventPublications(
        id,
        req.principal ? actorOf(req) : null,
      );
      if (wantsHtml) return htmlResponse(renderEventPublicationsPage(id, publications));
      return this.json({ success: true, publications });
    } catch (err) {
      if (!wantsHtml) return this.errorResponse(err);
      const status =
        err instanceof EventNotFoundError || err instanceof EventNotVisibleError
          ? 404
          : err instanceof AvanzaValidationError
            ? 400
            : err instanceof ForbiddenEventActionError || err instanceof DelegationRequiredError
              ? 403
              : 500;
      const message =
        err instanceof EventNotVisibleError
          ? "Not Found"
          : err instanceof Error
            ? err.message
            : String(err);
      return htmlResponse(renderPublicationsErrorPage(message), status);
    }
  }

  /**
   * Supervision plateforme (console Imperia `avanza-admin-events`) :
   * tous les événements en projections légères, gardés par
   * `avanza:event:manage:tenant` (permission déclarée de la page).
   * Contrairement à `listEvents` (découverte publique paginée),
   * brouillons et archivés sont inclus.
   */
  async listEventsForSupervision(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const events = await this.service.listEventsForSupervision();
      const summaries = events.map((event) => ({
        id: event.id,
        title: event.title,
        status: event.status,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        category: event.category,
        format: event.format,
        ownerId: event.owner.actorId,
        organizersCount: event.organizers.length,
        capacity: event.capacity,
        seriesId: event.seriesId ?? null,
      }));
      return this.json({ success: true, events: summaries, total: summaries.length });
    });
  }

  async inviteSpace(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const body = bodyOf<{ space?: ActorReference; kind?: "co_organizer" | "partner" }>(req);
      if (!body.space?.actorType || !body.space?.actorId || !body.kind) {
        return this.badRequest("space {actorType, actorId} et kind requis");
      }
      const collaboration = await this.service.inviteSpace(id, { actor: actorOf(req) }, {
        space: body.space,
        kind: body.kind,
      });
      return this.json({ success: true, collaboration }, 201);
    });
  }

  async requestCollaboration(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const body = bodyOf<{ space?: ActorReference; kind?: "co_organizer" | "partner" }>(req);
      if (!body.space?.actorType || !body.space?.actorId || !body.kind) {
        return this.badRequest("space {actorType, actorId} et kind requis");
      }
      const collaboration = await this.service.requestCollaboration(id, { actor: actorOf(req) }, {
        space: body.space,
        kind: body.kind,
      });
      return this.json({ success: true, collaboration }, 201);
    });
  }

  async listCollaborations(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const id = pathParam(req, "id");
      if (!id) return this.badRequest("Paramètre id manquant");
      const collaborations = await this.service.listCollaborations(id, actorOf(req));
      return this.json({ success: true, collaborations });
    });
  }

  async respondToCollaboration(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const collaborationId = pathParam(req, "collaborationId");
      if (!collaborationId) return this.badRequest("Paramètre collaborationId manquant");
      const body = bodyOf<{ accept?: boolean; representatives?: ActorReference[] }>(req);
      if (typeof body.accept !== "boolean") return this.badRequest("accept (boolean) requis");
      const collaboration = await this.service.respondToCollaboration(
        collaborationId,
        { actor: actorOf(req) },
        body.accept,
        body.representatives,
      );
      return this.json({ success: true, collaboration });
    });
  }

  async revokeCollaboration(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_EVENT_MANAGE, async () => {
      const collaborationId = pathParam(req, "collaborationId");
      if (!collaborationId) return this.badRequest("Paramètre collaborationId manquant");
      const collaboration = await this.service.revokeCollaboration(collaborationId, { actor: actorOf(req) });
      return this.json({ success: true, collaboration });
    });
  }

  async addRepresentative(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const collaborationId = pathParam(req, "collaborationId");
      if (!collaborationId) return this.badRequest("Paramètre collaborationId manquant");
      const body = bodyOf<{ representative?: ActorReference }>(req);
      if (!body.representative?.actorType || !body.representative?.actorId) {
        return this.badRequest("representative {actorType, actorId} requis");
      }
      const collaboration = await this.service.addRepresentative(
        collaborationId,
        { actor: actorOf(req) },
        body.representative,
      );
      return this.json({ success: true, collaboration });
    });
  }

  async removeRepresentative(req: HttpRequest): Promise<HttpResponse> {
    return this.guarded(req, AVANZA_PARTICIPATION_REGISTER, async () => {
      const collaborationId = pathParam(req, "collaborationId");
      if (!collaborationId) return this.badRequest("Paramètre collaborationId manquant");
      const body = bodyOf<{ representativeKey?: string }>(req);
      if (!body.representativeKey) return this.badRequest("representativeKey requis");
      const collaboration = await this.service.removeRepresentative(
        collaborationId,
        { actor: actorOf(req) },
        body.representativeKey,
      );
      return this.json({ success: true, collaboration });
    });
  }

  registerRoutes(router: Router): void {
    mountAvanzaControllerRoutes(router, this);
  }
}

/**
 * Routes uniques du contrôleur (double préfixe "" et "/api", convention
 * Solidarity : seuls les `/api/*` atteignent le router via le Shell).
 */
export function mountAvanzaControllerRoutes(router: Router, controller: AvanzaController): void {
  for (const prefix of ["", "/api"] as const) {
    const base = `${prefix}/avanza/events`;
    router.get(base, (req) => controller.listEvents(req));
    router.get(`${prefix}/avanza/admin/events`, (req) => controller.listEventsForSupervision(req));
    router.get(`${base}/:id`, (req) => controller.getEvent(req));
    router.get(`${base}/:id/participants`, (req) => controller.listParticipants(req));
    router.post(base, (req) => controller.createEvent(req));
    router.post(`${base}/:id/publish`, (req) => controller.publishEvent(req));
    router.post(`${base}/:id/start`, (req) => controller.startEvent(req));
    router.post(`${base}/:id/complete`, (req) => controller.completeEvent(req));
    router.post(`${base}/:id/cancel`, (req) => controller.cancelEvent(req));
    router.post(`${base}/:id/postpone`, (req) => controller.postponeEvent(req));
    router.post(`${base}/:id/archive`, (req) => controller.archiveEvent(req));
    router.post(`${base}/:id/transfer-ownership`, (req) => controller.transferOwnership(req));
    router.post(`${base}/:id/transfer-ownership/accept`, (req) =>
      controller.acceptTransferOwnership(req),
    );
    router.post(`${base}/:id/intention`, (req) => controller.setIntention(req));
    router.post(`${base}/:id/registrations`, (req) => controller.register(req));
    router.post(`${base}/:id/registrations/:participantId/confirm`, (req) =>
      controller.confirmRegistration(req),
    );
    router.post(`${base}/:id/registrations/:participantId/cancel`, (req) =>
      controller.cancelParticipation(req),
    );
    router.post(`${base}/:id/attendance`, (req) => controller.markAttendance(req));
    router.post(`${base}/:id/invitations`, (req) => controller.inviteParticipant(req));
    router.get(`${base}/:id/invitations`, (req) => controller.listInvitations(req));
    router.post(`${base}/:id/invitations/:invitationId/respond`, (req) =>
      controller.respondToInvitation(req),
    );
    router.post(`${base}/:id/invitations/:invitationId/revoke`, (req) =>
      controller.revokeInvitation(req),
    );
    router.post(`${base}/:id/sessions`, (req) => controller.createSession(req));
    router.get(`${base}/:id/sessions`, (req) => controller.listSessions(req));
    router.post(`${base}/:id/sessions/:sessionId/publish`, (req) => controller.publishSession(req));
    router.post(`${base}/:id/sessions/:sessionId/cancel`, (req) => controller.cancelSession(req));
    router.post(`${base}/:id/sessions/:sessionId/reschedule`, (req) => controller.rescheduleSession(req));
    router.post(`${base}/:id/sessions/:sessionId/delegate`, (req) => controller.delegateSession(req));
    router.post(`${base}/:id/sessions/:sessionId/registrations`, (req) => controller.registerForSession(req));
    router.get(`${base}/:id/sessions/:sessionId/registrations`, (req) => controller.listSessionRegistrations(req));
    router.post(`${base}/:id/sessions/:sessionId/registrations/:registrationId/cancel`, (req) =>
      controller.cancelSessionRegistration(req),
    );
    router.post(`${base}/:id/follow`, (req) => controller.followEvent(req));
    router.post(`${base}/:id/unfollow`, (req) => controller.unfollowEvent(req));
    router.get(`${prefix}/avanza/follows`, (req) => controller.listFollowedEvents(req));
    router.get(`${prefix}/avanza/agenda`, (req) => controller.listViewerAgenda(req));
    router.post(`${prefix}/avanza/booking-compensations/run`, (req) =>
      controller.runBookingCompensations(req),
    );
    router.post(`${prefix}/avanza/series`, (req) => controller.createSeries(req));
    router.post(`${prefix}/avanza/series/:id/cancel`, (req) => controller.cancelSeries(req));
    router.get(`${prefix}/avanza/series/:id`, (req) => controller.getSeries(req));
    router.get(`${prefix}/avanza/series/:id/report`, (req) => controller.getSeriesReport(req));
    router.get(`${base}/:id/report`, (req) => controller.getEventReport(req));
    router.post(`${base}/:id/incident-links`, (req) => controller.createIncidentLink(req));
    router.get(`${base}/:id/incident-links`, (req) => controller.listIncidentLinks(req));
    router.post(`${base}/:id/incident-links/:linkId/unlink`, (req) =>
      controller.unlinkIncidentLink(req),
    );
    router.get(`${base}/:id/publications`, (req) => controller.listEventPublications(req));
    router.post(`${base}/:id/announcements`, (req) => controller.publishOfficialAnnouncement(req));
    router.post(`${base}/:id/collaborations`, (req) => controller.inviteSpace(req));
    router.post(`${base}/:id/collaborations/request`, (req) => controller.requestCollaboration(req));
    router.get(`${base}/:id/collaborations`, (req) => controller.listCollaborations(req));
    router.post(`${prefix}/avanza/collaborations/:collaborationId/respond`, (req) =>
      controller.respondToCollaboration(req),
    );
    router.post(`${prefix}/avanza/collaborations/:collaborationId/revoke`, (req) =>
      controller.revokeCollaboration(req),
    );
    router.post(`${prefix}/avanza/collaborations/:collaborationId/representatives`, (req) =>
      controller.addRepresentative(req),
    );
    router.post(`${prefix}/avanza/collaborations/:collaborationId/representatives/remove`, (req) =>
      controller.removeRepresentative(req),
    );
  }
}
