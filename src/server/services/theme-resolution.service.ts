import { themeCatalogueCache } from "../../themes/theme-catalogue-cache.js";
import type { ThemeManifest } from "@mosaix/contracts";
import type { PlatformConfig } from "@mosaix/core";

/**
 * Theme resolution source hierarchy (highest to lowest priority):
 * 1. "space"      — explicit theme assigned to the current space/entity
 * 2. "database"   — admin-configured platform theme persisted in platform_settings
 * 3. "environment" — MOSAIX_DEFAULT_THEME from validated platform config
 * 4. "fallback"   — first available theme in catalogue (ultimate fallback)
 */
export type ThemeSource = "space" | "database" | "environment" | "fallback";

export interface ResolvedTheme {
  themeId: string;
  source: ThemeSource;
  manifest: ThemeManifest;
}

export async function resolveTheme(
  spaceThemeId?: string,
  platformThemeId?: string,
  platformConfig?: PlatformConfig
): Promise<ResolvedTheme> {
  const allThemes = await themeCatalogueCache.getAll();

  // Priority 1: Explicit space theme
  if (spaceThemeId) {
    const custom = allThemes.find((t) => t.id === spaceThemeId);
    if (custom) {
      return {
        themeId: custom.id,
        source: "space",
        manifest: custom.manifest,
      };
    }
  }

  // Priority 2: Platform theme from database (admin choice)
  if (platformThemeId) {
    const dbTheme = allThemes.find((t) => t.id === platformThemeId);
    if (dbTheme) {
      return {
        themeId: dbTheme.id,
        source: "database",
        manifest: dbTheme.manifest,
      };
    }
  }

  // Priority 3: Environment variable via validated platform config (MOSAIX_DEFAULT_THEME)
  const envThemeId = platformConfig?.defaultThemeId;
  if (envThemeId) {
    const envTheme = allThemes.find((t) => t.id === envThemeId);
    if (envTheme) {
      return {
        themeId: envTheme.id,
        source: "environment",
        manifest: envTheme.manifest,
      };
    }
  }

  // Priority 4: Fallback to first available theme
  const fallbackTheme = allThemes.find((t) => t.id === "mosaix-default") || allThemes[0];

  if (!fallbackTheme) {
    throw new Error("No platform default theme found in theme catalogue");
  }

  return {
    themeId: fallbackTheme.id,
    source: "fallback",
    manifest: fallbackTheme.manifest,
  };
}
