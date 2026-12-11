/**
 * @shell/navigation/imperia-bac-nav — Sections « Consoles BAC » de la sidebar
 * Imperia, dérivées du registre d'expérience à chaque résolution.
 *
 * Branchement (prouvé dans `resolveSecondaryNavViewModel`, http-pipeline) :
 * en production Shell, `/imperia` ne correspond à AUCUNE surface déclarée
 * (`experienceSurfaceRegistry` ne porte que les surfaces Spaces) et le
 * moteur, appelé en mode résolu (M-007), retourne `undefined` — sans cet
 * adaptateur, la sidebar retombait sur la branche historique codée en dur
 * à sections vides. L'adaptateur minimal ci-dessous conserve les groupes
 * natifs déclarés en configuration (Gouvernance, Gestion Plateforme —
 * source unique `shell.config.json`, inchangés) et y ajoute les sections
 * par BAC projetées depuis le registre de contributions. MIGRATION-VERS-
 * MOTEUR : quand Imperia déclarera sa propre surface `navigation`, la base
 * configuration pourra disparaître ; aucun second registre ni nouveau
 * contrat n'est introduit ici.
 *
 * Visibilité FAIL-CLOSED déclaratif (décision mainteneur arbitrée) :
 * - page sans permission explicite valide → jamais affichée + erreur de
 *   configuration journalisée nommant la page ;
 * - viewer sans grant (ou permissions inconnues/erreur de résolution
 *   traduite en liste vide par l'appelant) → page masquée ;
 * - pour rester visible, une page déclare explicitement sa permission
 *   (ex. `platform:admin:access:platform` pour un accès à tout viewer
 *   Imperia déjà gardé par le rôle plateforme).
 * La sémantique ET est celle de `resolveContributions` quand
 * `visiblePermissions` est fourni ; le contrôle strict ci-dessous
 * neutralise son raccourci « liste vide = pas de filtre » pour le cas
 * viewer connu sans grant.
 */
import {
  resolveContributions,
  type ContributionRegistry,
} from "@mosaix/experience-engine";
import type { BacContribution } from "../config/shell-config.js";
import type {
  ShellActionGroupViewModel,
  ShellSecondaryNavViewModel,
} from "../config/view-models.js";
import { isNavItemActive } from "./active.js";

/** Surface/slot d'expérience des pages d'administration BAC. */
export const IMPERIA_ADMIN_SURFACE_ID = "shell.admin";
export const IMPERIA_ADMIN_SLOT_ID = "imperia.admin.pages";
/** Id nettoyé du BAC Imperia (le seul dont la sidebar gagne ces sections). */
export const IMPERIA_BAC_CLEAN_ID = "imperia";

/** Journal minimal requis par le helper (patron `Logger` du core). */
export interface ImperiaBacNavLogger {
  error(message: string, fields?: Record<string, unknown>): void;
  debug?(message: string, fields?: Record<string, unknown>): void;
}

/** Retire les préfixes `@ijideals/`/`@apps/` — forme canonique d'id BAC. */
export function cleanBacId(id: string): string {
  return id.replace(/^@(?:apps|ijideals)\//u, "").trim();
}

/** Vrai quand `bacId` (préfixé ou nettoyé) désigne le BAC Imperia. */
export function isImperiaBacId(bacId: string): boolean {
  return cleanBacId(bacId) === IMPERIA_BAC_CLEAN_ID;
}

/**
 * Libellés humains des BAC depuis la configuration du Shell
 * (`bacContributions`) : clé = id nettoyé ET id tel que déclaré.
 * Sert à la fois à la sidebar (ici) et au contexte de wiring du
 * descripteur Imperia (grille/détail) — même source, aucun doublon.
 */
export function buildBacLabels(
  bacContributions: readonly Pick<BacContribution, "id" | "name">[],
): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const bac of bacContributions) {
    const name = bac.name?.trim();
    if (!name) continue;
    labels[bac.id] = name;
    labels[cleanBacId(bac.id)] = name;
  }
  return labels;
}

/** Nom humain du BAC d'un owner, repli = id nettoyé. */
export function resolveBacHumanLabel(
  ownerApp: string,
  bacContributions: readonly Pick<BacContribution, "id" | "name">[],
): { label: string; cleanId: string } {
  const cleanId = cleanBacId(ownerApp);
  const declared = bacContributions.find(
    (bac) => bac.id === cleanId || bac.id === ownerApp,
  );
  const label = declared?.name?.trim();
  return { label: label !== undefined && label !== "" ? label : cleanId, cleanId };
}

/** Texte lisible d'un `metadata.badge` (`{text}`, chaîne ou nombre). */
function badgeTextOf(badge: unknown): string | undefined {
  if (typeof badge === "string") return badge !== "" ? badge : undefined;
  if (typeof badge === "number") return String(badge);
  if (badge !== null && typeof badge === "object" && "text" in badge) {
    const text = (badge as { text?: unknown }).text;
    if (typeof text === "string" && text !== "") return text;
    if (typeof text === "number") return String(text);
  }
  return undefined;
}

export interface BuildImperiaBacNavGroupsOptions {
  /** Registre d'expérience (global, ou reconstruit des contributions résolues). */
  readonly registry: ContributionRegistry;
  /** Contributions BAC déclaratives du Shell, pour les noms humains. */
  readonly bacContributions: readonly Pick<BacContribution, "id" | "name">[];
  /** URL courante — état actif des items (route synthétique `?tab=apps&page=`). */
  readonly url: string;
  /**
   * Permissions effectives du viewer. `undefined` ou `[]` = viewer sans
   * grant connu → fail-closed : aucune page déclarée n'est visible.
   */
  readonly visiblePermissions?: readonly string[];
  readonly logger?: ImperiaBacNavLogger;
}

/**
 * Sections pliables par BAC ayant au moins une page visible, triées par nom
 * humain résolu (puis id nettoyé) ; pages par `order`, titre, puis id.
 * Un BAC sans page visible n'a pas de section.
 */
export function buildImperiaBacNavGroups(
  options: BuildImperiaBacNavGroupsOptions,
): ShellActionGroupViewModel[] {
  const viewer =
    options.visiblePermissions !== undefined
      ? new Set(options.visiblePermissions)
      : new Set<string>();
  const resolved = resolveContributions(options.registry, {
    kind: "page",
    surfaceId: IMPERIA_ADMIN_SURFACE_ID,
    slotId: IMPERIA_ADMIN_SLOT_ID,
    ...(options.visiblePermissions !== undefined &&
    options.visiblePermissions.length > 0
      ? { visiblePermissions: options.visiblePermissions }
      : {}),
  });

  // Ordre déterministe AVANT déduplication (indépendant de l'enregistrement).
  const sorted = [...resolved].sort(
    (a, b) =>
      a.order - b.order ||
      a.contribution.title.localeCompare(b.contribution.title) ||
      a.contribution.id.localeCompare(b.contribution.id),
  );

  const seen = new Set<string>();
  const byBac = new Map<
    string,
    { label: string; cleanId: string; actions: ShellActionGroupViewModel["actions"] }
  >();

  for (const { contribution } of sorted) {
    if (seen.has(contribution.id)) {
      options.logger?.error(
        `[imperia-nav] contribution de page admin dupliquée ignorée (id déjà vu) : "${contribution.id}" (ownerApp: ${contribution.ownerApp})`,
        { pageId: contribution.id, ownerApp: contribution.ownerApp },
      );
      continue;
    }
    seen.add(contribution.id);

    const required = contribution.policies?.requiredPermissions;
    if (
      required === undefined ||
      required.length === 0 ||
      required.some(
        (permission) => typeof permission !== "string" || permission.trim() === "",
      )
    ) {
      options.logger?.error(
        `[imperia-nav] page admin sans permission explicite valide — masquée (fail-closed déclaratif) : "${contribution.id}" (ownerApp: ${contribution.ownerApp})`,
        { pageId: contribution.id, ownerApp: contribution.ownerApp },
      );
      continue;
    }
    if (!required.every((permission) => viewer.has(permission))) {
      // Permission simplement non accordée : masquée, filtrage normal.
      options.logger?.debug?.(
        `[imperia-nav] page masquée (permission non détenue par le viewer) : "${contribution.id}"`,
        { pageId: contribution.id, requiredPermissions: [...required] },
      );
      continue;
    }

    const { label, cleanId } = resolveBacHumanLabel(
      contribution.ownerApp,
      options.bacContributions,
    );
    const route = `/imperia?tab=apps&page=${encodeURIComponent(contribution.id)}`;
    const badge = badgeTextOf(contribution.metadata?.["badge"]);
    const bucket = byBac.get(cleanId) ?? { label, cleanId, actions: [] };
    bucket.actions.push({
      id: contribution.id,
      label: contribution.title,
      ...(contribution.icon !== undefined ? { icon: contribution.icon } : {}),
      route,
      type: "navigate",
      active: isNavItemActive(route, options.url),
      ...(badge !== undefined ? { badge } : {}),
      ...(required[0] !== undefined ? { permission: required[0] } : {}),
    });
    byBac.set(cleanId, bucket);
  }

  return Array.from(byBac.values())
    .sort(
      (a, b) =>
        a.label.localeCompare(b.label) || a.cleanId.localeCompare(b.cleanId),
    )
    .map((bucket) => ({
      id: `imperia.bac.${bucket.cleanId}`,
      label: bucket.label,
      actions: bucket.actions,
    }));
}

/**
 * Ajoute les sections BAC APRÈS les groupes existants du ViewModel
 * (groupes natifs inchangés en tête) et étend l'union plate `actions`
 * (compteurs du renderer). Sans section : ViewModel inchangé (même réf.).
 */
export function appendImperiaBacNavGroups(
  viewModel: ShellSecondaryNavViewModel,
  groups: readonly ShellActionGroupViewModel[],
): ShellSecondaryNavViewModel {
  if (groups.length === 0) return viewModel;
  return {
    ...viewModel,
    actions: [
      ...viewModel.actions,
      ...groups.flatMap((group) => group.actions),
    ],
    groups: [...(viewModel.groups ?? []), ...groups],
  };
}
