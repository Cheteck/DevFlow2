/**
 * Guest surface tests: no hardcoded BAC link may leak to anonymous visitors.
 * Verified in code (renderer string branches on the "guest" navigation
 * profile) and asserted here without booting HTTP.
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  renderCommandPaletteModal,
  renderMobileCreateSheet,
  renderMobileNotificationsSheet,
  renderMobileBottomNav,
  renderPrimarySidebar,
  renderSecondaryNavFromViewModel,
  renderSecondarySidebar,
  renderUserMenuDrawer,
  PRIMARY_RAIL_SHARED_CSS,
} from "./renderer.js";
import type {
  ShellPrimaryNavViewModel,
  ShellSecondaryNavViewModel,
} from "./config/view-models.js";
import { getShellClientScripts } from "./client/shell-client-scripts.js";
import { ANONYMOUS_NAV_PROFILE } from "./bac-access.js";
import { buildNavProfile } from "./bac-access.js";
import { USER_PROFILES, type SpaceProfile } from "./profiles.js";
import { shellRegistry } from "@mosaix/core";
import { registerProjectBacAccessRules } from "../../tests/support/register-project-bac-rules.js";

beforeEach(() => {
  registerProjectBacAccessRules();
  // Contributions contextuelles : depuis le refactor d'autonomie, le Shell
  // n'en code plus aucune en dur. Le test enregistre la contribution commerce
  // que le composition root du projet fournit normalement.
  shellRegistry.register({
    bacId: "commerce",
    context: {
      title: "Boutique",
      subtitle: "Commerce",
      ctaLabel: "Voir mon Panier",
    },
    actions: [
      {
        id: "com-catalog",
        label: "Catalogue",
        icon: "storefront",
        route: "/commerce",
      },
    ],
  });
});

const GUEST = ANONYMOUS_NAV_PROFILE;
const MEMBER = USER_PROFILES.member;
const PROTECTED_HREFS = [
  'href="/beam',
  'href="/imperia',
  'href="/booking',
  'href="/portfolio?view=all',
  'href="/spaces?view=new',
];

describe("mobile create sheet", () => {
  it("shows a login prompt to guests, member shortcuts otherwise", () => {
    const guest = renderMobileCreateSheet(GUEST);
    for (const href of PROTECTED_HREFS) expect(guest).not.toContain(href);
    expect(guest).toContain('href="/login?next=/"');

    const member = renderMobileCreateSheet(MEMBER);
    // B-15 : chaque carte pointe vers une surface réelle vérifiée —
    // formulaire Spaces (?view=new), catalogue Portfolio (?view=all,
    // aucun formulaire de création UI), salons Beam (?view=channels),
    // catalogue Booking (/booking, panneau Réserver), formulaire
    // « Créer une politique » Imperia (?tab=policies, aucun vote).
    expect(member).toContain('href="/spaces?view=new"');
    expect(member).toContain('href="/portfolio?view=all"');
    expect(member).toContain('href="/beam?view=channels"');
    expect(member).toContain('href="/booking"');
    expect(member).toContain('href="/imperia?tab=policies"');
    expect(member).not.toContain("action=create");
    expect(member).not.toContain("admin=new");
    expect(member).not.toContain("action=book");
    expect(member).not.toContain("imperia?action=new");
  });

  it("defaults to the full sheet without a profile (backward compat)", () => {
    expect(renderMobileCreateSheet()).toContain('href="/beam?view=channels"');
  });
});

describe("mobile notifications sheet", () => {
  it("renders no fabricated personal notifications to guests", () => {
    const guest = renderMobileNotificationsSheet(GUEST);
    expect(guest).not.toContain('href="/beam"');
    expect(guest).not.toContain('href="/imperia"');
    expect(guest).not.toContain('href="/booking"');
    expect(guest).not.toContain("Il y a 5 min");
    expect(guest).toContain("notifications_off");
  });
});

describe("mobile bottom nav", () => {
  it("renders the liquid notch shell with the active-item pill", () => {
    const member = renderMobileBottomNav("/commerce", MEMBER, null);
    expect(member).toContain("data-mobile-bottom-nav");
    expect(member).toContain("data-mobile-nav-fill");
    expect(member).toContain("data-mobile-nav-stroke");
    expect(member).toContain("data-mobile-nav-pill");
    expect(member).toContain('data-mobile-index="0"');
  });

  it("replaces dead toggles and fake badges with login for guests", () => {
    const guest = renderMobileBottomNav("/commerce", GUEST, null);
    expect(guest).not.toContain("/solara?view=profile");
    expect(guest).toContain('href="/login?next=%2Fcommerce"');
    expect(guest).not.toContain("bg-rose-500");

    const member = renderMobileBottomNav("/commerce", MEMBER, null);
    expect(member).toContain('href="/citadelle?tab=account"');
    expect(member).not.toContain("toggleUserMenuDrawer");
  });

  it("points the Recherche item at the dedicated search page", () => {
    const member = renderMobileBottomNav("/commerce", MEMBER, null);
    expect(member).toContain('href="/search"');
    expect(member).toContain('data-mobile-page="true"');
    expect(member).not.toContain("openCommandPalette");

    const active = renderMobileBottomNav("/search?q=solara", MEMBER, null);
    expect(active).toMatch(/data-mobile-index="1"[^>]*aria-current="page"/);
  });

  it("points the Compte item at the Solara profile when in Solara", () => {
    const member = renderMobileBottomNav("/solara?view=feed", MEMBER, null);
    expect(member).toContain('href="/solara?view=profile"');
    expect(member).not.toContain('href="/citadelle?tab=account"');

    const profile = renderMobileBottomNav("/solara?view=profile", MEMBER, null);
    expect(profile).toMatch(/data-mobile-index="4"[^>]*aria-current="page"/);
  });

  it("renders the space switcher only when the view model carries spaces", () => {
    const base: ShellSecondaryNavViewModel = {
      bacId: "spaces",
      bacName: "Espaces",
      bacRoute: "/spaces",
      contextTitle: "Espaces",
      actions: [{ id: "a", label: "Aperçu", route: "/spaces", type: "navigate" }],
    };

    const withSpaces = renderSecondaryNavFromViewModel(
      {
        ...base,
        spaces: [
          { id: "s1", name: "Atelier", active: true },
          { id: "s2", name: "Boutique", active: false },
        ],
      },
      null,
      "/spaces?view=dashboard",
    );
    expect(withSpaces).toContain("Espace actif");
    expect(withSpaces).toContain('onchange="switchActiveSpace(this.value)"');
    expect(withSpaces).toContain('<option value="s1" selected>Atelier</option>');
    expect(withSpaces).toContain('<option value="s2">Boutique</option>');
    expect(withSpaces).toContain('<option value="none">Compte personnel</option>');

    const withoutSpaces = renderSecondaryNavFromViewModel(
      base,
      null,
      "/spaces?view=dashboard",
    );
    expect(withoutSpaces).not.toContain("switchActiveSpace(this.value)");
  });

  it("renders ungrouped actions alongside groups without duplicating the CTA", () => {
    const feedAction = { id: "sol-feed", label: "Fil d'actualité", route: "/solara?view=feed", type: "navigate" as const };
    const modeForYou = { id: "m1", label: "Pour Toi", route: "/solara?view=feed&mode=for_you", type: "navigate" as const };
    const modeTrending = { id: "m2", label: "Tendances", route: "/solara?view=feed&mode=trending", type: "navigate" as const };
    const html = renderSecondaryNavFromViewModel(
      {
        bacId: "solara",
        bacName: "Solara Social",
        bacRoute: "/solara",
        contextTitle: "Solara Social",
        actions: [
          feedAction,
          { id: "sol-activity", label: "Activité", route: "/solara?view=activity", type: "navigate" },
          { id: "sol-profile", label: "Mon Profil", route: "/solara?view=profile", type: "navigate" },
          modeForYou,
          modeTrending,
        ],
        groups: [{ id: "modes", label: "Filtres du flux", actions: [modeForYou, modeTrending] }],
        cta: feedAction,
      },
      null,
      "/solara?view=feed",
    );

    // Ungrouped nav actions are visible (not swallowed by the groups branch)…
    expect(html).toContain("Activité");
    expect(html).toContain("Mon Profil");
    // …grouped filter actions render inside their collapsible group…
    expect(html).toContain("Pour Toi");
    expect(html).toContain("Tendances");
    // …filters (contextual groups) come FIRST, generic flat nav links after…
    expect(html.indexOf("Filtres du flux")).toBeLessThan(html.indexOf("Activité"));
    expect(html.indexOf("Filtres du flux")).toBeLessThan(html.indexOf("Mon Profil"));
    // …the slot header and its total counter are unchanged.
    expect(html).toContain("Navigation & Outils");
    // …and the CTA action is not duplicated as a flat link.
    // (escapeHtml encodes the apostrophe, so match on the noun itself.)
    expect(html.match(/actualité/g)).toHaveLength(1);
  });

  it("points the Compte item at the acting-as Space profile", () => {
    const actingSpace: SpaceProfile = {
      id: "space-1",
      name: "Atelier",
      handle: "@atelier",
      badge: "Space",
      ownerUserRole: "member",
    };
    const nav = renderMobileBottomNav("/spaces?view=dashboard", MEMBER, actingSpace);
    expect(nav).toContain('href="/spaces?view=profile&space=atelier"');
    expect(nav).not.toContain('href="/citadelle?tab=account"');

    const profile = renderMobileBottomNav(
      "/spaces?view=profile&space=atelier",
      MEMBER,
      actingSpace,
    );
    expect(profile).toMatch(/data-mobile-index="4"[^>]*aria-current="page"/);
  });

  it("matches the five mockup targets and labels", () => {
    const member = renderMobileBottomNav("/citadelle?tab=account", MEMBER, null);
    for (const label of ["Accueil", "Recherche", "Créer", "Activités", "Compte"]) {
      expect(member).toContain(`>${label}<`);
    }
    expect(member).toContain('data-mobile-icon="search"');
    expect(member).toContain('data-mobile-icon="add"');
    expect(member).toContain('data-mobile-icon="history"');
    expect(member).toContain('data-mobile-icon="person"');
    expect(member).toContain('aria-current="page"');
  });

  it("points the Activités item at the Solara activity page", () => {
    const member = renderMobileBottomNav("/solara?view=activity", MEMBER, null);
    expect(member).toContain('href="/solara?view=activity"');
    expect(member).toContain('data-mobile-index="3"');
    expect(member).toMatch(/data-mobile-index="3"[^>]*aria-current="page"/);

    const guest = renderMobileBottomNav("/", GUEST, null);
    expect(guest).toContain('href="/login?next=%2Fsolara%3Fview%3Dactivity"');
  });
});

describe("right user-menu drawer", () => {
  it("renders nothing for guests and the real identity for members", () => {
    expect(renderUserMenuDrawer(GUEST, null)).toBe("");

    const member = renderUserMenuDrawer(MEMBER, null);
    expect(member).toContain('id="user-menu-drawer"');
    expect(member).toContain('id="user-menu-backdrop"');
    expect(member).toContain("Compte &amp; Profil");
    expect(member).toContain("/citadelle?tab=account");
    expect(member).toContain("/citadelle?tab=security");
    expect(member).toContain("/citadelle?tab=audit");
    expect(member).toContain("handleLogout()");
    // No fabricated account data: the email comes from the profile, or the
    // explicit "Session authentifiée" fallback.
    expect(member).toContain(MEMBER.email || "Session authentifiée");
  });

  it("resolves a string activeSpace from the provided availableSpaces", () => {
    const providedSpace: SpaceProfile = {
      id: "atelier-fourni",
      name: "Atelier Fourni",
      handle: "@atelier-fourni",
      badge: "Studio",
      ownerUserRole: "member",
    };
    const html = renderUserMenuDrawer(MEMBER, "atelier-fourni", [providedSpace]);
    // Acting-as Space identity (name + badge label), not the user fallback.
    expect(html).toContain('href="/spaces?view=profile&space=atelier-fourni"');
    expect(html).toContain(">Atelier Fourni</a>");
    expect(html).toContain(">Studio Space<");
    expect(html).not.toContain(`>${MEMBER.roleLabel}<`);
  });

  it("derives userSpaces exclusively from the provided list", () => {
    const providedSpaces: SpaceProfile[] = [
      {
        id: "atelier-fourni",
        name: "Atelier Fourni",
        handle: "@atelier-fourni",
        badge: "Studio",
        ownerUserRole: "member",
      },
      {
        id: "boutique-fournie",
        name: "Boutique Fournie",
        handle: "@boutique-fournie",
        badge: "Boutique",
        ownerUserRole: "member",
      },
      {
        id: "direction-reservee",
        name: "Direction Réservée",
        handle: "@direction-reservee",
        badge: "Direction",
        ownerUserRole: "admin",
      },
    ];
    const html = renderUserMenuDrawer(MEMBER, null, providedSpaces);
    expect(html).toContain('id="user-menu-spaces-list"');
    expect(html).toContain("switchActiveSpace('atelier-fourni')");
    expect(html).toContain("Atelier Fourni");
    expect(html).toContain("switchActiveSpace('boutique-fournie')");
    expect(html).toContain("Boutique Fournie");
    // Role filtering still applies over the provided list (no global dump).
    expect(html).not.toContain("Direction Réservée");
  });

  it("treats an explicitly empty availableSpaces as authoritative", () => {
    const html = renderUserMenuDrawer(MEMBER, "atelier-fourni", []);
    // No space resolved — user identity fallback, and no spaces section.
    expect(html).toContain(`>${MEMBER.name}<`);
    expect(html).toContain(`>${MEMBER.roleLabel}<`);
    expect(html).not.toContain('href="/spaces?view=profile&space=atelier-fourni"');
    expect(html).not.toContain("switchActiveSpace('atelier-fourni')");
    expect(html).not.toContain('id="user-menu-spaces-list"');
  });
});

describe("primary sidebar", () => {
  it("sends the guest avatar to login, members to their Citadelle account", () => {
    const guest = renderPrimarySidebar(GUEST, "/commerce", null);
    expect(guest).not.toContain('href="/citadelle?tab=account"');
    expect(guest).toContain("/login?next=");

    const member = renderPrimarySidebar(MEMBER, "/commerce", null);
    expect(member).toContain('href="/citadelle?tab=account"');
  });

  it("shows only policy-derived BAC icons to guests", () => {
    // The raw literal is never an authority: navigation always goes
    // through the policy-derived profile (as start.ts does).
    const guestNav = buildNavProfile({ kind: "anonymous" }, ["commerce", "spaces", "solara", "beam", "imperia", "subscription", "portfolio"]);
    const guest = renderPrimarySidebar(guestNav, "/commerce", null);
    expect(guest).toContain('href="/commerce"');
    expect(guest).toContain('href="/spaces"');
    expect(guest).not.toContain('href="/solara"');
    expect(guest).not.toContain('href="/beam"');
    expect(guest).not.toContain('href="/imperia"');
    expect(guest).not.toContain('href="/subscription"');
    expect(guest).not.toContain('href="/portfolio"');
  });

  it("rend rail et palette dans l'ordre du ViewModel fourni, pas dans l'ordre de découverte", () => {
    // Ordre volontairement inverse de l'ordre alphabétique des dossiers
    // (beam, commerce, spaces) : seul le ViewModel doit faire foi.
    const item = (id: string, route: string) => ({
      id,
      label: id,
      route,
      active: false,
      visible: true,
    });
    const primaryNav: ShellPrimaryNavViewModel = {
      items: [
        item("spaces", "/spaces"),
        item("commerce", "/commerce"),
        item("beam", "/beam"),
      ],
      branding: { platformName: "MosaiX", defaultThemeId: "mosaix-default" },
    };
    const bacHrefs = (html: string): string[] =>
      [...html.matchAll(/href="\/(spaces|commerce|beam)"/g)].map((m) => m[0]);

    expect(bacHrefs(renderPrimarySidebar(MEMBER, "/", null, primaryNav))).toEqual([
      'href="/spaces"',
      'href="/commerce"',
      'href="/beam"',
    ]);
    expect(bacHrefs(renderCommandPaletteModal(primaryNav, MEMBER))).toEqual([
      'href="/spaces"',
      'href="/commerce"',
      'href="/beam"',
    ]);
  });
});

describe("primary rail minimized state (pre-existing overflow fix)", () => {
  it("locks the X axis on the icon list (no horizontal scroll)", () => {
    const html = renderPrimarySidebar(MEMBER, "/commerce", null);
    expect(html).toContain("mosaix-slot-shell-sidebar-primary");
    expect(html).toContain("overflow-x-hidden");
    // Vertical scroll stays available for long BAC lists.
    expect(html).toContain("overflow-y-auto");
  });

  it("renders no in-flow absolute tooltips (former overflow source)", () => {
    const member = renderPrimarySidebar(MEMBER, "/commerce", null);
    expect(member).not.toContain("left-[84px]");
    const guest = renderPrimarySidebar(GUEST, "/commerce", null);
    expect(guest).not.toContain("left-[84px]");
  });

  it("exposes floating-tooltip data and labels on every rail entry", () => {
    const html = renderPrimarySidebar(MEMBER, "/commerce", null);
    expect(html).toContain('data-rail-tip="Accueil Fil Social"');
    expect(html).toContain('aria-label="Accueil Fil Social');
    expect(html).toContain("data-rail-sub=");
    // Single floating container, hidden by default.
    expect(html).toContain('id="rail-tooltip"');
    expect(html).toContain('role="tooltip"');
    expect(html).toContain('aria-hidden="true"');
  });

  it("ships shared rail CSS (no-scrollbar + rail-tip) for every page", () => {
    expect(PRIMARY_RAIL_SHARED_CSS).toContain(".no-scrollbar");
    expect(PRIMARY_RAIL_SHARED_CSS).toContain(".rail-tip");
    expect(PRIMARY_RAIL_SHARED_CSS).toContain("position: fixed");
    expect(PRIMARY_RAIL_SHARED_CSS).toContain("prefers-reduced-motion");
  });

  it("wires the floating tooltip controller in shell client scripts", () => {
    const scripts = getShellClientScripts();
    expect(scripts).toContain("rail-tooltip");
    expect(scripts).toContain("data-rail-tip");
    expect(scripts).toContain("hideRailTip");
  });
});

describe("secondary sidebar", () => {
  it("replaces the contextual CTA with login for guests", () => {
    const guest = renderSecondarySidebar(GUEST, "commerce", "/commerce", null);
    expect(guest).toContain("Se connecter");
    expect(guest).not.toContain("Voir mon Panier");
    expect(guest).not.toContain("/commerce?view=cart");

    const member = renderSecondarySidebar(MEMBER, "commerce", "/commerce", null);
    expect(member).toContain("Voir mon Panier");
  });

  it("renders no sidebar (never a broken placeholder) for an unconfigured BAC", () => {
    const html = renderSecondarySidebar(MEMBER, "unknown-bac", "/unknown-bac", null);
    expect(html).toBe("");
    expect(html).not.toContain("Contexte introuvable");
  });

  it("balances its own tags — never closes the shell flex wrapper early", () => {
    const legacy = renderSecondarySidebar(MEMBER, "commerce", "/commerce", null);
    const fromViewModel = renderSecondarySidebar(MEMBER, "commerce", "/commerce", null, {
      bacId: "commerce",
      bacName: "Commerce",
      bacRoute: "/commerce",
      contextTitle: "Commerce",
      actions: [
        {
          id: "cart",
          label: "Panier",
          icon: "shopping_cart",
          route: "/commerce?view=cart",
          type: "navigate",
          active: true,
        },
      ],
      cta: {
        id: "checkout",
        label: "Voir mon Panier",
        icon: "shopping_cart",
        route: "/commerce?view=cart",
        type: "navigate",
      },
    });

    for (const html of [legacy, fromViewModel]) {
      // A stray </div> would close the shell's `flex min-h-screen` wrapper
      // in the browser, pushing .main-workspace below a full empty viewport.
      expect((html.match(/<div\b/g) || []).length).toBe(
        (html.match(/<\/div>/g) || []).length,
      );
      expect((html.match(/<nav\b/g) || []).length).toBe(
        (html.match(/<\/nav>/g) || []).length,
      );
      expect(html.trimEnd().endsWith("</nav>")).toBe(true);
    }
  });
});
