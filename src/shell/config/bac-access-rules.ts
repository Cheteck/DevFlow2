/**
 * @shell/config — Projection configuration déclarative → règles d'accès BAC.
 *
 * Le Shell ne contient aucune règle d'autorisation codée en dur. La politique
 * par vue est déclarée dans `config/shell.config.json` (`anonymousViews`,
 * `defaultView`, `strictViews`) puis projetée ici vers le registre du Shell.
 *
 * Source unique : ce module est utilisé par le composition root (`start.ts`)
 * ET par les tests, afin que les invariants de sécurité vérifient la vraie
 * configuration du projet, pas une copie qui dérive.
 */

import type { BacContribution, ShellConfiguration } from "./shell-config.js";
import type { BacAccessRule } from "../bac-access.js";

/** Projette une contribution BAC vers sa règle d'accès. */
export function buildBacAccessRule(bac: BacContribution): BacAccessRule {
  const audience =
    bac.audience ?? (bac.requiresAuth === false ? "public" : "authenticated");
  const publicViews =
    bac.publicViews ?? bac.anonymousViews ?? (audience === "public" ? [""] : []);
  // `permissions: ["platform:admin:access:platform"]` remplace `adminOnly` ; dérivé ici pour
  // que les configs brutes (tests, intégrations) et normalisées se comportent
  // de la même façon.
  const adminOnly =
    bac.adminOnly === true ||
    (bac.permissions?.includes("platform:admin:access:platform") ?? false);

  return {
    bacId: bac.id,
    audience,
    publicViews,
    // Compatibilité : le registre d'accès lit encore `anonymousViews`.
    anonymousViews: publicViews,
    ...(bac.defaultView !== undefined ? { defaultView: bac.defaultView } : {}),
    ...(bac.strictViews !== undefined ? { strictViews: bac.strictViews } : {}),
    ...(adminOnly ? { adminOnly: true } : {}),
  };
}

/** Projette toute la configuration en règles d'accès BAC. */
export function buildBacAccessRules(
  config: Pick<ShellConfiguration, "bacContributions">,
): BacAccessRule[] {
  return config.bacContributions.map(buildBacAccessRule);
}
