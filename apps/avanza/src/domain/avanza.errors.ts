/** Erreurs typées du domaine Avenza (aucune dépendance infrastructure). */

export class AvanzaValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AvanzaValidationError";
  }
}

export class UnknownActorTypeError extends AvanzaValidationError {
  constructor(actorType: string) {
    super(
      `Type d'acteur inconnu ou non enregistré : "${actorType}". ` +
        `Enregistrez le type dans le registre gouverné avant toute utilisation.`,
    );
    this.name = "UnknownActorTypeError";
  }
}

export class EventNotFoundError extends Error {
  constructor(eventId: string) {
    super(`Événement introuvable : ${eventId}`);
    this.name = "EventNotFoundError";
  }
}

export class ParticipationNotFoundError extends Error {
  constructor(participationId: string) {
    super(`Participation introuvable : ${participationId}`);
    this.name = "ParticipationNotFoundError";
  }
}

export class InvalidEventTransitionError extends Error {
  constructor(from: string, to: string) {
    super(`Transition d'événement interdite : ${from} -> ${to}`);
    this.name = "InvalidEventTransitionError";
  }
}

export class EventNotVisibleError extends Error {
  constructor(eventId: string) {
    super(`Événement non visible pour cet acteur : ${eventId}`);
    this.name = "EventNotVisibleError";
  }
}

export class ForbiddenEventActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ForbiddenEventActionError";
  }
}

export class InvitationNotFoundError extends Error {
  constructor(invitationId: string) {
    super(`Invitation introuvable : ${invitationId}`);
    this.name = "InvitationNotFoundError";
  }
}

export class CollaborationNotFoundError extends Error {
  constructor(collaborationId: string) {
    super(`Collaboration introuvable : ${collaborationId}`);
    this.name = "CollaborationNotFoundError";
  }
}

export class SeriesNotFoundError extends Error {
  constructor(seriesId: string) {
    super(`Série introuvable : ${seriesId}`);
    this.name = "SeriesNotFoundError";
  }
}

/**
 * Conflit d'unicité de série (idempotence P4.1, D-P4-5) : levée par le
 * repository quand l'identifiant existe déjà. Le service distingue ensuite
 * même-propriétaire (retour de l'existant) vs autre propriétaire (rejet
 * sans divulgation) — le message ne doit jamais exposer la série existante.
 */
export class SeriesAlreadyExistsError extends Error {
  constructor(seriesId: string) {
    super(`Série déjà existante : ${seriesId}`);
    this.name = "SeriesAlreadyExistsError";
  }
}

/**
 * Rejeu d'un `seriesId` par son propriétaire avec des paramètres de
 * création différents (empreinte divergente) : conflit explicite, la série
 * existante n'est ni retournée ni modifiée (P4.1, critère ChatGPT).
 */
export class SeriesIdempotencyConflictError extends Error {
  constructor(seriesId: string) {
    super(`Conflit d'idempotence de série : paramètres divergents pour ${seriesId}`);
    this.name = "SeriesIdempotencyConflictError";
  }
}

export class SessionNotFoundError extends Error {
  constructor(sessionId: string) {
    super(`Session introuvable : ${sessionId}`);
    this.name = "SessionNotFoundError";
  }
}

/** Conflit d'unicité d'identifiant de session (repository, P4b.0). */
export class SessionAlreadyExistsError extends Error {
  constructor(sessionId: string) {
    super(`Session déjà existante : ${sessionId}`);
    this.name = "SessionAlreadyExistsError";
  }
}

export class SessionRegistrationNotFoundError extends Error {
  constructor(registrationId: string) {
    super(`Inscription de session introuvable : ${registrationId}`);
    this.name = "SessionRegistrationNotFoundError";
  }
}

/**
 * Indisponibilité Booking en lecture déléguée (P4c.2b) : timeout, panne ou
 * réponse invalide du reader — jamais convertie en liste vide ni en
 * disponibilité fictive. Mappée en 503 par le contrôleur.
 */
export class BookingUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BookingUnavailableError";
  }
}

/** Indisponibilité Geon en résolution de lieu (P5.2) — 503 explicite, jamais de résolution inventée. */
export class GeonUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeonUnavailableError";
  }
}

export class IncidentLinkNotFoundError extends Error {
  constructor(linkId: string) {
    super(`Lien incident introuvable : ${linkId}`);
    this.name = "IncidentLinkNotFoundError";
  }
}

/** Port d'écriture Solara absent ou Solara indisponible (P5.5) — 503 explicite, jamais de publication simulée. */
export class SolaraUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SolaraUnavailableError";
  }
}

/**
 * P1 P5.5 : le post Solara existe mais l'audit Avenza a échoué — fenêtre de
 * panne sans atomicité distribuée (documentée §9) ; le postId permet la
 * réconciliation manuelle (le post reste retrouvable chez Solara par
 * métadonnées official/eventId).
 */
export class AnnouncementAuditError extends Error {
  constructor(
    public readonly postId: string,
    cause: unknown,
  ) {
    super(
      `Annonce publiée chez Solara (post ${postId}) mais audit Avenza échoué : ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    this.name = "AnnouncementAuditError";
  }
}

export class DelegationRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DelegationRequiredError";
  }
}
