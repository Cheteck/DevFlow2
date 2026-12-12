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
  return [
    '<article class="avanza-card">',
    `<h3>${escapeHtml(event.title)}</h3>`,
    `<p><span class="avanza-badge">${escapeHtml(event.category)}</span>`,
    ` <span>${FORMAT_LABELS[event.format]}</span>`,
    ` · <time datetime="${escapeHtml(event.startsAt)}">${escapeHtml(formatWhen(event))}</time>`,
    event.locationText ? ` · ${escapeHtml(event.locationText)}` : "",
    "</p>",
    event.description ? `<p>${escapeHtml(event.description)}</p>` : "",
    `<p><a href="/api/avanza/events/${encodeURIComponent(event.id)}/publications">Publications de l'événement</a>`,
    ` · <a href="/login?next=%2Favanza">Se connecter pour participer</a></p>`,
    "</article>",
  ].join("");
}

/** HTML statique (sans source) réutilisé par la contribution page. */
export function renderAvenzaStaticHtml(): string {
  return [
    '<section class="bac-avanza">',
    "<h1>Avenza</h1>",
    "<p>Événements IJIDeals — découvrir, organiser et collaborer entre Spaces.</p>",
    "<p>Découvrez les événements publiés, suivez vos organisations partenaires et participez.</p>",
    '<p><a href="/api/avanza/events">Explorer les événements (API)</a></p>',
    "</section>",
  ].join("");
}

export function createAvenzaDescriptor(
  deps: { eventSource?: AvanzaEventSource } = {},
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
      let cards = "";
      if (deps.eventSource) {
        const events = (await deps.eventSource.listEvents())
          .filter((e) => e.status === "published" || e.status === "ongoing")
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id))
          .slice(0, 50);
        cards =
          events.length === 0
            ? "<p>Aucun événement publié pour le moment.</p>"
            : `<div class="avanza-events">${events.map(renderEventCard).join("")}</div>`;
      }
      const userLine = context.user.isAuthenticated
        ? `<p>Bienvenue, ${escapeHtml(context.user.displayName ?? context.user.id)}.</p>`
        : '<p><a href="/login?next=%2Favanza">Se connecter</a> pour participer et collaborer.</p>';
      return {
        contentHtml: [
          '<section class="bac-avanza">',
          "<h1>Avenza</h1>",
          userLine,
          "<p>Événements IJIDeals — découvrir, organiser et collaborer entre Spaces.</p>",
          '<nav class="avanza-sections"><a href="#decouvrir">Découvrir</a> · ',
          '<a href="/api/avanza/events">Organiser (créer un événement)</a> · ',
          '<a href="/avanza">Mes collaborations</a></nav>',
          '<h2 id="decouvrir">Événements à venir</h2>',
          cards,
          "<p>Les publications sociales d'un événement sont lues chez Solara (publications ciblées événement) ; les conversations d'organisation passent par Beam.</p>",
          "</section>",
        ].join(""),
        pageTitle: "Avenza - Événements IJIDeals",
      };
    },
  };
}
