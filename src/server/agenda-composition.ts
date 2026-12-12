/**
 * @server — Composition « Mon agenda » (Shell, lecture seule).
 *
 * Étude calendrier 2026-12-11 (§4, tranche minimale) : le Shell compose en
 * mémoire les lectures viewer des BAC propriétaires — événements Avenza
 * (propriétaire/organisateur/participant/suiveur, droits évalués chez
 * Avenza) et réservations Booking du viewer (client forcé à l'identité
 * vérifiée) — sans copie durable, sans accès direct aux tables d'autrui et
 * sans élargir aucun droit source. Tri chronologique stable sur une
 * fenêtre temporelle bornée (défaut : −24 h → +90 jours).
 *
 * Une source absente ou en échec n'est jamais omise en silence : elle est
 * reportée dans `degradedSources`, rendue « Données indisponibles » par la
 * page. Les ports sont structurels et minimaux (aucune importation des
 * domaines BAC) : les services câblés les satisfont par construction.
 */

import type {
  AgendaEntryView,
  AgendaEventRelation,
  AgendaSourceId,
} from "../shell/pages/agenda-page.js";

export interface AgendaAvanzaPort {
  listViewerAgenda(
    actor: { actorType: string; actorId: string; actorOrigin?: string },
    query: { from?: string; to?: string },
  ): Promise<
    readonly {
      event: {
        id: string;
        title: string;
        startsAt: string;
        endsAt?: string;
        timezone?: string;
        locationText?: string;
        status: string;
      };
      relation: AgendaEventRelation;
      participation?: { intention?: string; registration?: string };
    }[]
  >;
}

export interface AgendaBookingPort {
  listReservationsByCustomer(
    customerId: string,
  ): Promise<
    readonly {
      id: string;
      status: string;
      slotStartTime?: string;
      slotEndTime?: string;
      slotTimezone?: string;
      slotServiceName?: string;
    }[]
  >;
}

export interface AgendaPorts {
  avanza?: AgendaAvanzaPort;
  booking?: AgendaBookingPort;
}

export class AgendaValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgendaValidationError";
  }
}

export interface AgendaWindow {
  from: string;
  to: string;
}

export interface AgendaResult extends AgendaWindow {
  entries: AgendaEntryView[];
  degradedSources: AgendaSourceId[];
}

/** Fenêtre bornée par défaut (propositions explicites sinon), validée ISO. */
export function resolveAgendaWindow(
  fromParam?: string | null,
  toParam?: string | null,
  now: Date = new Date(),
): AgendaWindow {
  const from = fromParam?.trim() ? fromParam.trim() : new Date(now.getTime() - 24 * 3600_000).toISOString();
  const to = toParam?.trim() ? toParam.trim() : new Date(now.getTime() + 90 * 24 * 3600_000).toISOString();
  const fromMs = new Date(from).getTime();
  const toMs = new Date(to).getTime();
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
    throw new AgendaValidationError("Paramètres from/to doivent être des dates ISO valides.");
  }
  if (fromMs > toMs) {
    throw new AgendaValidationError("Fenêtre d'agenda invalide : from postérieur à to.");
  }
  // Fenêtre personnalisée bornée (revue ChatGPT clôture agenda) : 366 jours max.
  if (toMs - fromMs > 366 * 24 * 3600_000) {
    throw new AgendaValidationError("Fenêtre d'agenda trop large (366 jours maximum).");
  }
  return { from, to };
}

/** Statuts de réservation qui ne constituent plus un engagement à venir. */
const BOOKING_INACTIVE_STATUSES = new Set(["cancelled", "completed"]);

/**
 * `viewerId` est l'identité vérifiée de la session Shell : les deux wrappers
 * HTTP dérivent leur principal de ce même `currentUser.id` (Booking force
 * `customerId = principal.sub`, Avenza lit `principal.sub` comme actorId) —
 * équivalence d'identité vérifiée par construction et par le test navigateur
 * réel (revue ChatGPT clôture agenda, Q3), jamais d'une donnée client libre.
 */
export async function buildViewerAgenda(
  ports: AgendaPorts,
  viewerId: string,
  window: AgendaWindow,
): Promise<AgendaResult> {
  const entries: AgendaEntryView[] = [];
  const degradedSources: AgendaSourceId[] = [];
  const fromMs = new Date(window.from).getTime();
  const toMs = new Date(window.to).getTime();

  // Avenza : droits déjà évalués chez le propriétaire (vue viewer).
  if (!ports.avanza) {
    degradedSources.push("avanza");
  } else {
    try {
      const agenda = await ports.avanza.listViewerAgenda(
        { actorType: "individual", actorId: viewerId, actorOrigin: "citadelle" },
        { from: window.from, to: window.to },
      );
      for (const item of agenda) {
        entries.push({
          kind: "event",
          id: item.event.id,
          title: item.event.title,
          startsAt: item.event.startsAt,
          endsAt: item.event.endsAt,
          timezone: item.event.timezone,
          locationText: item.event.locationText,
          status: item.event.status,
          relation: item.relation,
          intention: item.participation?.intention,
          registration: item.participation?.registration,
          href: "/avanza",
        });
      }
    } catch {
      degradedSources.push("avanza");
    }
  }

  // Booking : réservations du seul viewer, placées par le slot joint.
  if (!ports.booking) {
    degradedSources.push("booking");
  } else {
    try {
      const reservations = await ports.booking.listReservationsByCustomer(viewerId);
      for (const reservation of reservations) {
        if (!reservation.slotStartTime) continue;
        if (BOOKING_INACTIVE_STATUSES.has(reservation.status)) continue;
        const startMs = new Date(reservation.slotStartTime).getTime();
        if (Number.isNaN(startMs) || startMs < fromMs || startMs > toMs) continue;
        entries.push({
          kind: "booking",
          id: reservation.id,
          title: reservation.slotServiceName?.trim() || "Réservation Booking",
          startsAt: reservation.slotStartTime,
          endsAt: reservation.slotEndTime,
          timezone: reservation.slotTimezone,
          status: reservation.status,
          href: "/booking",
        });
      }
    } catch {
      degradedSources.push("booking");
    }
  }

  entries.sort(
    (a, b) =>
      new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime() ||
      a.kind.localeCompare(b.kind) ||
      a.id.localeCompare(b.id),
  );
  return { entries, from: window.from, to: window.to, degradedSources };
}
