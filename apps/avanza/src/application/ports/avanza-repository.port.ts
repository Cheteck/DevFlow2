import type {
  ActorReference,
  AuditRecord,
  AvanzaEvent,
  BookingCompensation,
  EventFollow,
  EventResourceCommitment,
  EventSeries,
  EventSession,
  Invitation,
  Participation,
  EventIncidentLink,
  SessionRegistration,
  SpaceCollaboration,
} from "../../domain/avanza.model.js";

export interface CancelSessionRegistrationTxResult {
  registration: SessionRegistration;
  alreadyCancelled: boolean;
  promoted: SessionRegistration | null;
}

export interface WithdrawSessionRegistrationsTxResult {
  withdrawn: SessionRegistration[];
  promoted: SessionRegistration[];
}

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
   * Annulation de série atomique (P4.2 + cascade sessions P4b.3) : série
   * annulée + occurrences futures annulées + leurs sessions/registrations
   * actives annulées + audits en une transaction — tout ou rien, jamais
   * d'annulation partielle silencieuse. Verrous consultatifs pris en ordre
   * global stable (occurrences par startsAt/identifiant, puis sessions
   * triées) ; états relus autoritativement dans la transaction. Retourne
   * les effets réellement appliqués (les déjà annulés sont exclus).
   * Lève `SeriesNotFoundError` si la série est absente (rien n'est écrit).
   */
  applySeriesCancellation(
    series: EventSeries,
    cancelledOccurrences: AvanzaEvent[],
    audits: AuditRecord[],
  ): Promise<WithdrawSessionRegistrationsTxResult & { cancelledOccurrences: AvanzaEvent[] }>;
  saveSeries(series: EventSeries): Promise<void>;
  getSeries(id: string): Promise<EventSeries | null>;
  /** Occurrences d'une série, triées par départ puis identifiant. */
  listOccurrencesBySeries(seriesId: string): Promise<AvanzaEvent[]>;

  /**
   * Phase 4b : création de session + audit dans une seule transaction
   * (tout ou rien). Lève `SessionAlreadyExistsError` si l'identifiant existe.
   */
  saveSessionWithAudit(session: EventSession, audit: AuditRecord): Promise<void>;
  saveSession(session: EventSession): Promise<void>;
  getSession(id: string): Promise<EventSession | null>;
  /** Sessions d'une occurrence, triées par départ puis identifiant. */
  listSessionsByEvent(eventId: string): Promise<EventSession[]>;

  saveSessionRegistration(registration: SessionRegistration): Promise<void>;
  getSessionRegistration(id: string): Promise<SessionRegistration | null>;
  getSessionRegistrationByActor(
    sessionId: string,
    actorKey: string,
  ): Promise<SessionRegistration | null>;
  /** Inscriptions d'une session en ordre FIFO (createdAt, id) — base de la promotion. */
  listSessionRegistrationsBySession(sessionId: string): Promise<SessionRegistration[]>;
  /** Inscriptions d'un acteur sur toutes les sessions d'une occurrence (cascade P4b.2/3). */
  listSessionRegistrationsByActorOnEvent(
    eventId: string,
    actorKey: string,
  ): Promise<SessionRegistration[]>;

  /**
   * P4b.2 — décision d'inscription atomique : verrou transactionnel par
   * session (advisory lock PostgreSQL ; SQLite = mono-processus documenté),
   * relecture autoritative session/occurrence/participation dans la
   * transaction, comptage + attribution confirmed/waitlisted + audit en un
   * seul commit. Rejeu actif ⇒ `replayed` sans écriture ; inscription
   * annulée ⇒ réactivation sur la même ligne (unicité (sessionId, actorKey)).
   */
  registerForSessionTx(args: {
    sessionId: string;
    actor: ActorReference;
    registrationId: string;
    now: string;
  }): Promise<{ registration: SessionRegistration; outcome: "created" | "reactivated" | "replayed" }>;

  /**
   * P4b.2 — annulation d'inscription + promotion éventuelle, atomiques
   * (même verrou et relectures que l'inscription). Déjà annulée ⇒ rejeu sans
   * écriture. `registrationId` hors session ⇒ `SessionRegistrationNotFoundError`.
   */
  cancelSessionRegistrationTx(args: {
    sessionId: string;
    registrationId: string;
    actor: ActorReference;
    now: string;
  }): Promise<CancelSessionRegistrationTxResult>;

  /**
   * P4b.2 — cascade annulation de participation occurrence (D-B6) : retrait
   * des inscriptions actives de l'acteur sur toutes les sessions de
   * l'occurrence + promotions résultantes, en une transaction (verrous
   * session acquis en ordre trié des sessionIds).
   */
  withdrawSessionRegistrationsTx(args: {
    eventId: string;
    actorKey: string;
    actor: ActorReference;
    now: string;
  }): Promise<WithdrawSessionRegistrationsTxResult>;

  /**
   * P4b.3 — annulation atomique d'une occurrence avec cascade sessions +
   * registrations (même mécanisme que la série) : verrou occurrence puis
   * sessions triées, relectures autoritatives, écritures + audits en une
   * transaction. Déjà annulée à la relecture ⇒ `alreadyCancelled`, rien écrit.
   */
  applyOccurrenceCancellationTx(args: {
    eventId: string;
    cancelledEvent: AvanzaEvent;
    actor: ActorReference;
    now: string;
  }): Promise<{
    cancelled: AvanzaEvent;
    alreadyCancelled: boolean;
    cancelledSessions: EventSession[];
    cancelledRegistrations: SessionRegistration[];
  }>;

  /**
   * P4b.3 — report d'occurrence sous garde transactionnelle : verrou
   * occurrence, relecture des sessions actives, rejet si l'une sort de la
   * nouvelle fenêtre (D-B8) ; écriture + audit dans la transaction.
   */
  applyOccurrencePostponeTx(args: {
    eventId: string;
    newStartsAt: string;
    newEndsAt: string;
    actor: ActorReference;
    now: string;
  }): Promise<AvanzaEvent>;

  /**
   * P4b.3 — transitions de session sous verrous occurrence→session avec
   * relectures autoritatives dans la transaction (même famille que les
   * inscriptions P4b.2) : publication (occurrence publiée exigée),
   * annulation idempotente, replanification bornée à la fenêtre fraîche.
   */
  publishSessionTx(args: {
    sessionId: string;
    actor: ActorReference;
    now: string;
  }): Promise<EventSession>;
  cancelSessionTx(args: {
    sessionId: string;
    actor: ActorReference;
    now: string;
  }): Promise<{ session: EventSession; alreadyCancelled: boolean }>;
  rescheduleSessionTx(args: {
    sessionId: string;
    newStartsAt: string;
    newEndsAt: string;
    actor: ActorReference;
    now: string;
  }): Promise<EventSession>;

  /**
   * P4c.1 — délégation atomique : session basculée en autorité booking
   * (capacité null imposée) + commitment créé + audit, en une transaction.
   * Engagement déjà existant pour la session ⇒ `SessionAlreadyExistsError`-like
   * rejet sans écriture (voir implémentations).
   */
  saveDelegationTx(
    session: EventSession,
    commitment: EventResourceCommitment,
    audit: AuditRecord,
  ): Promise<void>;
  getCommitmentBySession(sessionId: string): Promise<EventResourceCommitment | null>;
  saveCommitment(commitment: EventResourceCommitment): Promise<void>;
  saveCompensation(compensation: BookingCompensation): Promise<void>;
  listCompensationsBySession(sessionId: string): Promise<BookingCompensation[]>;
  getCompensation(id: string): Promise<BookingCompensation | null>;
  /** Compensations non terminées (pending|failed), ordre FIFO (createdAt, id). */
  listPendingCommitmentsCompensations(limit: number): Promise<BookingCompensation[]>;
  listCommitmentsByEvent(eventId: string): Promise<EventResourceCommitment[]>;

  saveIncidentLink(link: EventIncidentLink): Promise<void>;
  getIncidentLink(id: string): Promise<EventIncidentLink | null>;
  getIncidentLinkByPair(eventId: string, incidentRef: string): Promise<EventIncidentLink | null>;
  listIncidentLinksByEvent(eventId: string): Promise<EventIncidentLink[]>;
  deleteIncidentLink(id: string): Promise<void>;

  saveFollow(follow: EventFollow): Promise<void>;
  deleteFollow(id: string): Promise<void>;
  getFollow(eventId: string, actorKey: string): Promise<EventFollow | null>;
  listFollowsByActor(actorKey: string): Promise<EventFollow[]>;
}
