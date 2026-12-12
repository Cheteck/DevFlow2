import type {
  AuditRecord,
  AvanzaEvent,
  EventFollow,
  EventSeries,
  Invitation,
  Participation,
  SpaceCollaboration,
} from "../../domain/avanza.model.js";

/**
 * Port de persistance du domaine Avenza (besoin métier, pas API de bp).
 * Implémentations : infrastructure/in-memory-avanza-repository.ts (tests,
 * dev sans base) et infrastructure/orm-avanza-repository.ts (PostgreSQL
 * via @mosaix/orm). La protection concurrente de la capacité est assurée
 * par le service (verrou par événement) ; en PostgreSQL multi-instances,
 * la transaction/advisory lock reste requise (voir responsibilities.md).
 */
export interface AvanzaRepository {
  saveEvent(event: AvanzaEvent): Promise<void>;
  getEvent(id: string): Promise<AvanzaEvent | null>;
  listEvents(): Promise<AvanzaEvent[]>;

  saveParticipation(participation: Participation): Promise<void>;
  getParticipation(id: string): Promise<Participation | null>;
  getParticipationByActor(eventId: string, actorKey: string): Promise<Participation | null>;
  listParticipations(eventId: string): Promise<Participation[]>;
  /** Toutes les participations d'un acteur (lecture viewer « Mon agenda »). */
  listParticipationsByActor(actorKey: string): Promise<Participation[]>;

  appendAudit(record: AuditRecord): Promise<void>;
  listAudit(eventId: string): Promise<AuditRecord[]>;

  saveInvitation(invitation: Invitation): Promise<void>;
  getInvitation(id: string): Promise<Invitation | null>;
  listInvitations(eventId: string): Promise<Invitation[]>;

  saveCollaboration(collaboration: SpaceCollaboration): Promise<void>;
  getCollaboration(id: string): Promise<SpaceCollaboration | null>;
  listCollaborations(eventId: string): Promise<SpaceCollaboration[]>;

  /**
   * Phase 4 : persistance atomique série + occurrences + audits — tout ou
   * rien (jamais de série partiellement matérialisée, D-P4-5). Lève
   * `SeriesAlreadyExistsError` si l'identifiant de série (ou un identifiant
   * d'occurrence du lot) existe déjà ; dans ce cas rien n'est écrit.
   */
  saveSeriesWithOccurrences(
    series: EventSeries,
    occurrences: AvanzaEvent[],
    audits: AuditRecord[],
  ): Promise<void>;
  /**
   * Annulation de série atomique (P4.2) : série annulée + occurrences
   * futures annulées + audits en une transaction — tout ou rien, jamais
   * d'annulation partielle silencieuse. Lève `SeriesNotFoundError` si la
   * série est absente (rien n'est écrit).
   */
  applySeriesCancellation(
    series: EventSeries,
    cancelledOccurrences: AvanzaEvent[],
    audits: AuditRecord[],
  ): Promise<void>;
  saveSeries(series: EventSeries): Promise<void>;
  getSeries(id: string): Promise<EventSeries | null>;
  /** Occurrences d'une série, triées par départ puis identifiant. */
  listOccurrencesBySeries(seriesId: string): Promise<AvanzaEvent[]>;

  saveFollow(follow: EventFollow): Promise<void>;
  deleteFollow(id: string): Promise<void>;
  getFollow(eventId: string, actorKey: string): Promise<EventFollow | null>;
  listFollowsByActor(actorKey: string): Promise<EventFollow[]>;
}
