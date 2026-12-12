/**
 * Contrat d'erreurs exposé par la couche application à la présentation.
 * La matrice architecturale (mosaix/element-types) interdit à
 * app-presentation d'importer des valeurs de app-domain : le contrôleur
 * mappe les erreurs via ce point de passage (les types domaine restent
 * importables en type-only, tolérés par la règle intra-BAC).
 */
export {
  AvanzaValidationError,
  BookingUnavailableError,
  GeonUnavailableError,
  IncidentLinkNotFoundError,
  SolaraUnavailableError,
  AnnouncementAuditError,
  CollaborationNotFoundError,
  DelegationRequiredError,
  EventNotFoundError,
  EventNotVisibleError,
  ForbiddenEventActionError,
  InvalidEventTransitionError,
  InvitationNotFoundError,
  ParticipationNotFoundError,
  SeriesAlreadyExistsError,
  SeriesIdempotencyConflictError,
  SeriesNotFoundError,
  SessionAlreadyExistsError,
  SessionNotFoundError,
  SessionRegistrationNotFoundError,
  UnknownActorTypeError,
} from "../domain/avanza.errors.js";
