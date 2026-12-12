/**
 * Port consommateur Booking pour les sessions déléguées (Phase 4c) :
 * Avenza ne connaît que ce contrat typé — jamais l'implémentation Booking
 * (composition Shell uniquement, voir src/server/booking-session-wiring.ts).
 * Déclaration idempotente (upsert versionné Booking), slot réutilisé par
 * fenêtre, suspension gardée provider côté Booking.
 */
/** Vue minimale d'une réservation Booking pour la lecture déléguée (P4c.2a) — aucun type Booking importé. */
export interface BookingReservationView {
  id: string;
  customerId: string;
  /** Statut Booking brut (« confirmed », « held », « cancelled »…) — jamais réinterprété. */
  status: string;
  createdAt: string;
  holdExpiresAt?: string;
}

export interface BookingSessionPort {
  declareSessionResource(args: {
    providerId: string;
    spaceId?: string;
    sessionId: string;
    title: string;
    locationText?: string;
    startsAt: string;
    endsAt: string;
    timezone: string;
    actorId: string;
  }): Promise<{ resourceId: string; version: number }>;

  suspendResource(resourceId: string, actorId: string): Promise<void>;

  ensureSessionSlot(args: {
    resourceId: string;
    providerId: string;
    spaceId?: string;
    serviceName: string;
    startsAt: string;
    endsAt: string;
    timezone: string;
    capacity: number;
    actorId: string;
  }): Promise<{ slotId: string }>;

  /**
   * P4c.2a — lecture des réservations d'un slot (organisateur fournisseur :
   * droits vérifiés côté Booking). Toute erreur Booking est propagée —
   * jamais de liste vide simulée en cas d'indisponibilité.
   */
  listSlotReservationsForProvider(args: {
    providerId: string;
    slotId: string;
    actorId: string;
  }): Promise<BookingReservationView[]>;

  /** P4c.2a — lecture des réservations propres de l'acteur sur un slot. */
  listMySlotReservations(args: {
    slotId: string;
    customerId: string;
  }): Promise<BookingReservationView[]>;

  /** P4c.3 — annulation idempotente du slot (droits provider côté Booking). */
  cancelSlot(slotId: string, actorId: string): Promise<void>;
  /** P4c.3 — retrait idempotent de la ressource déclarée. */
  withdrawResource(resourceId: string, actorId: string): Promise<void>;
  /** P4c.3 — annulation idempotente d'une réservation (acteur = client ou fournisseur). */
  cancelReservation(reservationId: string, actorId: string): Promise<void>;

  /**
   * Phase 5 P5.3.3 — nombre de confirmations de paiement durables du slot
   * (source Booking uniquement, aucune donnée Shifty). Optionnel dans le
   * contrat : absent ou en échec ⇒ reporting dégradé explicite
   * (`booking-payments` unavailable), jamais un zéro simulé.
   */
  countPaymentConfirmationsBySlot?(args: { slotId: string }): Promise<number>;
}
