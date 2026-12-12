/** FileShellConfigLoader : `order` déclaratif doit survivre à la normalisation. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileShellConfigLoader } from "./config-loader.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function loadConfig(bacContributions: unknown[], globalItems: unknown[]) {
  const dir = mkdtempSync(path.join(tmpdir(), "mosaix-shell-config-"));
  tempDirs.push(dir);
  const file = path.join(dir, "shell.config.json");
  writeFileSync(
    file,
    JSON.stringify({
      version: "1.0.0",
      navigation: { groups: [], globalItems, defaultAfterLoginRoute: "/" },
      bacContributions,
      experience: {
        unauthenticatedStrategy: "redirect_login",
        guestExperience: { mode: "landing" },
      },
      theme: { availableThemeIds: ["mosaix-default"], userSelectable: true },
      uiCapabilities: {
        commandPalette: true,
        liveEditor: false,
        notifications: true,
        mobileDrawer: true,
        presence: false,
      },
    }),
    "utf-8",
  );
  return new FileShellConfigLoader(file).load();
}

describe("FileShellConfigLoader — order", () => {
  it("conserve l'order numérique des BAC et des items globaux, rejette le reste", async () => {
    const { config } = await loadConfig(
      [
        { id: "zeta", name: "Zeta", route: "/zeta", visibleInNavigation: true, order: 20, actions: [] },
        { id: "alpha", name: "Alpha", route: "/alpha", visibleInNavigation: true, order: 10, actions: [] },
        { id: "beta", name: "Beta", route: "/beta", visibleInNavigation: true, order: "10", actions: [] },
      ],
      [{ id: "home", label: "Accueil", route: "/", order: 5 }],
    );

    expect(config.bacContributions.map((b) => [b.id, b.order])).toEqual([
      ["zeta", 20],
      ["alpha", 10],
      ["beta", undefined],
    ]);
    expect(config.navigation.globalItems[0]?.order).toBe(5);
  });
});
