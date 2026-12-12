import type { AdminPageContribution } from "@mosaix/contracts";
import { renderAvenzaAdminConsole } from "./admin/avanza-admin-view.js";

/**
 * Vue d'administration déclarative Avenza (contrat AdminPageContribution,
 * même patron que bookingAdminPages) : supervision des événements,
 * inscriptions et collaborations inter-Spaces, alimentée par
 * `GET /api/avanza/admin/events` (gardé `avanza:event:manage:tenant`).
 */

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
    render: () => renderAvenzaAdminConsole(),
  },
];
