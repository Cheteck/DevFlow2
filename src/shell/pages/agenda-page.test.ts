import { describe, expect, it } from "vitest";
import {
  normalizeAgendaView,
  renderAgendaView,
  resolveGridAnchor,
} from "./agenda-page.js";

describe("agenda-page — rendu « Mon agenda »", () => {
  it("rend événements et réservations avec relation/statut, échappe les titres", () => {
    const html = renderAgendaView({
      from: "2027-01-01T00:00:00.000Z",
      to: "2027-02-01T00:00:00.000Z",
      degradedSources: [],
      entries: [
        {
          kind: "booking",
          id: "res-1",
          title: "Consultation <script>alert(1)</script>",
          startsAt: "2027-01-05T09:00:00Z",
          endsAt: "2027-01-05T10:00:00Z",
          timezone: "Africa/Algiers",
          status: "confirmed",
          href: "/booking",
        },
        {
          kind: "event",
          id: "ev-1",
          title: "Concert",
          startsAt: "2027-01-20T20:00:00Z",
          timezone: "Europe/Paris",
          locationText: "Alger",
          status: "published",
          relation: "participant",
          registration: "confirmed",
          href: "/avanza",
        },
      ],
    });
    expect(html).toContain("Mon agenda");
    expect(html).toContain("Consultation &lt;script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("Confirmée");
    expect(html).toContain("Participant");
    expect(html).toContain("Inscription : confirmed");
    expect(html).toContain('href="/avanza"');
    expect(html).toContain('href="/booking"');
    expect(html).toContain('data-agenda-entries="2"');
  });

  it("source dégradée : notice « Données indisponibles » explicite", () => {
    const html = renderAgendaView({
      from: "2027-01-01T00:00:00.000Z",
      to: "2027-02-01T00:00:00.000Z",
      degradedSources: ["booking"],
      entries: [],
    });
    expect(html).toContain("Données indisponibles");
    expect(html).toContain("réservations (Booking)");
    expect(html).toContain("Aucun engagement sur la période");
  });

  it("fuseau invalide : repli sans planter", () => {
    const html = renderAgendaView({
      from: "2027-01-01T00:00:00.000Z",
      to: "2027-02-01T00:00:00.000Z",
      degradedSources: [],
      entries: [
        {
          kind: "event",
          id: "ev-tz",
          title: "Sans fuseau valide",
          startsAt: "2027-01-10T18:00:00Z",
          timezone: "Not/AZone",
          status: "published",
          relation: "owner",
          href: "/avanza",
        },
      ],
    });
    expect(html).toContain("Organisé par vous");
    expect(html).toContain("Sans fuseau valide");
  });

  it("icônes décoratives masquées à l'arbre d'accessibilité, libellés inchangés", () => {
    const html = renderAgendaView({
      from: "2027-01-04T00:00:00.000Z",
      to: "2027-01-11T00:00:00.000Z",
      degradedSources: ["avanza"],
      view: "week",
      anchor: "2027-01-04",
      entries: [
        {
          kind: "event",
          id: "ev-1",
          title: "Concert",
          startsAt: "2027-01-04T20:00:00Z",
          timezone: "Europe/Paris",
          status: "published",
          relation: "participant",
          href: "/avanza",
        },
        {
          kind: "booking",
          id: "res-1",
          title: "Consultation",
          startsAt: "2027-01-05T09:00:00Z",
          timezone: "UTC",
          status: "confirmed",
          href: "/booking",
        },
      ],
    });
    const emptyHtml = renderAgendaView({
      from: "2027-01-04T00:00:00.000Z",
      to: "2027-01-11T00:00:00.000Z",
      degradedSources: [],
      entries: [],
    });
    for (const rendered of [html, emptyHtml]) {
      const iconSpans = rendered.match(/<span class="material-symbols-outlined[^>]*>/g) ?? [];
      expect(iconSpans.length).toBeGreaterThan(0);
      for (const span of iconSpans) {
        expect(span).toContain('aria-hidden="true"');
      }
    }
    // Lien retour icône-seule : nom accessible propre, ligature masquée.
    expect(html).toContain('aria-label="Retour à l\'accueil"');
    // Libellés visibles inchangés (le nom accessible vient du texte visible).
    expect(html).toContain("Liste");
    expect(html).toContain("Semaine");
    expect(html).toContain("Mois");
    expect(html).toContain("Semaine précédente");
    expect(html).toContain("Exporter (.ics)");
    expect(html).toContain("Gérer mes événements (Avenza)");
    expect(html).toContain("Rechercher et réserver (Booking)");
    expect(html).toContain("Données indisponibles");
    expect(emptyHtml).toContain("Aucun engagement sur la période");
  });
});

describe("agenda-page — grille semaine/mois (grille agenda)", () => {
  it("resolveGridAnchor : semaine = lundi→lundi suivant ; mois = 1er→1er suivant", () => {
    // 2027-01-06 est un mercredi ; ancre semaine = lundi 2027-01-04.
    expect(resolveGridAnchor("week", "2027-01-06")).toEqual({
      anchor: "2027-01-04",
      from: "2027-01-04T00:00:00.000Z",
      to: "2027-01-11T00:00:00.000Z",
    });
    expect(resolveGridAnchor("month", "2027-01-15")).toEqual({
      anchor: "2027-01-01",
      from: "2027-01-01T00:00:00.000Z",
      to: "2027-02-01T00:00:00.000Z",
    });
    expect(normalizeAgendaView("week")).toBe("week");
    expect(normalizeAgendaView("month")).toBe("month");
    expect(normalizeAgendaView("nimporte-quoi")).toBe("list");
    expect(normalizeAgendaView(null)).toBe("list");
  });

  it("vue semaine : entrées groupées par date LOCALE de leur fuseau, navigation présente", () => {
    const html = renderAgendaView({
      from: "2027-01-04T00:00:00.000Z",
      to: "2027-01-11T00:00:00.000Z",
      degradedSources: [],
      view: "week",
      anchor: "2027-01-04",
      entries: [
        {
          kind: "event",
          id: "ev-alger",
          title: "Séance Alger",
          startsAt: "2027-01-04T08:00:00.000Z",
          timezone: "Africa/Algiers",
          status: "published",
          relation: "owner",
          href: "/avanza",
        },
        {
          kind: "booking",
          id: "res-akl",
          title: "Vol Auckland",
          startsAt: "2027-01-04T20:00:00.000Z",
          timezone: "Pacific/Auckland",
          status: "confirmed",
          href: "/booking",
        },
      ],
    });
    expect(html).toContain('data-agenda-view="week"');
    // Auckland est à +13 en janvier : 20:00Z le 4 = 09:00 le 5 à Auckland.
    const day5 = html.indexOf('data-agenda-day="2027-01-05"');
    const seg5 = html.slice(day5, day5 + 600);
    expect(seg5).toContain("Vol Auckland");
    expect(html).toContain("Séance Alger");
    expect(html).toContain("anchor=2027-01-11");
    expect(html).toContain("anchor=2026-12-28");
    expect(html).toContain("/agenda.ics");
  });

  it("vue mois : 42 cellules, jours hors mois atténués, débordement résumé", () => {
    const entries = Array.from({ length: 5 }, (_, i) => ({
      kind: "booking" as const,
      id: `res-${i}`,
      title: `Résa ${i}`,
      startsAt: `2027-01-10T0${i}:00:00.000Z`,
      timezone: "UTC",
      status: "confirmed",
      href: "/booking",
    }));
    const html = renderAgendaView({
      from: "2027-01-01T00:00:00.000Z",
      to: "2027-02-01T00:00:00.000Z",
      degradedSources: [],
      view: "month",
      anchor: "2027-01-01",
      entries,
    });
    expect(html).toContain('data-agenda-view="month"');
    expect(html.match(/data-agenda-day=/g)).toHaveLength(42);
    expect(html).toContain("+2 autres");
    expect(html).toContain("anchor=2027-02-01");
  });
});
