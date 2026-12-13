import { describe, expect, it } from "vitest";
import type { ShellConfiguration } from "../config/shell-config.js";
import type { ShellPrimaryNavViewModel } from "../config/view-models.js";
import {
  buildSearchEntries,
  countSearchEntries,
  filterSearchEntries,
  matchSearchEntries,
  normalizeSearchTab,
  normalizeSearchText,
  renderSearchView,
  type SearchEntry,
} from "./search-page.js";

function navItem(
  id: string,
  label: string,
  route: string,
  icon = "apps",
): ShellPrimaryNavViewModel["items"][number] {
  return { id, label, route, icon, active: false, visible: true, group: "applications" };
}

const PRIMARY_NAV: ShellPrimaryNavViewModel = {
  items: [
    navItem("solara", "Réseau Social", "/solara", "dynamic_feed"),
    navItem("portfolio", "Portfolio", "/portfolio", "palette"),
  ],
  activeItemId: undefined,
  branding: { platformName: "MosaiX", defaultThemeId: "sage" },
};

const CONFIG = {
  version: "test",
  bacContributions: [
    {
      id: "solara",
      name: "Réseau Social",
      route: "/solara",
      actions: [
        { id: "sol-feed", label: "Fil d'actualité", icon: "dynamic_feed", route: "/solara?view=feed", type: "navigate" },
        { id: "sol-activity", label: "Activité", icon: "notifications", route: "/solara?view=activity", type: "navigate" },
      ],
    },
    {
      id: "portfolio",
      name: "Portfolio",
      route: "/portfolio",
      actions: [
        { id: "port-catalog", label: "Tous les Produits", icon: "inventory_2", route: "/portfolio?view=all", type: "navigate", group: "catalog", groupLabel: "Catalogue" },
        { id: "port-features", label: "Caractéristiques EAV", icon: "tune", route: "/portfolio?view=features", type: "navigate", group: "catalog", groupLabel: "Catalogue" },
      ],
    },
    {
      id: "imperia",
      name: "Imperia",
      route: "/imperia",
      actions: [
        { id: "imp-audit", label: "Journal d'Audit", icon: "history", route: "/imperia?tab=audit", type: "navigate" },
      ],
    },
  ],
} as unknown as ShellConfiguration;

const APPS = [
  {
    id: "solara",
    name: "Réseau Social",
    route: "/solara",
    description: "Le réseau social de MosaiX",
    category: "Social",
  },
  {
    id: "portfolio",
    name: "Portfolio",
    route: "/portfolio",
    description: "Gestion de catalogue de vendables",
    category: "Catalogue",
  },
];

function entry(overrides: Partial<SearchEntry> = {}): SearchEntry {
  return {
    id: "app:solara",
    kind: "app",
    label: "Réseau Social",
    description: "Le réseau social de MosaiX",
    icon: "dynamic_feed",
    route: "/solara",
    group: "Social",
    ...overrides,
  };
}

describe("search page — catalogue", () => {
  it("normalizes accents and case", () => {
    expect(normalizeSearchText("  Réseau   SOCIAL ")).toBe("reseau social");
  });

  it("builds apps from the visible navigation and tools from visible BACs only", () => {
    const entries = buildSearchEntries({
      config: CONFIG,
      apps: APPS,
      primaryNav: PRIMARY_NAV,
    });

    const apps = entries.filter((item) => item.kind === "app");
    expect(apps.map((item) => item.label)).toEqual(["Réseau Social", "Portfolio"]);
    expect(apps[0]?.description).toBe("Le réseau social de MosaiX");

    const tools = entries.filter((item) => item.kind === "tool");
    expect(tools.map((item) => item.label)).toEqual([
      "Fil d'actualité",
      "Activité",
      "Tous les Produits",
      "Caractéristiques EAV",
    ]);
    // Imperia n'est pas dans primaryNav : ses outils restent invisibles.
    expect(tools.some((item) => item.label.includes("Audit"))).toBe(false);
    // Les doublons actions/groupes ne sont projetés qu'une fois.
    expect(tools.filter((item) => item.label === "Tous les Produits")).toHaveLength(1);

    // L'identifiant et la route réels restent cherchables (ex. « solara »).
    const solara = matchSearchEntries(entries, "solara");
    expect(solara[0]?.label).toBe("Réseau Social");
    expect(solara.map((item) => item.label)).toContain("Activité");
    expect(matchSearchEntries(entries, "port-catalog").map((item) => item.label)).toEqual([
      "Tous les Produits",
    ]);
  });

  it("returns no entry when the navigation projection is missing", () => {
    expect(buildSearchEntries({ config: CONFIG, apps: APPS })).toEqual([]);
  });
});

describe("search page — matching", () => {
  const entries: SearchEntry[] = [
    entry(),
    entry({ id: "app:portfolio", kind: "app", label: "Portfolio", description: "Gestion de catalogue", route: "/portfolio", group: "Catalogue" }),
    entry({ id: "tool:sol-activity", kind: "tool", label: "Activité", description: "Outil · Réseau Social", icon: "notifications", route: "/solara?view=activity", group: "Réseau Social" }),
  ];

  it("is accent- and case-insensitive", () => {
    expect(matchSearchEntries(entries, "reseau").map((item) => item.label)).toEqual([
      "Réseau Social",
      "Activité",
    ]);
    expect(matchSearchEntries(entries, "ACTIVITE").map((item) => item.label)).toEqual(["Activité"]);
  });

  it("requires every token to match and ranks label prefixes first", () => {
    expect(matchSearchEntries(entries, "social reseau").map((item) => item.label)).toEqual([
      "Réseau Social",
      "Activité",
    ]);
    expect(matchSearchEntries(entries, "reseau introuvable")).toEqual([]);
    expect(matchSearchEntries(entries, "port").map((item) => item.label)).toEqual(["Portfolio"]);
  });

  it("returns nothing for an empty query (never a fake catalogue)", () => {
    expect(matchSearchEntries(entries, "   ")).toEqual([]);
  });

  it("filters and counts per tab", () => {
    expect(filterSearchEntries(entries, "apps").map((item) => item.kind)).toEqual(["app", "app"]);
    expect(filterSearchEntries(entries, "tools").map((item) => item.kind)).toEqual(["tool"]);
    expect(countSearchEntries(entries, "all")).toBe(3);
    expect(normalizeSearchTab("tools")).toBe("tools");
    expect(normalizeSearchTab("unknown")).toBe("all");
    expect(normalizeSearchTab(null)).toBe("all");
  });
});

describe("search page — rendering", () => {
  it("renders the discovery state without a query, and no invented recent search", () => {
    const html = renderSearchView({ query: "", tab: "all", entries: [entry()] });
    expect(html).toContain('id="search-form"');
    expect(html).toContain('action="/search"');
    expect(html).toContain("Aucune recherche récente sur cet appareil.");
    expect(html).toContain("Explorer");
    expect(html).toContain('href="/solara"');
    expect(html).not.toContain('data-search-results');
  });

  it("renders an explicit empty state for an unknown query", () => {
    const html = renderSearchView({ query: "zzz", tab: "all", entries: [entry()] });
    expect(html).toContain('data-search-empty="query"');
    expect(html).toContain("Aucun résultat pour « zzz »");
  });

  it("renders real results and escapes every dynamic value", () => {
    const html = renderSearchView({
      query: "reseau",
      tab: "all",
      entries: [
        entry({
          label: '<img src=x onerror="alert(1)">',
          route: "/solara?view=profile",
        }),
      ],
    });
    expect(html).toContain('data-search-results="1"');
    expect(html).toContain('href="/solara?view=profile"');
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
  });

  it("keeps the query in the tab links", () => {
    const html = renderSearchView({ query: "réseau", tab: "tools", entries: [entry()] });
    expect(html).toContain("q=r%C3%A9seau");
    expect(html).toContain('aria-selected="true"');
  });
});

describe("search page — providers modulaires (hits BAC)", () => {
  const providerHits = [
    {
      id: "space-1",
      kind: "spaces.space",
      label: "Bouchemal Informatique",
      href: "/spaces?view=profile&space=bouchemal-informatique",
    },
    { id: "user-9", kind: "solara.profile", label: "Amir Boulghobra" },
    {
      id: "user-9",
      kind: "solara.profile",
      label: "Amir Boulghobra",
      href: "https://evil.example/phish",
    },
  ];

  it("projette les hits providers avec taxonomie Shell et href validé", () => {
    const entries = buildSearchEntries({
      config: CONFIG,
      apps: APPS,
      primaryNav: PRIMARY_NAV,
      providerHits,
    });

    const space = entries.find((e) => e.kind === "spaces.space");
    expect(space).toMatchObject({
      label: "Bouchemal Informatique",
      group: "Espaces",
      icon: "workspaces",
      route: "/spaces?view=profile&space=bouchemal-informatique",
    });

    // Doublon kind+id écarté ; href externe rejeté → repli /search?q=
    const users = entries.filter((e) => e.kind === "solara.profile");
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({
      label: "Amir Boulghobra",
      group: "Utilisateurs",
      icon: "person",
      route: "/search?q=Amir%20Boulghobra",
    });
  });

  it("filtre par onglets Espaces/Utilisateurs via la taxonomie", () => {
    const entries = buildSearchEntries({
      config: CONFIG,
      apps: APPS,
      primaryNav: PRIMARY_NAV,
      providerHits,
    });
    expect(filterSearchEntries(entries, "spaces").map((e) => e.label)).toEqual([
      "Bouchemal Informatique",
    ]);
    expect(filterSearchEntries(entries, "users").map((e) => e.label)).toEqual([
      "Amir Boulghobra",
    ]);
    expect(countSearchEntries(entries, "users")).toBe(1);
    expect(normalizeSearchTab("spaces")).toBe("spaces");
    expect(normalizeSearchTab("users")).toBe("users");
  });

  it("onglet Tout : sections groupées dans l'ordre canonique", () => {
    const entries = buildSearchEntries({
      config: CONFIG,
      apps: APPS,
      primaryNav: PRIMARY_NAV,
      providerHits,
    });
    const html = renderSearchView({ query: "a", tab: "all", entries });
    // "a" matche large : les trois sections présentes si résultats.
    if (html.includes("Espaces")) {
      expect(html.indexOf("Applications")).toBeLessThan(html.indexOf("Espaces"));
      expect(html.indexOf("Espaces")).toBeLessThan(html.indexOf("Utilisateurs"));
    }
    expect(html).toContain('data-search-results="');
  });

  it("aucun hit provider sans providerHits (comportement historique)", () => {
    const entries = buildSearchEntries({
      config: CONFIG,
      apps: APPS,
      primaryNav: PRIMARY_NAV,
    });
    expect(entries.some((e) => e.kind === "spaces.space")).toBe(false);
    expect(entries.some((e) => e.kind === "solara.profile")).toBe(false);
  });
});
