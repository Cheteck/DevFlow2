/** Tests des primitives SSR partagées (échappement et ARIA). */
import { describe, expect, it } from "vitest";
import {
  renderBadge,
  renderIconButton,
  renderNavLink,
  renderSheet,
  renderStatusDot,
  renderToggleGroup,
} from "./primitives.js";

describe("renderNavLink", () => {
  it("pose aria-current uniquement sur l'entree active", () => {
    const active = renderNavLink({ label: "Boutique", href: "/commerce", active: true });
    const inactive = renderNavLink({ label: "Boutique", href: "/commerce" });
    expect(active).toContain('aria-current="page"');
    expect(active).toContain('data-active="true"');
    expect(inactive).not.toContain("aria-current");
  });

  it("échappe les libellés et les attributs", () => {
    const html = renderNavLink({
      label: '<img src=x onerror="alert(1)">',
      href: "/commerce?view=cart&x=1",
      ariaLabel: 'A "B"',
    });
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    expect(html).toContain("&amp;x=1");
    expect(html).toContain('aria-label="A &quot;B&quot;"');
  });
});

describe("primitives d'état", () => {
  it("le badge et la pastille portent un libellé accessible", () => {
    expect(renderBadge({ label: "3", dot: true })).toContain('aria-label="3"');
    expect(renderStatusDot("online", "En ligne")).toContain('aria-label="En ligne"');
  });

  it("le bouton d'icône synchronise aria-expanded et aria-controls", () => {
    const html = renderIconButton({
      label: "Ouvrir le menu",
      icon: "menu",
      triggerId: "menu-button",
      controls: "user-menu",
      expanded: true,
    });
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-controls="user-menu"');
    expect(html).toContain('aria-label="Ouvrir le menu"');
  });

  it("la feuille et le groupe de bascule ont un contrat accessible", () => {
    const sheet = renderSheet({
      id: "notifications",
      label: "Notifications",
      triggerId: "alerts-button",
      content: "<p>ok</p>",
    });
    expect(sheet).toContain('role="dialog"');
    expect(sheet).toContain('aria-modal="true"');
    expect(sheet).toContain('aria-labelledby="notifications-title"');
    const group = renderToggleGroup("theme", [
      { id: "dark", label: "Sombre", selected: true },
      { id: "light", label: "Clair", selected: false },
    ]);
    expect(group).toContain('aria-checked="true"');
    expect(group).toContain('role="radiogroup"');
  });
});
