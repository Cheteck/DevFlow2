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

export class DelegationRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DelegationRequiredError";
  }
}
