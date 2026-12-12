import type { AvanzaRepository } from "../application/ports/avanza-repository.port.js";
import type {
  AuditRecord,
  AvanzaEvent,
  EventFollow,
  EventSeries,
  EventSession,
  Invitation,
  Participation,
  SessionRegistration,
  SpaceCollaboration,
} from "../domain/avanza.model.js";
import { actorKey } from "../domain/avanza.model.js";
import {
  EventNotFoundError,
  SeriesAlreadyExistsError,
  SeriesNotFoundError,
  SessionAlreadyExistsError,
} from "../domain/avanza.errors.js";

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

  async applySeriesCancellation(
    series: EventSeries,
    cancelledOccurrences: AvanzaEvent[],
    audits: AuditRecord[],
  ): Promise<void> {
    // Validation complète avant toute écriture (atomicité mémoire).
    if (!this.series.has(series.id)) throw new SeriesNotFoundError(series.id);
    for (const occurrence of cancelledOccurrences) {
      const current = this.events.get(occurrence.id);
      if (!current || current.seriesId !== series.id) {
        throw new EventNotFoundError(occurrence.id);
      }
    }
    this.series.set(series.id, structuredClone(series));
    for (const occurrence of cancelledOccurrences) {
      this.events.set(occurrence.id, structuredClone(occurrence));
    }
    for (const audit of audits) this.audit.push(structuredClone(audit));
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
