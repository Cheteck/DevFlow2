import type { AvanzaRepository } from "../application/ports/avanza-repository.port.js";
import type {
  AuditRecord,
  AvanzaEvent,
  BookingCompensation,
  EventFollow,
  EventResourceCommitment,
  EventSeries,
  EventIncidentLink,
  EventSession,
  Invitation,
  Participation,
  SessionRegistration,
  SpaceCollaboration,
} from "../domain/avanza.model.js";
import { actorKey } from "../domain/avanza.model.js";
import {
  AvanzaValidationError,
  EventNotFoundError,
  ForbiddenEventActionError,
  SeriesAlreadyExistsError,
  SeriesNotFoundError,
  SessionAlreadyExistsError,
  SessionNotFoundError,
  SessionRegistrationNotFoundError,
} from "../domain/avanza.errors.js";
import { assertEventTransition } from "../domain/event-lifecycle.js";

/**
 * Repository mémoire (tests, développement sans base, fallback explicite).
 * Les objets sont clonés aux frontières pour éviter les mutations partagées.
 * Ne constitue pas une garantie de concurrence multi-instances :
 * la persistance PostgreSQL + transaction reste la voie de production.
 */
export class InMemoryAvanzaRepository implements AvanzaRepository {
  private events = new Map<string, AvanzaEvent>();
  private participations = new Map<string, Participation>();
  private invitations = new Map<string, Invitation>();
  private follows = new Map<string, EventFollow>();
  private collaborations = new Map<string, SpaceCollaboration>();
  private series = new Map<string, EventSeries>();
  private sessions = new Map<string, EventSession>();
  private sessionRegistrations = new Map<string, SessionRegistration>();
  private commitmentsBySession = new Map<string, EventResourceCommitment>();
  private incidentLinks = new Map<string, EventIncidentLink>();
  private compensations = new Map<string, BookingCompensation>();
  private audit: AuditRecord[] = [];

  async saveEvent(event: AvanzaEvent): Promise<void> {
    this.events.set(event.id, structuredClone(event));
  }

  async getEvent(id: string): Promise<AvanzaEvent | null> {
    const found = this.events.get(id);
    return found ? structuredClone(found) : null;
  }

  async listEvents(): Promise<AvanzaEvent[]> {
    return [...this.events.values()].map((e) => structuredClone(e));
  }

  async saveParticipation(participation: Participation): Promise<void> {
    this.participations.set(participation.id, structuredClone(participation));
  }

  async getParticipation(id: string): Promise<Participation | null> {
    const found = this.participations.get(id);
    return found ? structuredClone(found) : null;
  }

  async getParticipationByActor(eventId: string, key: string): Promise<Participation | null> {
    for (const p of this.participations.values()) {
      if (p.eventId === eventId && actorKey(p.actor) === key) {
        return structuredClone(p);
      }
    }
    return null;
  }

  async listParticipations(eventId: string): Promise<Participation[]> {
    return [...this.participations.values()]
      .filter((p) => p.eventId === eventId)
      .map((p) => structuredClone(p));
  }

  async listParticipationsByActor(key: string): Promise<Participation[]> {
    return [...this.participations.values()]
      .filter((p) => actorKey(p.actor) === key)
      .map((p) => structuredClone(p));
  }

  async appendAudit(record: AuditRecord): Promise<void> {
    this.audit.push(structuredClone(record));
  }

  async listAudit(eventId: string): Promise<AuditRecord[]> {
    return this.audit.filter((a) => a.eventId === eventId).map((a) => structuredClone(a));
  }

  async saveInvitation(invitation: Invitation): Promise<void> {
    this.invitations.set(invitation.id, structuredClone(invitation));
  }

  async getInvitation(id: string): Promise<Invitation | null> {
    const found = this.invitations.get(id);
    return found ? structuredClone(found) : null;
  }

  async listInvitations(eventId: string): Promise<Invitation[]> {
    return [...this.invitations.values()]
      .filter((i) => i.eventId === eventId)
      .map((i) => structuredClone(i));
  }

  async saveCollaboration(collaboration: SpaceCollaboration): Promise<void> {
    this.collaborations.set(collaboration.id, structuredClone(collaboration));
  }

  async getCollaboration(id: string): Promise<SpaceCollaboration | null> {
    const found = this.collaborations.get(id);
    return found ? structuredClone(found) : null;
  }

  async listCollaborations(eventId: string): Promise<SpaceCollaboration[]> {
    return [...this.collaborations.values()]
      .filter((c) => c.eventId === eventId)
      .map((c) => structuredClone(c));
  }

  async saveSeriesWithOccurrences(
    series: EventSeries,
    occurrences: AvanzaEvent[],
    audits: AuditRecord[],
  ): Promise<void> {
    // Atomicité par validation préalable complète : tout conflit d'unicité
    // (série, occurrence du lot ou préexistante) rejette le lot entier sans
    // écrire quoi que ce soit — jamais de série partiellement matérialisée.
    if (this.series.has(series.id)) throw new SeriesAlreadyExistsError(series.id);
    const batchIds = new Set<string>();
    for (const occurrence of occurrences) {
      if (batchIds.has(occurrence.id) || this.events.has(occurrence.id)) {
        throw new SeriesAlreadyExistsError(occurrence.id);
      }
      batchIds.add(occurrence.id);
    }
    this.series.set(series.id, structuredClone(series));
    for (const occurrence of occurrences) {
      this.events.set(occurrence.id, structuredClone(occurrence));
    }
    for (const audit of audits) this.audit.push(structuredClone(audit));
  }

  /** Cascade mémoire synchrone (miroir ORM) : occurrences triées, sessions triées, audits des seuls effets. */
  private cascadeCancelOccurrencesInMemory(args: {
    snapshots: AvanzaEvent[];
    actor: SessionRegistration["actor"];
    now: string;
  }): {
    cancelledOccurrences: AvanzaEvent[];
    cancelledSessions: EventSession[];
    cancelledRegistrations: SessionRegistration[];
  } {
    const sorted = [...args.snapshots].sort(
      (a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id),
    );
    const effectiveOccurrences: AvanzaEvent[] = [];
    const cancelledSessions: EventSession[] = [];
    const cancelledRegistrations: SessionRegistration[] = [];
    for (const snapshot of sorted) {
      const fresh = this.events.get(snapshot.id);
      if (!fresh) throw new EventNotFoundError(snapshot.id);
      const sessions = [...this.sessions.values()]
        .filter((s) => s.eventId === snapshot.id)
        .sort((a, b) => a.id.localeCompare(b.id));
      for (const session of sessions) {
        if (session.status === "cancelled") continue;
        const cancelledSession: EventSession = {
          ...structuredClone(session),
          status: "cancelled",
          cancelledAt: args.now,
          updatedAt: args.now,
        };
        this.sessions.set(cancelledSession.id, structuredClone(cancelledSession));
        this.audit.push({
          id: `audit-${cancelledSession.id}-${args.now}`,
          eventId: snapshot.id,
          actor: args.actor,
          action: "session.cancelled",
          at: args.now,
          details: { sessionId: cancelledSession.id, cascade: "occurrence_cancelled" },
        });
        cancelledSessions.push(cancelledSession);
        for (const reg of [...this.sessionRegistrations.values()].filter(
          (r) => r.sessionId === session.id && r.registration !== "cancelled",
        )) {
          const cancelledReg: SessionRegistration = {
            ...structuredClone(reg),
            registration: "cancelled",
            cancelledAt: args.now,
            updatedAt: args.now,
          };
          this.sessionRegistrations.set(cancelledReg.id, structuredClone(cancelledReg));
          this.audit.push({
            id: `audit-${cancelledReg.id}-${args.now}`,
            eventId: snapshot.id,
            actor: args.actor,
            action: "session.registration_cancelled",
            at: args.now,
            details: { sessionId: session.id, registrationId: reg.id, cascade: "occurrence_cancelled" },
          });
          cancelledRegistrations.push(cancelledReg);
        }
      }
      if (fresh.status !== "cancelled") {
        this.events.set(snapshot.id, structuredClone(snapshot));
        effectiveOccurrences.push(structuredClone(snapshot));
      }
    }
    return {
      cancelledOccurrences: effectiveOccurrences,
      cancelledSessions,
      cancelledRegistrations,
    };
  }

  async applySeriesCancellation(
    series: EventSeries,
    cancelledOccurrences: AvanzaEvent[],
    audits: AuditRecord[],
  ): Promise<{
    cancelledOccurrences: AvanzaEvent[];
    cancelledSessions: EventSession[];
    cancelledRegistrations: SessionRegistration[];
  }> {
    // Validation complète avant toute écriture (atomicité mémoire).
    if (!this.series.has(series.id)) throw new SeriesNotFoundError(series.id);
    for (const occurrence of cancelledOccurrences) {
      const current = this.events.get(occurrence.id);
      if (!current || current.seriesId !== series.id) {
        throw new EventNotFoundError(occurrence.id);
      }
    }
    const actor = audits[0]?.actor ?? series.createdBy;
    const now = audits[0]?.at ?? new Date().toISOString();
    const effective = this.cascadeCancelOccurrencesInMemory({
      snapshots: cancelledOccurrences,
      actor,
      now,
    });
    this.series.set(series.id, structuredClone(series));
    const effectiveIds = new Set(effective.cancelledOccurrences.map((o) => o.id));
    for (const audit of audits) {
      if (audit.eventId && audit.action === "event.cancelled" && !effectiveIds.has(audit.eventId)) {
        continue;
      }
      this.audit.push(structuredClone(audit));
    }
    return effective;
  }

  async saveSeries(series: EventSeries): Promise<void> {
    this.series.set(series.id, structuredClone(series));
  }

  async getSeries(id: string): Promise<EventSeries | null> {
    const found = this.series.get(id);
    return found ? structuredClone(found) : null;
  }

  async listOccurrencesBySeries(seriesId: string): Promise<AvanzaEvent[]> {
    return [...this.events.values()]
      .filter((e) => e.seriesId === seriesId)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id))
      .map((e) => structuredClone(e));
  }

  async saveSessionWithAudit(session: EventSession, audit: AuditRecord): Promise<void> {
    if (this.sessions.has(session.id)) throw new SessionAlreadyExistsError(session.id);
    const occurrence = this.events.get(session.eventId);
    if (!occurrence) throw new EventNotFoundError(session.eventId);
    if (
      new Date(session.startsAt).getTime() < new Date(occurrence.startsAt).getTime() ||
      new Date(session.endsAt).getTime() > new Date(occurrence.endsAt).getTime()
    ) {
      throw new AvanzaValidationError(
        "Session hors fenêtre de l'occurrence (début avant ou fin après l'occurrence).",
      );
    }
    this.sessions.set(session.id, structuredClone(session));
    this.audit.push(structuredClone(audit));
  }

  async saveSession(session: EventSession): Promise<void> {
    this.sessions.set(session.id, structuredClone(session));
  }

  async getSession(id: string): Promise<EventSession | null> {
    const found = this.sessions.get(id);
    return found ? structuredClone(found) : null;
  }

  async listSessionsByEvent(eventId: string): Promise<EventSession[]> {
    return [...this.sessions.values()]
      .filter((s) => s.eventId === eventId)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id))
      .map((s) => structuredClone(s));
  }

  async saveSessionRegistration(registration: SessionRegistration): Promise<void> {
    this.sessionRegistrations.set(registration.id, structuredClone(registration));
  }

  async getSessionRegistration(id: string): Promise<SessionRegistration | null> {
    const found = this.sessionRegistrations.get(id);
    return found ? structuredClone(found) : null;
  }

  async getSessionRegistrationByActor(
    sessionId: string,
    key: string,
  ): Promise<SessionRegistration | null> {
    for (const r of this.sessionRegistrations.values()) {
      if (r.sessionId === sessionId && actorKey(r.actor) === key) return structuredClone(r);
    }
    return null;
  }

  async listSessionRegistrationsBySession(sessionId: string): Promise<SessionRegistration[]> {
    return [...this.sessionRegistrations.values()]
      .filter((r) => r.sessionId === sessionId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((r) => structuredClone(r));
  }

  async listSessionRegistrationsByActorOnEvent(
    eventId: string,
    key: string,
  ): Promise<SessionRegistration[]> {
    return [...this.sessionRegistrations.values()]
      .filter((r) => r.eventId === eventId && actorKey(r.actor) === key)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((r) => structuredClone(r));
  }

  /** Promotion FIFO mémoire (miroir du chemin ORM transactionnel). */
  private promoteFirstEligibleInMemory(
    session: EventSession,
    actor: SessionRegistration["actor"],
    now: string,
  ): SessionRegistration | null {
    if (session.capacity === null) return null;
    const occurrence = this.events.get(session.eventId);
    if (!occurrence || (occurrence.status !== "published" && occurrence.status !== "ongoing")) {
      return null;
    }
    const regs = [...this.sessionRegistrations.values()].filter((r) => r.sessionId === session.id);
    if (regs.filter((r) => r.registration === "confirmed").length >= session.capacity) return null;
    const waitlisted = regs
      .filter((r) => r.registration === "waitlisted")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    for (const candidate of waitlisted) {
      const participation = [...this.participations.values()].find(
        (p) => p.eventId === session.eventId && actorKey(p.actor) === actorKey(candidate.actor),
      );
      if (!participation || participation.registration !== "confirmed") continue;
      const promoted: SessionRegistration = {
        ...structuredClone(candidate),
        registration: "confirmed",
        updatedAt: now,
      };
      this.sessionRegistrations.set(promoted.id, structuredClone(promoted));
      this.audit.push({
        id: `audit-${promoted.id}-${now}`,
        eventId: session.eventId,
        actor,
        action: "session.promoted",
        at: now,
        details: { sessionId: session.id, registrationId: promoted.id },
      });
      return promoted;
    }
    return null;
  }

  async registerForSessionTx(args: {
    sessionId: string;
    actor: SessionRegistration["actor"];
    registrationId: string;
    now: string;
  }): Promise<{ registration: SessionRegistration; outcome: "created" | "reactivated" | "replayed" }> {
    const key = actorKey(args.actor);
    const session = this.sessions.get(args.sessionId);
    if (!session) throw new SessionNotFoundError(args.sessionId);
    const occurrence = this.events.get(session.eventId);
    if (!occurrence) throw new EventNotFoundError(session.eventId);
    if (session.status !== "published") throw new AvanzaValidationError("Session non publiée.");
    if (occurrence.status !== "published" && occurrence.status !== "ongoing") {
      throw new AvanzaValidationError("Occurrence non publiée.");
    }
    const participation = [...this.participations.values()].find(
      (p) => p.eventId === session.eventId && actorKey(p.actor) === key,
    );
    if (!participation || participation.registration !== "confirmed") {
      throw new ForbiddenEventActionError(
        "Inscription confirmée à l'occurrence requise pour s'inscrire à une session.",
      );
    }
    const existing = [...this.sessionRegistrations.values()].find(
      (r) => r.sessionId === args.sessionId && actorKey(r.actor) === key,
    );
    if (existing && existing.registration !== "cancelled") {
      return { registration: structuredClone(existing), outcome: "replayed" };
    }
    const confirmedCount = [...this.sessionRegistrations.values()].filter(
      (r) => r.sessionId === args.sessionId && r.registration === "confirmed",
    ).length;
    const status: SessionRegistration["registration"] =
      session.capacity === null || confirmedCount < session.capacity ? "confirmed" : "waitlisted";
    if (existing) {
      const reactivated: SessionRegistration = {
        ...structuredClone(existing),
        registration: status,
        createdAt: args.now,
        updatedAt: args.now,
        cancelledAt: undefined,
      };
      this.sessionRegistrations.set(reactivated.id, structuredClone(reactivated));
      this.audit.push({
        id: `audit-${reactivated.id}-${args.now}`,
        eventId: session.eventId,
        actor: args.actor,
        action: "session.registered",
        at: args.now,
        details: { sessionId: args.sessionId, registrationId: reactivated.id, registration: status, reactivated: true },
      });
      return { registration: reactivated, outcome: "reactivated" };
    }
    const registration: SessionRegistration = {
      id: args.registrationId,
      sessionId: args.sessionId,
      eventId: session.eventId,
      actor: structuredClone(args.actor),
      registration: status,
      createdAt: args.now,
      updatedAt: args.now,
    };
    this.sessionRegistrations.set(registration.id, structuredClone(registration));
    this.audit.push({
      id: `audit-${registration.id}-${args.now}`,
      eventId: session.eventId,
      actor: args.actor,
      action: "session.registered",
      at: args.now,
      details: { sessionId: args.sessionId, registrationId: registration.id, registration: status },
    });
    return { registration, outcome: "created" };
  }

  async cancelSessionRegistrationTx(args: {
    sessionId: string;
    registrationId: string;
    actor: SessionRegistration["actor"];
    now: string;
  }): Promise<{
    registration: SessionRegistration;
    alreadyCancelled: boolean;
    promoted: SessionRegistration | null;
  }> {
    const registration = this.sessionRegistrations.get(args.registrationId);
    if (!registration || registration.sessionId !== args.sessionId) {
      throw new SessionRegistrationNotFoundError(args.registrationId);
    }
    if (registration.registration === "cancelled") {
      return { registration: structuredClone(registration), alreadyCancelled: true, promoted: null };
    }
    const wasConfirmed = registration.registration === "confirmed";
    const cancelled: SessionRegistration = {
      ...structuredClone(registration),
      registration: "cancelled",
      cancelledAt: args.now,
      updatedAt: args.now,
    };
    this.sessionRegistrations.set(cancelled.id, structuredClone(cancelled));
    this.audit.push({
      id: `audit-${cancelled.id}-${args.now}`,
      eventId: cancelled.eventId,
      actor: args.actor,
      action: "session.registration_cancelled",
      at: args.now,
      details: { sessionId: args.sessionId, registrationId: cancelled.id },
    });
    let promoted: SessionRegistration | null = null;
    if (wasConfirmed) {
      const session = this.sessions.get(args.sessionId);
      if (session) promoted = this.promoteFirstEligibleInMemory(session, args.actor, args.now);
    }
    return { registration: cancelled, alreadyCancelled: false, promoted };
  }

  async withdrawSessionRegistrationsTx(args: {
    eventId: string;
    actorKey: string;
    actor: SessionRegistration["actor"];
    now: string;
  }): Promise<{ withdrawn: SessionRegistration[]; promoted: SessionRegistration[] }> {
    const actives = [...this.sessionRegistrations.values()]
      .filter(
        (r) =>
          r.eventId === args.eventId &&
          actorKey(r.actor) === args.actorKey &&
          r.registration !== "cancelled",
      )
      .sort((a, b) => a.sessionId.localeCompare(b.sessionId) || a.createdAt.localeCompare(b.createdAt));
    const withdrawn: SessionRegistration[] = [];
    const promoted: SessionRegistration[] = [];
    for (const fresh of actives) {
      const current = this.sessionRegistrations.get(fresh.id);
      if (!current || current.registration === "cancelled") continue;
      const cancelled: SessionRegistration = {
        ...structuredClone(current),
        registration: "cancelled",
        cancelledAt: args.now,
        updatedAt: args.now,
      };
      this.sessionRegistrations.set(cancelled.id, structuredClone(cancelled));
      this.audit.push({
        id: `audit-${cancelled.id}-${args.now}`,
        eventId: args.eventId,
        actor: args.actor,
        action: "session.registration_cancelled",
        at: args.now,
        details: { sessionId: cancelled.sessionId, registrationId: cancelled.id, cascade: "participation_cancelled" },
      });
      withdrawn.push(cancelled);
      if (current.registration === "confirmed") {
        const session = this.sessions.get(cancelled.sessionId);
        if (session) {
          const promotedOne = this.promoteFirstEligibleInMemory(session, args.actor, args.now);
          if (promotedOne) promoted.push(promotedOne);
        }
      }
    }
    return { withdrawn, promoted };
  }

  async applyOccurrenceCancellationTx(args: {
    eventId: string;
    cancelledEvent: AvanzaEvent;
    actor: SessionRegistration["actor"];
    now: string;
  }): Promise<{
    cancelled: AvanzaEvent;
    alreadyCancelled: boolean;
    cancelledSessions: EventSession[];
    cancelledRegistrations: SessionRegistration[];
  }> {
    const fresh = this.events.get(args.eventId);
    if (!fresh) throw new EventNotFoundError(args.eventId);
    if (fresh.status === "cancelled") {
      return {
        cancelled: structuredClone(fresh),
        alreadyCancelled: true,
        cancelledSessions: [],
        cancelledRegistrations: [],
      };
    }
    const effective = this.cascadeCancelOccurrencesInMemory({
      snapshots: [args.cancelledEvent],
      actor: args.actor,
      now: args.now,
    });
    this.audit.push({
      id: `audit-${args.eventId}-${args.now}`,
      eventId: args.eventId,
      actor: args.actor,
      action: "event.cancelled",
      at: args.now,
    });
    return {
      cancelled: effective.cancelledOccurrences[0] ?? structuredClone(args.cancelledEvent),
      alreadyCancelled: false,
      cancelledSessions: effective.cancelledSessions,
      cancelledRegistrations: effective.cancelledRegistrations,
    };
  }

  async applyOccurrencePostponeTx(args: {
    eventId: string;
    newStartsAt: string;
    newEndsAt: string;
    actor: SessionRegistration["actor"];
    now: string;
  }): Promise<AvanzaEvent> {
    const fresh = this.events.get(args.eventId);
    if (!fresh) throw new EventNotFoundError(args.eventId);
    assertEventTransition(fresh.status, "postponed");
    const newStartMs = new Date(args.newStartsAt).getTime();
    const newEndMs = new Date(args.newEndsAt).getTime();
    for (const session of this.sessions.values()) {
      if (session.eventId !== args.eventId || session.status === "cancelled") continue;
      if (
        new Date(session.startsAt).getTime() < newStartMs ||
        new Date(session.endsAt).getTime() > newEndMs
      ) {
        throw new AvanzaValidationError(
          "Report impossible : des sessions actives sortiraient de la nouvelle fenêtre de l'occurrence.",
        );
      }
    }
    const postponed: AvanzaEvent = {
      ...structuredClone(fresh),
      startsAt: args.newStartsAt,
      endsAt: args.newEndsAt,
      status: "postponed",
      postponedAt: args.now,
      updatedAt: args.now,
    };
    this.events.set(postponed.id, structuredClone(postponed));
    this.audit.push({
      id: `audit-${postponed.id}-${args.now}`,
      eventId: args.eventId,
      actor: args.actor,
      action: "event.postponed",
      at: args.now,
    });
    return postponed;
  }

  async publishSessionTx(args: {
    sessionId: string;
    actor: SessionRegistration["actor"];
    now: string;
  }): Promise<EventSession> {
    const session = this.sessions.get(args.sessionId);
    if (!session) throw new SessionNotFoundError(args.sessionId);
    const occurrence = this.events.get(session.eventId);
    if (!occurrence) throw new EventNotFoundError(session.eventId);
    if (session.status !== "draft") {
      throw new AvanzaValidationError(`Session non publiable (statut "${session.status}").`);
    }
    if (occurrence.status !== "published" && occurrence.status !== "ongoing") {
      throw new AvanzaValidationError(
        "Publication de session impossible : l'occurrence n'est pas publiée.",
      );
    }
    const published: EventSession = {
      ...structuredClone(session),
      status: "published",
      updatedAt: args.now,
    };
    this.sessions.set(published.id, structuredClone(published));
    this.audit.push({
      id: `audit-${published.id}-${args.now}`,
      eventId: session.eventId,
      actor: args.actor,
      action: "session.published",
      at: args.now,
      details: { sessionId: session.id },
    });
    return published;
  }

  async cancelSessionTx(args: {
    sessionId: string;
    actor: SessionRegistration["actor"];
    now: string;
  }): Promise<{ session: EventSession; alreadyCancelled: boolean }> {
    const session = this.sessions.get(args.sessionId);
    if (!session) throw new SessionNotFoundError(args.sessionId);
    if (session.status === "cancelled") {
      return { session: structuredClone(session), alreadyCancelled: true };
    }
    const cancelled: EventSession = {
      ...structuredClone(session),
      status: "cancelled",
      cancelledAt: args.now,
      updatedAt: args.now,
    };
    this.sessions.set(cancelled.id, structuredClone(cancelled));
    this.audit.push({
      id: `audit-${cancelled.id}-${args.now}`,
      eventId: session.eventId,
      actor: args.actor,
      action: "session.cancelled",
      at: args.now,
      details: { sessionId: session.id },
    });
    return { session: cancelled, alreadyCancelled: false };
  }

  async rescheduleSessionTx(args: {
    sessionId: string;
    newStartsAt: string;
    newEndsAt: string;
    actor: SessionRegistration["actor"];
    now: string;
  }): Promise<EventSession> {
    const session = this.sessions.get(args.sessionId);
    if (!session) throw new SessionNotFoundError(args.sessionId);
    const occurrence = this.events.get(session.eventId);
    if (!occurrence) throw new EventNotFoundError(session.eventId);
    if (session.status === "cancelled") {
      throw new AvanzaValidationError("Session annulée non replanifiable.");
    }
    const startMs = new Date(args.newStartsAt).getTime();
    const endMs = new Date(args.newEndsAt).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs >= endMs) {
      throw new AvanzaValidationError(
        "endsAt de session doit être strictement postérieur à startsAt.",
      );
    }
    if (
      startMs < new Date(occurrence.startsAt).getTime() ||
      endMs > new Date(occurrence.endsAt).getTime()
    ) {
      throw new AvanzaValidationError(
        "Session hors fenêtre de l'occurrence (début avant ou fin après l'occurrence).",
      );
    }
    const moved: EventSession = {
      ...structuredClone(session),
      startsAt: args.newStartsAt,
      endsAt: args.newEndsAt,
      updatedAt: args.now,
    };
    this.sessions.set(moved.id, structuredClone(moved));
    this.audit.push({
      id: `audit-${moved.id}-${args.now}`,
      eventId: session.eventId,
      actor: args.actor,
      action: "session.rescheduled",
      at: args.now,
      details: { sessionId: session.id, startsAt: args.newStartsAt, endsAt: args.newEndsAt },
    });
    return moved;
  }

  async saveDelegationTx(
    session: EventSession,
    commitment: EventResourceCommitment,
    audit: AuditRecord,
  ): Promise<void> {
    if (this.commitmentsBySession.has(commitment.sessionId)) {
      throw new SessionAlreadyExistsError(commitment.sessionId);
    }
    this.sessions.set(session.id, structuredClone(session));
    this.commitmentsBySession.set(commitment.sessionId, structuredClone(commitment));
    this.audit.push(structuredClone(audit));
  }

  async getCommitmentBySession(sessionId: string): Promise<EventResourceCommitment | null> {
    const found = this.commitmentsBySession.get(sessionId);
    return found ? structuredClone(found) : null;
  }

  async saveCommitment(commitment: EventResourceCommitment): Promise<void> {
    this.commitmentsBySession.set(commitment.sessionId, structuredClone(commitment));
  }

  async saveCompensation(compensation: BookingCompensation): Promise<void> {
    this.compensations.set(compensation.id, structuredClone(compensation));
  }

  async listCompensationsBySession(sessionId: string): Promise<BookingCompensation[]> {
    return [...this.compensations.values()]
      .filter((c) => c.sessionId === sessionId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((c) => structuredClone(c));
  }

  async getCompensation(id: string): Promise<BookingCompensation | null> {
    const found = this.compensations.get(id);
    return found ? structuredClone(found) : null;
  }

  async listPendingCommitmentsCompensations(limit: number): Promise<BookingCompensation[]> {
    return [...this.compensations.values()]
      .filter((c) => c.status !== "done")
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .slice(0, Math.max(1, limit))
      .map((c) => structuredClone(c));
  }

  async listCommitmentsByEvent(eventId: string): Promise<EventResourceCommitment[]> {
    return [...this.commitmentsBySession.values()]
      .filter((c) => c.eventId === eventId)
      .sort((a, b) => a.sessionId.localeCompare(b.sessionId))
      .map((c) => structuredClone(c));
  }

  async saveIncidentLink(link: EventIncidentLink): Promise<void> {
    this.incidentLinks.set(link.id, structuredClone(link));
  }

  async getIncidentLink(id: string): Promise<EventIncidentLink | null> {
    const found = this.incidentLinks.get(id);
    return found ? structuredClone(found) : null;
  }

  async getIncidentLinkByPair(eventId: string, incidentRef: string): Promise<EventIncidentLink | null> {
    for (const link of this.incidentLinks.values()) {
      if (link.eventId === eventId && link.incidentRef === incidentRef) return structuredClone(link);
    }
    return null;
  }

  async listIncidentLinksByEvent(eventId: string): Promise<EventIncidentLink[]> {
    return [...this.incidentLinks.values()]
      .filter((l) => l.eventId === eventId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((l) => structuredClone(l));
  }

  async deleteIncidentLink(id: string): Promise<void> {
    this.incidentLinks.delete(id);
  }

  async saveFollow(follow: EventFollow): Promise<void> {
    this.follows.set(follow.id, structuredClone(follow));
  }

  async deleteFollow(id: string): Promise<void> {
    this.follows.delete(id);
  }

  async getFollow(eventId: string, key: string): Promise<EventFollow | null> {
    const found = this.follows.get(`${eventId}:${key}`);
    return found ? structuredClone(found) : null;
  }

  async listFollowsByActor(key: string): Promise<EventFollow[]> {
    return [...this.follows.values()]
      .filter((f) => actorKey(f.actor) === key)
      .map((f) => structuredClone(f));
  }
}
