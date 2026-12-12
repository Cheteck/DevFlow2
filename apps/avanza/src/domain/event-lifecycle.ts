import type { EventStatus } from "./avanza.model.js";
import { InvalidEventTransitionError } from "./avanza.errors.js";

/**
 * Table de transitions du cycle de vie (PRD-0013 §5) — source unique.
 * COMPLETED ne revient jamais à PUBLISHED ; CANCELLED est terminal pour
 * l'occurrence ; ARCHIVED est un archivage, pas une réouverture.
 */
export const EVENT_TRANSITIONS: Readonly<Record<EventStatus, readonly EventStatus[]>> = {
  draft: ["published", "cancelled"],
  published: ["ongoing", "postponed", "cancelled"],
  ongoing: ["completed", "cancelled", "postponed"],
  postponed: ["published", "cancelled"],
  completed: ["archived"],
  cancelled: ["archived"],
  archived: [],
};

export function canTransitionEvent(from: EventStatus, to: EventStatus): boolean {
  return EVENT_TRANSITIONS[from].includes(to);
}

export function assertEventTransition(from: EventStatus, to: EventStatus): void {
  if (!canTransitionEvent(from, to)) {
    throw new InvalidEventTransitionError(from, to);
  }
}
