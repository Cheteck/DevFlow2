import type { ContributionContract } from "@mosaix/contracts";
import { renderAvenzaStaticHtml } from "./avanza-view.js";

/**
 * Contributions Experience Engine d'Avenza (patron bookingContributions) :
 * entrée de navigation primaire + page applicative dans le Shell.
 * La page publique de découverte reste filtrée par AccessPolicy côté API ;
 * les publications sociales sont lues chez Solara (targetType="event").
 */
export const avenzaContributions: ContributionContract[] = [
  {
    id: "avanza:nav",
    contractVersion: "1.0.0",
    ownerApp: "@ijideals/avanza",
    kind: "navigation",
    title: "Avenza",
    route: "/avanza",
    icon: "event",
    placements: [
      { id: "p-avanza-nav", surfaceId: "application-shell", slotId: "shell.primary-sidebar", order: 45 },
    ],
  },
  {
    id: "avanza:page",
    contractVersion: "1.0.0",
    ownerApp: "@ijideals/avanza",
    kind: "page",
    title: "Avenza - Événements IJIDeals",
    route: "/avanza",
    placements: [{ id: "p-avanza-page", surfaceId: "application-shell", slotId: "main.content" }],
    content: { html: renderAvenzaStaticHtml() },
  },
  {
    // Intégration front-end Spaces : widget « Événements » sur la page
    // d'ensemble du dashboard du Space (surface spaces.dashboard.overview,
    // slot primary — contrat lu dans apps/spaces/.../dashboard-catalog.ts).
    // La collaboration effective reste portée par Avenza (API + droits).
    id: "avanza:widget-space-events",
    contractVersion: "1.0.0",
    ownerApp: "@ijideals/avanza",
    kind: "widget",
    title: "Événements du Space",
    description: "Événements organisés ou co-organisés par ce Space via Avenza.",
    route: "/avanza",
    icon: "event",
    placements: [
      {
        id: "p-avanza-space-events",
        surfaceId: "spaces.dashboard.overview",
        slotId: "primary",
        order: 60,
      },
    ],
    policies: { requiredPermissions: ["avanza:event:read:tenant"] },
    content: {
      html: '<div class="avanza-widget"><strong>Événements Avenza</strong><p>Retrouvez les événements de ce Space et ses collaborations inter-Spaces.</p><a href="/avanza">Ouvrir Avenza</a></div>',
    },
  },
];
