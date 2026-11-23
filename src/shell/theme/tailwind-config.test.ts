/**
 * Source unique de la config Tailwind : garanties de contrat.
 * - un seul `<script id="tailwind-config">`
 * - toutes les clés de thème mappées via `color-mix` + `var(--color-*)`
 * - aucun helper d'opacité legacy (incompatible avec les variables hex)
 */
import { describe, it, expect } from "vitest";
import {
  buildTailwindConfigScript,
  TAILWIND_COLOR_KEYS,
} from "./tailwind-config.js";

describe("buildTailwindConfigScript", () => {
  const script = buildTailwindConfigScript();

  it("emits exactly one tailwind-config script and one closing tag", () => {
    expect(script).toContain('id="tailwind-config"');
    expect(script.match(/<script/g)).toHaveLength(1);
    expect(script.match(/<\/script>/g)).toHaveLength(1);
  });

  it("uses class dark mode and keeps theme colors as var(--color-*)", () => {
    expect(script).toContain('darkMode: "class"');
    for (const key of TAILWIND_COLOR_KEYS) {
      expect(script).toContain(`var(--color-${key})`);
    }
  });

  it("bridges opacity through color-mix (not the legacy withOpacity helper)", () => {
    expect(script).toContain("color-mix(in srgb,");
    expect(script).toContain("<alpha-value>");
    expect(script).not.toContain("withOpacity");
    expect(script).not.toContain("rgba(var(");
  });

  it("exposes no duplicate color keys", () => {
    expect(new Set(TAILWIND_COLOR_KEYS).size).toBe(TAILWIND_COLOR_KEYS.length);
  });
});
