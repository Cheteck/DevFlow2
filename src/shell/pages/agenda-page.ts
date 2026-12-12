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

export type AgendaViewMode = "list" | "week" | "month";

export interface AgendaViewOptions {
  readonly entries: readonly AgendaEntryView[];
  /** Fenêtre affichée (ISO), bornes incluses côté sources. */
  readonly from: string;
  readonly to: string;
  /** Sources en échec sur cette requête (état explicite, jamais masqué). */
  readonly degradedSources: readonly AgendaSourceId[];
  /** Mode d'affichage (défaut list). */
  readonly view?: AgendaViewMode;
  /** Ancrage grille ISO (lundi de la semaine / premier du mois affichés). */
  readonly anchor?: string;
}

export function normalizeAgendaView(raw: string | null | undefined): AgendaViewMode {
  return raw === "week" || raw === "month" ? raw : "list";
}

function parseAnchorDate(raw: string | null | undefined, now: Date): { y: number; m: number; d: number } {
  const fallback = { y: now.getUTCFullYear(), m: now.getUTCMonth() + 1, d: now.getUTCDate() };
  if (!raw) return fallback;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (!match) return fallback;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return fallback;
  return { y, m, d };
}

function isoDateOf(y: number, m: number, d: number): string {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function weekdayMon0(y: number, m: number, d: number): number {
  const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return jsDay === 0 ? 6 : jsDay - 1;
}

function addDaysUtc(y: number, m: number, d: number, days: number): { y: number; m: number; d: number } {
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

/**
 * Résout l'ancrage d'une grille (semaine commençant lundi / mois civil) en
 * fenêtre ISO [from, to) pour la composition serveur.
 */
export function resolveGridAnchor(
  view: AgendaViewMode,
  anchorParam: string | null | undefined,
  now: Date = new Date(),
): { anchor: string; from: string; to: string } {
  const base = parseAnchorDate(anchorParam, now);
  if (view === "month") {
    const first = { y: base.y, m: base.m, d: 1 };
    const next = base.m === 12 ? { y: base.y + 1, m: 1, d: 1 } : { y: base.y, m: base.m + 1, d: 1 };
    return {
      anchor: isoDateOf(first.y, first.m, first.d),
      from: `${isoDateOf(first.y, first.m, first.d)}T00:00:00.000Z`,
      to: `${isoDateOf(next.y, next.m, next.d)}T00:00:00.000Z`,
    };
  }
  const monday = addDaysUtc(base.y, base.m, base.d, -weekdayMon0(base.y, base.m, base.d));
  const nextMonday = addDaysUtc(monday.y, monday.m, monday.d, 7);
  return {
    anchor: isoDateOf(monday.y, monday.m, monday.d),
    from: `${isoDateOf(monday.y, monday.m, monday.d)}T00:00:00.000Z`,
    to: `${isoDateOf(nextMonday.y, nextMonday.m, nextMonday.d)}T00:00:00.000Z`,
  };
}

/** Date locale (YYYY-MM-DD) d'un engagement dans SON fuseau (repli UTC). */
function entryLocalDateKey(entry: AgendaEntryView): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: entry.timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(entry.startsAt));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    return entry.startsAt.slice(0, 10);
  }
}

function entryLocalTime(entry: AgendaEntryView): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      timeZone: entry.timezone || "UTC",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(entry.startsAt));
  } catch {
    return entry.startsAt.slice(11, 16);
  }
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

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

const WEEKDAY_LABELS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];

function renderGridChip(entry: AgendaEntryView): string {
  const icon = entry.kind === "event" ? "event" : "event_available";
  return `<a href="${escapeHtml(entry.href)}" class="block px-2 py-1 rounded-lg bg-surface-container-highest/60 hover:bg-surface-container-highest border border-outline-variant/20 text-[11px] leading-tight truncate" title="${escapeHtml(entry.title)}"><span class="material-symbols-outlined align-[-3px] text-[13px]" aria-hidden="true">${icon}</span> ${escapeHtml(entryLocalTime(entry))} ${escapeHtml(entry.title)}</a>`;
}

function renderWeekGrid(entries: readonly AgendaEntryView[], anchor: string): string {
  const base = parseAnchorDate(anchor, new Date());
  const monday = addDaysUtc(base.y, base.m, base.d, -weekdayMon0(base.y, base.m, base.d));
  const byDate = new Map<string, AgendaEntryView[]>();
  for (const e of entries) {
    const key = entryLocalDateKey(e);
    byDate.set(key, [...(byDate.get(key) ?? []), e]);
  }
  const cells = Array.from({ length: 7 }, (_, i) => {
    const day = addDaysUtc(monday.y, monday.m, monday.d, i);
    const key = isoDateOf(day.y, day.m, day.d);
    const dayEntries = byDate.get(key) ?? [];
    return `
    <div class="min-w-0 rounded-2xl bg-surface-container-low border border-outline-variant/20 p-2 space-y-1.5" data-agenda-day="${key}">
      <p class="text-[11px] font-bold uppercase tracking-wide text-on-surface-variant">${WEEKDAY_LABELS[i]} ${day.d}/${day.m}</p>
      ${dayEntries.length ? dayEntries.map(renderGridChip).join("") : `<p class="text-[11px] text-on-surface-variant/50 px-1">—</p>`}
    </div>`;
  }).join("");
  return `<div class="grid grid-cols-1 sm:grid-cols-7 gap-2" data-agenda-view="week">${cells}</div>`;
}

function renderMonthGrid(entries: readonly AgendaEntryView[], anchor: string): string {
  const base = parseAnchorDate(anchor, new Date());
  const first = { y: base.y, m: base.m, d: 1 };
  const startMonday = addDaysUtc(first.y, first.m, first.d, -weekdayMon0(first.y, first.m, first.d));
  const byDate = new Map<string, AgendaEntryView[]>();
  for (const e of entries) {
    const key = entryLocalDateKey(e);
    byDate.set(key, [...(byDate.get(key) ?? []), e]);
  }
  const header = WEEKDAY_LABELS.map(
    (l) => `<div class="text-center text-[11px] font-bold uppercase tracking-wide text-on-surface-variant py-1">${l}</div>`,
  ).join("");
  const cells = Array.from({ length: 42 }, (_, i) => {
    const day = addDaysUtc(startMonday.y, startMonday.m, startMonday.d, i);
    const key = isoDateOf(day.y, day.m, day.d);
    const inMonth = day.y === first.y && day.m === first.m;
    const dayEntries = byDate.get(key) ?? [];
    const shown = dayEntries.slice(0, 3);
    const extra = dayEntries.length - shown.length;
    return `
    <div class="min-w-0 min-h-20 rounded-xl border border-outline-variant/15 p-1.5 space-y-1 ${inMonth ? "bg-surface-container-low" : "bg-surface-container-low/40 opacity-50"}" data-agenda-day="${key}">
      <p class="text-[11px] font-bold text-on-surface-variant px-0.5">${day.d}</p>
      ${shown.map(renderGridChip).join("")}
      ${extra > 0 ? `<p class="text-[10px] text-on-surface-variant px-1">+${extra} autre${extra > 1 ? "s" : ""}</p>` : ""}
    </div>`;
  }).join("");
  return `
    <div data-agenda-view="month">
      <div class="grid grid-cols-7 gap-1">${header}</div>
      <div class="grid grid-cols-7 gap-1">${cells}</div>
    </div>`;
}

function gridNavLinks(view: AgendaViewMode, anchor: string, from: string, to: string): string {
  const link = (href: string, label: string, icon: string) =>
    `<a href="${escapeHtml(href)}" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 text-xs font-semibold text-on-surface-variant hover:text-on-surface transition"><span class="material-symbols-outlined text-sm" aria-hidden="true">${icon}</span> ${escapeHtml(label)}</a>`;
  const enc = encodeURIComponent;
  const toggle = [
    link("/agenda", "Liste", "list"),
    link(`/agenda?view=week&anchor=${enc(anchor)}`, "Semaine", "calendar_view_week"),
    link(`/agenda?view=month&anchor=${enc(anchor)}`, "Mois", "calendar_month"),
  ].join("");
  let paging = "";
  if (view === "week" || view === "month") {
    const base = parseAnchorDate(anchor, new Date());
    const step = view === "week" ? 7 : 0;
    const shift = (months: number) => {
      if (view === "week") {
        const d = addDaysUtc(base.y, base.m, base.d, months * 7);
        return isoDateOf(d.y, d.m, d.d);
      }
      const total = base.y * 12 + (base.m - 1) + months;
      return isoDateOf(Math.floor(total / 12), (total % 12) + 1, 1);
    };
    paging =
      link(`/agenda?view=${view}&anchor=${enc(shift(-1))}`, view === "week" ? "Semaine précédente" : "Mois précédent", "chevron_left") +
      link(`/agenda?view=${view}&anchor=${enc(shift(1))}`, view === "week" ? "Semaine suivante" : "Mois suivant", "chevron_right");
  }
  const ics = link(
    `/agenda.ics?from=${enc(from)}&to=${enc(to)}`,
    "Exporter (.ics)",
    "download",
  );
  return `<nav class="flex flex-wrap gap-2" aria-label="Affichage de l'agenda">${toggle}${paging}${ics}</nav>`;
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
  const view: AgendaViewMode = options.view ?? "list";
  const anchor = options.anchor ?? dateInputValue(from);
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

      ${gridNavLinks(view, anchor, from, to)}

      <section class="space-y-3" aria-live="polite">
        <p class="text-xs text-on-surface-variant">${entries.length} engagement${entries.length > 1 ? "s" : ""} sur la période</p>
        ${view === "week" ? renderWeekGrid(entries, anchor) : view === "month" ? renderMonthGrid(entries, anchor) : list}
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
