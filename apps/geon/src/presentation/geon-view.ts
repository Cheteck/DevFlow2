/**
 * @ijideals/geon — Descriptor SSR minimal (G5).
 *
 * Le BAC n'avait aucun rendu présentation : descripteur honnête et
 * minimal — liste des lieux lisibles par l'acteur connecté, lue via la
 * source injectée (en composition câblée : le service applicatif adossé
 * au repository ORM, donc les gardes G1 de `listPlaces` s'appliquent).
 * Sans source (tests/compositions légères) ou sans authentification,
 * aucun lieu n'est rendu.
 */

import type { BacDescriptor, BacExecutionContext, BacRenderResult } from "@mosaix/contracts";
import type { AuthorizationContext } from "../domain/authorization.js";
import type { Place } from "../domain/types.js";

/** Source de lieux injectable pour la vue (service câblé en production). */
export interface GeonPlaceSource {
  listPlaces(auth: AuthorizationContext, limit?: number): Promise<readonly Place[]>;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderPlaceItem(place: Place): string {
  return [
    "<li>",
    `<strong>${escapeHtml(place.name)}</strong>`,
    ` <span>${escapeHtml(place.type)}</span>`,
    ` · <span>${escapeHtml(place.visibility)}</span>`,
    ` · <span>${escapeHtml(place.status)}</span>`,
    "</li>",
  ].join("");
}

export function createGeonDescriptor(
  deps: { placeSource?: GeonPlaceSource } = {},
): BacDescriptor {
  return {
    id: "@ijideals/geon",
    name: "Geon",
    version: "1.0.0",
    routePrefix: "/geon",
    icon: "🌍",
    isEnabled: true,
    requiredPermissions: ["geon:place:read:tenant"],

    async isAvailable(): Promise<boolean> {
      return true;
    },

    async render(context: BacExecutionContext): Promise<BacRenderResult> {
      let listing = '<p>Aucun lieu à afficher pour le moment.</p>';
      if (deps.placeSource && context.user.isAuthenticated && context.user.id.trim()) {
        try {
          const auth: AuthorizationContext = {
            userId: context.user.id,
            roles: [...context.user.roles],
            permissions: [...context.user.permissions],
            tenantId: context.tenantId,
            ...(context.spaceId ? { spaceId: context.spaceId } : {}),
          };
          const places = await deps.placeSource.listPlaces(auth, 50);
          listing =
            places.length === 0
              ? "<p>Aucun lieu à afficher pour le moment.</p>"
              : `<ul>${places.map(renderPlaceItem).join("")}</ul>`;
        } catch {
          listing = "<p>Liste des lieux indisponible.</p>";
        }
      }
      return {
        contentHtml: [
          '<section class="bac-geon">',
          "<h1>Geon</h1>",
          "<p>Lieux IJIDeals — géospatial et localisation.</p>",
          listing,
          "</section>",
        ].join(""),
        pageTitle: "Geon — Lieux",
      };
    },
  };
}
