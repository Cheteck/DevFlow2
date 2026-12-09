import { describe, expect, it } from "vitest";
import {
  createContributionRegistry,
  createSurfaceRegistry,
} from "@mosaix/experience-engine";
import type {
  ContributionContract,
  SurfaceContract,
} from "@mosaix/contracts";
import { buildExperienceSecondaryNav } from "./experience-secondary-nav.js";
import type { ShellSecondaryNavViewModel } from "../config/view-models.js";

const SURFACE_ID = "test.dashboard";

const surface: SurfaceContract = {
  id: SURFACE_ID,
  kind: "contextual",
  ownedBy: "application",
  label: "Dashboard de test",
  slots: [
    {
      id: "navigation",
      surfaceId: SURFACE_ID,
      accepts: ["page", "navigation"],
    },
  ],
};

function placement(id: string, order: number) {
  return { id, surfaceId: SURFACE_ID, slotId: "navigation", order };
}

const overviewPage: ContributionContract = {
  id: "test.page.overview",
  contractVersion: "1.0.0",
  ownerApp: "test",
  kind: "page",
  title: "Vue d'ensemble",
  icon: "dashboard",
  route: "/test?view=dashboard",
  placements: [placement("p-overview", 10)],
  metadata: { group: "pilotage", groupLabel: "Pilotage" },
  content: {},
};

const ordersPage: ContributionContract = {
  id: "test.page.orders",
  contractVersion: "1.0.0",
  ownerApp: "test",
  kind: "page",
  title: "Commandes",
  icon: "receipt",
  route: "/test?view=dashboard&page=orders",
  placements: [placement("p-orders", 20)],
  policies: { requiredCapabilities: ["commerce.orders"] },
  metadata: { group: "modules", groupLabel: "Modules" },
  content: {},
};

const sellLink: ContributionContract = {
  id: "test.nav.sell",
  contractVersion: "1.0.0",
  ownerApp: "test",
  kind: "navigation",
  title: "Vendre",
  icon: "sell",
  placements: [placement("p-sell", 30)],
  metadata: { group: "modules", groupLabel: "Modules" },
  content: {
    items: [
      {
        id: "test.nav.sell",
        label: "Vendre",
        target: "/test?view=sell",
        icon: "sell",
        order: 30,
        group: "modules",
        groupLabel: "Modules",
      },
    ],
  },
};

const FALLBACK: ShellSecondaryNavViewModel = {
  bacId: "test",
  bacName: "Test",
  bacRoute: "/test",
  contextTitle: "Repli",
  actions: [
    { id: "fallback", label: "Repli", route: "/test", type: "navigate" },
  ],
};

function registries(contributions: readonly ContributionContract[] = []) {
  const surfaces = createSurfaceRegistry();
  surfaces.register(surface, {
    route: { surfaceId: SURFACE_ID, pathname: "/test", query: { view: "dashboard" } },
  });
  const contributionsRegistry = createContributionRegistry();
  for (const contribution of contributions) {
    contributionsRegistry.register(contribution);
  }
  return { surfaces, contributionsRegistry };
}

function build(
  url: string,
  options: {
    contributions?: readonly ContributionContract[];
    enabledCapabilities?: readonly string[];
    visiblePermissions?: readonly string[];
    fallback?: ShellSecondaryNavViewModel;
  } = {},
) {
  const { surfaces, contributionsRegistry } = registries(
    options.contributions ?? [overviewPage, ordersPage, sellLink],
  );
  return buildExperienceSecondaryNav({
    url,
    bacId: "test",
    bacName: "Test Hub",
    bacRoute: "/test",
    surfaceRegistry: surfaces,
    contributionRegistry: contributionsRegistry,
    ...(options.enabledCapabilities !== undefined
      ? { enabledCapabilities: options.enabledCapabilities }
      : {}),
    ...(options.visiblePermissions !== undefined
      ? { visiblePermissions: options.visiblePermissions }
      : {}),
    ...(options.fallback !== undefined ? { fallback: options.fallback } : {}),
  });
}

describe("buildExperienceSecondaryNav — surface", () => {
  it("projette les pages et liens de la surface, groupés et ordonnés", () => {
    const nav = build("/test?view=dashboard");

    expect(nav).toBeDefined();
    expect(nav?.contextTitle).toBe("Test Hub");
    expect(nav?.contextSubtitle).toBe("Dashboard de test");
    expect(nav?.actions.map((action) => action.label)).toEqual([
      "Vue d'ensemble",
      "Commandes",
      "Vendre",
    ]);
    expect(nav?.groups?.map((group) => group.label)).toEqual([
      "Pilotage",
      "Modules",
    ]);
    expect(nav?.groups?.[1].actions.map((action) => action.id)).toEqual([
      "test.page.orders",
      "test.nav.sell",
    ]);
  });

  it("marque un seul item actif, query-aware", () => {
    const nav = build("/test?view=dashboard&page=orders");
    const active = nav?.actions.filter((action) => action.active === true) ?? [];

    expect(active).toHaveLength(1);
    expect(active[0]?.id).toBe("test.page.orders");
  });

  it("laisse la vue d'ensemble active sur l'URL racine", () => {
    const nav = build("/test?view=dashboard");
    const active = nav?.actions.filter((action) => action.active === true) ?? [];

    expect(active.map((action) => action.id)).toEqual(["test.page.overview"]);
  });

  it("n'active aucun item quand la page courante est absente de la navigation", () => {
    const inconnue = build("/test?view=dashboard&page=inconnue");
    expect(inconnue?.actions.filter((action) => action.active === true)).toHaveLength(0);

    // Page masquée par une capacité non activée : le parent ne doit pas être
    // surligné à sa place.
    const masquee = build("/test?view=dashboard&page=orders", {
      enabledCapabilities: [],
    });
    expect(masquee?.actions.filter((action) => action.active === true)).toHaveLength(0);
  });

  it("ignore les paramètres de contexte (`space`) dans l'état actif", () => {
    const nav = build("/test?view=dashboard&page=orders&space=space-1");
    const active = nav?.actions.filter((action) => action.active === true) ?? [];

    expect(active.map((action) => action.id)).toEqual(["test.page.orders"]);
  });

  it("propage le paramètre `space` de l'URL aux destinations de la même surface", () => {
    const nav = build("/test?view=dashboard&page=orders&space=espace-1");
    const routes = Object.fromEntries(
      (nav?.actions ?? []).map((action) => [action.id, action.route]),
    );

    expect(routes["test.page.overview"]).toBe(
      "/test?view=dashboard&space=espace-1",
    );
    expect(routes["test.page.orders"]).toBe(
      "/test?view=dashboard&page=orders&space=espace-1",
    );
    expect(routes["test.nav.sell"]).toBe("/test?view=sell&space=espace-1");

    // Sans contexte Space dans l'URL : routes inchangées.
    const sansContexte = build("/test?view=dashboard");
    expect(
      sansContexte?.actions.find((action) => action.id === "test.page.orders")
        ?.route,
    ).toBe("/test?view=dashboard&page=orders");
  });
});

describe("buildExperienceSecondaryNav — filtres", () => {
  it("applique les capacités activées du Space", () => {
    const nav = build("/test?view=dashboard", { enabledCapabilities: [] });
    expect(nav?.actions.map((action) => action.id)).not.toContain(
      "test.page.orders",
    );

    const activated = build("/test?view=dashboard", {
      enabledCapabilities: ["commerce.orders"],
    });
    expect(activated?.actions.map((action) => action.id)).toContain(
      "test.page.orders",
    );
  });

  it("traite `*` et une liste vide comme « pas de filtre »", () => {
    expect(
      build("/test?view=dashboard", { visiblePermissions: ["*"] })?.actions,
    ).toHaveLength(3);
    expect(
      build("/test?view=dashboard", { visiblePermissions: [] })?.actions,
    ).toHaveLength(3);
  });
});

describe("buildExperienceSecondaryNav — repli", () => {
  it("rend la navigation déclarative quand aucune surface ne correspond", () => {
    expect(build("/autre", { fallback: FALLBACK })).toBe(FALLBACK);
  });

  it("rend le repli quand la surface n'a pas de slot navigation", () => {
    const { surfaces, contributionsRegistry } = registries([overviewPage]);
    surfaces.override({
      id: SURFACE_ID,
      kind: "contextual",
      ownedBy: "application",
      label: "Sans navigation",
      slots: [{ id: "header", surfaceId: SURFACE_ID, accepts: ["widget"] }],
    });

    expect(
      buildExperienceSecondaryNav({
        url: "/test?view=dashboard",
        bacId: "test",
        bacName: "Test Hub",
        bacRoute: "/test",
        surfaceRegistry: surfaces,
        contributionRegistry: contributionsRegistry,
        fallback: FALLBACK,
      }),
    ).toBe(FALLBACK);
  });

  it("rend le repli quand aucun item n'est visible", () => {
    const nav = build("/test?view=dashboard", {
      contributions: [],
      fallback: FALLBACK,
    });
    expect(nav).toBe(FALLBACK);
  });
});

describe("buildExperienceSecondaryNav — contributions résolues (M-007)", () => {
  function buildResolved(activeContributions: readonly ContributionContract[]) {
    const { surfaces } = registries([]);
    return buildExperienceSecondaryNav({
      url: "/test?view=dashboard",
      bacId: "test",
      bacName: "Test Hub",
      bacRoute: "/test",
      surfaceRegistry: surfaces,
      activeContributions,
      fallback: FALLBACK,
    });
  }

  it("utilise exclusivement les contributions résolues (le singleton et le repli sont ignorés)", () => {
    const nav = buildResolved([overviewPage]);

    expect(nav?.actions.map((action) => action.id)).toEqual(["test.page.overview"]);
  });

  it("liste résolue vide → aucune navigation, jamais le repli déclaratif", () => {
    expect(buildResolved([])).toBeUndefined();
  });

  it("enregistrement invalide → échec fermé (undefined), jamais le singleton", () => {
    const nav = buildResolved([{ id: "broken" } as unknown as ContributionContract]);

    expect(nav).toBeUndefined();
  });
});
