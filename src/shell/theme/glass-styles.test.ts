/**
 * @shell/theme — garde-fou du composant signature `glass-card`.
 *
 * La classe `.glass-card` est utilisée dans tous les BAC mais n'était définie
 * nulle part : le fond des cartes et des modals `<dialog>` était transparent
 * (bug de couleur de fond signalé sur Citadelle). Ce test empêche la régression.
 */

import { describe, it, expect } from "vitest";
import { GLASS_CARD_CSS } from "./glass-styles.js";

describe("GLASS_CARD_CSS", () => {
  it("définit bien la classe .glass-card", () => {
    expect(GLASS_CARD_CSS).toMatch(/\.glass-card\s*\{/);
  });

  it("fournit un fond visible (pas transparent)", () => {
    expect(GLASS_CARD_CSS).toContain("background-color");
    expect(GLASS_CARD_CSS).toContain("color-mix");
    expect(GLASS_CARD_CSS).toContain("var(--color-surface-container)");
    expect(GLASS_CARD_CSS).not.toMatch(/background-color:\s*transparent/);
  });

  it("n'utilise aucun RGBA codé en dur (suit le thème)", () => {
    expect(GLASS_CARD_CSS).not.toMatch(/rgba?\(/);
  });

  it("conserve l'effet glass (backdrop-filter)", () => {
    expect(GLASS_CARD_CSS).toContain("backdrop-filter");
    expect(GLASS_CARD_CSS).toContain("backdrop-filter: blur");
  });
});
