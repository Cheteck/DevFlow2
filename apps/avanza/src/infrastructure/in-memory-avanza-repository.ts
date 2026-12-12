import type { AvanzaRepository } from "../application/ports/avanza-repository.port.js";
import type {
  AuditRecord,
  AvanzaEvent,
  EventFollow,
  Invitation,
  Participation,
  SpaceCollaboration,
} from "../domain/avanza.model.js";
import { actorKey } from "../domain/avanza.model.js";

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
