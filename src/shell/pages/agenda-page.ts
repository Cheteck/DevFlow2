/**
 * @shell/pages — « Mon agenda » (SSR, lecture seule).
 *
 * Page Shell transverse (étude calendrier 2026-12-11 : GO progressif pour
 * une vue agrégée lecture seule, NO-GO pour un BAC Calendar). La composition
 * serveur (`src/server/agenda-composition.ts`) fusionne les lectures viewer
 * des BAC propriétaires (Avenza événements, Booking réservations) en
 * mémoire, sans copie durable et sans élargir aucun droit source : cette
 * page ne fait que rendre la liste chronologique reçue, avec liens de
 * retour vers les BAC. Une source en échec est signalée explicitement
 * (« Données indisponibles ») plutôt qu'omise en silence.
 */

import { escapeHtml } from "@mosaix/support";

export type AgendaEventRelation = "owner" | "organizer" | "participant" | "following";

export type AgendaEntryView =
  | {
      kind: "event";
      id: string;
      title: string;
      startsAt: string;
      endsAt?: string;
      timezone?: string;
      locationText?: string;
      status: string;
      relation: AgendaEventRelation;
      intention?: string;
      registration?: string;
      href: string;
    }
  | {
      kind: "booking";
      id: string;
      title: string;
      startsAt: string;
      endsAt?: string;
      timezone?: string;
      status: string;
      href: string;
    };

export type AgendaSourceId = "avanza" | "booking";

export interface AgendaViewOptions {
  readonly entries: readonly AgendaEntryView[];
  /** Fenêtre affichée (ISO), bornes incluses côté sources. */
  readonly from: string;
  readonly to: string;
  /** Sources en échec sur cette requête (état explicite, jamais masqué). */
  readonly degradedSources: readonly AgendaSourceId[];
}

const EVENT_RELATION_LABELS: Record<AgendaEventRelation, string> = {
  owner: "Organisé par vous",
  organizer: "Co-organisateur",
  participant: "Participant",
  following: "Suivi",
};

const EVENT_STATUS_LABELS: Record<string, string> = {
  draft: "Brouillon",
  published: "Publié",
  ongoing: "En cours",
  postponed: "Reporté",
  cancelled: "Annulé",
  completed: "Terminé",
  archived: "Archivé",
};

const BOOKING_STATUS_LABELS: Record<string, string> = {
  confirmed: "Confirmée",
  held: "En attente",
  pending: "En attente",
  checked_in: "Commencée",
  completed: "Terminée",
  cancelled: "Annulée",
};

function formatWhen(iso: string, timezone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const base: Intl.DateTimeFormatOptions = {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  };
  try {
    return new Intl.DateTimeFormat("fr-FR", timezone ? { ...base, timeZone: timezone } : base).format(
      date,
    );
  } catch {
    return new Intl.DateTimeFormat("fr-FR", base).format(date);
  }
}

function dateInputValue(iso: string): string {
  return iso.slice(0, 10);
}

function renderEntry(entry: AgendaEntryView): string {
  const isEvent = entry.kind === "event";
  const badge = isEvent ? "Événement" : "Réservation";
  const detail = isEvent
    ? [
        EVENT_RELATION_LABELS[entry.relation],
        entry.registration && entry.registration !== "none"
          ? `Inscription : ${entry.registration}`
          : entry.intention && entry.intention !== "none"
            ? `Intention : ${entry.intention}`
            : undefined,
        EVENT_STATUS_LABELS[entry.status] ?? entry.status,
      ]
        .filter(Boolean)
        .join(" · ")
    : (BOOKING_STATUS_LABELS[entry.status] ?? entry.status);
  const location =
    isEvent && entry.locationText ? ` · ${escapeHtml(entry.locationText)}` : "";
  const endText = entry.endsAt
    ? ` → ${escapeHtml(formatWhen(entry.endsAt, entry.timezone))}`
    : "";
  return `
      <a href="${escapeHtml(entry.href)}" class="flex items-center gap-3 px-4 py-3 rounded-2xl bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 hover:border-primary/30 transition">
        <span class="material-symbols-outlined ${isEvent ? "text-primary" : "text-secondary"} text-2xl shrink-0" aria-hidden="true">${isEvent ? "event" : "event_available"}</span>
        <span class="flex-1 min-w-0">
          <span class="block text-sm font-bold text-on-surface truncate">${escapeHtml(entry.title)}</span>
          <span class="block text-xs text-on-surface-variant truncate">${escapeHtml(formatWhen(entry.startsAt, entry.timezone))}${endText}${location}</span>
          <span class="block text-[11px] text-on-surface-variant/80 truncate">${escapeHtml(badge)} · ${escapeHtml(detail)}</span>
        </span>
        <span class="material-symbols-outlined text-on-surface-variant/50 text-lg shrink-0" aria-hidden="true">chevron_right</span>
      </a>`;
}

function renderDegradedNotice(sources: readonly AgendaSourceId[]): string {
  if (sources.length === 0) return "";
  const labels = sources.map((s) => (s === "avanza" ? "événements (Avenza)" : "réservations (Booking)"));
  return `
    <div class="flex items-start gap-2.5 px-4 py-3 rounded-2xl bg-surface-container-low border border-outline-variant/30" role="status">
      <span class="material-symbols-outlined text-on-surface-variant text-xl shrink-0" aria-hidden="true">cloud_off</span>
      <p class="text-xs text-on-surface-variant">
        <span class="font-bold text-on-surface">Données indisponibles</span> pour : ${escapeHtml(labels.join(", "))}.
        Le reste de votre agenda reste affiché.
      </p>
    </div>`;
}

/** Rendu du contenu de la page (le chrome vient de `renderBacPage`). */
export function renderAgendaView(options: AgendaViewOptions): string {
  const { entries, from, to, degradedSources } = options;
  const list =
    entries.length > 0
      ? `<div class="flex flex-col gap-2" data-agenda-entries="${entries.length}">${entries.map(renderEntry).join("")}</div>`
      : `
    <div class="text-center py-10 space-y-2" data-agenda-empty="true">
      <span class="material-symbols-outlined text-4xl text-primary/40" aria-hidden="true">event_busy</span>
      <p class="font-bold text-sm text-on-surface">Aucun engagement sur la période</p>
      <p class="text-xs text-on-surface-variant">Vos événements Avenza et vos réservations Booking apparaîtront ici.</p>
    </div>`;

  return `
    <div class="space-y-5">
      <div class="flex items-center gap-3">
        <a href="/" class="shrink-0 w-11 h-11 rounded-full bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 text-on-surface flex items-center justify-center transition" aria-label="Retour à l'accueil" title="Retour">
          <span class="material-symbols-outlined text-xl" aria-hidden="true">arrow_back</span>
        </a>
        <div class="min-w-0">
          <h1 class="text-lg font-bold text-on-surface truncate">Mon agenda</h1>
          <p class="text-xs text-on-surface-variant truncate">Vos événements et réservations, en lecture seule.</p>
        </div>
      </div>

      ${renderDegradedNotice(degradedSources)}

      <form id="agenda-form" action="/agenda" method="GET" class="flex flex-wrap items-end gap-3">
        <label class="flex flex-col gap-1">
          <span class="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">Du</span>
          <input type="date" name="from" value="${escapeHtml(dateInputValue(from))}" class="px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/25 text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/25" />
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">Au</span>
          <input type="date" name="to" value="${escapeHtml(dateInputValue(to))}" class="px-3 py-2 rounded-xl bg-surface-container-low border border-outline-variant/25 text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/25" />
        </label>
        <button type="submit" class="px-4 py-2 rounded-xl bg-primary-solid hover:bg-primary/90 text-on-primary text-xs font-bold transition cursor-pointer">Actualiser</button>
      </form>

      <section class="space-y-3" aria-live="polite">
        <p class="text-xs text-on-surface-variant">${entries.length} engagement${entries.length > 1 ? "s" : ""} sur la période</p>
        ${list}
      </section>

      <nav class="flex flex-wrap gap-2" aria-label="Retour aux sources">
        <a href="/avanza" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 text-xs font-semibold text-on-surface-variant hover:text-on-surface transition">
          <span class="material-symbols-outlined text-sm" aria-hidden="true">event</span> Gérer mes événements (Avenza)
        </a>
        <a href="/booking" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 text-xs font-semibold text-on-surface-variant hover:text-on-surface transition">
          <span class="material-symbols-outlined text-sm" aria-hidden="true">event_available</span> Rechercher et réserver (Booking)
        </a>
      </nav>
    </div>`;
}
