/**
 * Avenza (IJIDeals) — modèle de domaine Phase 1 (Event Core).
 * PRD : .project/prd/PRD-0013-event-system.md
 *
 * Deux agrégats : Event et Participation. L'occurrence unique est
 * implicite dans Event en Phase 1 (EventSeries/EventOccurrence prévus
 * au modèle — D4 — sans implémentation). Aucun import infrastructure.
 */

/** Référence d'acteur représenté (sans délégation récursive). */
export interface RepresentedActor {
  actorType: string;
  actorId: string;
}

/**
 * Référence d'acteur extensible gouvernée.
 * `actorType` est une chaîne ouverte validée par le registre
 * (domain/actor-registry.ts) : un type inconnu/non enregistré est rejeté.
 * `representedActor` + `delegationId` décrivent une représentation
 * (ex. BAC agissant pour la plateforme) : la seule présence d'un
 * `delegationId` ne confère jamais d'autorisation (vérification déléguée).
 */
export interface ActorReference {
  actorType: string;
  actorId: string;
  actorOrigin?: string;
  representedActor?: RepresentedActor;
  delegationId?: string;
}

export function actorKey(actor: ActorReference): string {
  return `${actor.actorType}:${actor.actorId}`;
}

export function actorEquals(a: ActorReference, b: ActorReference): boolean {
  return a.actorType === b.actorType && a.actorId === b.actorId;
}

/**
 * Enregistrement de délégation plateforme (Phase 1 : type + validation
 * portée par un vérificateur injecté au service ; le registre persistant
 * des délégations relève de la Phase 3 / gouvernance plateforme).
 */
export interface DelegationRecord {
  id: string;
  /** Autorité ayant accordé la délégation. */
  grantedBy: ActorReference;
  /** Délégant (ex. la plateforme). */
  delegator: ActorReference;
  /** Délégataire autorisé (ex. identifiant du BAC exécutant). */
  delegateeId: string;
  /** Acteur représenté au nom duquel le délégataire agit. */
  representedActor: RepresentedActor;
  /** Périmètre d'action (catégories, audiences, contexte…). */
  scope: string[];
  status: "active" | "revoked" | "expired";
  validFrom?: string;
  validUntil?: string;
  createdAt: string;
}

export function isDelegationUsableAt(record: DelegationRecord, at: string): boolean {
  if (record.status !== "active") return false;
  if (record.validFrom && at < record.validFrom) return false;
  if (record.validUntil && at > record.validUntil) return false;
  return true;
}

export type EventStatus =
  | "draft"
  | "published"
  | "ongoing"
  | "completed"
  | "cancelled"
  | "postponed"
  | "archived";

export type EventFormat = "in_person" | "online" | "hybrid";

export type Discoverability = "public" | "restricted" | "none";
export type ContentVisibility = "public" | "restricted" | "organizers_only";
export type ParticipationPolicy = "open" | "registration_required" | "upon_validation";
export type GuestListVisibility = "public" | "participants" | "organizers_only" | "none";
export type CollaborationAccess = "restricted" | "organizers_only" | "none";
export type OperationalAccess = "organizers_only" | "none";

/** Six politiques indépendantes et vérifiables (PRD-0013 §7). */
export interface AccessPolicy {
  discoverability: Discoverability;
  contentVisibility: ContentVisibility;
  participationPolicy: ParticipationPolicy;
  guestListVisibility: GuestListVisibility;
  collaborationAccess: CollaborationAccess;
  operationalAccess: OperationalAccess;
}

export type AccessPolicyInput = Partial<AccessPolicy>;

export interface AvanzaEvent {
  id: string;
  title: string;
  description?: string;
  category: string;
  format: EventFormat;
  startsAt: string;
  endsAt: string;
  /** Fuseau IANA explicite (ex. "Africa/Algiers"). */
  timezone: string;
  locationText?: string;
  coverImageUrl?: string;
  language?: string;
  /**
   * Série récurrente (Phase 4, D-P4-1) : `null`/absent = événement
   * ponctuel (occurrence implicite Phase 1) ; sinon `occurrenceIndex`
   * est la position chronologique stable dans la série.
   */
  seriesId?: string | null;
  occurrenceIndex?: number | null;
  createdBy: ActorReference;
  owner: ActorReference;
  organizers: ActorReference[];
  /**
   * Transfert de propriété en attente d'acceptation (Q4 : transfert
   * explicite ET accepté par le nouveau propriétaire, jamais implicite).
   * Null/absent = aucun transfert en cours.
   */
  pendingOwnerTransfer?: {
    newOwner: ActorReference;
    requestedBy: ActorReference;
    requestedAt: string;
  } | null;
  status: EventStatus;
  accessPolicy: AccessPolicy;
  /** Profil gouverné (D-P5-6) appliqué à la création — immutable en v1. */
  profile?: string;
  /** Référence structurée Geon optionnelle (résolue à la lecture P5.2, jamais copiée). */
  locationRef?: { geonPlaceId: string };
  /** Capacité globale d'inscriptions confirmées (null = illimitée). */
  capacity: number | null;
  publishedAt?: string;
  cancelledAt?: string;
  postponedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type Intention = "none" | "interested" | "going" | "not_interested";
export type RegistrationStatus =
  | "none"
  | "pending"
  | "confirmed"
  | "waitlisted"
  | "rejected"
  | "cancelled";
export type Presence = "unknown" | "present" | "absent" | "excused";

export interface Participation {
  id: string;
  eventId: string;
  actor: ActorReference;
  intention: Intention;
  registration: RegistrationStatus;
  presence: Presence;
  registeredAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateEventInput {
  title: string;
  description?: string;
  category: string;
  format: EventFormat;
  startsAt: string;
  endsAt: string;
  timezone?: string;
  locationText?: string;
  coverImageUrl?: string;
  language?: string;
  owner?: ActorReference;
  organizers?: ActorReference[];
  accessPolicy?: AccessPolicyInput;
  capacity?: number | null;
  /** Profil gouverné (défaut community) : défauts appliqués, surcharge bornée. */
  profile?: string;
  locationRef?: { geonPlaceId: string };
}

/** Contexte de commande : identité authentifiée, acteur effectif éventuellement représenté. */
export interface ActorContext {
  actor: ActorReference;
}

export type AvanzaDomainEventType =
  | "avanza.event.created"
  | "avanza.event.published"
  | "avanza.event.cancelled"
  | "avanza.event.postponed"
  | "avanza.event.completed"
  | "avanza.event.started"
  | "avanza.event.archived"
  | "avanza.event.owner_transferred"
  | "avanza.participation.interest_declared"
  | "avanza.participation.registered"
  | "avanza.participation.confirmed"
  | "avanza.participation.waitlisted"
  | "avanza.participation.promoted"
  | "avanza.participation.cancelled"
  | "avanza.invitation.created"
  | "avanza.invitation.accepted"
  | "avanza.invitation.declined"
  | "avanza.invitation.revoked"
  | "avanza.event.followed"
  | "avanza.event.unfollowed"
  | "avanza.collaboration.invited"
  | "avanza.collaboration.requested"
  | "avanza.collaboration.accepted"
  | "avanza.collaboration.declined"
  | "avanza.collaboration.revoked"
  | "avanza.collaboration.representative_added"
  | "avanza.collaboration.representative_removed"
  | "avanza.series.created"
  | "avanza.series.cancelled"
  | "avanza.session.created"
  | "avanza.session.published"
  | "avanza.session.cancelled"
  | "avanza.session.registered"
  | "avanza.session.promoted"
  | "avanza.session.registration_cancelled";

export interface AvanzaDomainEvent {
  id: string;
  type: AvanzaDomainEventType;
  aggregateId: string;
  /** Acteur effectif de l'action à l'origine du fait. */
  actor: ActorReference;
  payload: Record<string, unknown>;
  occurredAt: string;
}

export type InvitationStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "revoked"
  | "expired";

/**
 * Invitation individuelle (Phase 2). Entité distincte de la participation :
 * l'acceptation déclenche l'inscription par le même chemin métier que
 * `register` (politique/capacité incluses), sans jamais garantir de place.
 * Unicité : une seule invitation `pending` par (événement, destinataire).
 */
export interface Invitation {
  id: string;
  eventId: string;
  inviter: ActorReference;
  invitee: ActorReference;
  status: InvitationStatus;
  message?: string;
  /** Expiration modélisée dès la Phase 2 (contrôle à la réponse). */
  expiresAt?: string;
  respondedAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** Suivi d'événement (follow) : distinct de la participation. */
export interface EventFollow {
  id: string;
  eventId: string;
  actor: ActorReference;
  createdAt: string;
}

export type CollaborationKind = "co_organizer" | "partner";

/**
 * Statuts de collaboration distincts (revue ChatGPT Phase 3) :
 * `pending_invitation` = invitation de l'organisateur en attente,
 * `pending_request` = demande spontanée du Space en attente.
 * Aucun droit avant `accepted` explicite.
 */
export type CollaborationStatus =
  | "pending_invitation"
  | "pending_request"
  | "accepted"
  | "declined"
  | "revoked";

/**
 * Collaboration d'un Space à un événement (Phase 3). Distincte de la
 * participation individuelle : un partner n'obtient jamais indirectement
 * des droits d'organisateur ; seuls les représentants d'une collaboration
 * `co_organizer` acceptée reçoivent les droits de gestion contextuels.
 * Les représentants sont des acteurs vérifiés (appartenance Space active
 * via SpaceMembershipReader), jamais de simples identifiants déclarés.
 */
export interface SpaceCollaboration {
  id: string;
  eventId: string;
  space: ActorReference;
  kind: CollaborationKind;
  status: CollaborationStatus;
  invitedBy?: ActorReference;
  requestedBy?: ActorReference;
  /** Représentants habilités du Space pour cet événement (vérifiés). */
  representatives: ActorReference[];
  createdAt: string;
  respondedAt?: string;
  updatedAt: string;
}

export interface DiscoveryQuery {
  actor?: ActorReference | null;
  /** Recherche texte libre (titre + description, insensible à la casse). */
  query?: string;
  category?: string;
  format?: EventFormat;
  /** Filtre organisateur au format actorKey ("type:id"). */
  organizerActorKey?: string;
  /** Borne basse inclusive sur startsAt (comparaison d'instants ISO). */
  from?: string;
  /** Borne haute inclusive sur startsAt. */
  to?: string;
  sort?: "startsAt" | "recentlyPublished";
  /** Plafonné à 100 côté service. */
  limit?: number;
  offset?: number;
}

export interface DiscoveryResult {
  events: AvanzaEvent[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Relation du viewer à un événement dans son agenda personnel
 * (« Mon agenda », composition Shell lecture seule — étude calendrier
 * 2026-12-11). L'ordre de priorité est owner > organizer > participant >
 * following : un seul badge par événement.
 */
export type ViewerEventRelation = "owner" | "organizer" | "participant" | "following";

export interface ViewerAgendaQuery {
  /** Borne basse inclusive sur startsAt (ISO). Défaut service : maintenant − 24 h. */
  from?: string;
  /** Borne haute inclusive sur startsAt (ISO). Défaut service : maintenant + 90 jours. */
  to?: string;
}

export interface ViewerAgendaEntry {
  event: AvanzaEvent;
  relation: ViewerEventRelation;
  /** Présente quand la relation est `participant` (intention/inscription lisibles). */
  participation?: Participation;
}

/**
 * Résumé d'inscription du viewer sur un événement (Lot 6b) : projection
 * minimale de sa `Participation` active (`pending`/`confirmed`/`waitlisted`
 * uniquement — une intention seule n'est pas une inscription, une
 * inscription annulée/rejetée est éteinte). `id` est l'identifiant de la
 * participation, paramètre `:participantId` de la route d'annulation
 * existante (`POST /registrations/:participantId/cancel`).
 */
export interface ViewerRegistrationSummary {
  id: string;
  status: RegistrationStatus;
  intention: Intention;
}

/**
 * Phase 4 (D-P4-1..13, étude AVENZA-PHASE4) : `EventSeries` est un agrégat
 * générateur séparé — règle structurée + défauts partagés copiés aux
 * occurrences à leur création. Il ne porte ni participation ni capacité
 * propres : chaque occurrence reste un `AvanzaEvent` autonome.
 */
export type SeriesStatus = "active" | "cancelled";
export type RecurrenceFreq = "daily" | "weekly";

export interface RecurrenceRule {
  freq: RecurrenceFreq;
  /** Pas de répétition (>= 1). */
  interval: number;
  /** Semaines uniquement : jours ISO lun=1..dim=7 (défaut = jour du premier départ). */
  byWeekday?: number[];
  /** Borne inclusive sur l'instant de départ de chaque occurrence (ISO). */
  until?: string;
  /** Nombre maximal d'occurrences générées. Au moins un terminateur (until et/ou count) est requis. */
  count?: number;
}

/** Défauts partagés copiés dans chaque occurrence à sa création (jamais propagés ensuite en v1). */
export interface SeriesDefaults {
  title: string;
  description?: string;
  category: string;
  format: EventFormat;
  locationText?: string;
  coverImageUrl?: string;
  language?: string;
  /** Quota indépendant copié par occurrence (null = illimitée par occurrence). */
  capacity: number | null;
  accessPolicy: AccessPolicy;
  owner: ActorReference;
  organizers: ActorReference[];
  /** Profil gouverné de la série (hérité par les occurrences). */
  profile?: string;
  /** Référence Geon structurée héritée par les occurrences (optionnelle). */
  locationRef?: { geonPlaceId: string };
}

export interface EventSeries {
  id: string;
  status: SeriesStatus;
  rule: RecurrenceRule;
  /** Fuseau IANA de la série (récurrence en heure murale, D-P4-4). */
  timezone: string;
  /** Premier départ (instant ISO du template). */
  firstStartsAt: string;
  /** Durée d'une occurrence en minutes (fin = départ + durée). */
  durationMinutes: number;
  defaults: SeriesDefaults;
  createdBy: ActorReference;
  createdAt: string;
  updatedAt: string;
  cancelledAt?: string;
  /**
   * Empreinte canonique de la commande de création (P4.1, idempotence) :
   * un rejeu du même `seriesId` par le même propriétaire avec des
   * paramètres différents est un conflit explicite, jamais un retour
   * silencieux d'une série créée avec une autre règle.
   */
  creationFingerprint?: string;
}

export interface CreateSeriesInput {
  /** Identifiant client optionnel (idempotence des rejeux/réseau) ; UUID serveur sinon. Ni `/` ni `:`. */
  seriesId?: string;
  rule: RecurrenceRule;
  /** Fuseau IANA de la série (expansion en heure murale) — requis. */
  timezone: string;
  /** Premier départ (instant ISO du template). */
  firstStartsAt: string;
  /** Durée de chaque occurrence en minutes (> 0). */
  durationMinutes: number;
  /** Publication explicite des occurrences à la création (défaut false = draft). */
  publishOccurrences?: boolean;
  /** Profil gouverné de la série (défaut community) : défauts appliqués aux occurrences, surcharge bornée. */
  profile?: string;
  locationRef?: { geonPlaceId: string };
  title: string;
  description?: string;
  category: string;
  format: EventFormat;
  locationText?: string;
  coverImageUrl?: string;
  language?: string;
  capacity?: number | null;
  accessPolicy?: AccessPolicyInput;
  owner?: ActorReference;
  organizers?: ActorReference[];
}

export interface CreateSeriesResult {
  series: EventSeries;
  occurrences: AvanzaEvent[];
  /** true si la commande est un rejeu idempotent d'une création déjà persistée (aucune écriture ni fait émis). */
  replayed: boolean;
}

/** Lecture de série filtrée par occurrence (P4.3) : `occurrences` ne contient que celles que l'acteur peut consulter. */
export interface GetSeriesResult {
  series: EventSeries;
  occurrences: AvanzaEvent[];
}

/** Résultat de l'annulation de série (P4.2, D-P4-9). */
export interface CancelSeriesResult {
  series: EventSeries;
  /** Occurrences futures effectivement annulées par cette commande (snapshots post-transition). */
  cancelledOccurrences: AvanzaEvent[];
  /** true si la série était déjà annulée (rejeu : aucune écriture ni fait émis). */
  alreadyCancelled: boolean;
}

/** Créneau d'occurrence produit par l'expansion de la règle (avant persistance). */
export interface SeriesOccurrenceSlot {
  index: number;
  startsAt: string;
  endsAt: string;
}

/**
 * Phase 4b (D-B1..B12, étude AVENZA-PHASE4B) : `EventSession` est le
 * programme élémentaire d'une occurrence — agrégat séparé, capacité propre
 * interne en v1 (`capacityAuthority: "internal"`, contrat fermé préparant
 * P4c sans aucun couplage Booking). `SessionRegistration` est l'entité
 * d'inscription distincte (prérequis : participation confirmée à
 * l'occurrence ; P4b.2 sous HOLD transactionnel).
 */
export type SessionStatus = "draft" | "published" | "cancelled";
/** Autorité de capacité d'une session (D-C1) : interne Avenza ou déléguée Booking, jamais les deux. */
export type SessionCapacityAuthority = "internal" | "booking";
export type SessionRegistrationStatus = "confirmed" | "waitlisted" | "cancelled";

export interface EventSession {
  id: string;
  /** Occurrence porteuse (AvanzaEvent.id). */
  eventId: string;
  title: string;
  description?: string;
  startsAt: string;
  endsAt: string;
  locationText?: string;
  /** Référence Geon structurée optionnelle (résolue à la lecture P5.2). */
  locationRef?: { geonPlaceId: string };
  /** Références déclaratives du registre gouverné — aucun droit conféré. */
  speakers: ActorReference[];
  /** Capacité propre de la session (null = illimitée pour la session). */
  capacity: number | null;
  status: SessionStatus;
  /** Autorité de capacité explicite v1 (Booking délégué seulement en P4c). */
  capacityAuthority: SessionCapacityAuthority;
  createdBy: ActorReference;
  createdAt: string;
  updatedAt: string;
  cancelledAt?: string;
}

export interface SessionRegistration {
  id: string;
  sessionId: string;
  /** Dénormalisé pour les requêtes par occurrence (cascade annulation participation). */
  eventId: string;
  actor: ActorReference;
  registration: SessionRegistrationStatus;
  createdAt: string;
  updatedAt: string;
  cancelledAt?: string;
}

export interface CreateSessionInput {
  title: string;
  description?: string;
  startsAt: string;
  endsAt: string;
  locationText?: string;
  locationRef?: { geonPlaceId: string };
  speakers?: ActorReference[];
  capacity?: number | null;
}

export interface CancelSessionResult {
  session: EventSession;
  alreadyCancelled: boolean;
}

export interface RegisterSessionResult {
  registration: SessionRegistration;
  /** true si l'acteur avait déjà une inscription active (aucune écriture ni fait émis). */
  replayed: boolean;
}

export interface CancelSessionRegistrationResult {
  registration: SessionRegistration;
  alreadyCancelled: boolean;
  /** Inscription promue de la liste d'attente par cette annulation, le cas échéant. */
  promoted: SessionRegistration | null;
}

/** Rapport organisateur calculé à la demande (P5.1, D-P5-7) — lecture seule, jamais d'entrepôt. */
export interface ReportSourceStatus {
  source: string;
  status: "ok" | "unavailable";
  detail?: string;
}

export interface EventReportSessionEntry {
  sessionId: string;
  title: string;
  status: SessionStatus;
  authority: SessionCapacityAuthority;
  /** Comptages par statut (internes ou Booking selon l'autorité). */
  countsByStatus: Record<string, number>;
  /**
   * Phase 5 P5.3.3 : confirmations de paiement durables du slot via la
   * source Booking uniquement (aucune donnée Shifty copiée). `null` =
   * source indisponible/absente — signalé aussi par la source
   * `booking-payments` du rapport, jamais présenté comme zéro.
   */
  paymentConfirmedCount?: number | null;
}

export interface EventReport {
  eventId: string;
  profile?: string;
  status: EventStatus;
  participationCounts: Record<string, number>;
  presenceCounts: Record<string, number>;
  sessions: EventReportSessionEntry[];
  collaborationsByStatus: Record<string, number>;
  auditCount: number;
  sources: ReportSourceStatus[];
}

export interface SeriesReport {
  seriesId: string;
  occurrencesByStatus: Record<string, number>;
  perOccurrence: EventReport[];
  sources: ReportSourceStatus[];
}

/** Lien événement↔incident Solidarity (P5.4, D-P5-4) : référence opaque, Solidarity reste autorité. */
export interface EventIncidentLink {
  id: string;
  eventId: string;
  incidentRef: string;
  kind?: string;
  createdBy: ActorReference;
  createdAt: string;
}

export interface CreateIncidentLinkInput {
  incidentRef: string;
  kind?: string;
}

export interface IncidentLinkView {
  link: EventIncidentLink;
  /** false = référence morte/indisponible signalée (historique conservé, jamais purgé). */
  resolved: boolean;
}

export interface CreateIncidentLinkResult {
  link: EventIncidentLink;
  replayed: boolean;
}

export interface ListIncidentLinksResult {
  links: IncidentLinkView[];
  degraded: boolean;
}

/**
 * Phase 4c (D-C2/D-C6) : lien canonique Avenza↔Booking d'une session
 * déléguée. Autorité du lien côté Avenza ; aucune copie de disponibilité ni
 * de réservations. La progression de compensation est persistée pour une
 * reprise sans répétition aveugle des étapes réussies.
 */
export type CommitmentStatus = "suspended" | "active" | "release_pending" | "released";

export interface CommitmentReleaseSteps {
  resourceSuspended: boolean;
  slotCancelled: boolean;
  reservationsCancelled: boolean;
  resourceWithdrawn: boolean;
}

export interface EventResourceCommitment {
  id: string;
  sessionId: string;
  eventId: string;
  resourceId: string;
  slotId: string;
  authority: "booking";
  status: CommitmentStatus;
  providerId: string;
  spaceId?: string;
  releaseSteps: CommitmentReleaseSteps;
  createdAt: string;
  updatedAt: string;
}

export type BookingCompensationKind = "session_release" | "participation_cancel";
export type BookingCompensationStatus = "pending" | "done" | "failed";

/** Trace durable d'une compensation Booking à exécuter/reprendre (P4c.3). */
export interface BookingCompensation {
  id: string;
  kind: BookingCompensationKind;
  sessionId: string;
  eventId: string;
  commitmentId?: string;
  /** Slot Booking concerné (reprise sans relecture du commitment). */
  slotId?: string;
  bookingReservationId?: string;
  actorKey: string;
  /** Acteur Booking (customerId) pour les compensations participation_cancel. */
  bookingActorId?: string;
  status: BookingCompensationStatus;
  attempts: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RunCompensationsResult {
  processed: number;
  done: number;
  failed: number;
}

export interface DelegateSessionInput {
  /** Fournisseur Booking explicite (jamais déduit du propriétaire) — validé par Booking. */
  providerId: string;
  spaceId?: string;
  /** Capacité du slot délégué ; requise si la session interne est illimitée (capacity null). */
  slotCapacity?: number;
}

export interface DelegateSessionResult {
  session: EventSession;
  commitment: EventResourceCommitment;
}

/** Entrée unifiée de lecture des inscriptions d'une session (P4c.2a). */
export interface SessionRegistrationView {
  /** Id d'inscription interne ou de réservation Booking selon la source. */
  id: string;
  actorId: string;
  /** Statut source : confirmed|waitlisted|cancelled (interne) ; statut Booking brut (délégué). */
  status: string;
  createdAt: string;
  holdExpiresAt?: string;
  mine: boolean;
}

export interface ListSessionRegistrationsResult {
  session: EventSession;
  source: "internal" | "booking";
  registrations: SessionRegistrationView[];
}

export interface AuditRecord {
  id: string;
  eventId?: string;
  actor: ActorReference;
  action: string;
  at: string;
  details?: Record<string, unknown>;
}
