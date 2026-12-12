/**
 * @ijideals/avanza — Autonomous BAC View & Descriptor (SSR).
 * Self-contained presentation layer: découverte des événements publiés
 * (cartes avec date/fuseau, lieu, catégorie et lien vers les publications
 * Solara de l'événement), alimentée par le repository ORM en composition
 * câblée (voir composition-root.ts), statique sinon.
 */
import type { BacDescriptor, BacExecutionContext, BacRenderResult } from "@mosaix/contracts";
import type { AvanzaEvent } from "../domain/avanza.model.js";

export interface AvanzaEventSource {
  listEvents(): Promise<AvanzaEvent[]>;
}

/**
 * Service de publications pour la page intégrée au layout Shell
 * (`/avanza/events/:id/publications`) : forme structurelle minimale du
 * `AvanzaService.listEventPublications` (garde de visibilité incluse).
 * Absent ⇒ section dégradée explicite, jamais de liste inventée.
 */
export interface AvanzaPublicationsService {
  listEventPublications(
    eventId: string,
    actor?: { actorType: string; actorId: string } | null,
  ): Promise<readonly unknown[]>;
}

function publicationTextField(post: unknown, key: string): string {
  if (post === null || typeof post !== "object") return "";
  const value = (post as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function renderIntegratedPublications(
  eventId: string,
  publications: readonly unknown[],
): string {
  const cards =
    publications.length === 0
      ? '<p class="rounded-xl border border-dashed border-white/15 p-6 text-center text-sm text-white/60">Aucune publication pour cet événement pour le moment.</p>'
      : publications
          .map((post) => {
            const type = publicationTextField(post, "publicationType") || "publication";
            const isAnnouncement = type === "event_announcement";
            const actor = [
              publicationTextField(post, "actorType"),
              publicationTextField(post, "actorId"),
            ]
              .filter(Boolean)
              .join(" · ");
            const createdAt = publicationTextField(post, "createdAt");
            return [
              '<article class="rounded-xl border border-white/10 bg-white/[0.03] p-4 shadow-sm">',
              `<span class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${isAnnouncement ? "bg-sky-500/15 text-sky-300" : "bg-emerald-500/15 text-emerald-300"}">${escapeHtml(isAnnouncement ? "Annonce officielle" : type)}</span>`,
              `<p class="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-white/85">${escapeHtml(publicationTextField(post, "content"))}</p>`,
              `<p class="mt-2 text-xs text-white/45">${escapeHtml([actor, createdAt].filter(Boolean).join(" — "))}</p>`,
              "</article>",
            ].join("");
          })
          .join("");
  return [
    '<section class="bac-avanza space-y-6">',
    '<header class="rounded-2xl border border-white/10 bg-white/[0.03] p-6">',
    "<h1 class=\"text-2xl font-bold tracking-tight\">Publications de l'événement</h1>",
    `<p class="mt-2 text-sm text-white/60">Annonces et publications sociales lues chez Solara (aucune copie locale) — événement <span class="font-mono text-xs">${escapeHtml(eventId)}</span>.</p>`,
    '<p class="mt-4"><a class="inline-flex items-center rounded-full border border-white/15 px-3 py-1.5 text-sm font-medium text-white/80 transition hover:border-white/30 hover:text-white" href="/avanza">← Retour à Avenza</a></p>',
    "</header>",
    `<div class="space-y-4">${cards}</div>`,
    "</section>",
  ].join("");
}

function renderPublicationsUnavailable(): string {
  return [
    '<section class="bac-avanza space-y-6">',
    '<div class="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">',
    "<h1 class=\"text-xl font-semibold\">Publications indisponibles</h1>",
    '<p class="mt-2 text-sm text-white/60">Le lecteur de publications n\'est pas câblé sur cet hôte. <a class="text-sky-400 hover:underline" href="/avanza">← Retour à Avenza</a></p>',
    "</div>",
    "</section>",
  ].join("");
}

function renderPublicationsError(message: string): string {
  return [
    '<section class="bac-avanza space-y-6">',
    '<div class="rounded-2xl border border-rose-500/30 bg-white/[0.03] p-6 text-center">',
    "<h1 class=\"text-xl font-semibold\">Publications indisponibles</h1>",
    `<p class="mt-2 text-sm text-white/60">${escapeHtml(message)}</p>`,
    '<p class="mt-4"><a class="text-sky-400 hover:underline" href="/avanza">← Retour à Avenza</a></p>',
    "</div>",
    "</section>",
  ].join("");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatWhen(event: AvanzaEvent): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: event.timezone,
    }).format(new Date(event.startsAt));
  } catch {
    return event.startsAt;
  }
}

const FORMAT_LABELS: Record<AvanzaEvent["format"], string> = {
  in_person: "Présentiel",
  online: "En ligne",
  hybrid: "Hybride",
};

function renderEventCard(event: AvanzaEvent): string {
  const cover = event.coverImageUrl
    ? `<img src="${escapeHtml(event.coverImageUrl)}" alt="" class="mb-3 h-32 w-full rounded-lg object-cover" loading="lazy" />`
    : "";
  const location = event.locationText
    ? `<span class="inline-flex items-center gap-1"><span aria-hidden="true">⌖</span>${escapeHtml(event.locationText)}</span>`
    : "";
  return [
    '<article class="avanza-card flex flex-col rounded-xl border border-white/10 bg-white/[0.03] p-4 shadow-sm transition hover:border-white/25 hover:bg-white/[0.05]">',
    cover,
    `<h3 class="text-base font-semibold leading-snug">${escapeHtml(event.title)}</h3>`,
    '<p class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white/70">',
    `<span class="inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-300">${escapeHtml(event.category)}</span>`,
    `<span class="inline-flex items-center rounded-full bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-300">${FORMAT_LABELS[event.format]}</span>`,
    `<time datetime="${escapeHtml(event.startsAt)}" class="inline-flex items-center gap-1"><span aria-hidden="true">◷</span>${escapeHtml(formatWhen(event))}</time>`,
    location,
    "</p>",
    event.description
      ? `<p class="mt-2 line-clamp-3 text-sm leading-relaxed text-white/80">${escapeHtml(event.description)}</p>`
      : "",
    '<p class="mt-auto flex flex-wrap gap-x-3 gap-y-1 pt-3 text-sm">',
    `<a class="font-medium text-sky-400 hover:text-sky-300 hover:underline" href="/avanza/events/${encodeURIComponent(event.id)}/publications">Publications de l'événement</a>`,
    '<a class="font-medium text-white/70 hover:text-white hover:underline" href="/login?next=%2Favanza">Se connecter pour participer</a></p>',
    "</article>",
  ].join("");
}

/** HTML statique (sans source) réutilisé par la contribution page. */
export function renderAvenzaStaticHtml(): string {
  return [
    '<section class="bac-avanza space-y-6">',
    '<header class="rounded-2xl border border-white/10 bg-white/[0.03] p-6">',
    '<h1 class="text-2xl font-bold tracking-tight">Avenza</h1>',
    '<p class="mt-2 max-w-2xl text-sm leading-relaxed text-white/70">Événements IJIDeals — découvrir, organiser et collaborer entre Spaces. Découvrez les événements publiés, suivez vos organisations partenaires et participez.</p>',
    '<p class="mt-4"><a class="inline-flex items-center rounded-lg bg-emerald-500/20 px-3 py-1.5 text-sm font-medium text-emerald-200 transition hover:bg-emerald-500/30" href="/api/avanza/events">Explorer les événements (API)</a></p>',
    "</header>",
    "</section>",
  ].join("");
}

export function createAvenzaDescriptor(
  deps: {
    eventSource?: AvanzaEventSource;
    publicationsService?: AvanzaPublicationsService;
  } = {},
): BacDescriptor {
  return {
    id: "@ijideals/avanza",
    name: "Avenza",
    version: "1.0.0",
    routePrefix: "/avanza",
    icon: "event",
    isEnabled: true,
    requiredPermissions: ["avanza:event:read:tenant"],

    async isAvailable(): Promise<boolean> {
      return true;
    },

    async render(context: BacExecutionContext): Promise<BacRenderResult> {
      // Page publications intégrée au layout Shell (conforme au layout
      // principal) : le path complet arrive via context.request.path.
      const publicationsMatch = /^\/avanza\/events\/([^/]+)\/publications\/?$/.exec(
        context.request?.path ?? "",
      );
      if (publicationsMatch) {
        const eventId = decodeURIComponent(publicationsMatch[1]!);
        if (!deps.publicationsService) {
          return {
            contentHtml: renderPublicationsUnavailable(),
            pageTitle: "Publications — Avenza",
          };
        }
        try {
          const actor = context.user.isAuthenticated
            ? { actorType: "individual", actorId: context.user.id }
            : null;
          const publications = await deps.publicationsService.listEventPublications(
            eventId,
            actor,
          );
          return {
            contentHtml: renderIntegratedPublications(eventId, publications),
            pageTitle: "Publications — Avenza",
          };
        } catch (err) {
          const name = err instanceof Error ? err.name : "";
          const message =
            name === "EventNotVisibleError" || name === "EventNotFoundError"
              ? "Événement introuvable ou non visible."
              : "Le lecteur de publications est temporairement indisponible.";
          return {
            contentHtml: renderPublicationsError(message),
            pageTitle: "Publications — Avenza",
          };
        }
      }
      let cards = "";
      if (deps.eventSource) {
        const events = (await deps.eventSource.listEvents())
          .filter((e) => e.status === "published" || e.status === "ongoing")
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id))
          .slice(0, 50);
        cards =
          events.length === 0
            ? '<p class="rounded-xl border border-dashed border-white/15 p-6 text-center text-sm text-white/60">Aucun événement publié pour le moment.</p>'
            : `<div class="avanza-events grid gap-4 sm:grid-cols-2 xl:grid-cols-3">${events.map(renderEventCard).join("")}</div>`;
      }
      const userLine = context.user.isAuthenticated
        ? `<p class="text-sm text-white/70">Bienvenue, <span class="font-medium text-white">${escapeHtml(context.user.displayName ?? context.user.id)}</span>.</p>`
        : '<p class="text-sm text-white/70"><a class="font-medium text-sky-400 hover:underline" href="/login?next=%2Favanza">Se connecter</a> pour participer et collaborer.</p>';
      return {
        contentHtml: [
          '<section class="bac-avanza space-y-6">',
          '<header class="rounded-2xl border border-white/10 bg-white/[0.03] p-6">',
          '<h1 class="text-2xl font-bold tracking-tight">Avenza</h1>',
          `<div class="mt-1">${userLine}</div>`,
          '<p class="mt-2 max-w-2xl text-sm leading-relaxed text-white/70">Événements IJIDeals — découvrir, organiser et collaborer entre Spaces.</p>',
          '<nav class="avanza-sections mt-4 flex flex-wrap gap-2" aria-label="Sections Avenza">',
          '<a class="inline-flex items-center rounded-full bg-emerald-500/20 px-3 py-1.5 text-sm font-medium text-emerald-200 transition hover:bg-emerald-500/30" href="#decouvrir">Découvrir</a>',
          '<a class="inline-flex items-center rounded-full border border-white/15 px-3 py-1.5 text-sm font-medium text-white/80 transition hover:border-white/30 hover:text-white" href="/api/avanza/events">Organiser (créer un événement)</a>',
          '<a class="inline-flex items-center rounded-full border border-white/15 px-3 py-1.5 text-sm font-medium text-white/80 transition hover:border-white/30 hover:text-white" href="/avanza">Mes collaborations</a></nav>',
          "</header>",
          '<div class="flex items-baseline justify-between gap-4">',
          '<h2 id="decouvrir" class="text-lg font-semibold tracking-tight">Événements à venir</h2>',
          "</div>",
          cards,
          '<p class="text-xs leading-relaxed text-white/45">Les publications sociales d\'un événement sont lues chez Solara (publications ciblées événement) ; les conversations d\'organisation passent par Beam.</p>',
          "</section>",
        ].join(""),
        pageTitle: "Avenza - Événements IJIDeals",
      };
    },
  };
}
