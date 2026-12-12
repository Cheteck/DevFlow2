import * as crypto from "node:crypto";
import type { AvanzaRepository } from "./ports/avanza-repository.port.js";
import {
  AVANZA_EVENT_VERSION,
  NOOP_AVANZA_EVENT_PUBLISHER,
  type AvanzaEventPublisherPort,
} from "./ports/avanza-event-publisher.port.js";
import type {
  ActorContext,
  ActorReference,
  AuditRecord,
  AvanzaDomainEvent,
  AvanzaDomainEventType,
  AvanzaEvent,
  CreateEventInput,
  CreateSeriesInput,
  CreateSeriesResult,
  DiscoveryQuery,
  DiscoveryResult,
  EventFollow,
  EventSeries,
  Intention,
  CollaborationKind,
  Invitation,
  Participation,
  Presence,
  AccessPolicy,
  CancelSeriesResult,
  CancelSessionResult,
  CancelSessionRegistrationResult,
  CreateSessionInput,
  DelegateSessionInput,
  DelegateSessionResult,
  EventResourceCommitment,
  EventSession,
  CreateIncidentLinkInput,
  CreateIncidentLinkResult,
  EventIncidentLink,
  GetSeriesResult,
  ListIncidentLinksResult,
  ListSessionRegistrationsResult,
  RegisterSessionResult,
  SpaceCollaboration,
  ViewerAgendaEntry,
  ViewerAgendaQuery,
  ViewerRegistrationSummary,
} from "../domain/avanza.model.js";
import type { SpaceMembershipReader } from "@mosaix/contracts";
import type {
  BookingReservationView,
  BookingSessionPort,
} from "./ports/booking-session.port.js";
import type {
  GeonPlacePort,
  GeonPlaceSummary,
} from "./ports/geon-place.port.js";
import type { SolidarityIncidentPort } from "./ports/solidarity-incident.port.js";
import type { SolaraAnnouncementPort } from "./ports/solara-announcement.port.js";
import {
  NOOP_AVANZA_PUBLICATION_READER,
  type AvanzaPublicationReaderPort,
} from "./ports/avanza-publication-reader.port.js";
import { actorEquals, actorKey } from "../domain/avanza.model.js";
import {
  assertCanCreateEvent,
  assertRegisteredActor,
} from "../domain/actor-registry.js";
import { assertEventTransition } from "../domain/event-lifecycle.js";
import {
  canDiscover,
  canSeeGuestList,
  canViewContent,
  isOrganizerOf,
  resolveAccessPolicy,
  type ViewerRelation,
} from "../domain/access-policy.js";
import {
  AvanzaValidationError,
  DelegationRequiredError,
  EventNotFoundError,
  EventNotVisibleError,
  CollaborationNotFoundError,
  ForbiddenEventActionError,
  InvitationNotFoundError,
  ParticipationNotFoundError,
  SeriesAlreadyExistsError,
  SeriesIdempotencyConflictError,
  SeriesNotFoundError,
  SessionNotFoundError,
  SessionRegistrationNotFoundError,
  BookingUnavailableError,
  IncidentLinkNotFoundError,
  SolaraUnavailableError,
  AnnouncementAuditError,
} from "../domain/avanza.errors.js";
import {
  assertValidIanaTimezone,
  expandRecurrence,
  occurrenceIdFor,
} from "../domain/recurrence.js";
import { resolveProfiledAccessPolicy } from "../domain/profiles.js";

export interface AvanzaServiceOptions {
  /**
   * Vérification des délégations (acteur représenté). Fail-closed :
   * sans vérificateur, toute commande avec acteur représenté est refusée.
   * La Phase 3 branche le registre réel (gouvernance plateforme/Spaces).
   */
  delegationChecker?: (actor: ActorReference) => Promise<boolean>;
  /**
   * Lecteur des publications Solara de l'événement (dogfooding Phase 2).
   * Absent ⇒ NOOP (liste vide explicite) ; jamais de copie locale.
   */
  publicationReader?: AvanzaPublicationReaderPort;
  /**
   * Lecture d'appartenance Space (contrat @mosaix/contracts, dogfoodé).
   * Requise (fail-closed) pour accepter une collaboration et déclarer
   * des représentants : un représentant déclaré sans appartenance active
   * vérifiée est refusé. L'implémentation appartient à Spaces.
   */
  spaceMembershipReader?: SpaceMembershipReader;
  /**
   * Phase 4c : port Booking typé pour les sessions déléguées (implémenté au
   * wiring Shell). Absent ⇒ délégation refusée (fail-closed), sessions
   * internes inchangées.
   */
  bookingSessionPort?: BookingSessionPort;
  /** Phase 4c.2b : borne temporelle des lectures déléguées Booking (défaut 5 s). */
  delegationReadTimeoutMs?: number;
  /** Phase 5 P5.2 : résolution/validation des lieux Geon référencés (absent = dégradé explicite en lecture, refus en écriture). */
  geonPlacePort?: GeonPlacePort;
  /** Phase 5 P5.4 : validation d'existence des incidents Solidarity référencés (absent = liens refusés fail-closed). */
  solidarityIncidentPort?: SolidarityIncidentPort;
  /** Phase 5 P5.5 : écriture gouvernée des annonces officielles chez Solara (absent = annonces refusées fail-closed 503). */
  solaraAnnouncementPort?: SolaraAnnouncementPort;
}

/**
 * Service applicatif Avenza — Phase 1 Event Core.
 * Frontière : dépend du port AvanzaRepository uniquement ; publie les
 * faits métier dans `domainEvents` (schémas enregistrés au boot, index.ts).
 * Capacité + liste d'attente : verrou applicatif par événement (processus
 * unique) ; en PostgreSQL multi-instances, transaction requise en sus.
 */
export class AvanzaService {
  private domainEvents: AvanzaDomainEvent[] = [];
  private publicationFailures: Array<{ type: string; error: string }> = [];
  private eventPublisher: AvanzaEventPublisherPort = NOOP_AVANZA_EVENT_PUBLISHER;
  private eventLocks = new Map<string, Promise<void>>();

  private readonly bookingSessionPort?: BookingSessionPort;
  private readonly geonPlacePort?: GeonPlacePort;
  private readonly solidarityIncidentPort?: SolidarityIncidentPort;
  private readonly solaraAnnouncementPort?: SolaraAnnouncementPort;
  private readonly delegationReadTimeoutMs: number;
  /** Horloge monotone d'inscription : garantit un `createdAt` strictement
   *  croissant par instance pour un FIFO déterministe (les collisions à la
   *  milliseconde départagées par UUID casseraient l'ordre d'arrivée). */
  private lastRegistrationNowMs = 0;

  private nextRegistrationNow(): string {
    const nowMs = Math.max(Date.now(), this.lastRegistrationNowMs + 1);
    this.lastRegistrationNowMs = nowMs;
    return new Date(nowMs).toISOString();
  }

  constructor(
    private readonly repository: AvanzaRepository,
    private readonly options: AvanzaServiceOptions = {},
  ) {
    this.publicationReader =
      this.options.publicationReader ?? NOOP_AVANZA_PUBLICATION_READER;
    this.bookingSessionPort = options.bookingSessionPort;
    this.geonPlacePort = options.geonPlacePort;
    this.solidarityIncidentPort = options.solidarityIncidentPort;
    this.solaraAnnouncementPort = options.solaraAnnouncementPort;
    this.delegationReadTimeoutMs = options.delegationReadTimeoutMs ?? 5000;
  }

  /**
   * Validation fail-closed d'une référence Geon à l'écriture (P5.2) : port
   * absent ou lieu inutilisable ⇒ rejet typé, jamais de référence devinée.
   */
  private async assertUsableLocationRef(
    locationRef: { geonPlaceId: string } | undefined,
    actor: ActorReference,
  ): Promise<void> {
    if (!locationRef) return;
    if (!locationRef.geonPlaceId?.trim()) {
      throw new AvanzaValidationError("locationRef.geonPlaceId est requis.");
    }
    if (!this.geonPlacePort) {
      throw new AvanzaValidationError(
        "Port Geon indisponible sur cet hôte : référence de lieu refusée (fail-closed).",
      );
    }
    const usable = await this.geonPlacePort.assertPlaceUsable(locationRef.geonPlaceId, actor);
    if (!usable) {
      throw new AvanzaValidationError(
        "Lieu Geon introuvable ou non autorisé pour cet acteur.",
      );
    }
  }

  /**
   * Résolution lecture d'un lieu référencé (P5.2) : filtrée par la visibilité
   * Geon pour l'acteur ; port absent ⇒ `degraded: true` explicite (repli
   * locationText seul par l'appelant), panne du port ⇒ erreur propagée.
   */
  async resolveEventLocation(
    event: AvanzaEvent,
    actor?: ActorReference | null,
  ): Promise<{ summary: GeonPlaceSummary | null; degraded: boolean }> {
    if (!event.locationRef?.geonPlaceId) return { summary: null, degraded: false };
    if (!this.geonPlacePort || !actor) return { summary: null, degraded: true };
    const summary = await this.geonPlacePort.getPlaceForActor(event.locationRef.geonPlaceId, actor);
    return { summary, degraded: false };
  }

  /**
   * P4c.2b — lecture déléguée bornée et typée : timeout ou erreur non
   * métier du port ⇒ `BookingUnavailableError` (503 explicite, jamais de
   * liste vide ni de disponibilité fictive) ; erreurs métier déjà typées
   * (403/400 mappées par le wiring) traversent inchangées.
   */
  private async withDelegationReadTimeout<T>(operation: () => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new BookingUnavailableError("Lecture Booking expirée (timeout).")),
            this.delegationReadTimeoutMs,
          );
        }),
      ]);
    } catch (err) {
      if (
        err instanceof BookingUnavailableError ||
        err instanceof ForbiddenEventActionError ||
        err instanceof AvanzaValidationError
      ) {
        throw err;
      }
      const message = err instanceof Error ? err.message : String(err);
      throw new BookingUnavailableError(`Lecture Booking indisponible : ${message}`);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Validation de forme des vues venues du reader (réponse invalide ⇒ dégradé explicite). */
  private assertValidReservationViews(views: unknown): BookingReservationView[] {
    if (!Array.isArray(views)) {
      throw new BookingUnavailableError("Réponse Booking invalide : liste attendue.");
    }
    for (const view of views) {
      const v = view as Record<string, unknown> | null;
      if (
        !v ||
        typeof v !== "object" ||
        typeof v.id !== "string" ||
        typeof v.customerId !== "string" ||
        typeof v.status !== "string" ||
        typeof v.createdAt !== "string"
      ) {
        throw new BookingUnavailableError("Réponse Booking invalide : réservation malformée.");
      }
    }
    return views as BookingReservationView[];
  }

  /** Câblage post-composition du publisher (convention commerce/solidarity). */
  setEventPublisher(publisher: AvanzaEventPublisherPort): void {
    this.eventPublisher = publisher;
  }

  /** Câblage post-composition du lecteur de publications Solara. */
  setPublicationReader(reader: AvanzaPublicationReaderPort): void {
    this.publicationReader = reader;
  }

  private publicationReader: AvanzaPublicationReaderPort;

  getRecordedEvents(): readonly AvanzaDomainEvent[] {
    return [...this.domainEvents];
  }

  getPublicationFailures(): readonly { type: string; error: string }[] {
    return [...this.publicationFailures];
  }

  /**
   * Enregistre puis publie le fait (post-commit, best-effort) sur le bus
   * MosaiX via le port injecté. Un échec de publication est tracé, jamais
   * propagé à la commande déjà persistée.
   */
  private async recordEvent(
    type: AvanzaDomainEventType,
    aggregateId: string,
    actor: ActorReference,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const event: AvanzaDomainEvent = {
      id: crypto.randomUUID(),
      type,
      aggregateId,
      actor,
      payload,
      occurredAt: new Date().toISOString(),
    };
    this.domainEvents.push(event);
    try {
      await this.eventPublisher.publish(type, AVANZA_EVENT_VERSION, {
        aggregateId,
        actor,
        occurredAt: event.occurredAt,
        ...payload,
      });
    } catch (err) {
      this.publicationFailures.push({ type, error: String(err) });
    }
  }

  private async audit(
    actor: ActorReference,
    action: string,
    eventId?: string,
    details?: Record<string, unknown>,
  ): Promise<void> {
    await this.repository.appendAudit({
      id: crypto.randomUUID(),
      eventId,
      actor,
      action,
      at: new Date().toISOString(),
      details,
    });
  }

  private async withEventLock<T>(eventId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.eventLocks.get(eventId) ?? Promise.resolve();
    let release!: () => void;
    const locked = new Promise<void>((resolve) => (release = resolve));
    this.eventLocks.set(eventId, previous.then(() => locked));
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private async assertDelegation(actor: ActorReference): Promise<void> {
    if (!actor.representedActor) return;
    const ok = this.options.delegationChecker
      ? await this.options.delegationChecker(actor)
      : false;
    if (!ok) {
      throw new DelegationRequiredError(
        "Délégation absente ou non vérifiable : aucun vérificateur configuré ou délégation refusée (fail-closed).",
      );
    }
  }

  private async requireEvent(eventId: string): Promise<AvanzaEvent> {
    const event = await this.repository.getEvent(eventId);
    if (!event) throw new EventNotFoundError(eventId);
    return event;
  }

  private static matchesSpace(actor: ActorReference, space: ActorReference): boolean {
    if (actorEquals(actor, space)) return true;
    const represented = actor.representedActor;
    return (
      !!represented &&
      represented.actorType === space.actorType &&
      represented.actorId === space.actorId
    );
  }

  /** Représentant d'une collaboration co_organizer acceptée ? (droits de gestion contextuels) */
  private isAcceptedCoOrganizer(
    collaborations: readonly SpaceCollaboration[],
    actor: ActorReference,
  ): boolean {
    return collaborations.some(
      (c) =>
        c.status === "accepted" &&
        c.kind === "co_organizer" &&
        (c.representatives.some((r) => actorEquals(r, actor)) ||
          AvanzaService.matchesSpace(actor, c.space)),
    );
  }

  private async isOrganizerExtended(
    event: AvanzaEvent,
    actor: ActorReference | null,
  ): Promise<boolean> {
    if (!actor) return false;
    if (isOrganizerOf(event.organizers, event.owner, actor)) return true;
    const collaborations = await this.repository.listCollaborations(event.id);
    return this.isAcceptedCoOrganizer(collaborations, actor);
  }

  private async assertOrganizer(event: AvanzaEvent, actor: ActorReference): Promise<void> {
    if (!(await this.isOrganizerExtended(event, actor))) {
      throw new ForbiddenEventActionError(
        "Action réservée au propriétaire, à un organisateur ou à un représentant co-organisateur accepté.",
      );
    }
    // operationalAccess est une politique appliquée, pas seulement stockée :
    // "none" verrouille les opérations aux non-propriétaires (le propriétaire
    // conserve un accès de secours pour débloquer la situation).
    if (
      event.accessPolicy.operationalAccess === "none" &&
      !actorEquals(event.owner, actor)
    ) {
      throw new ForbiddenEventActionError(
        "Accès opérationnel désactivé pour cet événement (operationalAccess=none).",
      );
    }
  }

  private async viewerRelation(
    event: AvanzaEvent,
    actor?: ActorReference | null,
  ): Promise<ViewerRelation> {
    const isOrganizer = await this.isOrganizerExtended(event, actor ?? null);
    let isParticipant = false;
    if (actor && !isOrganizer) {
      const p = await this.repository.getParticipationByActor(event.id, actorKey(actor));
      // Une inscription annulée/rejetée ne conserve pas les accès participants.
      isParticipant =
        !!p &&
        p.registration !== "cancelled" &&
        p.registration !== "rejected" &&
        (p.registration !== "none" || p.intention !== "none");
    }
    return { actor: actor ?? null, isOrganizer, isParticipant };
  }

  private validateEventDates(input: CreateEventInput): string {
    const timezone = input.timezone ?? "UTC";
    try {
      new Intl.DateTimeFormat(undefined, { timeZone: timezone });
    } catch {
      throw new AvanzaValidationError(`Fuseau horaire IANA invalide : "${timezone}".`);
    }
    const start = new Date(input.startsAt);
    const end = new Date(input.endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new AvanzaValidationError("startsAt/endsAt doivent être des dates ISO valides.");
    }
    if (start.getTime() >= end.getTime()) {
      throw new AvanzaValidationError("endsAt doit être strictement postérieur à startsAt.");
    }
    return timezone;
  }

  async createEvent(input: CreateEventInput, context: ActorContext): Promise<AvanzaEvent> {
    const actor = context.actor;
    assertCanCreateEvent(actor);
    await this.assertDelegation(actor);
    if (!input.title?.trim()) throw new AvanzaValidationError("title requis.");
    if (!input.category?.trim()) throw new AvanzaValidationError("category requise.");
    if (!["in_person", "online", "hybrid"].includes(input.format)) {
      throw new AvanzaValidationError("format invalide : in_person | online | hybrid.");
    }
    if (
      input.capacity !== undefined &&
      input.capacity !== null &&
      (!Number.isInteger(input.capacity) || input.capacity <= 0)
    ) {
      throw new AvanzaValidationError("capacity doit être un entier > 0 ou null (illimitée).");
    }
    const timezone = this.validateEventDates(input);
    const owner = input.owner ?? {
      actorType: actor.representedActor?.actorType ?? actor.actorType,
      actorId: actor.representedActor?.actorId ?? actor.actorId,
    };
    // Anti-spoofing : le propriétaire déclaré doit être l'acteur effectif
    // ou l'acteur représenté vérifié — jamais un tiers arbitraire.
    const effectiveOwnerKey = `${owner.actorType}:${owner.actorId}`;
    const allowedOwnerKeys = new Set([
      `${actor.actorType}:${actor.actorId}`,
      ...(actor.representedActor
        ? [`${actor.representedActor.actorType}:${actor.representedActor.actorId}`]
        : []),
    ]);
    if (!allowedOwnerKeys.has(effectiveOwnerKey)) {
      throw new AvanzaValidationError(
        "owner doit être l'acteur effectif ou l'acteur représenté délégué.",
      );
    }
    assertRegisteredActor(owner);
    const organizers = input.organizers?.length ? input.organizers : [owner];
    for (const o of organizers) assertRegisteredActor(o);
    // Profil gouverné (D-P5-6) : défauts du profil sous la surcharge explicite,
    // bornes validées serveur — immutable après création en v1.
    const { profile, policy: accessPolicy } = resolveProfiledAccessPolicy(input.profile, input.accessPolicy);
    await this.assertUsableLocationRef(input.locationRef, actor);
    const now = new Date().toISOString();
    const event: AvanzaEvent = {
      id: crypto.randomUUID(),
      title: input.title,
      description: input.description,
      category: input.category,
      format: input.format,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      timezone,
      locationText: input.locationText,
      locationRef: input.locationRef,
      coverImageUrl: input.coverImageUrl,
      language: input.language,
      seriesId: null,
      createdBy: actor,
      owner,
      organizers,
      status: "draft",
      accessPolicy,
      profile: profile.id,
      capacity: input.capacity ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await this.repository.saveEvent(event);
    await this.recordEvent("avanza.event.created", event.id, actor, { title: event.title });
    await this.audit(actor, "event.created", event.id);
    return event;
  }

  async getEventVisible(
    eventId: string,
    actor?: ActorReference | null,
  ): Promise<AvanzaEvent> {
    const event = await this.requireEvent(eventId);
    const viewer = await this.viewerRelation(event, actor);
    // Brouillons et archivés : organisateurs uniquement, quel que soit
    // le statut de visibilité par défaut (jamais lisibles anonymement).
    const organizerOnlyStatus =
      event.status === "draft" || event.status === "archived";
    if (organizerOnlyStatus && !viewer.isOrganizer) {
      throw new EventNotVisibleError(eventId);
    }
    if (!canViewContent(event.accessPolicy, viewer)) throw new EventNotVisibleError(eventId);
    return event;
  }

  /**
   * Liste de supervision (console Imperia) : TOUS les événements, y
   * compris brouillons et archivés — jamais filtrée par discoverability.
   * L'autorisation vit au contrôleur (garde `avanza:event:manage:tenant`).
   * Tri stable : startsAt, puis id.
   */
  async listEventsForSupervision(): Promise<AvanzaEvent[]> {
    const events = await this.repository.listEvents();
    return [...events].sort(
      (a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id),
    );
  }

  async listDiscoverable(options?: {
    actor?: ActorReference | null;
    category?: string;
  }): Promise<AvanzaEvent[]> {
    const result = await this.listDiscoverablePage(options ?? {});
    return result.events;
  }

  /**
   * Découverte complète (Phase 2) : toujours filtrée par discoverability.
   * Filtres temporels = comparaisons d'instants ISO (startsAt), fuseau de
   * l'événement conservé dans la donnée. Tri stable : critère + id.
   * Pagination : limit plafonné à 100 (défaut 20), offset ≥ 0.
   */
  async listDiscoverablePage(query: DiscoveryQuery = {}): Promise<DiscoveryResult> {
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 20) || 20));
    const offset = Math.max(0, Math.trunc(query.offset ?? 0) || 0);
    const needle = query.query?.trim().toLowerCase();
    const fromMs = query.from ? new Date(query.from).getTime() : undefined;
    const toMs = query.to ? new Date(query.to).getTime() : undefined;
    if ((query.from && fromMs === undefined) || Number.isNaN(fromMs) || Number.isNaN(toMs)) {
      throw new AvanzaValidationError("Filtres from/to doivent être des dates ISO valides.");
    }
    const events = await this.repository.listEvents();
    const visible: AvanzaEvent[] = [];
    for (const event of events) {
      if (event.status !== "published" && event.status !== "ongoing") continue;
      if (query.category && event.category !== query.category) continue;
      if (query.format && event.format !== query.format) continue;
      if (
        query.organizerActorKey &&
        ![event.owner, ...event.organizers].some((o) => actorKey(o) === query.organizerActorKey)
      ) {
        continue;
      }
      const startMs = new Date(event.startsAt).getTime();
      if (fromMs !== undefined && startMs < fromMs) continue;
      if (toMs !== undefined && startMs > toMs) continue;
      if (
        needle &&
        !`${event.title} ${event.description ?? ""}`.toLowerCase().includes(needle)
      ) {
        continue;
      }
      const viewer = await this.viewerRelation(event, query.actor ?? null);
      if (canDiscover(event.accessPolicy, viewer)) visible.push(event);
    }
    const byId = (a: AvanzaEvent, b: AvanzaEvent) => a.id.localeCompare(b.id);
    visible.sort((a, b) =>
      query.sort === "recentlyPublished"
        ? (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "") || byId(a, b)
        : a.startsAt.localeCompare(b.startsAt) || byId(a, b),
    );
    return {
      events: visible.slice(offset, offset + limit),
      total: visible.length,
      limit,
      offset,
    };
  }

  private async transition(
    eventId: string,
    context: ActorContext,
    to: AvanzaEvent["status"],
    apply?: (event: AvanzaEvent) => void,
  ): Promise<AvanzaEvent> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      await this.assertOrganizer(event, actor);
      assertEventTransition(event.status, to);
      apply?.(event);
      event.status = to;
      event.updatedAt = new Date().toISOString();
      await this.repository.saveEvent(event);
      const typeMap: Partial<Record<AvanzaEvent["status"], AvanzaDomainEventType>> = {
        published: "avanza.event.published",
        ongoing: "avanza.event.started",
        completed: "avanza.event.completed",
        cancelled: "avanza.event.cancelled",
        postponed: "avanza.event.postponed",
        archived: "avanza.event.archived",
      };
      const type = typeMap[to];
      if (type) await this.recordEvent(type, event.id, actor, { status: to });
      await this.audit(actor, `event.${to}`, event.id);
      return event;
    });
  }

  async publishEvent(eventId: string, context: ActorContext): Promise<AvanzaEvent> {
    return this.transition(eventId, context, "published", (e) => {
      if (!e.title?.trim() || !e.startsAt || !e.endsAt) {
        throw new AvanzaValidationError("Champs obligatoires manquants pour la publication.");
      }
      e.publishedAt = new Date().toISOString();
    });
  }

  async startEvent(eventId: string, context: ActorContext): Promise<AvanzaEvent> {
    return this.transition(eventId, context, "ongoing");
  }

  async completeEvent(eventId: string, context: ActorContext): Promise<AvanzaEvent> {
    return this.transition(eventId, context, "completed");
  }

  /**
   * Annulation d'occurrence avec cascade sessions (P4b.3) : même mécanisme
   * transactionnel que cancelSeries — occurrence + sessions actives +
   * inscriptions annulées en une transaction (relectures autoritatives
   * après verrous occurrence→sessions triées) ; faits session.* puis fait
   * d'occurrence émis après commit, pour les seuls effets réels.
   */
  async cancelEvent(eventId: string, context: ActorContext): Promise<AvanzaEvent> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      await this.assertOrganizer(event, actor);
      assertEventTransition(event.status, "cancelled");
      const now = new Date().toISOString();
      const result = await this.repository.applyOccurrenceCancellationTx({
        eventId,
        cancelledEvent: { ...event, status: "cancelled", cancelledAt: now, updatedAt: now },
        actor,
        now,
      });
      if (!result.alreadyCancelled) {
        const created =
          await this.markDelegatedSessionsReleasePending(result.cancelledSessions, actor);
        await this.processCreatedReleaseCompensations(created, actor);
        for (const session of result.cancelledSessions) {
          await this.recordEvent("avanza.session.cancelled", session.id, actor, {
            eventId,
            cascade: "occurrence_cancelled",
          });
        }
        for (const registration of result.cancelledRegistrations) {
          await this.recordEvent("avanza.session.registration_cancelled", registration.id, actor, {
            sessionId: registration.sessionId,
            eventId,
            cascade: "occurrence_cancelled",
          });
        }
        await this.recordEvent("avanza.event.cancelled", eventId, actor, { status: "cancelled" });
      }
      return result.cancelled;
    });
  }

  /**
   * Report d'occurrence (P4b.3, D-B8) : garde transactionnelle sous verrou
   * occurrence — le déplacement est rejeté si une session active sort de la
   * nouvelle fenêtre ; aucun déplacement automatique des sessions.
   */
  async postponeEvent(
    eventId: string,
    context: ActorContext,
    newStartsAt?: string,
    newEndsAt?: string,
  ): Promise<AvanzaEvent> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      await this.assertOrganizer(event, actor);
      assertEventTransition(event.status, "postponed");
      const startsAt = newStartsAt ?? event.startsAt;
      const endsAt = newEndsAt ?? event.endsAt;
      this.validateEventDates({ startsAt, endsAt, timezone: event.timezone } as CreateEventInput);
      const now = new Date().toISOString();
      const postponed = await this.repository.applyOccurrencePostponeTx({
        eventId,
        newStartsAt: startsAt,
        newEndsAt: endsAt,
        actor,
        now,
      });
      await this.recordEvent("avanza.event.postponed", eventId, actor, { status: "postponed" });
      return postponed;
    });
  }

  async archiveEvent(eventId: string, context: ActorContext): Promise<AvanzaEvent> {
    return this.transition(eventId, context, "archived");
  }

  /**
   * Demande de transfert de propriété : seul le propriétaire actuel peut
   * l'initier ; elle ne prend effet qu'à l'acceptation du nouveau
   * propriétaire (acceptOwnershipTransfer). Jamais implicite.
   */
  async transferOwnership(
    eventId: string,
    context: ActorContext,
    newOwner: ActorReference,
  ): Promise<AvanzaEvent> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    assertRegisteredActor(newOwner);
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      if (!actorEquals(event.owner, actor)) {
        throw new ForbiddenEventActionError("Seul le propriétaire peut transférer la propriété.");
      }
      if (event.pendingOwnerTransfer) {
        throw new AvanzaValidationError(
          "Un transfert de propriété est déjà en attente d'acceptation.",
        );
      }
      event.pendingOwnerTransfer = {
        newOwner,
        requestedBy: actor,
        requestedAt: new Date().toISOString(),
      };
      event.updatedAt = new Date().toISOString();
      await this.repository.saveEvent(event);
      await this.audit(actor, "event.transfer_requested", event.id, {
        newOwner: actorKey(newOwner),
      });
      return event;
    });
  }

  /** Acceptation du transfert par le nouveau propriétaire désigné. */
  async acceptOwnershipTransfer(
    eventId: string,
    context: ActorContext,
  ): Promise<AvanzaEvent> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      const pending = event.pendingOwnerTransfer;
      if (!pending) {
        throw new AvanzaValidationError("Aucun transfert de propriété en attente.");
      }
      if (!actorEquals(pending.newOwner, actor)) {
        throw new ForbiddenEventActionError(
          "Seul le nouveau propriétaire désigné peut accepter le transfert.",
        );
      }
      const previousOwner = event.owner;
      event.owner = pending.newOwner;
      event.pendingOwnerTransfer = null;
      if (!event.organizers.some((o) => actorEquals(o, pending.newOwner))) {
        event.organizers = [...event.organizers, pending.newOwner];
      }
      event.updatedAt = new Date().toISOString();
      await this.repository.saveEvent(event);
      await this.recordEvent("avanza.event.owner_transferred", event.id, actor, {
        previousOwner: actorKey(previousOwner),
        newOwner: actorKey(pending.newOwner),
      });
      await this.audit(actor, "event.owner_transferred", event.id, {
        previousOwner: actorKey(previousOwner),
        newOwner: actorKey(pending.newOwner),
      });
      return event;
    });
  }

  private async upsertParticipation(
    eventId: string,
    actor: ActorReference,
  ): Promise<{ participation: Participation; created: boolean }> {
    const existing = await this.repository.getParticipationByActor(eventId, actorKey(actor));
    if (existing) return { participation: existing, created: false };
    const now = new Date().toISOString();
    const participation: Participation = {
      id: crypto.randomUUID(),
      eventId,
      actor,
      intention: "none",
      registration: "none",
      presence: "unknown",
      createdAt: now,
      updatedAt: now,
    };
    await this.repository.saveParticipation(participation);
    return { participation, created: true };
  }

  /** Intention seule : ne réserve aucune place (≠ inscription). */
  async setIntention(
    eventId: string,
    context: ActorContext,
    intention: Intention,
  ): Promise<Participation> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    if (!["none", "interested", "going", "not_interested"].includes(intention)) {
      throw new AvanzaValidationError(`Intention invalide : "${intention}".`);
    }
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      const viewer = await this.viewerRelation(event, actor);
      if (!canViewContent(event.accessPolicy, viewer)) throw new EventNotVisibleError(eventId);
      const { participation } = await this.upsertParticipation(eventId, actor);
      participation.intention = intention;
      participation.updatedAt = new Date().toISOString();
      await this.repository.saveParticipation(participation);
      if (intention === "interested" || intention === "going") {
        await this.recordEvent("avanza.participation.interest_declared", participation.id, actor, {
          eventId,
          intention,
        });
      }
      await this.audit(actor, "participation.intention", eventId, { intention });
      return participation;
    });
  }

  private async confirmedCount(eventId: string): Promise<number> {
    const all = await this.repository.listParticipations(eventId);
    return all.filter((p) => p.registration === "confirmed").length;
  }

  private async promoteFirstWaitlisted(
    event: AvanzaEvent,
    actor: ActorReference,
  ): Promise<void> {
    const all = await this.repository.listParticipations(event.id);
    const waiting = all
      .filter((p) => p.registration === "waitlisted")
      .sort((a, b) => (a.registeredAt ?? a.createdAt).localeCompare(b.registeredAt ?? b.createdAt));
    const first = waiting[0];
    if (!first) return;
    first.registration = "confirmed";
    first.updatedAt = new Date().toISOString();
    await this.repository.saveParticipation(first);
    await this.recordEvent("avanza.participation.promoted", first.id, actor, { eventId: event.id });
    await this.recordEvent("avanza.participation.confirmed", first.id, actor, { eventId: event.id });
    await this.audit(actor, "participation.promoted", event.id, {
      participationId: first.id,
    });
  }

  /**
   * Inscription selon la politique de l'événement. `open` reste soumis à
   * la capacité : place libre → confirmed, sinon waitlisted (FIFO).
   * `upon_validation` → pending, aucun place consommée.
   */
  async register(eventId: string, context: ActorContext): Promise<Participation> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      return this.applyRegistration(event, actor);
    });
  }

  /**
   * Chemin unique d'inscription (register + acceptation d'invitation) :
   * mêmes validations de statut, visibilité, politique et capacité.
   * Prérequis : verrou par événement déjà tenu par l'appelant.
   * L'acceptation d'invitation ne garantit jamais une place.
   */
  private async applyRegistration(
    event: AvanzaEvent,
    actor: ActorReference,
    options: { viaInvitation?: boolean } = {},
  ): Promise<Participation> {
    const eventId = event.id;
    if (event.status !== "published" && event.status !== "ongoing") {
      throw new ForbiddenEventActionError(
        `Inscription impossible : événement au statut "${event.status}".`,
      );
    }
    const viewer = await this.viewerRelation(event, actor);
    if (!canViewContent(event.accessPolicy, viewer) && !options.viaInvitation) {
      throw new EventNotVisibleError(eventId);
    }
    // `viaInvitation` est une preuve interne, jamais contrôlée par le client :
    // seul `respondToInvitation` la transmet, après vérification (sous le
    // verrou par événement) de l'identité de l'invité, du statut pending et
    // de la non-expiration. Elle ouvre l'inscription sur contenu restreint —
    // pas la consultation : le statut participant reste requis ensuite.
    // Le chemin `register` direct ne la reçoit jamais (revue ChatGPT
    // clôture agenda, P1 : pas de droit général déduit d'une invitation).
    const { participation } = await this.upsertParticipation(eventId, actor);
    if (
      participation.registration === "confirmed" ||
      participation.registration === "waitlisted" ||
      participation.registration === "pending"
    ) {
      return participation; // idempotent : déjà inscrit
    }
    const now = new Date().toISOString();
    participation.registeredAt = participation.registeredAt ?? now;
    participation.updatedAt = now;
    if (participation.intention === "none") participation.intention = "going";
    const policy = event.accessPolicy.participationPolicy;
    if (policy === "upon_validation") {
      participation.registration = "pending";
      await this.repository.saveParticipation(participation);
      await this.recordEvent("avanza.participation.registered", participation.id, actor, {
        eventId,
        registration: "pending",
      });
    } else {
      const confirmed = await this.confirmedCount(eventId);
      const hasPlace = event.capacity === null || confirmed < event.capacity;
      participation.registration = hasPlace ? "confirmed" : "waitlisted";
      await this.repository.saveParticipation(participation);
      await this.recordEvent("avanza.participation.registered", participation.id, actor, {
        eventId,
        registration: participation.registration,
      });
      await this.recordEvent(
        hasPlace
          ? "avanza.participation.confirmed"
          : "avanza.participation.waitlisted",
        participation.id,
        actor,
        { eventId },
      );
    }
    await this.audit(actor, "participation.registered", eventId, {
      participationId: participation.id,
      registration: participation.registration,
    });
    return participation;
  }

  /** Confirmation organisateur d'une inscription en attente de validation. */
  async confirmRegistration(
    eventId: string,
    participationId: string,
    context: ActorContext,
  ): Promise<Participation> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      await this.assertOrganizer(event, actor);
      const participation = await this.repository.getParticipation(participationId);
      if (!participation || participation.eventId !== eventId) {
        throw new ParticipationNotFoundError(participationId);
      }
      if (participation.registration !== "pending") {
        throw new AvanzaValidationError(
          `Confirmation impossible depuis le statut "${participation.registration}".`,
        );
      }
      const confirmed = await this.confirmedCount(eventId);
      const hasPlace = event.capacity === null || confirmed < event.capacity;
      participation.registration = hasPlace ? "confirmed" : "waitlisted";
      participation.updatedAt = new Date().toISOString();
      await this.repository.saveParticipation(participation);
      await this.recordEvent(
        hasPlace ? "avanza.participation.confirmed" : "avanza.participation.waitlisted",
        participation.id,
        actor,
        { eventId },
      );
      await this.audit(actor, "participation.confirmed", eventId, { participationId });
      return participation;
    });
  }

  /** Annulation (soi-même ou organisateur) + promotion FIFO atomique si place libérée. */
  async cancelParticipation(
    eventId: string,
    participationId: string,
    context: ActorContext,
  ): Promise<Participation> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      const participation = await this.repository.getParticipation(participationId);
      if (!participation || participation.eventId !== eventId) {
        throw new ParticipationNotFoundError(participationId);
      }
      const isSelf = actorEquals(participation.actor, actor);
      if (!isSelf && !(await this.isOrganizerExtended(event, actor))) {
        throw new ForbiddenEventActionError(
          "Annulation réservée au participant concerné ou à un organisateur.",
        );
      }
      const wasConfirmed = participation.registration === "confirmed";
      participation.registration = "cancelled";
      participation.updatedAt = new Date().toISOString();
      await this.repository.saveParticipation(participation);
      await this.recordEvent("avanza.participation.cancelled", participation.id, actor, { eventId });
      await this.audit(actor, "participation.cancelled", eventId, { participationId });
      // Cascade P4b.2 (D-B6) : retrait des inscriptions de session actives de
      // cet acteur (+ promotions) — avant la promotion d'occurrence, aucun
      // promu session ne peut être calculé sur une participation déjà retirée.
      await this.withdrawActorSessionRegistrations(eventId, participation.actor, actor);
      if (wasConfirmed) await this.promoteFirstWaitlisted(event, actor);
      return participation;
    });
  }

  async markAttendance(
    eventId: string,
    participationId: string,
    context: ActorContext,
    presence: Presence,
  ): Promise<Participation> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    if (!["unknown", "present", "absent", "excused"].includes(presence)) {
      throw new AvanzaValidationError(`Présence invalide : "${presence}".`);
    }
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      await this.assertOrganizer(event, actor);
      const participation = await this.repository.getParticipation(participationId);
      if (!participation || participation.eventId !== eventId) {
        throw new ParticipationNotFoundError(participationId);
      }
      participation.presence = presence;
      participation.updatedAt = new Date().toISOString();
      await this.repository.saveParticipation(participation);
      await this.audit(actor, "participation.attendance", eventId, {
        participationId,
        presence,
      });
      return participation;
    });
  }

  /**
   * Invitation individuelle (Phase 2) : organisateurs uniquement.
   * Le destinataire doit être un type d'acteur enregistré (registre
   * gouverné) ; unicité d'invitation active `pending` par destinataire
   * (recréation idempotente si elle existe déjà).
   */
  async inviteParticipant(
    eventId: string,
    context: ActorContext,
    input: { invitee: ActorReference; message?: string; expiresAt?: string },
  ): Promise<Invitation> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    assertRegisteredActor(input.invitee);
    if (input.expiresAt && Number.isNaN(new Date(input.expiresAt).getTime())) {
      throw new AvanzaValidationError("expiresAt doit être une date ISO valide.");
    }
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      await this.assertOrganizer(event, actor);
      const existing = await this.repository.listInvitations(eventId);
      const pending = existing.find(
        (i) => i.status === "pending" && actorKey(i.invitee) === actorKey(input.invitee),
      );
      if (pending) return pending;
      const now = new Date().toISOString();
      const invitation: Invitation = {
        id: crypto.randomUUID(),
        eventId,
        inviter: actor,
        invitee: input.invitee,
        status: "pending",
        message: input.message,
        expiresAt: input.expiresAt,
        createdAt: now,
        updatedAt: now,
      };
      await this.repository.saveInvitation(invitation);
      await this.recordEvent("avanza.invitation.created", invitation.id, actor, {
        eventId,
        invitee: actorKey(input.invitee),
      });
      await this.audit(actor, "invitation.created", eventId, { invitationId: invitation.id });
      return invitation;
    });
  }

  /**
   * Réponse de l'invité seul. Acceptation = inscription par le chemin
   * unique register (politique/capacité/liste d'attente incluses, jamais
   * de place garantie) ; invitation et participation restent distinctes.
   * Idempotent si déjà acceptée ; déclinée/révoquée/expirée = erreur
   * (jamais réactivable implicitement).
   */
  async respondToInvitation(
    invitationId: string,
    context: ActorContext,
    accept: boolean,
  ): Promise<Invitation> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const probe = await this.repository.getInvitation(invitationId);
    if (!probe) throw new InvitationNotFoundError(invitationId);
    return this.withEventLock(probe.eventId, async () => {
      const invitation = await this.repository.getInvitation(invitationId);
      if (!invitation) throw new InvitationNotFoundError(invitationId);
      if (!actorEquals(invitation.invitee, actor)) {
        throw new ForbiddenEventActionError("Seul l'invité peut répondre à l'invitation.");
      }
      if (invitation.status === "accepted" && accept) return invitation; // idempotent
      if (invitation.status !== "pending") {
        throw new AvanzaValidationError(
          `Invitation non répondable (statut "${invitation.status}").`,
        );
      }
      const now = new Date().toISOString();
      if (invitation.expiresAt && invitation.expiresAt < now) {
        invitation.status = "expired";
        invitation.updatedAt = now;
        await this.repository.saveInvitation(invitation);
        await this.audit(actor, "invitation.expired", invitation.eventId, { invitationId });
        throw new AvanzaValidationError("Invitation expirée.");
      }
      if (!accept) {
        invitation.status = "declined";
        invitation.respondedAt = now;
        invitation.updatedAt = now;
        await this.repository.saveInvitation(invitation);
        await this.recordEvent("avanza.invitation.declined", invitation.id, actor, {
          eventId: invitation.eventId,
        });
        await this.audit(actor, "invitation.declined", invitation.eventId, { invitationId });
        return invitation;
      }
      const event = await this.requireEvent(invitation.eventId);
      // Preuve interne : invité vérifié + pending non expirée (contrôles
      // ci-dessus, sous verrou) — seule porte d'inscription sur contenu restreint.
      await this.applyRegistration(event, actor, { viaInvitation: true });
      invitation.status = "accepted";
      invitation.respondedAt = now;
      invitation.updatedAt = now;
      await this.repository.saveInvitation(invitation);
      await this.recordEvent("avanza.invitation.accepted", invitation.id, actor, {
        eventId: invitation.eventId,
      });
      await this.audit(actor, "invitation.accepted", invitation.eventId, { invitationId });
      return invitation;
    });
  }

  /** Révocation organisateur d'une invitation en attente (idempotente si déjà révoquée). */
  async revokeInvitation(invitationId: string, context: ActorContext): Promise<Invitation> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const probe = await this.repository.getInvitation(invitationId);
    if (!probe) throw new InvitationNotFoundError(invitationId);
    return this.withEventLock(probe.eventId, async () => {
      const invitation = await this.repository.getInvitation(invitationId);
      if (!invitation) throw new InvitationNotFoundError(invitationId);
      const event = await this.requireEvent(invitation.eventId);
      await this.assertOrganizer(event, actor);
      if (invitation.status === "revoked") return invitation;
      if (invitation.status !== "pending") {
        throw new AvanzaValidationError(
          `Révocation impossible (statut "${invitation.status}").`,
        );
      }
      invitation.status = "revoked";
      invitation.updatedAt = new Date().toISOString();
      await this.repository.saveInvitation(invitation);
      await this.recordEvent("avanza.invitation.revoked", invitation.id, actor, {
        eventId: invitation.eventId,
      });
      await this.audit(actor, "invitation.revoked", invitation.eventId, { invitationId });
      return invitation;
    });
  }

  /** Organisateurs : toutes les invitations. Invité : les siennes uniquement. */
  async listInvitations(
    eventId: string,
    actor?: ActorReference | null,
  ): Promise<Invitation[]> {
    const event = await this.requireEvent(eventId);
    const all = await this.repository.listInvitations(eventId);
    if (await this.isOrganizerExtended(event, actor ?? null)) return all;
    if (!actor) {
      throw new ForbiddenEventActionError("Liste des invitations réservée aux organisateurs et invités.");
    }
    return all.filter((i) => actorEquals(i.invitee, actor));
  }

  /** Follow : soumis à discoverability (jamais de contournement par l'UUID). Idempotent. */
  async followEvent(eventId: string, context: ActorContext): Promise<EventFollow> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const event = await this.requireEvent(eventId);
    const viewer = await this.viewerRelation(event, actor);
    if (!canDiscover(event.accessPolicy, viewer)) throw new EventNotVisibleError(eventId);
    const id = `${eventId}:${actorKey(actor)}`;
    const existing = await this.repository.getFollow(eventId, actorKey(actor));
    if (existing) return existing;
    const follow: EventFollow = {
      id,
      eventId,
      actor,
      createdAt: new Date().toISOString(),
    };
    await this.repository.saveFollow(follow);
    await this.recordEvent("avanza.event.followed", eventId, actor, {});
    await this.audit(actor, "event.followed", eventId);
    return follow;
  }

  /** Unfollow explicite (idempotent). Un événement annulé/archivé reste suivi jusqu'ici. */
  async unfollowEvent(eventId: string, context: ActorContext): Promise<boolean> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const existing = await this.repository.getFollow(eventId, actorKey(actor));
    if (!existing) return false;
    await this.repository.deleteFollow(existing.id);
    await this.recordEvent("avanza.event.unfollowed", eventId, actor, {});
    await this.audit(actor, "event.unfollowed", eventId);
    return true;
  }

  async listFollowedEvents(actor: ActorReference): Promise<AvanzaEvent[]> {
    assertRegisteredActor(actor);
    const follows = await this.repository.listFollowsByActor(actorKey(actor));
    const events: AvanzaEvent[] = [];
    for (const follow of follows) {
      const event = await this.repository.getEvent(follow.eventId);
      if (event) events.push(event);
    }
    return events.sort(
      (a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id),
    );
  }

  /**
   * Brouillons de l'organisateur (« Mes brouillons ») : événements `draft`
   * où l'acteur est organisateur (même règle `viewerRelation` que l'agenda
   * et `getEventVisible` — propriétaire, organisateur déclaré ou
   * représentant co-organisateur accepté), sans fenêtre temporelle.
   * Tri stable : startsAt, puis id.
   */
  async listOwnDraftEvents(actor: ActorReference): Promise<AvanzaEvent[]> {
    assertRegisteredActor(actor);
    const events: AvanzaEvent[] = [];
    for (const event of await this.repository.listEvents()) {
      if (event.status !== "draft") continue;
      const viewer = await this.viewerRelation(event, actor);
      if (viewer.isOrganizer) events.push(event);
    }
    return events.sort(
      (a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id),
    );
  }

  /**
   * Inscription du viewer sur un événement (Lot 6b, lecture détail) :
   * sa participation active uniquement (`pending`/`confirmed`/`waitlisted` —
   * même exclusion annulée/rejetée que `viewerRelation` ; une intention
   * seule, `interested`/`going`, n'est pas une inscription). Fail-closed :
   * acteur absent ou sans participation active ⇒ `null` (jamais un statut
   * inventé) ; acteur présent mais non enregistré ⇒ refus (même garde que
   * `listFollowedEvents`/`listOwnDraftEvents`). Lecture de sa propre
   * participation (`getParticipationByActor`, même stockage que
   * `register`/`listParticipants`), aucune autre donnée exposée.
   */
  async getViewerRegistration(
    eventId: string,
    actor?: ActorReference | null,
  ): Promise<ViewerRegistrationSummary | null> {
    if (!actor) return null;
    assertRegisteredActor(actor);
    const participation = await this.repository.getParticipationByActor(
      eventId,
      actorKey(actor),
    );
    if (!participation) return null;
    if (
      participation.registration !== "pending" &&
      participation.registration !== "confirmed" &&
      participation.registration !== "waitlisted"
    ) {
      return null;
    }
    return {
      id: participation.id,
      status: participation.registration,
      intention: participation.intention,
    };
  }

  /**
   * Agenda personnel du viewer (« Mon agenda », lecture seule) : événements
   * où l'acteur est propriétaire, organisateur (y compris co-organisateur
   * accepté), participant (intention ou inscription non annulée/rejetée) ou
   * suiveur — évalués chez le propriétaire par les AccessPolicy, jamais via
   * la découverte publique : un événement `restricted` consultable par le
   * viewer y figure, un événement dont le droit de consultation a été
   * retiré n'y figure plus (même suivi). Statuts retenus : draft
   * (organisateurs uniquement), published, ongoing, postponed ; les
   * événements annulés/terminés/archivés sont exclus (engagement éteint).
   * Fenêtre temporelle bornée (défaut : −24 h → +90 jours), tri startsAt.
   */
  async listViewerAgenda(
    actor: ActorReference,
    query: ViewerAgendaQuery = {},
  ): Promise<ViewerAgendaEntry[]> {
    assertRegisteredActor(actor);
    const nowMs = Date.now();
    const fromMs = query.from ? new Date(query.from).getTime() : nowMs - 24 * 3600_000;
    const toMs = query.to ? new Date(query.to).getTime() : nowMs + 90 * 24 * 3600_000;
    if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
      throw new AvanzaValidationError("Filtres from/to doivent être des dates ISO valides.");
    }
    if (fromMs > toMs) {
      throw new AvanzaValidationError("Fenêtre d'agenda invalide : from postérieur à to.");
    }
    // Même borne que la composition Shell (366 jours) : appliquée ici aussi
    // pour les consommateurs directs de l'API/du service.
    if (toMs - fromMs > 366 * 24 * 3600_000) {
      throw new AvanzaValidationError("Fenêtre d'agenda trop large (366 jours maximum).");
    }
    const key = actorKey(actor);
    const participations = await this.repository.listParticipationsByActor(key);
    const participationByEvent = new Map(participations.map((p) => [p.eventId, p]));
    const follows = await this.repository.listFollowsByActor(key);
    const followedEventIds = new Set(follows.map((f) => f.eventId));

    const entries: ViewerAgendaEntry[] = [];
    for (const event of await this.repository.listEvents()) {
      if (
        event.status !== "draft" &&
        event.status !== "published" &&
        event.status !== "ongoing" &&
        event.status !== "postponed"
      ) {
        continue;
      }
      const startMs = new Date(event.startsAt).getTime();
      if (Number.isNaN(startMs) || startMs < fromMs || startMs > toMs) continue;
      const viewer = await this.viewerRelation(event, actor);
      // Brouillon : organisateurs uniquement (même règle que getEventVisible).
      if (event.status === "draft" && !viewer.isOrganizer) continue;
      if (viewer.isOrganizer) {
        entries.push({
          event,
          relation: actorEquals(event.owner, actor) ? "owner" : "organizer",
        });
        continue;
      }
      // Participant/suiveur : le droit de consultation doit être conservé
      // (contenu organizers_only ou retiré ⇒ absent de l'agenda).
      if (!canViewContent(event.accessPolicy, viewer)) continue;
      if (viewer.isParticipant) {
        const participation =
          participationByEvent.get(event.id) ??
          (await this.repository.getParticipationByActor(event.id, key)) ??
          undefined;
        entries.push({ event, relation: "participant", participation });
        continue;
      }
      if (followedEventIds.has(event.id)) {
        entries.push({ event, relation: "following" });
      }
    }
    return entries.sort(
      (a, b) =>
        a.event.startsAt.localeCompare(b.event.startsAt) || a.event.id.localeCompare(b.event.id),
    );
  }

  /**
   * Empreinte canonique de la commande de création de série (idempotence
   * P4.1) : construite sur les valeurs RÉSOLUES (politique résolue, dates
   * normalisées) pour qu'un rejeu syntaxiquement différent mais
   * sémantiquement identique reste un rejeu, et tout écart réel un conflit.
   */
  private seriesCreationFingerprint(params: {
    rule: CreateSeriesInput["rule"];
    timezone: string;
    firstStartsAt: string;
    durationMinutes: number;
    publishOccurrences: boolean;
    title: string;
    description?: string;
    category: string;
    format: CreateSeriesInput["format"];
    locationText?: string;
    coverImageUrl?: string;
    language?: string;
    capacity: number | null;
    accessPolicy: AccessPolicy;
    owner: ActorReference;
    organizers: ActorReference[];
    profile?: string;
  }): string {
    const canonical = {
      rule: {
        freq: params.rule.freq,
        interval: params.rule.interval,
        byWeekday: params.rule.byWeekday ? [...params.rule.byWeekday].sort((a, b) => a - b) : null,
        until: params.rule.until ? new Date(params.rule.until).toISOString() : null,
        count: params.rule.count ?? null,
      },
      timezone: params.timezone,
      firstStartsAt: new Date(params.firstStartsAt).toISOString(),
      durationMinutes: params.durationMinutes,
      publishOccurrences: params.publishOccurrences,
      defaults: {
        title: params.title,
        description: params.description ?? null,
        category: params.category,
        format: params.format,
        locationText: params.locationText ?? null,
        coverImageUrl: params.coverImageUrl ?? null,
        language: params.language ?? null,
        capacity: params.capacity,
        accessPolicy: params.accessPolicy,
        profile: params.profile ?? null,
        owner: actorKey(params.owner),
        organizers: params.organizers.map(actorKey),
      },
    };
    return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
  }

  /**
   * Rejeu idempotent d'une série déjà persistée (porte P4.1) : même
   * propriétaire + même empreinte ⇒ retour de l'existant sans écriture ni
   * fait émis ; autre propriétaire ⇒ refus générique sans divulgation ;
   * mêmes identifiants mais paramètres divergents ⇒ conflit explicite.
   */
  private async resolveSeriesReplay(
    existing: EventSeries,
    expected: { owner: ActorReference; fingerprint: string },
  ): Promise<CreateSeriesResult> {
    if (!actorEquals(existing.defaults.owner, expected.owner)) {
      throw new ForbiddenEventActionError("Création de série refusée.");
    }
    if (existing.creationFingerprint && existing.creationFingerprint !== expected.fingerprint) {
      throw new SeriesIdempotencyConflictError(existing.id);
    }
    return {
      series: existing,
      occurrences: await this.repository.listOccurrencesBySeries(existing.id),
      replayed: true,
    };
  }

  /**
   * Création d'une série récurrente (Phase 4 P4.1) : expansion bornée en
   * heure murale, matérialisation transactionnelle des occurrences
   * (défauts copiés à la création, quotas indépendants), publication
   * explicite au choix du créateur (défaut draft), faits émis APRÈS commit
   * uniquement (best-effort tracé, jamais avant persistance). Idempotence :
   * `seriesId` client + IDs d'occurrence déterministes ; rejeu concurrent
   * rattrapé par relecture + contrôles ci-dessus. La série n'a ni
   * participation ni capacité propres — chaque occurrence reste un Event.
   */
  async createSeries(
    input: CreateSeriesInput,
    context: ActorContext,
  ): Promise<CreateSeriesResult> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    if (!input.title?.trim()) throw new AvanzaValidationError("title requis.");
    if (!input.category?.trim()) throw new AvanzaValidationError("category requise.");
    if (!["in_person", "online", "hybrid"].includes(input.format)) {
      throw new AvanzaValidationError("format invalide : in_person | online | hybrid.");
    }
    if (
      input.capacity !== undefined &&
      input.capacity !== null &&
      (!Number.isInteger(input.capacity) || input.capacity <= 0)
    ) {
      throw new AvanzaValidationError("capacity doit être un entier > 0 ou null (illimitée).");
    }
    if (!input.timezone?.trim()) {
      throw new AvanzaValidationError(
        "timezone requis pour une série (récurrence en heure murale, jamais de fuseau deviné).",
      );
    }
    assertValidIanaTimezone(input.timezone);
    if (input.seriesId !== undefined && (input.seriesId.trim() === "" || /[/:]/.test(input.seriesId))) {
      throw new AvanzaValidationError(
        "seriesId client invalide : non vide, sans '/' ni ':' (sûreté de routage).",
      );
    }
    const seriesId = input.seriesId?.trim() || crypto.randomUUID();
    const owner = input.owner ?? {
      actorType: actor.representedActor?.actorType ?? actor.actorType,
      actorId: actor.representedActor?.actorId ?? actor.actorId,
    };
    const allowedOwnerKeys = new Set([
      `${actor.actorType}:${actor.actorId}`,
      ...(actor.representedActor
        ? [`${actor.representedActor.actorType}:${actor.representedActor.actorId}`]
        : []),
    ]);
    if (!allowedOwnerKeys.has(`${owner.actorType}:${owner.actorId}`)) {
      throw new AvanzaValidationError(
        "owner doit être l'acteur effectif ou l'acteur représenté délégué.",
      );
    }
    assertRegisteredActor(owner);
    const organizers = input.organizers?.length ? input.organizers : [owner];
    for (const o of organizers) assertRegisteredActor(o);
    const { profile, policy: accessPolicy } = resolveProfiledAccessPolicy(input.profile, input.accessPolicy);
    await this.assertUsableLocationRef(input.locationRef, actor);
    const capacity = input.capacity ?? null;
    const publish = input.publishOccurrences ?? false;
    const slots = expandRecurrence(
      input.rule,
      input.timezone,
      input.firstStartsAt,
      input.durationMinutes,
    );
    const fingerprint = this.seriesCreationFingerprint({
      rule: input.rule,
      timezone: input.timezone,
      firstStartsAt: input.firstStartsAt,
      durationMinutes: input.durationMinutes,
      publishOccurrences: publish,
      title: input.title,
      description: input.description,
      category: input.category,
      format: input.format,
      locationText: input.locationText,
      coverImageUrl: input.coverImageUrl,
      language: input.language,
      capacity,
      accessPolicy,
      owner,
      organizers,
      profile: profile.id,
    });

    return this.withEventLock(seriesId, async () => {
      const existing = await this.repository.getSeries(seriesId);
      if (existing) return this.resolveSeriesReplay(existing, { owner, fingerprint });

      const now = new Date().toISOString();
      const series: EventSeries = {
        id: seriesId,
        status: "active",
        rule: {
          freq: input.rule.freq,
          interval: input.rule.interval,
          ...(input.rule.byWeekday ? { byWeekday: [...input.rule.byWeekday] } : {}),
          ...(input.rule.until ? { until: input.rule.until } : {}),
          ...(input.rule.count !== undefined ? { count: input.rule.count } : {}),
        },
        timezone: input.timezone,
        firstStartsAt: new Date(input.firstStartsAt).toISOString(),
        durationMinutes: input.durationMinutes,
        defaults: {
          title: input.title,
          description: input.description,
          category: input.category,
          format: input.format,
          locationText: input.locationText,
          coverImageUrl: input.coverImageUrl,
          language: input.language,
          capacity,
          accessPolicy,
          owner,
          organizers,
          profile: profile.id,
          locationRef: input.locationRef,
        },
        createdBy: actor,
        createdAt: now,
        updatedAt: now,
        creationFingerprint: fingerprint,
      };
      const occurrences: AvanzaEvent[] = slots.map((slot) => ({
        id: occurrenceIdFor(seriesId, slot.index),
        title: input.title,
        description: input.description,
        category: input.category,
        format: input.format,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        timezone: input.timezone,
        locationText: input.locationText,
        locationRef: input.locationRef,
        coverImageUrl: input.coverImageUrl,
        language: input.language,
        seriesId,
        occurrenceIndex: slot.index,
        createdBy: actor,
        owner,
        organizers,
        status: publish ? "published" : "draft",
        accessPolicy,
        profile: profile.id,
        capacity,
        publishedAt: publish ? now : undefined,
        createdAt: now,
        updatedAt: now,
      }));
      const audits: AuditRecord[] = [
        {
          id: crypto.randomUUID(),
          actor,
          action: "series.created",
          at: now,
          details: { seriesId, occurrenceCount: occurrences.length, published: publish },
        },
        ...occurrences.map((occurrence) => ({
          id: crypto.randomUUID(),
          eventId: occurrence.id,
          actor,
          action: "event.created",
          at: now,
          details: { title: occurrence.title, seriesId },
        })),
      ];

      try {
        await this.repository.saveSeriesWithOccurrences(series, occurrences, audits);
      } catch (err) {
        if (err instanceof SeriesAlreadyExistsError) {
          // Perdant d'une création concurrente (autre instance/processus) :
          // relecture + mêmes contrôles qu'un rejeu explicite, jamais
          // de retour aveugle de l'existant.
          const raced = await this.repository.getSeries(seriesId);
          if (raced) return this.resolveSeriesReplay(raced, { owner, fingerprint });
        }
        throw err;
      }

      // Faits APRÈS commit uniquement (best-effort tracé par recordEvent) :
      // un échec de publication ne remet jamais en cause la persistance.
      await this.recordEvent("avanza.series.created", series.id, actor, {
        occurrenceCount: occurrences.length,
        published: publish,
      });
      for (const occurrence of occurrences) {
        await this.recordEvent("avanza.event.created", occurrence.id, actor, {
          title: occurrence.title,
          seriesId,
        });
        if (publish) {
          await this.recordEvent("avanza.event.published", occurrence.id, actor, { seriesId });
        }
      }
      return { series, occurrences, replayed: false };
    });
  }

  /**
   * Annulation de série (Phase 4 P4.2, D-P4-9) : autorité de SÉRIE distincte
   * de l'autorité des occurrences — seul le propriétaire de série ou un
   * organisateur des défauts de série peut annuler (un transfert de
   * propriété sur une occurrence ne transfère jamais le contrôle de la
   * série, et réciproquement). Effet borné et transactionnel : seules les
   * occurrences futures (`startsAt >= now`) en draft/published/postponed/
   * ongoing passent `cancelled` ; le passé (y compris une occurrence
   * commencée avant `now`, même ongoing), les exceptions déjà annulées et
   * les participations sont préservés. Faits émis après commit uniquement
   * (par occurrence d'abord — le cycle de vie de l'occurrence fait
   * autorité — puis le fait synthétique de série). Rejeu sur série déjà
   * annulée : retour idempotent sans écriture ni fait.
   */
  async cancelSeries(
    seriesId: string,
    context: ActorContext,
  ): Promise<CancelSeriesResult> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    return this.withEventLock(seriesId, async () => {
      const series = await this.repository.getSeries(seriesId);
      if (!series) throw new SeriesNotFoundError(seriesId);
      const isSeriesAuthority =
        actorEquals(series.defaults.owner, actor) ||
        series.defaults.organizers.some((o) => actorEquals(o, actor));
      if (!isSeriesAuthority) {
        throw new ForbiddenEventActionError(
          "Annulation de série réservée au propriétaire ou aux organisateurs de la série.",
        );
      }
      if (series.status === "cancelled") {
        return { series, cancelledOccurrences: [], alreadyCancelled: true };
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const candidates = await this.repository.listOccurrencesBySeries(seriesId);
      const cancelled: AvanzaEvent[] = [];
      for (const candidate of candidates) {
        // Relecture sous verrou par occurrence : une transition concurrente
        // (postpone/cancel individuel) dans ce processus est relue à jour.
        // Limite multi-instances existante de l'architecture (verrous
        // processus) : la transaction borne l'effet, jamais d'état partiel.
        const fresh = await this.withEventLock(candidate.id, async () => {
          const current = await this.repository.getEvent(candidate.id);
          if (!current || current.seriesId !== seriesId) return null;
          if (
            current.status !== "draft" &&
            current.status !== "published" &&
            current.status !== "postponed" &&
            current.status !== "ongoing"
          ) {
            return null;
          }
          if (new Date(current.startsAt).getTime() < nowMs) return null;
          return {
            ...current,
            status: "cancelled" as const,
            cancelledAt: nowIso,
            updatedAt: nowIso,
          };
        });
        if (fresh) cancelled.push(fresh);
      }

      const cancelledSeries: EventSeries = {
        ...series,
        status: "cancelled",
        cancelledAt: nowIso,
        updatedAt: nowIso,
      };
      const audits: AuditRecord[] = [
        {
          id: crypto.randomUUID(),
          actor,
          action: "series.cancelled",
          at: nowIso,
          details: { seriesId, cancelledCount: cancelled.length },
        },
        ...cancelled.map((occurrence) => ({
          id: crypto.randomUUID(),
          eventId: occurrence.id,
          actor,
          action: "event.cancelled",
          at: nowIso,
          details: { seriesId },
        })),
      ];
      const effective = await this.repository.applySeriesCancellation(
        cancelledSeries,
        cancelled,
        audits,
      );

      // Sessions déléguées annulées en cascade : marquage durable release_pending
      // (+ compensation persistée) avant les faits, puis tentative immédiate
      // bornée — un échec laisse la progression visible et reprenable (P4c.3).
      const createdReleases =
        await this.markDelegatedSessionsReleasePending(effective.cancelledSessions, actor);
      await this.processCreatedReleaseCompensations(createdReleases, actor);

      // Faits post-commit sur les seuls effets réels de la transaction :
      // sessions annulées (par occurrence), inscriptions retirées, puis les
      // faits d'occurrence, enfin le fait synthétique de série.
      for (const occurrence of effective.cancelledOccurrences) {
        for (const session of effective.cancelledSessions.filter((s) => s.eventId === occurrence.id)) {
          await this.recordEvent("avanza.session.cancelled", session.id, actor, {
            eventId: occurrence.id,
            cascade: "occurrence_cancelled",
          });
        }
        for (const registration of effective.cancelledRegistrations.filter(
          (r) => r.eventId === occurrence.id,
        )) {
          await this.recordEvent("avanza.session.registration_cancelled", registration.id, actor, {
            sessionId: registration.sessionId,
            eventId: occurrence.id,
            cascade: "occurrence_cancelled",
          });
        }
        await this.recordEvent("avanza.event.cancelled", occurrence.id, actor, { seriesId });
      }
      await this.recordEvent("avanza.series.cancelled", seriesId, actor, {
        cancelledCount: effective.cancelledOccurrences.length,
      });
      return {
        series: cancelledSeries,
        cancelledOccurrences: effective.cancelledOccurrences,
        alreadyCancelled: false,
      };
    });
  }

  /**
   * Lecture d'une série filtrée occurrence par occurrence (P4.3) : une
   * série n'est jamais un passe-droit — chaque occurrence est réévaluée par
   * `getEventVisible` (politiques + statut) pour l'acteur donné. L'autorité
   * de série (propriétaire/organisateurs des défauts) voit tout ; les
   * autres ne voient que leurs occurrences consultables. Aucune occurrence
   * visible et aucune autorité ⇒ `SeriesNotFoundError` générique (ni
   * l'existence ni le contenu de la série ne sont divulgués).
   */
  async getSeriesVisible(
    seriesId: string,
    actor?: ActorReference | null,
  ): Promise<GetSeriesResult> {
    const series = await this.repository.getSeries(seriesId);
    if (!series) throw new SeriesNotFoundError(seriesId);
    const all = await this.repository.listOccurrencesBySeries(seriesId);
    const isSeriesAuthority =
      !!actor &&
      (actorEquals(series.defaults.owner, actor) ||
        series.defaults.organizers.some((o) => actorEquals(o, actor)));
    if (isSeriesAuthority) return { series, occurrences: all };

    const visible: AvanzaEvent[] = [];
    for (const occurrence of all) {
      try {
        visible.push(await this.getEventVisible(occurrence.id, actor ?? null));
      } catch (err) {
        if (err instanceof EventNotVisibleError || err instanceof EventNotFoundError) continue;
        throw err;
      }
    }
    if (visible.length === 0) throw new SeriesNotFoundError(seriesId);
    return { series, occurrences: visible };
  }

  /** Fenêtre d'une session ⊆ fenêtre de l'occurrence (instants ISO comparés). */
  private validateSessionWindow(event: AvanzaEvent, startsAt: string, endsAt: string): void {
    const startMs = new Date(startsAt).getTime();
    const endMs = new Date(endsAt).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
      throw new AvanzaValidationError("startsAt/endsAt de session doivent être des dates ISO valides.");
    }
    if (startMs >= endMs) {
      throw new AvanzaValidationError("endsAt de session doit être strictement postérieur à startsAt.");
    }
    if (startMs < new Date(event.startsAt).getTime() || endMs > new Date(event.endsAt).getTime()) {
      throw new AvanzaValidationError(
        "Session hors fenêtre de l'occurrence (début avant ou fin après l'occurrence).",
      );
    }
  }

  private async requireSession(sessionId: string): Promise<EventSession> {
    const session = await this.repository.getSession(sessionId);
    if (!session) throw new SessionNotFoundError(sessionId);
    return session;
  }

  /**
   * Création d'une session de programme (P4b.1) : organisateur de
   * l'occurrence uniquement (`assertOrganizer` + operationalAccess),
   * fenêtre ⊆ occurrence, intervenants = références du registre gouverné
   * sans aucun droit conféré. Statut draft initial ; capacité interne
   * explicite (`capacityAuthority: "internal"`, aucun couplage Booking).
   * Fait émis après commit uniquement.
   */
  async createSession(
    eventId: string,
    input: CreateSessionInput,
    context: ActorContext,
  ): Promise<EventSession> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      await this.assertOrganizer(event, actor);
      if (!input.title?.trim()) throw new AvanzaValidationError("title requis.");
      await this.assertUsableLocationRef(input.locationRef, actor);
      this.validateSessionWindow(event, input.startsAt, input.endsAt);
      if (
        input.capacity !== undefined &&
        input.capacity !== null &&
        (!Number.isInteger(input.capacity) || input.capacity <= 0)
      ) {
        throw new AvanzaValidationError("capacity de session doit être un entier > 0 ou null (illimitée).");
      }
      const speakers = input.speakers ?? [];
      for (const speaker of speakers) assertRegisteredActor(speaker);
      const now = new Date().toISOString();
      const session: EventSession = {
        id: crypto.randomUUID(),
        eventId,
        title: input.title,
        description: input.description,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        locationText: input.locationText,
        locationRef: input.locationRef,
        speakers,
        capacity: input.capacity ?? null,
        status: "draft",
        capacityAuthority: "internal",
        createdBy: actor,
        createdAt: now,
        updatedAt: now,
      };
      await this.repository.saveSessionWithAudit(session, {
        id: crypto.randomUUID(),
        eventId,
        actor,
        action: "session.created",
        at: now,
        details: { sessionId: session.id, title: session.title },
      });
      await this.recordEvent("avanza.session.created", session.id, actor, {
        eventId,
        title: session.title,
      });
      return session;
    });
  }

  /**
   * Publication d'une session (P4b.1) : organisateur uniquement, et jamais
   * sous une occurrence draft (D-B3) — l'occurrence doit être publiée ou
   * en cours. Fait émis après persistance.
   */
  async publishSession(sessionId: string, context: ActorContext): Promise<EventSession> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const probe = await this.requireSession(sessionId);
    return this.withEventLock(probe.eventId, async () => {
      const session = await this.requireSession(sessionId);
      const event = await this.requireEvent(session.eventId);
      await this.assertOrganizer(event, actor);
      // Phase 4c : session déléguée — la ressource Booking est (re)publiée AVANT
      // la transaction Avenza (le hook d'éligibilité Booking refuse toute
      // réservation tant que la session Avenza n'est pas publiée : fail-closed
      // dans les deux sens). Rejeu sur session déjà publiée + commitment
      // suspended ⇒ complétion idempotente de la publication déléguée.
      if (session.capacityAuthority === "booking") {
        const commitment = await this.repository.getCommitmentBySession(session.id);
        if (!commitment) {
          throw new AvanzaValidationError("Commitment introuvable pour cette session déléguée.");
        }
        if (!this.bookingSessionPort) {
          throw new AvanzaValidationError(
            "Port Booking indisponible sur cet hôte : publication refusée (fail-closed).",
          );
        }
        const port = this.bookingSessionPort;
        const declarePublished = () =>
          port.declareSessionResource({
            providerId: commitment.providerId,
            spaceId: commitment.spaceId,
            sessionId: session.id,
            title: session.title,
            locationText: session.locationText,
            startsAt: session.startsAt,
            endsAt: session.endsAt,
            timezone: event.timezone,
            actorId: actor.actorId,
          });
        if (session.status === "published") {
          if (commitment.status === "suspended") {
            await declarePublished();
            await this.repository.saveCommitment({
              ...commitment,
              status: "active",
              updatedAt: new Date().toISOString(),
            });
          }
          return session;
        }
        if (session.status !== "draft") {
          throw new AvanzaValidationError(`Session non publiable (statut "${session.status}").`);
        }
        await declarePublished();
        let published: EventSession;
        try {
          published = await this.repository.publishSessionTx({
            sessionId,
            actor,
            now: new Date().toISOString(),
          });
        } catch (err) {
          // Rollback best-effort côté Booking : la ressource republiquée est
          // resuspendue (la session reste draft ; rejeu possible).
          try {
            await port.suspendResource(commitment.resourceId, actor.actorId);
          } catch {
            // Ignoré : l'erreur d'origine fait foi pour l'appelant.
          }
          throw err;
        }
        await this.repository.saveCommitment({
          ...commitment,
          status: "active",
          updatedAt: new Date().toISOString(),
        });
        await this.recordEvent("avanza.session.published", session.id, actor, {
          eventId: session.eventId,
        });
        return published;
      }
      // Décision autoritative dans la transaction (verrous occurrence→session,
      // relectures fraîches) ; fait émis après commit seulement.
      const published = await this.repository.publishSessionTx({
        sessionId,
        actor,
        now: new Date().toISOString(),
      });
      await this.recordEvent("avanza.session.published", session.id, actor, {
        eventId: session.eventId,
      });
      return published;
    });
  }

  /** Annulation d'une session (P4b.1) : organisateur uniquement, idempotente. */
  async cancelSession(
    sessionId: string,
    context: ActorContext,
  ): Promise<CancelSessionResult> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const probe = await this.requireSession(sessionId);
    return this.withEventLock(probe.eventId, async () => {
      const session = await this.requireSession(sessionId);
      const event = await this.requireEvent(session.eventId);
      await this.assertOrganizer(event, actor);
      const result = await this.repository.cancelSessionTx({
        sessionId,
        actor,
        now: new Date().toISOString(),
      });
      if (!result.alreadyCancelled && result.session.capacityAuthority === "booking") {
        const created =
          await this.markDelegatedSessionsReleasePending([result.session], actor);
        await this.processCreatedReleaseCompensations(created, actor);
      }
      if (!result.alreadyCancelled) {
        await this.recordEvent("avanza.session.cancelled", session.id, actor, {
          eventId: session.eventId,
        });
      }
      return result;
    });
  }

  /**
   * Replanification d'une session (P4b.1) : organisateur uniquement, dates
   * toujours ⊆ fenêtre courante de l'occurrence (D-B8). Aucun fait de
   * domaine dédié en v1 — tracé par audit uniquement (documenté).
   */
  async rescheduleSession(
    sessionId: string,
    newStartsAt: string,
    newEndsAt: string,
    context: ActorContext,
  ): Promise<EventSession> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const probe = await this.requireSession(sessionId);
    return this.withEventLock(probe.eventId, async () => {
      const session = await this.requireSession(sessionId);
      const event = await this.requireEvent(session.eventId);
      await this.assertOrganizer(event, actor);
      // Garde autoritative dans la transaction (fenêtre fraîche de l'occurrence).
      return this.repository.rescheduleSessionTx({
        sessionId,
        newStartsAt,
        newEndsAt,
        actor,
        now: new Date().toISOString(),
      });
    });
  }

  /**
   * Inscription à une session (P4b.2) : prérequis vérifié DANS la transaction
   * repository (advisory lock PostgreSQL par session ; SQLite = mono-processus
   * documenté) — participation à l'occurrence confirmée exigée, session et
   * occurrence publiées relues autoritativement. Attribution confirmed/
   * waitlisted par comptage atomique ; rejeu actif idempotent. Fait émis
   * après commit uniquement.
   */
  async registerForSession(
    eventId: string,
    sessionId: string,
    context: ActorContext,
  ): Promise<RegisterSessionResult> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const probe = await this.repository.getSession(sessionId);
    if (!probe || probe.eventId !== eventId) throw new SessionNotFoundError(sessionId);
    return this.withEventLock(sessionId, async () => {
      const now = this.nextRegistrationNow();
      const result = await this.repository.registerForSessionTx({
        sessionId,
        actor,
        registrationId: crypto.randomUUID(),
        now,
      });
      if (result.outcome !== "replayed") {
        await this.recordEvent("avanza.session.registered", result.registration.id, actor, {
          sessionId,
          eventId,
          registration: result.registration.registration,
        });
      }
      return { registration: result.registration, replayed: result.outcome === "replayed" };
    });
  }

  /**
   * Annulation d'une inscription de session (P4b.2) : soi-même ou organisateur
   * de l'occurrence ; le `registrationId` doit appartenir à la session de
   * l'URL (404 générique sinon). Promotion du premier waitlisted éligible
   * dans la même transaction ; faits après commit, rejeu sans effet.
   */
  async cancelSessionRegistration(
    eventId: string,
    sessionId: string,
    registrationId: string,
    context: ActorContext,
  ): Promise<CancelSessionRegistrationResult> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const probe = await this.repository.getSessionRegistration(registrationId);
    if (!probe || probe.sessionId !== sessionId || probe.eventId !== eventId) {
      throw new SessionRegistrationNotFoundError(registrationId);
    }
    if (!actorEquals(probe.actor, actor)) {
      const event = await this.requireEvent(eventId);
      await this.assertOrganizer(event, actor);
    }
    return this.withEventLock(sessionId, async () => {
      const now = new Date().toISOString();
      const result = await this.repository.cancelSessionRegistrationTx({
        sessionId,
        registrationId,
        actor,
        now,
      });
      if (!result.alreadyCancelled) {
        await this.recordEvent("avanza.session.registration_cancelled", result.registration.id, actor, {
          sessionId,
          eventId,
        });
        if (result.promoted) {
          await this.recordEvent("avanza.session.promoted", result.promoted.id, actor, {
            sessionId,
            eventId,
            actorKey: actorKey(result.promoted.actor),
          });
        }
      }
      return {
        registration: result.registration,
        alreadyCancelled: result.alreadyCancelled,
        promoted: result.promoted,
      };
    });
  }

  /**
   * Cascade D-B6 : retrait des inscriptions de session actives de l'acteur
   * concerné sur cette occurrence (+ promotions), en une transaction
   * repository ; faits émis après commit. Appelée par cancelParticipation
   * sous le verrou de l'occurrence (ordre d'acquisition : occurrence →
   * sessions triées, jamais inverse).
   */
  private async withdrawActorSessionRegistrations(
    eventId: string,
    participationActor: ActorReference,
    actor: ActorReference,
  ): Promise<void> {
    const now = new Date().toISOString();
    const result = await this.repository.withdrawSessionRegistrationsTx({
      eventId,
      actorKey: actorKey(participationActor),
      actor,
      now,
    });
    for (const withdrawn of result.withdrawn) {
      await this.recordEvent("avanza.session.registration_cancelled", withdrawn.id, actor, {
        sessionId: withdrawn.sessionId,
        eventId,
        cascade: "participation_cancelled",
      });
    }
    for (const promoted of result.promoted) {
      await this.recordEvent("avanza.session.promoted", promoted.id, actor, {
        sessionId: promoted.sessionId,
        eventId,
        actorKey: actorKey(promoted.actor),
      });
    }
    // Cascade déléguée (P4c.3, D-C6) : enregistrements DURABLES créés avant
    // traitement — une panne Booking ne perd jamais l'intention de compenser.
    // Le traitement immédiat est best-effort : un échec reste pending/failed
    // visible et reprenable via runPendingBookingCompensations.
    const commitments = await this.repository.listCommitmentsByEvent(eventId);
    for (const commitment of commitments) {
      if (commitment.status === "released") continue;
      const now = new Date().toISOString();
      const base = {
        kind: "participation_cancel" as const,
        sessionId: commitment.sessionId,
        eventId,
        commitmentId: commitment.id,
        slotId: commitment.slotId,
        actorKey: actorKey(participationActor),
        bookingActorId: participationActor.actorId,
        status: "pending" as const,
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };
      let records: import("../domain/avanza.model.js").BookingCompensation[] = [];
      if (this.bookingSessionPort) {
        try {
          const views = await this.bookingSessionPort.listMySlotReservations({
            slotId: commitment.slotId,
            customerId: participationActor.actorId,
          });
          const mine = views.filter((v) => v.status === "confirmed" || v.status === "held");
          records = mine.map((v) => ({
            ...base,
            id: crypto.randomUUID(),
            bookingReservationId: v.id,
          }));
        } catch {
          records = [{ ...base, id: crypto.randomUUID() }];
        }
      } else {
        records = [{ ...base, id: crypto.randomUUID() }];
      }
      for (const record of records) {
        await this.repository.saveCompensation(record);
        try {
          await this.processParticipationCancel(record, actor);
        } catch {
          // Échec déjà consigné dans l'enregistrement (failed/pending visible).
        }
      }
    }
  }

  /**
   * Éligibilité d'un acteur à réserver une session déléguée (P4c, consommée
   * par le hook Booking au point de réservation via le wiring Shell) :
   * session publiée + occurrence publiée/en cours + participation confirmée.
   * Lecture seule, aucune écriture ; false dans tous les autres cas.
   */
  async checkSessionEligibility(sessionId: string, actorId: string): Promise<boolean> {
    const session = await this.repository.getSession(sessionId);
    if (!session || session.status !== "published") return false;
    const event = await this.repository.getEvent(session.eventId);
    if (!event || (event.status !== "published" && event.status !== "ongoing")) return false;
    const participation = await this.repository.getParticipationByActor(
      event.id,
      `individual:${actorId}`,
    );
    return !!participation && participation.registration === "confirmed";
  }

  /**
   * Marquage durable d'une session déléguée annulée (P4c.1) : commitment en
   * `release_pending` + compensation `session_release` persistée — l'état
   * visible fait foi jusqu'à confirmation Booking (traitement P4c.3, sous HOLD).
   */
  private async markDelegatedSessionsReleasePending(
    sessions: EventSession[],
    actor: ActorReference,
  ): Promise<import("../domain/avanza.model.js").BookingCompensation[]> {
    const created: import("../domain/avanza.model.js").BookingCompensation[] = [];
    for (const session of sessions) {
      if (session.capacityAuthority !== "booking") continue;
      const commitment = await this.repository.getCommitmentBySession(session.id);
      if (!commitment || commitment.status === "released" || commitment.status === "release_pending") {
        continue;
      }
      const now = new Date().toISOString();
      await this.repository.saveCommitment({
        ...commitment,
        status: "release_pending",
        updatedAt: now,
      });
      const compensation: import("../domain/avanza.model.js").BookingCompensation = {
        id: crypto.randomUUID(),
        kind: "session_release",
        sessionId: session.id,
        eventId: session.eventId,
        commitmentId: commitment.id,
        slotId: commitment.slotId,
        actorKey: actorKey(actor),
        status: "pending",
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      };
      await this.repository.saveCompensation(compensation);
      created.push(compensation);
    }
    return created;
  }

  /** Tentative immédiate best-effort des compensations fraîchement créées (jamais bloquante pour l'annulation locale déjà persistée). */
  private async processCreatedReleaseCompensations(
    compensations: import("../domain/avanza.model.js").BookingCompensation[],
    actor: ActorReference,
  ): Promise<void> {
    for (const comp of compensations) {
      try {
        await this.processSessionRelease(comp, actor);
      } catch {
        // La compensation reste pending/failed persistée : reprise via l'endpoint run.
      }
    }
  }

  /**
   * Exécution reprenable d'une compensation `session_release` (P4c.3) :
   * étapes ordonnées suspendre→slot→réservations futures→retirer, progression
   * persistée APRÈS chaque étape réussie (une reprise ne répète jamais une
   * étape déjà marquée), échec ⇒ compensation `failed` avec progression
   * conservée (rejouable via runBookingCompensations). Ne lève jamais.
   */
  private async processSessionRelease(
    comp: import("../domain/avanza.model.js").BookingCompensation,
    actor: ActorReference,
  ): Promise<"done" | "failed"> {
    const fail = async (err: unknown): Promise<"failed"> => {
      const message = err instanceof Error ? err.message : String(err);
      await this.repository.saveCompensation({
        ...comp,
        status: "failed",
        attempts: comp.attempts + 1,
        lastError: message,
        updatedAt: new Date().toISOString(),
      });
      return "failed";
    };
    if (!this.bookingSessionPort) {
      return fail(new Error("Port Booking indisponible sur cet hôte."));
    }
    const commitment = await this.repository.getCommitmentBySession(comp.sessionId);
    if (!commitment) return fail(new Error("Commitment introuvable."));
    if (commitment.status === "released") {
      await this.repository.saveCompensation({
        ...comp,
        status: "done",
        attempts: comp.attempts + 1,
        lastError: undefined,
        updatedAt: new Date().toISOString(),
      });
      return "done";
    }
    const port = this.bookingSessionPort;
    let steps = { ...commitment.releaseSteps };
    const saveSteps = async (patch: Partial<typeof steps>): Promise<void> => {
      steps = { ...steps, ...patch };
      await this.repository.saveCommitment({
        ...commitment,
        releaseSteps: steps,
        updatedAt: new Date().toISOString(),
      });
    };
    try {
      if (!steps.resourceSuspended) {
        await port.suspendResource(commitment.resourceId, commitment.providerId);
        await saveSteps({ resourceSuspended: true });
      }
      if (!steps.slotCancelled) {
        await port.cancelSlot(commitment.slotId, commitment.providerId);
        await saveSteps({ slotCancelled: true });
      }
      if (!steps.reservationsCancelled) {
        const views = await port.listSlotReservationsForProvider({
          providerId: commitment.providerId,
          slotId: commitment.slotId,
          actorId: commitment.providerId,
        });
        for (const view of views) {
          if (view.status === "confirmed" || view.status === "held") {
            await port.cancelReservation(view.id, commitment.providerId);
          }
        }
        await saveSteps({ reservationsCancelled: true });
      }
      if (!steps.resourceWithdrawn) {
        await port.withdrawResource(commitment.resourceId, commitment.providerId);
        await saveSteps({ resourceWithdrawn: true });
      }
      await this.repository.saveCommitment({
        ...commitment,
        status: "released",
        releaseSteps: steps,
        updatedAt: new Date().toISOString(),
      });
      await this.repository.saveCompensation({
        ...comp,
        status: "done",
        attempts: comp.attempts + 1,
        lastError: undefined,
        updatedAt: new Date().toISOString(),
      });
      await this.audit(actor, "booking_compensation.done", comp.eventId, {
        compensationId: comp.id,
        sessionId: comp.sessionId,
        kind: comp.kind,
      });
      return "done";
    } catch (err) {
      return fail(err);
    }
  }

  /** Exécution reprenable d'une compensation `participation_cancel` (P4c.3). Ne lève jamais. */
  private async processParticipationCancel(
    comp: import("../domain/avanza.model.js").BookingCompensation,
    actor: ActorReference,
  ): Promise<"done" | "failed"> {
    const fail = async (err: unknown): Promise<"failed"> => {
      const message = err instanceof Error ? err.message : String(err);
      await this.repository.saveCompensation({
        ...comp,
        status: "failed",
        attempts: comp.attempts + 1,
        lastError: message,
        updatedAt: new Date().toISOString(),
      });
      return "failed";
    };
    if (!this.bookingSessionPort) {
      return fail(new Error("Port Booking indisponible sur cet hôte."));
    }
    if (!comp.slotId || !comp.bookingActorId) {
      return fail(new Error("Compensation participation incomplète (slot/acteur manquants)."));
    }
    const port = this.bookingSessionPort;
    try {
      const views = await port.listMySlotReservations({
        slotId: comp.slotId,
        customerId: comp.bookingActorId,
      });
      const targets = comp.bookingReservationId
        ? views.filter((v) => v.id === comp.bookingReservationId)
        : views.filter((v) => v.status === "confirmed" || v.status === "held");
      for (const target of targets) {
        if (target.status === "confirmed" || target.status === "held") {
          await port.cancelReservation(target.id, comp.bookingActorId);
        }
      }
      await this.repository.saveCompensation({
        ...comp,
        status: "done",
        attempts: comp.attempts + 1,
        lastError: undefined,
        updatedAt: new Date().toISOString(),
      });
      await this.audit(actor, "booking_compensation.done", comp.eventId, {
        compensationId: comp.id,
        sessionId: comp.sessionId,
        kind: comp.kind,
      });
      return "done";
    } catch (err) {
      return fail(err);
    }
  }

  /**
   * Reprise organisée des compensations Booking en attente ou en échec
   * (P4c.3) : traitement FIFO borné, verrou par compensation (les rejeux
   * concurrents ne produisent aucun double effet — chaque étape est
   * idempotente et la progression est persistée entre étapes).
   */
  async runPendingBookingCompensations(
    context: ActorContext,
    limit = 20,
  ): Promise<import("../domain/avanza.model.js").RunCompensationsResult> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const pending = await this.repository.listPendingCommitmentsCompensations(
      Math.max(1, Math.min(100, Math.trunc(limit) || 20)),
    );
    let done = 0;
    let failed = 0;
    for (const comp of pending) {
      const outcome = await this.withEventLock(`booking-compensation:${comp.id}`, async () => {
        const fresh = await this.repository.getCompensation(comp.id);
        if (!fresh || fresh.status === "done") return "skip" as const;
        return fresh.kind === "session_release"
          ? this.processSessionRelease(fresh, actor)
          : this.processParticipationCancel(fresh, actor);
      });
      if (outcome === "done") done += 1;
      else if (outcome === "failed") failed += 1;
    }
    return { processed: done + failed, done, failed };
  }

  /**
   * Délégation d'une session à Booking (P4c.1, D-C1..D-C3) : organisateur de
   * l'occurrence uniquement ; `providerId` EXPLICITE validé par Booking
   * (jamais déduit du propriétaire — l'organisateur n'est pas le fournisseur
   * par construction) ; session brouillon sans aucune inscription interne
   * jamais créée ; capacité Avenza imposée `null` (autorité unique = slot).
   * Ordre : déclaration Booking (upsert versionné) → slot unique réutilisé/
   * créé → suspension (session draft invisible) → transaction locale
   * (session basculée + commitment + audit). Un échec local après les appels
   * Booking laisse une ressource/slot orphelins réutilisables au rejeu
   * (idempotence des deux côtés), jamais de demi-état Avenza.
   */
  async delegateSession(
    sessionId: string,
    input: DelegateSessionInput,
    context: ActorContext,
  ): Promise<DelegateSessionResult> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const probe = await this.requireSession(sessionId);
    return this.withEventLock(probe.eventId, async () => {
      const session = await this.requireSession(sessionId);
      const event = await this.requireEvent(session.eventId);
      await this.assertOrganizer(event, actor);
      if (session.status === "cancelled") {
        throw new AvanzaValidationError("Session annulée non déléguable.");
      }
      if (session.capacityAuthority !== "internal") {
        throw new AvanzaValidationError("Session déjà déléguée à Booking.");
      }
      if (session.status !== "draft") {
        throw new AvanzaValidationError(
          "Délégation seulement sur une session brouillon en v1 (aucune migration d'autorité après publication).",
        );
      }
      const internalRegistrations = await this.repository.listSessionRegistrationsBySession(session.id);
      if (internalRegistrations.length > 0) {
        throw new AvanzaValidationError(
          "Délégation impossible : des inscriptions internes ont déjà été créées pour cette session.",
        );
      }
      if (!input.providerId?.trim()) {
        throw new AvanzaValidationError(
          "providerId explicite requis pour la délégation (jamais déduit du propriétaire).",
        );
      }
      if (!this.bookingSessionPort) {
        throw new AvanzaValidationError(
          "Port Booking indisponible sur cet hôte : délégation refusée (fail-closed).",
        );
      }
      const slotCapacity = session.capacity ?? input.slotCapacity;
      if (slotCapacity === undefined || slotCapacity === null || !Number.isInteger(slotCapacity) || slotCapacity <= 0) {
        throw new AvanzaValidationError(
          "Capacité déléguée requise : entier > 0 (la session interne est illimitée).",
        );
      }
      const port = this.bookingSessionPort;
      const resource = await port.declareSessionResource({
        providerId: input.providerId,
        spaceId: input.spaceId,
        sessionId: session.id,
        title: session.title,
        locationText: session.locationText,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        timezone: event.timezone,
        actorId: actor.actorId,
      });
      const slot = await port.ensureSessionSlot({
        resourceId: resource.resourceId,
        providerId: input.providerId,
        spaceId: input.spaceId,
        serviceName: session.title,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        timezone: event.timezone,
        capacity: slotCapacity,
        actorId: actor.actorId,
      });
      await port.suspendResource(resource.resourceId, actor.actorId);

      const now = new Date().toISOString();
      const updatedSession: EventSession = {
        ...session,
        capacityAuthority: "booking",
        capacity: null,
        updatedAt: now,
      };
      const commitment: EventResourceCommitment = {
        id: crypto.randomUUID(),
        sessionId: session.id,
        eventId: session.eventId,
        resourceId: resource.resourceId,
        slotId: slot.slotId,
        authority: "booking",
        status: "suspended",
        providerId: input.providerId,
        spaceId: input.spaceId,
        releaseSteps: {
          resourceSuspended: true,
          slotCancelled: false,
          reservationsCancelled: false,
          resourceWithdrawn: false,
        },
        createdAt: now,
        updatedAt: now,
      };
      await this.repository.saveDelegationTx(updatedSession, commitment, {
        id: crypto.randomUUID(),
        eventId: session.eventId,
        actor,
        action: "session.delegated",
        at: now,
        details: {
          sessionId: session.id,
          resourceId: resource.resourceId,
          slotId: slot.slotId,
          providerId: input.providerId,
        },
      });
      return { session: updatedSession, commitment };
    });
  }

  /**
   * Lecture des inscriptions d'une session (P4c.2a) : visibilité de
   * l'occurrence d'abord (`getEventVisible`) ; organisateurs étendus ⇒ toutes
   * les inscriptions, autres acteurs ⇒ les leurs uniquement. Mode interne :
   * `SessionRegistration` Avenza. Mode délégué : lecture Booking à la
   * demande via le port (statuts bruts — `held` jamais assimilé à confirmé),
   * aucune écriture locale ; port absent ou Booking en erreur ⇒ erreur
   * explicite, jamais de liste vide simulée (dégradation traitée en P4c.2b).
   */
  async listSessionRegistrations(
    eventId: string,
    sessionId: string,
    actor?: ActorReference | null,
  ): Promise<ListSessionRegistrationsResult> {
    const session = await this.requireSession(sessionId);
    if (session.eventId !== eventId) throw new SessionNotFoundError(sessionId);
    const event = await this.getEventVisible(eventId, actor ?? null);
    const isOrganizer = await this.isOrganizerExtended(event, actor ?? null);

    if (session.capacityAuthority === "internal") {
      const regs = await this.repository.listSessionRegistrationsBySession(sessionId);
      const visible = isOrganizer
        ? regs
        : actor
          ? regs.filter((r) => actorEquals(r.actor, actor))
          : [];
      return {
        session,
        source: "internal",
        registrations: visible.map((r) => ({
          id: r.id,
          actorId: r.actor.actorId,
          status: r.registration,
          createdAt: r.createdAt,
          mine: !!actor && actorEquals(r.actor, actor),
        })),
      };
    }

    const commitment = await this.repository.getCommitmentBySession(sessionId);
    if (!commitment) {
      throw new AvanzaValidationError("Commitment introuvable pour cette session déléguée.");
    }
    if (!this.bookingSessionPort) {
      throw new AvanzaValidationError(
        "Port Booking indisponible sur cet hôte : lecture des inscriptions déléguées impossible (état dégradé explicite).",
      );
    }
    const port = this.bookingSessionPort;
    const rawViews = isOrganizer && actor
      ? await this.withDelegationReadTimeout(() =>
          port.listSlotReservationsForProvider({
            providerId: commitment.providerId,
            slotId: commitment.slotId,
            actorId: actor.actorId,
          }),
        )
      : actor
        ? await this.withDelegationReadTimeout(() =>
            port.listMySlotReservations({ slotId: commitment.slotId, customerId: actor.actorId }),
          )
        : [];
    const views = this.assertValidReservationViews(rawViews);
    return {
      session,
      source: "booking",
      registrations: views.map((v) => ({
        id: v.id,
        actorId: v.customerId,
        status: v.status,
        createdAt: v.createdAt,
        holdExpiresAt: v.holdExpiresAt,
        mine: !!actor && v.customerId === actor.actorId,
      })),
    };
  }

  /**
   * Rapport organisateur d'une occurrence (P5.1, D-P5-7) : calculé à la
   * demande depuis les sources, droits de chaque source conservés, indicateur
   * de complétude par source explicite — un échec délégué dégrade la source
   * concernée sans invalider le reste ni présenter un agrégat complet.
   */
  async getEventReport(eventId: string, context: ActorContext): Promise<import("../domain/avanza.model.js").EventReport> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    const event = await this.requireEvent(eventId);
    if (!(await this.isOrganizerExtended(event, actor))) {
      throw new ForbiddenEventActionError(
        "Rapport réservé aux organisateurs de l'occurrence.",
      );
    }
    return this.buildEventReport(event, actor);
  }

  private async buildEventReport(
    event: AvanzaEvent,
    actor: ActorReference,
  ): Promise<import("../domain/avanza.model.js").EventReport> {
    const sources: import("../domain/avanza.model.js").ReportSourceStatus[] = [];
    const participations = await this.repository.listParticipations(event.id);
    const participationCounts: Record<string, number> = {};
    const presenceCounts: Record<string, number> = {};
    for (const p of participations) {
      participationCounts[p.registration] = (participationCounts[p.registration] ?? 0) + 1;
      presenceCounts[p.presence] = (presenceCounts[p.presence] ?? 0) + 1;
    }
    sources.push({ source: "participations", status: "ok" });

    const sessions = await this.repository.listSessionsByEvent(event.id);
    const sessionEntries: import("../domain/avanza.model.js").EventReportSessionEntry[] = [];
    let delegatedStatus: import("../domain/avanza.model.js").ReportSourceStatus | null = null;
    // Phase 5 P5.3.3 : source paiements séparée (complétude propre) — un
    // échec de comptage des confirmations ne dégrade pas les réservations.
    let paymentStatus: import("../domain/avanza.model.js").ReportSourceStatus | null = null;
    for (const session of sessions) {
      if (session.capacityAuthority === "internal") {
        const regs = await this.repository.listSessionRegistrationsBySession(session.id);
        const counts: Record<string, number> = {};
        for (const r of regs) counts[r.registration] = (counts[r.registration] ?? 0) + 1;
        sessionEntries.push({
          sessionId: session.id,
          title: session.title,
          status: session.status,
          authority: session.capacityAuthority,
          countsByStatus: counts,
        });
        continue;
      }
      // Déléguée : comptage uniquement via le reader Booking (jamais de double comptage).
      const commitment = await this.repository.getCommitmentBySession(session.id);
      if (!commitment) {
        delegatedStatus = { source: "booking-reservations", status: "unavailable", detail: `commitment absent pour ${session.id}` };
        paymentStatus = { source: "booking-payments", status: "unavailable", detail: `commitment absent pour ${session.id}` };
        sessionEntries.push({
          sessionId: session.id,
          title: session.title,
          status: session.status,
          authority: session.capacityAuthority,
          countsByStatus: {},
          paymentConfirmedCount: null,
        });
        continue;
      }
      if (!this.bookingSessionPort) {
        delegatedStatus = { source: "booking-reservations", status: "unavailable", detail: "port Booking indisponible" };
        paymentStatus = { source: "booking-payments", status: "unavailable", detail: "port Booking indisponible" };
        sessionEntries.push({
          sessionId: session.id,
          title: session.title,
          status: session.status,
          authority: session.capacityAuthority,
          countsByStatus: {},
          paymentConfirmedCount: null,
        });
        continue;
      }
      try {
        const views = await this.withDelegationReadTimeout(() =>
          this.bookingSessionPort!.listSlotReservationsForProvider({
            providerId: commitment.providerId,
            slotId: commitment.slotId,
            actorId: actor.actorId,
          }),
        );
        const counts: Record<string, number> = {};
        for (const v of this.assertValidReservationViews(views)) {
          counts[v.status] = (counts[v.status] ?? 0) + 1;
        }
        // P5.3.3 : état de paiement via la seule source Booking (confirmations
        // durables du slot) — absence de capacité ou échec ⇒ null + source
        // booking-payments unavailable, comptages de réservations préservés.
        let paymentConfirmedCount: number | null = null;
        if (this.bookingSessionPort.countPaymentConfirmationsBySlot) {
          try {
            paymentConfirmedCount = await this.withDelegationReadTimeout(() =>
              this.bookingSessionPort!.countPaymentConfirmationsBySlot!({
                slotId: commitment.slotId,
              }),
            );
          } catch (err) {
            paymentStatus = {
              source: "booking-payments",
              status: "unavailable",
              detail: err instanceof Error ? err.message : String(err),
            };
          }
        } else {
          paymentStatus = {
            source: "booking-payments",
            status: "unavailable",
            detail: "lecture des confirmations de paiement absente du port Booking",
          };
        }
        sessionEntries.push({
          sessionId: session.id,
          title: session.title,
          status: session.status,
          authority: session.capacityAuthority,
          countsByStatus: counts,
          paymentConfirmedCount,
        });
      } catch (err) {
        delegatedStatus = {
          source: "booking-reservations",
          status: "unavailable",
          detail: err instanceof Error ? err.message : String(err),
        };
        paymentStatus = {
          source: "booking-payments",
          status: "unavailable",
          detail: "lecture des réservations déléguées indisponible",
        };
        sessionEntries.push({
          sessionId: session.id,
          title: session.title,
          status: session.status,
          authority: session.capacityAuthority,
          countsByStatus: {},
          paymentConfirmedCount: null,
        });
      }
    }
    sources.push({ source: "sessions", status: "ok" });
    if (delegatedStatus) sources.push(delegatedStatus);
    else if (sessions.some((s) => s.capacityAuthority === "booking")) {
      sources.push({ source: "booking-reservations", status: "ok" });
    }
    if (paymentStatus) sources.push(paymentStatus);
    else if (sessions.some((s) => s.capacityAuthority === "booking")) {
      sources.push({ source: "booking-payments", status: "ok" });
    }

    const collaborations = await this.repository.listCollaborations(event.id);
    const collaborationsByStatus: Record<string, number> = {};
    for (const c of collaborations) {
      collaborationsByStatus[c.status] = (collaborationsByStatus[c.status] ?? 0) + 1;
    }
    sources.push({ source: "collaborations", status: "ok" });

    const audits = await this.repository.listAudit(event.id);
    sources.push({ source: "audit", status: "ok" });

    return {
      eventId: event.id,
      profile: event.profile,
      status: event.status,
      participationCounts,
      presenceCounts,
      sessions: sessionEntries,
      collaborationsByStatus,
      auditCount: audits.length,
      sources,
    };
  }

  /**
   * Rapport de série (P5.1) : autorité de série requise (droits vérifiés
   * séparément de ceux des occurrences) ; agrégats + détail par occurrence,
   * complétude par source fusionnée (pire statut gagne).
   */
  async getSeriesReport(
    seriesId: string,
    context: ActorContext,
  ): Promise<import("../domain/avanza.model.js").SeriesReport> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    const series = await this.repository.getSeries(seriesId);
    if (!series) throw new SeriesNotFoundError(seriesId);
    const isAuthority =
      actorEquals(series.defaults.owner, actor) ||
      series.defaults.organizers.some((o) => actorEquals(o, actor));
    if (!isAuthority) {
      throw new ForbiddenEventActionError(
        "Rapport de série réservé au propriétaire ou aux organisateurs de la série.",
      );
    }
    const occurrences = await this.repository.listOccurrencesBySeries(seriesId);
    const occurrencesByStatus: Record<string, number> = {};
    const perOccurrence: import("../domain/avanza.model.js").EventReport[] = [];
    const mergedSources = new Map<string, import("../domain/avanza.model.js").ReportSourceStatus>();
    for (const occurrence of occurrences) {
      occurrencesByStatus[occurrence.status] = (occurrencesByStatus[occurrence.status] ?? 0) + 1;
      const report = await this.buildEventReport(occurrence, actor);
      perOccurrence.push(report);
      for (const src of report.sources) {
        const prev = mergedSources.get(src.source);
        if (!prev || prev.status === "ok") mergedSources.set(src.source, src);
      }
    }
    return {
      seriesId,
      occurrencesByStatus,
      perOccurrence,
      sources: [...mergedSources.values()],
    };
  }

  /**
   * Création d'un lien événement↔incident Solidarity (P5.4, D-P5-4) :
   * organisateur de l'événement uniquement ; existence de l'incident validée
   * via le port Solidarity (fail-closed : port absent, erreur ou incident
   * introuvable ⇒ refus, rien n'est persisté). Rejeu de la même paire ⇒
   * retour idempotent du lien existant. Solidarity reste seul propriétaire
   * de l'incident — aucune donnée d'incident n'est copiée.
   */
  async createIncidentLink(
    eventId: string,
    input: CreateIncidentLinkInput,
    context: ActorContext,
  ): Promise<CreateIncidentLinkResult> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    if (!input.incidentRef?.trim()) {
      throw new AvanzaValidationError("incidentRef requis.");
    }
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      await this.assertOrganizer(event, actor);
      const existing = await this.repository.getIncidentLinkByPair(eventId, input.incidentRef);
      if (existing) return { link: existing, replayed: true };
      if (!this.solidarityIncidentPort) {
        throw new AvanzaValidationError(
          "Port Solidarity indisponible sur cet hôte : création de lien refusée (fail-closed).",
        );
      }
      let exists = false;
      try {
        exists = await this.solidarityIncidentPort.incidentExists(input.incidentRef);
      } catch {
        exists = false;
      }
      if (!exists) {
        throw new AvanzaValidationError(
          "Incident introuvable ou Solidarity indisponible (création refusée, fail-closed).",
        );
      }
      const link: EventIncidentLink = {
        id: crypto.randomUUID(),
        eventId,
        incidentRef: input.incidentRef,
        kind: input.kind,
        createdBy: actor,
        createdAt: new Date().toISOString(),
      };
      await this.repository.saveIncidentLink(link);
      await this.audit(actor, "incident.linked", eventId, {
        linkId: link.id,
        incidentRef: link.incidentRef,
      });
      return { link, replayed: false };
    });
  }

  /**
   * Lecture des liens incident d'un événement (P5.4) : gate de visibilité de
   * l'événement d'abord ; chaque référence est résolue via le port — une
   * référence morte/indisponible est signalée `resolved:false` (historique
   * conservé, jamais purgé), jamais assimilée à une absence initiale.
   */
  async listIncidentLinks(
    eventId: string,
    actor?: ActorReference | null,
  ): Promise<ListIncidentLinksResult> {
    await this.getEventVisible(eventId, actor ?? null);
    const links = await this.repository.listIncidentLinksByEvent(eventId);
    if (!this.solidarityIncidentPort) {
      return {
        links: links.map((link) => ({ link, resolved: false })),
        degraded: links.length > 0,
      };
    }
    const port = this.solidarityIncidentPort;
    let degraded = false;
    const views: ListIncidentLinksResult["links"] = [];
    for (const link of links) {
      try {
        views.push({ link, resolved: await port.incidentExists(link.incidentRef) });
      } catch {
        degraded = true;
        views.push({ link, resolved: false });
      }
    }
    return { links: views, degraded };
  }

  /** Désassociation d'un incident (P5.4) : organisateur uniquement, scope vérifié. */
  async unlinkIncidentLink(
    eventId: string,
    linkId: string,
    context: ActorContext,
  ): Promise<void> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      await this.assertOrganizer(event, actor);
      const link = await this.repository.getIncidentLink(linkId);
      if (!link || link.eventId !== eventId) throw new IncidentLinkNotFoundError(linkId);
      await this.repository.deleteIncidentLink(linkId);
      await this.audit(actor, "incident.unlinked", eventId, {
        linkId,
        incidentRef: link.incidentRef,
      });
    });
  }

  /**
   * Lecture des sessions d'une occurrence (P4b.1) : la visibilité de
   * l'occurrence fait foi (`getEventVisible` d'abord — jamais de contournement) ;
   * les organisateurs étendus voient tous les statuts, les autres seulement
   * les sessions publiées.
   */
  async listSessionsVisible(
    eventId: string,
    actor?: ActorReference | null,
  ): Promise<EventSession[]> {
    const event = await this.getEventVisible(eventId, actor ?? null);
    const sessions = await this.repository.listSessionsByEvent(eventId);
    if (await this.isOrganizerExtended(event, actor ?? null)) return sessions;
    return sessions.filter((s) => s.status === "published");
  }

  /**
   * Publications sociales de l'événement, lues chez Solara via le port
   * injecté (aucune copie locale). Visibilité = contenu de l'événement.
   */
  async listEventPublications(
    eventId: string,
    actor?: ActorReference | null,
  ): Promise<readonly unknown[]> {
    await this.getEventVisible(eventId, actor);
    return this.publicationReader.listPublicationsForEvent(eventId);
  }

  /**
   * Publication d'une annonce officielle chez Solara (P5.5, D-P5-5) :
   * organisateur uniquement (délégation vérifiée si acteur représenté),
   * événement published|ongoing, contenu 1..5000 caractères. Le post est
   * créé chez Solara AVANT l'audit Avenza ; si l'audit échoue ensuite, le
   * postId est remonté dans AnnouncementAuditError (fenêtre post-sans-audit
   * documentée §9 — réconciliation par métadonnées Solara, aucune atomicité
   * distribuée prétendue). Port absent ⇒ refus 503 fail-closed.
   */
  async publishOfficialAnnouncement(
    eventId: string,
    input: { content: string },
    context: ActorContext,
  ): Promise<{ postId: string }> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const content = input.content?.trim() ?? "";
    if (!content) {
      throw new AvanzaValidationError("content requis (annonce vide refusée).");
    }
    if (content.length > 5000) {
      throw new AvanzaValidationError("content dépasse 5000 caractères.");
    }
    const event = await this.requireEvent(eventId);
    await this.assertOrganizer(event, actor);
    if (event.status !== "published" && event.status !== "ongoing") {
      throw new AvanzaValidationError(
        "Annonce officielle réservée aux événements publiés ou en cours.",
      );
    }
    if (!this.solaraAnnouncementPort) {
      throw new SolaraUnavailableError(
        "Port d'annonces Solara indisponible sur cet hôte (fail-closed).",
      );
    }
    const { postId } = await this.solaraAnnouncementPort.publishEventAnnouncement({
      eventId,
      eventDate: event.startsAt,
      actor,
      content,
    });
    try {
      await this.audit(actor, "announcement.published", eventId, { postId });
    } catch (err) {
      throw new AnnouncementAuditError(postId, err);
    }
    return { postId };
  }

  /**
   * Vérifie qu'un acteur peut représenter/agir pour un Space dans une
   * collaboration : cas représenté = délégation vérifiée (fail-closed) +
   * appartenance active vérifiée par SpaceMembershipReader ; cas acteur
   * Space direct = contexte authentifié acting-as (confiance du Gateway,
   * documentée). Aucun droit n'est inféré d'une simple déclaration.
   */
  private async assertSpaceRepresentative(
    actor: ActorReference,
    space: ActorReference,
    options?: { requireMembershipReader?: boolean },
  ): Promise<void> {
    assertRegisteredActor(actor);
    const represented = actor.representedActor;
    const isRepresented =
      !!represented &&
      represented.actorType === space.actorType &&
      represented.actorId === space.actorId;
    if (isRepresented) {
      await this.assertDelegation(actor);
      await this.assertActiveMembership(space, actor.actorId);
      return;
    }
    if (actorEquals(actor, space)) {
      // Acteur Space direct : contexte acting-as authentifié établi par le
      // Gateway/Spaces (frontière de confiance documentée) ; le lecteur
      // d'appartenance vérifie les représentants individuels déclarés.
      void options;
      return;
    }
    throw new ForbiddenEventActionError(
      "Acteur non habilité à représenter ce Space dans une collaboration.",
    );
  }

  private async assertActiveMembership(
    space: ActorReference,
    subjectId: string,
  ): Promise<void> {
    const reader = this.options.spaceMembershipReader;
    if (!reader) {
      throw new ForbiddenEventActionError(
        "SpaceMembershipReader requis (fail-closed) : appartenance Space non vérifiable.",
      );
    }
    const result = await reader.checkMembership({ spaceId: space.actorId, subjectId });
    if (result.state !== "active") {
      throw new ForbiddenEventActionError(
        `Appartenance Space non active pour ${subjectId} (état : ${result.state}).`,
      );
    }
  }

  /** Chaque représentant déclaré doit être un acteur enregistré ET membre actif vérifié. */
  private async assertRepresentativesVerified(
    space: ActorReference,
    representatives: readonly ActorReference[],
  ): Promise<void> {
    for (const representative of representatives) {
      assertRegisteredActor(representative);
      if (
        representative.representedActor &&
        !(
          representative.representedActor.actorType === space.actorType &&
          representative.representedActor.actorId === space.actorId
        )
      ) {
        throw new AvanzaValidationError(
          "Un représentant ne peut représenter que le Space de la collaboration.",
        );
      }
      await this.assertActiveMembership(space, representative.actorId);
    }
  }

  private static isActiveCollaboration(c: SpaceCollaboration): boolean {
    return (
      c.status === "pending_invitation" ||
      c.status === "pending_request" ||
      c.status === "accepted"
    );
  }

  private validateCollaborationKind(kind: CollaborationKind): void {
    if (kind !== "co_organizer" && kind !== "partner") {
      throw new AvanzaValidationError('kind invalide : "co_organizer" | "partner".');
    }
  }

  /** Invitation d'un Space par l'organisateur (-> pending_invitation). Idempotente si active déjà. */
  async inviteSpace(
    eventId: string,
    context: ActorContext,
    input: { space: ActorReference; kind: CollaborationKind },
  ): Promise<SpaceCollaboration> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    assertRegisteredActor(input.space);
    this.validateCollaborationKind(input.kind);
    if (input.space.actorType !== "space") {
      throw new AvanzaValidationError('Le Space invité doit être un acteur de type "space".');
    }
    return this.withEventLock(eventId, async () => {
      const event = await this.requireEvent(eventId);
      await this.assertOrganizer(event, actor);
      const existing = (await this.repository.listCollaborations(eventId)).find(
        (c) => actorEquals(c.space, input.space) && AvanzaService.isActiveCollaboration(c),
      );
      if (existing) return existing;
      const now = new Date().toISOString();
      const collaboration: SpaceCollaboration = {
        id: crypto.randomUUID(),
        eventId,
        space: input.space,
        kind: input.kind,
        status: "pending_invitation",
        invitedBy: actor,
        representatives: [],
        createdAt: now,
        updatedAt: now,
      };
      await this.repository.saveCollaboration(collaboration);
      await this.recordEvent("avanza.collaboration.invited", collaboration.id, actor, {
        eventId,
        space: actorKey(input.space),
        kind: input.kind,
      });
      await this.audit(actor, "collaboration.invited", eventId, { collaborationId: collaboration.id });
      return collaboration;
    });
  }

  /** Demande spontanée d'un Space (-> pending_request). Aucun droit avant acceptation. */
  async requestCollaboration(
    eventId: string,
    context: ActorContext,
    input: { space: ActorReference; kind: CollaborationKind },
  ): Promise<SpaceCollaboration> {
    const actor = context.actor;
    assertRegisteredActor(input.space);
    this.validateCollaborationKind(input.kind);
    if (input.space.actorType !== "space") {
      throw new AvanzaValidationError('Le Space demandeur doit être un acteur de type "space".');
    }
    await this.assertSpaceRepresentative(actor, input.space, { requireMembershipReader: true });
    return this.withEventLock(eventId, async () => {
      await this.requireEvent(eventId);
      const existing = (await this.repository.listCollaborations(eventId)).find(
        (c) => actorEquals(c.space, input.space) && AvanzaService.isActiveCollaboration(c),
      );
      if (existing) return existing;
      const now = new Date().toISOString();
      const collaboration: SpaceCollaboration = {
        id: crypto.randomUUID(),
        eventId,
        space: input.space,
        kind: input.kind,
        status: "pending_request",
        requestedBy: actor,
        representatives: [],
        createdAt: now,
        updatedAt: now,
      };
      await this.repository.saveCollaboration(collaboration);
      await this.recordEvent("avanza.collaboration.requested", collaboration.id, actor, {
        eventId,
        space: actorKey(input.space),
        kind: input.kind,
      });
      await this.audit(actor, "collaboration.requested", eventId, { collaborationId: collaboration.id });
      return collaboration;
    });
  }

  /**
   * Réponse du Space par représentant habilité vérifié uniquement.
   * Acceptation : représentants déclarés vérifiés membre par membre
   * (SpaceMembershipReader, fail-closed). Idempotente si déjà acceptée.
   */
  async respondToCollaboration(
    collaborationId: string,
    context: ActorContext,
    accept: boolean,
    representatives?: readonly ActorReference[],
  ): Promise<SpaceCollaboration> {
    const actor = context.actor;
    const probe = await this.repository.getCollaboration(collaborationId);
    if (!probe) throw new CollaborationNotFoundError(collaborationId);
    return this.withEventLock(probe.eventId, async () => {
      const collaboration = await this.repository.getCollaboration(collaborationId);
      if (!collaboration) throw new CollaborationNotFoundError(collaborationId);
      await this.assertSpaceRepresentative(actor, collaboration.space, {
        requireMembershipReader: true,
      });
      if (collaboration.status === "accepted" && accept) return collaboration;
      if (collaboration.status !== "pending_invitation" && collaboration.status !== "pending_request") {
        throw new AvanzaValidationError(
          `Collaboration non répondable (statut "${collaboration.status}").`,
        );
      }
      const now = new Date().toISOString();
      if (!accept) {
        collaboration.status = "declined";
        collaboration.respondedAt = now;
        collaboration.updatedAt = now;
        await this.repository.saveCollaboration(collaboration);
        await this.recordEvent("avanza.collaboration.declined", collaboration.id, actor, {
          eventId: collaboration.eventId,
        });
        await this.audit(actor, "collaboration.declined", collaboration.eventId, { collaborationId });
        return collaboration;
      }
      const declared =
        representatives && representatives.length > 0
          ? representatives
          : actor.representedActor
            ? [{ actorType: actor.actorType, actorId: actor.actorId }]
            : [];
      if (declared.length === 0) {
        throw new AvanzaValidationError(
          "Au moins un représentant vérifié doit être déclaré à l'acceptation.",
        );
      }
      await this.assertRepresentativesVerified(collaboration.space, declared);
      collaboration.status = "accepted";
      collaboration.respondedAt = now;
      collaboration.updatedAt = now;
      collaboration.representatives = declared.map((r) => ({ ...r }));
      await this.repository.saveCollaboration(collaboration);
      await this.recordEvent("avanza.collaboration.accepted", collaboration.id, actor, {
        eventId: collaboration.eventId,
        kind: collaboration.kind,
      });
      for (const representative of declared) {
        await this.recordEvent("avanza.collaboration.representative_added", collaboration.id, actor, {
          eventId: collaboration.eventId,
          representative: actorKey(representative),
        });
      }
      await this.audit(actor, "collaboration.accepted", collaboration.eventId, { collaborationId });
      return collaboration;
    });
  }

  /** Révocation organisateur (pending ou acceptée). Idempotente si déjà révoquée. */
  async revokeCollaboration(collaborationId: string, context: ActorContext): Promise<SpaceCollaboration> {
    const actor = context.actor;
    assertRegisteredActor(actor);
    await this.assertDelegation(actor);
    const probe = await this.repository.getCollaboration(collaborationId);
    if (!probe) throw new CollaborationNotFoundError(collaborationId);
    return this.withEventLock(probe.eventId, async () => {
      const collaboration = await this.repository.getCollaboration(collaborationId);
      if (!collaboration) throw new CollaborationNotFoundError(collaborationId);
      const event = await this.requireEvent(collaboration.eventId);
      await this.assertOrganizer(event, actor);
      if (collaboration.status === "revoked") return collaboration;
      if (collaboration.status === "declined") {
        throw new AvanzaValidationError("Collaboration déjà déclinée : révocation impossible.");
      }
      collaboration.status = "revoked";
      collaboration.updatedAt = new Date().toISOString();
      await this.repository.saveCollaboration(collaboration);
      await this.recordEvent("avanza.collaboration.revoked", collaboration.id, actor, {
        eventId: collaboration.eventId,
      });
      await this.audit(actor, "collaboration.revoked", collaboration.eventId, { collaborationId });
      return collaboration;
    });
  }

  private async assertCanManageRepresentatives(
    collaboration: SpaceCollaboration,
    actor: ActorReference,
  ): Promise<void> {
    const event = await this.requireEvent(collaboration.eventId);
    if (await this.isOrganizerExtended(event, actor)) return;
    await this.assertSpaceRepresentative(actor, collaboration.space, {
      requireMembershipReader: true,
    });
  }

  /** Ajout d'un représentant vérifié (organisateur, ou représentant habilité du Space). */
  async addRepresentative(
    collaborationId: string,
    context: ActorContext,
    representative: ActorReference,
  ): Promise<SpaceCollaboration> {
    const actor = context.actor;
    const probe = await this.repository.getCollaboration(collaborationId);
    if (!probe) throw new CollaborationNotFoundError(collaborationId);
    return this.withEventLock(probe.eventId, async () => {
      const collaboration = await this.repository.getCollaboration(collaborationId);
      if (!collaboration) throw new CollaborationNotFoundError(collaborationId);
      await this.assertCanManageRepresentatives(collaboration, actor);
      if (collaboration.status !== "accepted") {
        throw new AvanzaValidationError(
          `Représentants gérables uniquement sur collaboration acceptée (statut "${collaboration.status}").`,
        );
      }
      await this.assertRepresentativesVerified(collaboration.space, [representative]);
      if (collaboration.representatives.some((r) => actorEquals(r, representative))) {
        return collaboration;
      }
      collaboration.representatives = [...collaboration.representatives, { ...representative }];
      collaboration.updatedAt = new Date().toISOString();
      await this.repository.saveCollaboration(collaboration);
      await this.recordEvent("avanza.collaboration.representative_added", collaboration.id, actor, {
        eventId: collaboration.eventId,
        representative: actorKey(representative),
      });
      await this.audit(actor, "collaboration.representative_added", collaboration.eventId, {
        collaborationId,
        representative: actorKey(representative),
      });
      return collaboration;
    });
  }

  /** Retrait immédiat des droits effectifs (historique des actions conservé). */
  async removeRepresentative(
    collaborationId: string,
    context: ActorContext,
    representativeKey: string,
  ): Promise<SpaceCollaboration> {
    const actor = context.actor;
    const probe = await this.repository.getCollaboration(collaborationId);
    if (!probe) throw new CollaborationNotFoundError(collaborationId);
    return this.withEventLock(probe.eventId, async () => {
      const collaboration = await this.repository.getCollaboration(collaborationId);
      if (!collaboration) throw new CollaborationNotFoundError(collaborationId);
      await this.assertCanManageRepresentatives(collaboration, actor);
      const before = collaboration.representatives.length;
      collaboration.representatives = collaboration.representatives.filter(
        (r) => actorKey(r) !== representativeKey,
      );
      if (collaboration.representatives.length === before) return collaboration;
      collaboration.updatedAt = new Date().toISOString();
      await this.repository.saveCollaboration(collaboration);
      await this.recordEvent("avanza.collaboration.representative_removed", collaboration.id, actor, {
        eventId: collaboration.eventId,
        representative: representativeKey,
      });
      await this.audit(actor, "collaboration.representative_removed", collaboration.eventId, {
        collaborationId,
        representative: representativeKey,
      });
      return collaboration;
    });
  }

  /** Organisateurs : toutes les collaborations. Space partie : la sienne. */
  async listCollaborations(
    eventId: string,
    actor?: ActorReference | null,
  ): Promise<SpaceCollaboration[]> {
    const event = await this.requireEvent(eventId);
    const all = await this.repository.listCollaborations(eventId);
    if (await this.isOrganizerExtended(event, actor ?? null)) return all;
    if (!actor) return [];
    return all.filter((c) => AvanzaService.matchesSpace(actor, c.space));
  }

  async listParticipants(
    eventId: string,
    actor?: ActorReference | null,
  ): Promise<Participation[]> {
    const event = await this.requireEvent(eventId);
    const viewer = await this.viewerRelation(event, actor);
    if (!canSeeGuestList(event.accessPolicy, viewer)) {
      throw new ForbiddenEventActionError(
        "Liste des participants non visible selon la politique de l'événement.",
      );
    }
    const all = await this.repository.listParticipations(eventId);
    return all.filter((p) => p.registration !== "none" || p.intention !== "none");
  }
}
