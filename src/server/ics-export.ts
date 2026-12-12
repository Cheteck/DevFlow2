/**
 * @server — Export iCalendar (grille agenda + ICS).
 *
 * Réutilise le générateur corrigé de Booking (RFC 5545 : TZID + VTIMEZONE,
 * SEQUENCE, pliage, échappement) exposé par son composition root public —
 * aucun import Booking dans Avenza, aucune copie de disponibilité : les
 * entrées d'agenda sont projetées en événements à chaque export.
 */

import { IcsCalendarGenerator, type IcsEventOptions } from "../../apps/booking/src/composition-root.js";
import type { AgendaEntryView } from "../shell/pages/agenda-page.js";

export interface IcsEventSource {
  id: string;
  title: string;
  description?: string;
  locationText?: string;
  startsAt: string;
  endsAt?: string;
  timezone?: string;
}

export function toIcsEventOptions(source: IcsEventSource, uid: string): IcsEventOptions {
  return {
    uid,
    summary: source.title,
    description: source.description,
    location: source.locationText,
    startTime: new Date(source.startsAt),
    endTime: new Date(source.endsAt ?? source.startsAt),
    timezone: source.timezone || undefined,
  };
}

export function generateEventIcs(event: IcsEventSource): string {
  return IcsCalendarGenerator.generateEvent(toIcsEventOptions(event, `avanza-${event.id}`));
}

export function generateAgendaIcs(entries: readonly AgendaEntryView[]): string {
  const options = entries.map((entry) =>
    toIcsEventOptions(
      {
        id: entry.id,
        title: entry.title,
        startsAt: entry.startsAt,
        endsAt: entry.endsAt,
        timezone: entry.timezone,
        locationText: entry.kind === "event" ? entry.locationText : undefined,
      },
      entry.kind === "event" ? `avanza-${entry.id}` : entry.id,
    ),
  );
  return IcsCalendarGenerator.generateCalendar(options);
}
