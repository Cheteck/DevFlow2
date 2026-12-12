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
  /** Réservé D4 (séries récurrentes) : toujours null en Phase 1. */
  seriesId?: string | null;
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
  | "avanza.collaboration.representative_removed";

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

export interface AuditRecord {
  id: string;
  eventId?: string;
  actor: ActorReference;
  action: string;
  at: string;
  details?: Record<string, unknown>;
}
