/**
 * En-tête de page BAC : le bouton « menu » ouvre la navigation contextuelle.
 *
 * Régression couverte : le bouton `md:hidden` appelait `toggleMobileDrawer()`
 * (tiroir principal) alors que l'utilisateur attend la sidebar secondaire.
 */

import { describe, expect, it } from "vitest";
import { renderBacPage } from "./bac-page.js";
import type { UserProfile } from "../profiles.js";
import type {
  ShellPrimaryNavViewModel,
  ShellSecondaryNavViewModel,
} from "../config/view-models.js";

const USER: UserProfile = {
  id: "u-1",
  name: "Bouchemal Abdenour",
  handle: "@bouchemal",
  role: "member",
  roleLabel: "Membre",
  badgeClass: "",
  avatar: "BA",
  allowedBacs: [],
  permissions: [],
};

const PRIMARY_NAV: ShellPrimaryNavViewModel = {
  items: [
    {
      id: "solidarity",
      label: "MosaiX Solidarity",
      route: "/solidarity",
      icon: "volunteer_activism",
      active: true,
      visible: true,
    },
  ],
  activeItemId: "solidarity",
  branding: { platformName: "MosaiX", defaultThemeId: "sage" },
};

const SECONDARY_NAV: ShellSecondaryNavViewModel = {
  bacId: "solidarity",
  bacName: "MosaiX Solidarity",
  bacRoute: "/solidarity",
  contextTitle: "Solidarité d'Urgence",
  actions: [
    {
      id: "sol-operations",
      label: "Opérations",
      icon: "volunteer_activism",
      route: "/solidarity?view=list",
      type: "navigate",
      active: true,
    },
  ],
};

function render(secondaryNav?: ShellSecondaryNavViewModel): string {
  return renderBacPage({
    activeMode: "light",
    sharedStyles: "",
    themeStyle: "",
    matchedApp: {
      id: "solidarity",
      name: "MosaiX Solidarity",
      route: "/solidarity",
      category: "Modules",
    },
    currentUser: USER,
    currentSpace: null,
    renderedContent: "<p>Contenu</p>",
    requestUrl: "/solidarity?view=list",
    auth: {
      kind: "authenticated",
      session: {
        sessionId: "sess-1",
        identityId: "u-1",
        expiresAt: "2027-01-01T00:00:00.000Z",
      },
      profile: USER,
    },
    navProfile: USER,
    primaryNav: PRIMARY_NAV,
    secondaryNav,
  });
}

describe("renderBacPage — header navigation", () => {
  it("wires the header menu button to the contextual navigation", () => {
    const html = render(SECONDARY_NAV);

    expect(html).toContain('onclick="openHeaderContextNav(this)"');
    expect(html).toContain('aria-controls="secondary-nav-mobile"');
    expect(html).toContain("function openHeaderContextNav(btn)");
    expect(html).toContain("window.toggleSecondaryNavMobile(true, btn)");
  });

  it("renders the mobile contextual panel next to the page shell", () => {
    const html = render(SECONDARY_NAV);

    expect(html).toContain('id="secondary-nav-mobile"');
    expect(html).toContain("Opérations");
  });

  it("falls back to the primary drawer when the BAC has no contextual action", () => {
    const html = render(undefined);

    expect(html).not.toContain('id="secondary-nav-mobile"');
    // The fallback path is still present in the page script.
    expect(html).toContain("window.toggleMobileDrawer()");
  });

  it("renders the applications launcher from the primary projection", () => {
    const html = render(SECONDARY_NAV);

    expect(html).toContain('id="apps-launcher"');
    expect(html).toContain("MosaiX Solidarity");
  });
});
