/**
 * En-tête BAC : bouton « menu » mobile et lanceur d'applications.
 *
 * Le bouton menu de l'en-tête doit ouvrir la navigation contextuelle (sidebar
 * secondaire) et non le tiroir principal ; le lanceur d'applications reprend
 * uniquement les BAC visibles du ViewModel primaire (aucune donnée inventée).
 */

import { describe, expect, it } from "vitest";
import {
  renderAppsLauncher,
  renderMobileSecondaryNav,
} from "../renderer.js";
import type {
  ShellPrimaryNavViewModel,
  ShellSecondaryNavViewModel,
} from "../config/view-models.js";

const PRIMARY_NAV: ShellPrimaryNavViewModel = {
  items: [
    {
      id: "solara",
      label: "Réseau Social",
      route: "/solara",
      icon: "diversity_3",
      active: true,
      visible: true,
      group: "applications",
    },
    {
      id: "beam",
      label: "Messagerie",
      route: "/beam",
      icon: "forum",
      active: false,
      visible: true,
      group: "applications",
    },
    {
      id: "hidden-bac",
      label: "Bac caché",
      route: "/hidden",
      icon: "lock",
      active: false,
      visible: false,
      group: "applications",
    },
  ],
  activeItemId: "solara",
  branding: { platformName: "MosaiX", defaultThemeId: "sage" },
};

const SECONDARY_NAV: ShellSecondaryNavViewModel = {
  bacId: "solidarity",
  bacName: "MosaiX Solidarity",
  bacRoute: "/solidarity",
  contextTitle: "Solidarité d'Urgence",
  contextSubtitle: "Modules",
  actions: [
    {
      id: "sol-operations",
      label: "Opérations",
      icon: "volunteer_activism",
      route: "/solidarity?view=list",
      type: "navigate",
      active: true,
    },
    {
      id: "sol-needs",
      label: "Besoins",
      icon: "inventory",
      route: "/solidarity?view=needs",
      type: "navigate",
      active: false,
    },
  ],
  groups: [
    {
      id: "sol-gestion",
      label: "Gestion",
      actions: [
        {
          id: "sol-reports",
          label: "Rapports OCHA / HXL",
          icon: "assessment",
          route: "/solidarity?view=reports",
          type: "navigate",
          active: false,
        },
      ],
    },
  ],
};

describe("renderAppsLauncher", () => {
  it("renders only the visible BAC entries", () => {
    const html = renderAppsLauncher(PRIMARY_NAV);

    expect(html).toContain('id="apps-launcher-panel"');
    expect(html).toContain("Réseau Social");
    expect(html).toContain("Messagerie");
    expect(html).not.toContain("Bac caché");
    expect(html).not.toContain("/hidden");
  });

  it("n'est visible qu'en mobile (le rail primaire couvre md+)", () => {
    const html = renderAppsLauncher(PRIMARY_NAV);

    // À partir de md, le rail primaire (hidden md:flex) expose déjà les BAC :
    // le lanceur doit disparaître pour éviter le doublon dans l'en-tête.
    expect(html).toMatch(/class="relative md:hidden"[^>]*id="apps-launcher"/);
  });

  it("marks the current BAC and exposes a search entry point", () => {
    const html = renderAppsLauncher(PRIMARY_NAV);

    expect(html).toContain('aria-current="page"');
    expect(html).toContain('href="/search"');
    expect(html).toContain('aria-controls="apps-launcher-panel"');
    expect(html).toContain('aria-expanded="false"');
  });

  it("renders nothing without a navigation projection", () => {
    expect(renderAppsLauncher(undefined)).toBe("");
    expect(
      renderAppsLauncher({
        items: [],
        branding: { platformName: "MosaiX", defaultThemeId: "sage" },
      }),
    ).toBe("");
  });

  it("escapes labels coming from configuration", () => {
    const html = renderAppsLauncher({
      items: [
        {
          id: "x",
          label: '<img src=x onerror="alert(1)">',
          route: "/x",
          icon: "apps",
          active: false,
          visible: true,
        },
      ],
      branding: { platformName: "MosaiX", defaultThemeId: "sage" },
    });

    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
  });
});

describe("renderMobileSecondaryNav", () => {
  it("renders the contextual actions and groups for the active BAC", () => {
    const html = renderMobileSecondaryNav(SECONDARY_NAV);

    expect(html).toContain('id="secondary-nav-mobile"');
    expect(html).toContain("Solidarité d&#39;Urgence");
    expect(html).toContain("Gestion");
    expect(html).toContain("Rapports OCHA / HXL");
    expect(html).toContain("toggleSecondaryNavMobile(false)");
  });

  it("renders the flat action list when the BAC has no groups", () => {
    const html = renderMobileSecondaryNav({
      ...SECONDARY_NAV,
      groups: [],
    });

    expect(html).toContain("Opérations");
    expect(html).toContain("Besoins");
    expect(html).toContain('aria-current="page"');
  });

  it("renders nothing when the BAC exposes no contextual action", () => {
    expect(renderMobileSecondaryNav(undefined)).toBe("");
    expect(
      renderMobileSecondaryNav({
        ...SECONDARY_NAV,
        actions: [],
        groups: [],
      }),
    ).toBe("");
  });

  it("escapes action labels", () => {
    const html = renderMobileSecondaryNav({
      ...SECONDARY_NAV,
      groups: [],
      actions: [
        {
          id: "x",
          label: "<script>alert(1)</script>",
          route: "/x",
          type: "navigate",
        },
      ],
    });

    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
