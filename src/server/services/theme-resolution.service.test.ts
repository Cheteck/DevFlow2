import { describe, it, expect, beforeEach, vi } from "vitest";
import { resolveTheme } from "./theme-resolution.service.js";
import { ThemeResolver } from "@mosaix/theme";
import { themeCatalogueCache } from "../../themes/theme-catalogue-cache.js";
import type { DiscoveredThemeInfo } from "@mosaix/theme";
import type { ThemeManifest } from "@mosaix/contracts";
import type { PlatformConfig } from "@mosaix/core";

vi.mock("../../themes/theme-catalogue-cache.js", () => ({
  themeCatalogueCache: {
    getAll: vi.fn(),
    getById: vi.fn(),
    exists: vi.fn(),
    getCatalogEntries: vi.fn(),
    clear: vi.fn(),
  },
}));

const mockTheme = (id: string, name: string): DiscoveredThemeInfo => ({
  id,
  manifest: {
    name,
    version: "1.0.0",
    modes: { light: { cssVariables: {} } },
    tokens: { colors: { primary: "#000000" } },
    metadata: { description: "Test theme" },
  } as unknown as ThemeManifest,
  sourcePath: `/themes/${id}`,
});

/** Builds a minimal PlatformConfig with the MOSAIX_DEFAULT_THEME value. */
const platformConfig = (defaultThemeId: string): PlatformConfig =>
  ({
    defaultBacId: "solara",
    compositionId: "community-platform",
    defaultThemeId,
    maintenanceMode: false,
    requestTimeoutMs: 30000,
  }) as PlatformConfig;

describe("ThemeResolutionService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves space theme when valid (priority 1)", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([
      mockTheme("arctic", "Arctic"),
      mockTheme("sunset", "Sunset"),
    ]);

    const result = await resolveTheme("sunset");

    // The resolver now uses entity source (mapped from space)
    expect(result.themeId).toBe("sunset");
    expect(result.source).toBe("entity");
    expect(result.manifest.name).toBe("Sunset");
  });

  it("falls back to platform theme when space theme invalid (priority 2)", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([
      mockTheme("arctic", "Arctic"),
      mockTheme("ocean", "Ocean"),
      mockTheme("mosaix-default", "Default"),
    ]);

    const result = await resolveTheme("nonexistent", "ocean");

    expect(result.themeId).toBe("ocean");
    expect(result.source).toBe("platform");
  });

  it("falls back to environment variable when space and platform missing (priority 3)", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([
      mockTheme("arctic", "Arctic"),
      mockTheme("mosaix-default", "Default"),
    ]);

    const result = await resolveTheme(
      undefined,
      undefined,
      platformConfig("arctic"),
    );
    expect(result.themeId).toBe("arctic");
    expect(result.source).toBe("platform");
  });

  it("uses first theme as fallback when all else fails (priority 4)", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([
      mockTheme("arctic", "Arctic"),
    ]);

    const result = await resolveTheme(undefined, undefined);

    expect(result.themeId).toBe("arctic");
    expect(result.source).toBe("platform");
  });

  it("throws when catalogue is empty", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([]);

    await expect(resolveTheme(undefined, undefined)).rejects.toThrow(
      "No platform default theme found in theme catalogue",
    );
  });

  it("platform theme takes precedence over env var", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([
      mockTheme("ocean", "Ocean"),
      mockTheme("arctic", "Arctic"),
    ]);

    const result = await resolveTheme(
      undefined,
      "ocean",
      platformConfig("arctic"),
    );
    expect(result.themeId).toBe("ocean");
    expect(result.source).toBe("platform");
  });

  it("space theme takes precedence over platform and env", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([
      mockTheme("sunset", "Sunset"),
      mockTheme("ocean", "Ocean"),
      mockTheme("arctic", "Arctic"),
    ]);

    const result = await resolveTheme(
      "sunset",
      "ocean",
      platformConfig("arctic"),
    );
    expect(result.themeId).toBe("sunset");
    expect(result.source).toBe("entity");
  });

  it("C1 : délègue la résolution au ThemeResolver de @mosaix/theme (un seul chemin)", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([
      mockTheme("mosaix-default", "Default"),
    ]);
    const spy = vi.spyOn(ThemeResolver.prototype, "resolve");

    const result = await resolveTheme(
      undefined,
      undefined,
      platformConfig("mosaix-default"),
    );

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatchObject({
      target: { type: "application", id: "platform" },
      platformPreference: {
        inherit: false,
        preferredThemeId: "mosaix-default",
      },
    });
    expect(result).toMatchObject({
      themeId: "mosaix-default",
      source: "platform",
    });
    spy.mockRestore();
  });
});
