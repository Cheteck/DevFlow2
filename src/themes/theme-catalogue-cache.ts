/**
 * @src/themes/theme-catalogue-cache.ts — Theme Catalogue Cache
 *
 * Singleton cache for theme manifests discovered from the themes/ directory.
 * Prevents repeated filesystem scans and provides a single source of truth
 * for theme validation across SSR rendering and API routes.
 */

import { ThemeDiscovery, type DiscoveredThemeInfo } from "@mosaix/theme";
import * as path from "node:path";
import * as fs from "node:fs";

const THEMES_DIR = path.resolve(process.cwd(), "themes");

export interface ThemeCatalogEntry {
  id: string;
  name: string;
  version: string;
  description?: string;
  primaryColor?: string;
  backgroundColor?: string;
  modes: string[];
}

class ThemeCatalogueCache {
  private cache: DiscoveredThemeInfo[] | null = null;
  private watcher: fs.FSWatcher | null = null;

  async getAll(): Promise<DiscoveredThemeInfo[]> {
    if (this.cache) {
      return this.cache;
    }

    this.cache = ThemeDiscovery.discoverThemes(THEMES_DIR);
    this.maybeStartWatcher();
    return this.cache;
  }

  async getById(id: string): Promise<DiscoveredThemeInfo | undefined> {
    const themes = await this.getAll();
    return themes.find((theme) => theme.id === id);
  }

  async exists(id: string): Promise<boolean> {
    const theme = await this.getById(id);
    return theme !== undefined;
  }

  async getCatalogEntries(): Promise<ThemeCatalogEntry[]> {
    const themes = await this.getAll();
    return themes.map((t) => ({
      id: t.id,
      name: t.manifest.name,
      version: t.manifest.version,
      description: t.manifest.metadata?.description,
      primaryColor: t.manifest.tokens?.colors?.primary,
      backgroundColor: t.manifest.tokens?.colors?.background,
      modes: Object.keys(t.manifest.modes || {}),
    }));
  }

  clear(): void {
    this.cache = null;
  }

  private maybeStartWatcher(): void {
    // Only watch in development, and only once
    if (this.watcher || process.env.MOSAIX_ENV === "production") {
      return;
    }
    try {
      this.watcher = fs.watch(THEMES_DIR, { recursive: true }, () => {
        this.clear();
        // Also clear the internal catalogue in theme-bridge.ts
        // (via dynamic import to avoid circular deps at module load time)
        import("../shell/theme/theme-bridge.js").then((mod) => {
          if (typeof mod.clearThemeCatalogueCache === "function") {
            mod.clearThemeCatalogueCache();
          }
        }).catch(() => {});
      });
    } catch {
      // Ignore watch errors (e.g., directory doesn't exist)
    }
  }

  /** Stop the file watcher (mainly for tests). */
  stopWatcher(): void {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
  }
}

export const themeCatalogueCache = new ThemeCatalogueCache();
