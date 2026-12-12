/**
 * Port consommateur Booking pour les sessions déléguées (Phase 4c) :
 * Avenza ne connaît que ce contrat typé — jamais l'implémentation Booking
 * (composition Shell uniquement, voir src/server/booking-session-wiring.ts).
 * Déclaration idempotente (upsert versionné Booking), slot réutilisé par
 * fenêtre, suspension gardée provider côté Booking.
 */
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
}
