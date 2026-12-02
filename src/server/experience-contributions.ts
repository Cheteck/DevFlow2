/**
 * Composition root — enregistrement unique des contributions d'expérience.
 *
 * Toutes les déclarations BAC (pages d'administration, slots UI, contributions
 * déclaratives) convergent vers `experienceContributionRegistry`. Les anciens
 * registres concurrents (`ShellRegistry` admin pages, `SlotRegistry`) ne sont
 * plus alimentés : le moteur est l'unique autorité de composition (ADR-0041).
 */
import type {
  AdminPageContribution,
  ContributionContract,
} from "@mosaix/contracts";
import {
  adminPageToContribution,
  experienceContributionRegistry,
  experienceSurfaceRegistry,
} from "@mosaix/experience-engine";
import type { SurfaceRegistration } from "@mosaix/experience-engine";

import {
  bookingAdminPages,
  bookingContributions,
} from "../../apps/booking/src/composition-root.js";
import {
  citadelleAdminPages,
  citadelleSlotContributions,
} from "../../apps/citadelle/src/composition-root.js";
import {
  portfolioAdminPages,
  portfolioSlotContributions,
} from "../../apps/portfolio/src/composition-root.js";
import { solaraSlotContributions } from "../../apps/solara/src/composition-root.js";
import { solidaritySlotContributions } from "../../apps/solidarity/src/composition-root.js";
import {
  spacesAdminPages,
  spacesDashboardContributions,
  spacesDashboardSurfaceRegistrations,
} from "../../apps/spaces/src/composition-root.js";

/** Déclaration de slot UI d'un BAC (ancien contrat `SlotRegistry`). */
export interface SlotDeclaration {
  readonly slot: string;
  readonly applicationId: string;
  readonly entrypoint: string;
  readonly order?: number;
  readonly permission?: string;
}

/** Adapte une déclaration de slot UI en contribution déclarative. */
export function slotDeclarationToContribution(
  declaration: SlotDeclaration,
): ContributionContract {
  const id = `slot:${declaration.slot}:${declaration.applicationId}:${declaration.entrypoint}`;

  return {
    id,
    contractVersion: "1.0.0",
    ownerApp: declaration.applicationId,
    kind: "component",
    title: `${declaration.applicationId} — ${declaration.slot}`,
    placements: [
      {
        id: `placement:${id}`,
        surfaceId: "shell.ui",
        slotId: declaration.slot,
        ...(declaration.order !== undefined
          ? { order: declaration.order }
          : {}),
      },
    ],
    ...(declaration.permission !== undefined
      ? { policies: { requiredPermissions: [declaration.permission] } }
      : {}),
    metadata: {
      applicationId: declaration.applicationId,
      entrypoint: declaration.entrypoint,
    },
    content: {},
  };
}

const ADMIN_PAGES: readonly AdminPageContribution[] = [
  ...bookingAdminPages,
  ...citadelleAdminPages,
  ...portfolioAdminPages,
  ...spacesAdminPages,
];

const SLOT_DECLARATIONS: readonly SlotDeclaration[] = [
  ...citadelleSlotContributions,
  ...portfolioSlotContributions,
  ...solaraSlotContributions,
  ...solidaritySlotContributions,
];

/**
 * Enregistrement idempotent de toutes les surfaces déclaratives.
 *
 * Une surface appartient au BAC qui la compose ; le Shell ne fait que lire le
 * registre (ADR-0041). Le binding route → surface est déclaré avec la surface.
 */
export function registerExperienceSurfaces(): void {
  const registrations: readonly SurfaceRegistration[] = [
    ...spacesDashboardSurfaceRegistrations,
  ];

  for (const registration of registrations) {
    if (experienceSurfaceRegistry.has(registration.surface.id)) continue;
    experienceSurfaceRegistry.register(
      registration.surface,
      registration.route !== undefined ? { route: registration.route } : {},
    );
  }
}

/**
 * Enregistrement idempotent de toutes les contributions déclaratives.
 * Aucune autorisation n'est calculée ici : les permissions sont des données
 * de visibilité (INV-EXP-007).
 */
export function registerExperienceContributions(): void {
  const contributions: ContributionContract[] = [
    ...bookingContributions,
    ...ADMIN_PAGES.map(adminPageToContribution),
    ...SLOT_DECLARATIONS.map(slotDeclarationToContribution),
    ...spacesDashboardContributions,
  ];

  for (const contribution of contributions) {
    if (!experienceContributionRegistry.has(contribution.id)) {
      experienceContributionRegistry.register(contribution);
    }
  }
}
