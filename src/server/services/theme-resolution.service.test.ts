import { describe, it, expect, beforeEach, vi } from "vitest";
import { resolveTheme } from "./theme-resolution.service.js";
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

    expect(result.themeId).toBe("sunset");
    expect(result.source).toBe("space");
    expect(result.manifest.name).toBe("Sunset");
  });

  it("falls back to database theme when space theme invalid (priority 2)", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([
      mockTheme("arctic", "Arctic"),
      mockTheme("ocean", "Ocean"),
      mockTheme("mosaix-default", "Default"),
    ]);

    const result = await resolveTheme("nonexistent", "ocean");

    expect(result.themeId).toBe("ocean");
    expect(result.source).toBe("database");
  });

  it("falls back to environment variable when space and database missing (priority 3)", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([
      mockTheme("arctic", "Arctic"),
      mockTheme("mosaix-default", "Default"),
    ]);

    const result = await resolveTheme(undefined, undefined, platformConfig("arctic"));
    expect(result.themeId).toBe("arctic");
    expect(result.source).toBe("environment");
  });

  it("uses first theme as fallback when all else fails (priority 4)", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([
      mockTheme("arctic", "Arctic"),
    ]);

    const result = await resolveTheme(undefined, undefined);

    expect(result.themeId).toBe("arctic");
    expect(result.source).toBe("fallback");
  });

  it("throws when catalogue is empty", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([]);

    await expect(resolveTheme(undefined, undefined)).rejects.toThrow(
      "No platform default theme found in theme catalogue",
    );
  });

  it("database theme takes precedence over env var", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([
      mockTheme("ocean", "Ocean"),
      mockTheme("arctic", "Arctic"),
    ]);

    const result = await resolveTheme(undefined, "ocean", platformConfig("arctic"));
    expect(result.themeId).toBe("ocean");
    expect(result.source).toBe("database");
  });

  it("space theme takes precedence over database and env", async () => {
    vi.mocked(themeCatalogueCache.getAll).mockResolvedValue([
      mockTheme("sunset", "Sunset"),
      mockTheme("ocean", "Ocean"),
      mockTheme("arctic", "Arctic"),
    ]);

    const result = await resolveTheme("sunset", "ocean", platformConfig("arctic"));
    expect(result.themeId).toBe("sunset");
    expect(result.source).toBe("space");
  });
});
