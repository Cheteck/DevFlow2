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
  avenzaAdminPages,
  avenzaContributions,
} from "../../apps/avanza/src/composition-root.js";
import {
  citadelleAdminPages,
  citadelleSlotContributions,
} from "../../apps/citadelle/src/composition-root.js";
import {
  portfolioAdminPages,
  portfolioSlotContributions,
} from "../../apps/portfolio/src/composition-root.js";
import { solaraSlotContributions } from "../../apps/solara/src/composition-root.js";
import {
  solidarityAdminPages,
  solidaritySlotContributions,
} from "../../apps/solidarity/src/composition-root.js";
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
  ...avenzaAdminPages,
  ...citadelleAdminPages,
  ...portfolioAdminPages,
  ...spacesAdminPages,
  ...solidarityAdminPages,
];

const SLOT_DECLARATIONS: readonly SlotDeclaration[] = [
  ...citadelleSlotContributions,
  ...portfolioSlotContributions,
  ...solaraSlotContributions,
  ...solidaritySlotContributions,
];

/** Forme canonique d'owner (M-006 T2-2 lot B) : préfixes `@ijideals/`/`@apps/` retirés. */
function canonicalExperienceOwner(ownerApp: string): string {
  return ownerApp.replace(/^@(?:apps|ijideals)\//u, "");
}

function collectExperienceSurfaceRegistrations(): readonly SurfaceRegistration[] {
  return [...spacesDashboardSurfaceRegistrations];
}

/**
 * Enregistrement idempotent de toutes les surfaces déclaratives.
 *
 * Une surface appartient au BAC qui la compose ; le Shell ne fait que lire le
 * registre (ADR-0041). Le binding route → surface est déclaré avec la surface.
 */
export function registerExperienceSurfaces(): void {
  for (const registration of collectExperienceSurfaceRegistrations()) {
    if (experienceSurfaceRegistry.has(registration.surface.id)) continue;
    experienceSurfaceRegistry.register(
      registration.surface,
      registration.route !== undefined ? { route: registration.route } : {},
    );
  }
}

/**
 * Enregistrement sélectif des surfaces d'UN BAC (M-006 T2-2 lot B,
 * remontage physique d'un toggle). Attribution : `ownerApp` explicite de
 * l'enregistrement quand il existe — sinon (cas réel des surfaces Spaces,
 * `spacesDashboardSurfaceRegistrations` sans owner taggé, limite précise)
 * préfixe d'id de surface `<bacId>.` (ex. `spaces.dashboard`,
 * `spaces.profile`), convention de nommage des surfaces du dépôt. Les
 * surfaces non attribuables au BAC ne sont pas ré-enregistrées (aucune
 * résurrection d'un autre BAC désactivé). Retourne le nombre enregistré.
 */
export function registerExperienceSurfacesForBac(bacId: string): number {
  const cleanId = canonicalExperienceOwner(bacId);
  if (cleanId === "") return 0;
  let registered = 0;
  for (const registration of collectExperienceSurfaceRegistrations()) {
    const taggedOwner = registration.ownerApp;
    const attributed =
      (taggedOwner !== undefined &&
        canonicalExperienceOwner(taggedOwner) === cleanId) ||
      registration.surface.id.startsWith(`${cleanId}.`);
    if (!attributed) continue;
    if (experienceSurfaceRegistry.has(registration.surface.id)) continue;
    experienceSurfaceRegistry.register(
      registration.surface,
      registration.route !== undefined ? { route: registration.route } : {},
    );
    registered += 1;
  }
  return registered;
}

function collectExperienceContributions(): ContributionContract[] {
  return [
    ...bookingContributions,
    ...avenzaContributions,
    ...ADMIN_PAGES.map(adminPageToContribution),
    ...SLOT_DECLARATIONS.map(slotDeclarationToContribution),
    ...spacesDashboardContributions,
  ];
}

/**
 * Enregistrement idempotent de toutes les contributions déclaratives.
 * Aucune autorisation n'est calculée ici : les permissions sont des données
 * de visibilité (INV-EXP-007).
 */
export function registerExperienceContributions(): void {
  for (const contribution of collectExperienceContributions()) {
    if (!experienceContributionRegistry.has(contribution.id)) {
      experienceContributionRegistry.register(contribution);
    }
  }
}

/**
 * Enregistrement sélectif des contributions d'UN BAC (M-006 T2-2 lot B,
 * remontage physique d'un toggle) : même source que l'enregistrement
 * monolithique (`collectExperienceContributions`), filtrée par `ownerApp`
 * canonique (les sources par BAC sont des tableaux importés distincts —
 * booking, pages admin, slots, dashboard Spaces — l'attribution par owner
 * est donc séparable sans restructuration). Aucune contribution d'un autre
 * BAC n'est ré-enregistrée. Retourne le nombre enregistré.
 */
export function registerExperienceContributionsForBac(bacId: string): number {
  const cleanId = canonicalExperienceOwner(bacId);
  if (cleanId === "") return 0;
  let registered = 0;
  for (const contribution of collectExperienceContributions()) {
    if (canonicalExperienceOwner(contribution.ownerApp) !== cleanId) continue;
    if (!experienceContributionRegistry.has(contribution.id)) {
      experienceContributionRegistry.register(contribution);
      registered += 1;
    }
  }
  return registered;
}
