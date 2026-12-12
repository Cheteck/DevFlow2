import { describe, expect, it } from "vitest";
import { renderAgendaView } from "./agenda-page.js";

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
});
