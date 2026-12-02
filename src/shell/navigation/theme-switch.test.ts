import { describe, expect, it } from "vitest";
import {
  THEME_SWITCH_CSS,
  renderThemeSwitch,
  renderThemeSwitchClientScript,
} from "./theme-switch.js";

describe("renderThemeSwitch", () => {
  it("renders the three canonical modes with the active one selected", () => {
    const html = renderThemeSwitch({ activeMode: "dark" });

    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('data-theme-btn="light"');
    expect(html).toContain('data-theme-btn="dark"');
    expect(html).toContain('data-theme-btn="system"');
    expect(html).toContain('aria-label="Mode Clair"');
    expect(html).toContain('aria-label="Mode Sombre"');
    expect(html).toContain('aria-label="Mode Automatique"');
    expect(html).toMatch(
      /data-theme-btn="dark"[^>]*aria-checked="true"|aria-checked="true"[^>]*data-theme-btn="dark"/,
    );
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
  });

  it("uses aria-labelledby when a visible label id is provided", () => {
    const html = renderThemeSwitch({ labelledBy: "mx-nav-theme-label" });
    expect(html).toContain('aria-labelledby="mx-nav-theme-label"');
    expect(html).not.toContain('aria-label="Mode d\'affichage"');
  });

  it("applies the requested variant, block and touch-target modifiers", () => {
    const html = renderThemeSwitch({
      variant: "full",
      block: true,
      touchTarget: true,
    });
    expect(html).toContain("mx-theme-switch--full");
    expect(html).toContain("mx-theme-switch--block");
    expect(html.match(/mx-theme-option mx-nav-hit/g)).toHaveLength(3);
  });

  it("ships self-contained styles and a delegated client binder", () => {
    expect(THEME_SWITCH_CSS).toContain(".mx-theme-switch");
    expect(THEME_SWITCH_CSS).toContain(".mx-theme-option.is-active");
    expect(THEME_SWITCH_CSS).toContain("prefers-reduced-motion");

    const script = renderThemeSwitchClientScript();
    expect(script).toContain("[data-theme-btn]");
    expect(script).toContain("window.setTheme");
    expect(script).toContain("mosaix:theme-changed");
    expect(script).toContain("__mosaixThemeSwitchBound");
  });
});
