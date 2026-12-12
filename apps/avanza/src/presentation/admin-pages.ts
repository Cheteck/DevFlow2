import type { AdminPageContribution } from "@mosaix/contracts";

/**
 * Vue d'administration déclarative Avenza (contrat AdminPageContribution,
 * même patron que bookingAdminPages) : supervision des événements,
 * inscriptions et collaborations inter-Spaces. Le rendu est déclaratif ;
 * les données vivent dans l'API (`/api/avanza/events/*`).
 */
function renderAvenzaAdminHtml(): string {
  return [
    '<section class="bac-avanza-admin">',
    "<h1>Avenza — Administration des événements</h1>",
    "<p>Supervision des événements IJIDeals : cycle de vie, inscriptions, invitations et collaborations entre Spaces.</p>",
    "<ul>",
    '<li><a href="/api/avanza/events">API découverte (événements publiés)</a></li>',
    '<li><a href="/avanza">Page publique Avenza</a></li>',
    "</ul>",
    "<p>Modération des publications : via Solara (publications ciblées événement), jamais dans Avenza.</p>",
    "</section>",
  ].join("");
}

/** Déclaration des contributions administratives d'Avenza. */
export const avenzaAdminPages: AdminPageContribution[] = [
  {
    id: "avanza-admin-events",
    bacId: "@ijideals/avanza",
    title: "Événements Avenza",
    permission: "avanza:event:manage:tenant",
    description:
      "Supervision des événements, inscriptions, invitations et collaborations inter-Spaces",
    icon: "event",
    route: "/avanza/admin/events",
    category: "operations",
    order: 65,
    badge: { text: "Avenza", variant: "purple" },
    metrics: [
      {
        id: "avanza-events",
        label: "Événements supervisés",
        value: 0,
        status: "nominal",
        icon: "event",
      },
      {
        id: "avanza-collaborations",
        label: "Collaborations inter-Spaces",
        value: 0,
        status: "nominal",
        icon: "groups",
      },
    ],
    render: () => renderAvenzaAdminHtml(),
  },
];
