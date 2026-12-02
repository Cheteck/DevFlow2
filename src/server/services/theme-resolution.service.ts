/**
 * Adaptateur SSR — résolution de thème par `@mosaix/theme` (C1, D-04).
 *
 * C1 ferme le double résolveur : la hiérarchie est désormais portée par
 * `ThemeResolver` (entity > user > application > platform). Ce fichier ne
 * contient aucune règle de résolution : il mappe les entrées SSR (espace,
 * base plateforme, variable d'environnement) vers un `ThemeResolutionContext`
 * et projette le résultat du package.
 *
 * La signature publique `resolveTheme()` est conservée : `src/host.ts` et
 * `src/server/context/render-context.ts` restent inchangés (constitution §7.6).
 */
import { themeCatalogueCache } from "../../themes/theme-catalogue-cache.js";
import { createThemeResolver, ThemeTargetRegistry } from "@mosaix/theme";
import type {
  ThemeAssignment,
  ThemeAssignmentsStore,
  ThemeManifest,
  ThemeResolutionSource,
  ThemeTarget,
} from "@mosaix/contracts";
import type { PlatformConfig } from "@mosaix/core";

export type ThemeSource = ThemeResolutionSource;

export interface ResolvedTheme {
  themeId: string;
  source: ThemeSource;
  manifest: ThemeManifest;
}

const SSR_TARGET: ThemeTarget = { type: "application", id: "platform" };

/** Store ponctuel : l'affectation de l'espace courant, sans stockage persistant. */
function assignmentStore(
  assignment: ThemeAssignment | undefined,
): ThemeAssignmentsStore {
  return {
    assign: () => undefined,
    unassign: () => undefined,
    get: (target) =>
      target.type === SSR_TARGET.type && target.id === SSR_TARGET.id
        ? assignment
        : undefined,
    list: () => (assignment ? [assignment] : []),
  };
}

export async function resolveTheme(
  spaceThemeId?: string,
  platformThemeId?: string,
  platformConfig?: PlatformConfig,
): Promise<ResolvedTheme> {
  const allThemes = await themeCatalogueCache.getAll();
  const find = (id: string | undefined) =>
    allThemes.find((theme) => theme.id === id);

  // Validation des références à la frontière SSR, jamais dans le moteur.
  const entityTheme = find(spaceThemeId);
  const dbTheme = find(platformThemeId);
  const envTheme = find(platformConfig?.defaultThemeId);
  const fallbackTheme = find("mosaix-default") ?? allThemes[0];
  const platformTheme = dbTheme ?? envTheme ?? fallbackTheme;

  if (entityTheme === undefined && platformTheme === undefined) {
    throw new Error("No platform default theme found in theme catalogue");
  }

  const assignment: ThemeAssignment | undefined = entityTheme
    ? { target: SSR_TARGET, themeId: entityTheme.id, source: "admin" }
    : undefined;

  const resolver = createThemeResolver({
    registry: new ThemeTargetRegistry([
      {
        type: SSR_TARGET.type,
        capabilities: { userSelectable: false, adminConfigurable: true },
      },
    ]),
    store: assignmentStore(assignment),
    loadManifest: (themeId) => find(themeId)?.manifest,
  });

  const outcome = await resolver.resolve({
    target: SSR_TARGET,
    ...(platformTheme
      ? {
          platformPreference: {
            inherit: false,
            preferredThemeId: platformTheme.id,
          },
        }
      : {}),
  });

  const resolved = outcome.resolved;
  const source = outcome.decision?.source;
  if (resolved === undefined || source === undefined) {
    throw new Error("No platform default theme found in theme catalogue");
  }

  return {
    themeId: resolved.themeId,
    source,
    manifest: resolved.manifest,
  };
}
