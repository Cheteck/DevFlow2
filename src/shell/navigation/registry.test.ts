/** Tests du registre de navigation : source unique, permissions, visibilité. */
import { afterEach, describe, expect, it } from "vitest";
import {
  setBacActivationService,
  type BacActivationService,
} from "../bac-access.js";
import { MINIMAL_SHELL_CONFIG, type ShellConfiguration } from "../config/shell-config.js";
import {
  assertNavRegistry,
  buildNavRegistry,
  resolveConfigNav,
  type NavViewer,
} from "./registry.js";
import { buildShellNavigationViewModel } from "./view-model.js";

const config: ShellConfiguration = {
  ...MINIMAL_SHELL_CONFIG,
  branding: { ...MINIMAL_SHELL_CONFIG.branding, platformName: "Test" },
  navigation: {
    groups: [],
    globalItems: [
      {
        id: "home",
        label: "Accueil",
        route: "/",
        icon: "home",
        visible: true,
      },
    ],
    defaultAfterLoginRoute: "/",
  },
  bacContributions: [
    {
      id: "commerce",
      name: "Boutique",
      route: "/commerce",
      visibleInNavigation: true,
      requiresAuth: false,
      adminOnly: false,
      actions: [
        { id: "com-catalog", label: "Catalogue", route: "/commerce", type: "navigate" },
      ],
    },
    {
      id: "solara",
      name: "Réseau Social",
      route: "/solara",
      visibleInNavigation: true,
      requiresAuth: true,
      adminOnly: false,
      actions: [
        {
          id: "sol-feed",
          label: "Fil",
          route: "/solara",
          type: "navigate",
          permission: "solara:feed:read:tenant",
        },
      ],
    },
    {
      id: "imperia",
      name: "Gouvernance",
      route: "/imperia",
      visibleInNavigation: true,
      requiresAuth: true,
      adminOnly: true,
      actions: [
        {
          id: "imp-status",
          label: "Statut",
          route: "/imperia?tab=status",
          type: "navigate",
          permission: "imperia:governance:vote:platform",
        },
      ],
      actionGroups: [
        {
          id: "governance",
          label: "Gouvernance",
          items: [
            {
              id: "imp-status",
              label: "Statut",
              route: "/imperia?tab=status",
              type: "navigate",
              permission: "imperia:governance:vote:platform",
            },
          ],
        },
      ],
    },
    {
      id: "subscription",
      name: "Abonnements",
      route: "/subscription",
      visibleInNavigation: false,
      requiresAuth: true,
      adminOnly: false,
      actions: [],
    },
  ],
};

const anonymous = { authenticated: false, admin: false, permissions: [] };
const member = { authenticated: true, admin: false, permissions: ["solara:feed:read:tenant"] };
const admin = {
  authenticated: true,
  admin: true,
  permissions: ["solara:feed:read:tenant", "imperia:governance:vote:platform"],
};

describe("buildNavRegistry", () => {
  it("derive toutes les entrees de la configuration sans liste codee en dur", () => {
    const registry = buildNavRegistry(config);
    expect(registry.map((entry) => entry.id)).toEqual([
      "home",
      "commerce",
      "com-catalog",
      "solara",
      "sol-feed",
      "imperia",
      "imp-status",
      "subscription",
    ]);
  });

  it("porte routes, permissions et visibilite sans les recalculer dans un renderer", () => {
    const registry = buildNavRegistry(config);
    const sol = registry.find((entry) => entry.id === "sol-feed");
    expect(sol).toMatchObject({
      label: "Fil",
      route: "/solara",
      permission: "solara:feed:read:tenant",
      requiresAuth: true,
      adminOnly: false,
      visibleInNavigation: true,
      type: "navigate",
    });
  });

  it("dedoublonne les actions presentes dans actions et actionGroups", () => {
    const registry = buildNavRegistry(config);
    expect(registry.filter((entry) => entry.id === "imp-status")).toHaveLength(1);
  });

  it("projette le contrat moderne audience/permissions et les groupes d'actions", () => {
    const modern: ShellConfiguration = {
      ...MINIMAL_SHELL_CONFIG,
      bacContributions: [
        {
          id: "imperia",
          name: "Gouvernance",
          route: "/imperia",
          visibleInNavigation: true,
          audience: "authenticated",
          permissions: ["platform:admin:access:platform"],
          actions: [
            {
              id: "imp-status",
              label: "Statut",
              route: "/imperia?tab=status",
              type: "navigate",
              permission: "imperia:governance:vote:platform",
              group: "governance",
              groupLabel: "Gouvernance",
            },
          ],
        },
      ],
    };

    const registry = buildNavRegistry(modern);
    const imperia = registry.find((entry) => entry.id === "imperia");
    expect(imperia).toMatchObject({
      requiresAuth: true,
      adminOnly: true,
      permissions: ["platform:admin:access:platform"],
    });
    expect(registry.find((entry) => entry.id === "imp-status")?.group).toBe(
      "Gouvernance",
    );

    const adminIds = resolveConfigNav(modern, {
      authenticated: true,
      admin: true,
      permissions: [],
    }).map((entry) => entry.id);
    expect(adminIds).toContain("imperia");
    expect(resolveConfigNav(modern, member).map((entry) => entry.id)).not.toContain(
      "imperia",
    );
  });

  it("rejette un identifiant duplicate", () => {
    const duplicated: ShellConfiguration = {
      ...config,
      navigation: {
        ...config.navigation,
        globalItems: [
          ...config.navigation.globalItems,
          { id: "commerce", label: "Dupliqué", route: "/dup" },
        ],
      },
    };
    expect(() => assertNavRegistry(buildNavRegistry(duplicated))).toThrow(
      /commerce/,
    );
  });
});

describe("resolveNavRegistry", () => {
  it("n'autorise pas un visiteur anonyme sur les BAC proteges", () => {
    const ids = resolveConfigNav(config, anonymous).map((entry) => entry.id);
    // `commerce` est public : ses actions sans permission restent visibles.
    expect(ids).toEqual(["home", "commerce", "com-catalog"]);
    expect(ids).not.toContain("imperia");
  });

  it("expose la destination guest quand la vue par défaut est publique", () => {
    const cfg: ShellConfiguration = {
      ...MINIMAL_SHELL_CONFIG,
      bacContributions: [
        {
          id: "spaces",
          name: "Espaces",
          route: "/spaces",
          visibleInNavigation: true,
          audience: "authenticated",
          publicViews: ["", "list", "profile"],
          defaultView: "list",
          actions: [
            { id: "spc-discover", label: "Découvrir", route: "/spaces", type: "navigate" },
          ],
        },
        {
          id: "vault",
          name: "Coffre",
          route: "/vault",
          visibleInNavigation: true,
          audience: "authenticated",
          actions: [],
        },
      ],
    };

    const ids = resolveConfigNav(cfg, anonymous).map((entry) => entry.id);
    // Destination visible (vue par défaut publique) ; actions héritant de
    // l'audience authenticated restent masquées pour les guests.
    expect(ids).toContain("spaces");
    expect(ids).not.toContain("spc-discover");
    expect(ids).not.toContain("vault");
  });

  it("n'expose pas imperia a un utilisateur authentifie non admin", () => {
    const ids = resolveConfigNav(config, member).map((entry) => entry.id);
    expect(ids).not.toContain("imperia");
    expect(ids).toContain("sol-feed");
  });

  it("n'expose imperia a l'admin que si la permission est presente", () => {
    const withPermission = resolveConfigNav(config, admin).map((entry) => entry.id);
    expect(withPermission).toContain("imperia");
    expect(withPermission).toContain("imp-status");
    const withoutPermission = resolveConfigNav(config, {
      ...admin,
      permissions: [],
    }).map((entry) => entry.id);
    expect(withoutPermission).not.toContain("imp-status");
  });

  it("garde les entrees non visibles hors de toute surface mais dans le registre", () => {
    const registry = buildNavRegistry(config);
    expect(registry.find((entry) => entry.id === "subscription")).toBeDefined();
    const visible = resolveConfigNav(config, admin);
    expect(visible.find((entry) => entry.id === "subscription")).toBeUndefined();
    expect(
      visible.every((entry) =>
        entry.surfaces.some((surface) => ["desktop", "mobile", "palette"].includes(surface)),
      ),
    ).toBe(true);
  });
});

describe("resolveNavRegistry — statut de la projection de permissions", () => {
  const permissioned: ShellConfiguration = {
    ...MINIMAL_SHELL_CONFIG,
    bacContributions: [
      {
        id: "reporting",
        name: "Reporting",
        route: "/reporting",
        visibleInNavigation: true,
        audience: "authenticated",
        permissions: ["reporting:view"],
        actions: [],
      },
    ],
  };
  const viewer = {
    authenticated: true,
    admin: false,
    permissions: [] as string[],
  };
  const ids = (viewerOverride: Partial<typeof viewer> & { permissionsStatus?: NavViewer["permissionsStatus"] }) =>
    resolveConfigNav(permissioned, { ...viewer, ...viewerOverride }).map(
      (entry) => entry.id,
    );

  it("projette une absence/inconnue/en cours comme non filtrante", () => {
    for (const permissionsStatus of ["absent", "unknown", "loading"] as const) {
      expect(ids({ permissionsStatus })).toContain("reporting");
    }
  });

  it("une projection complète vide masque réellement les entrées à permission", () => {
    expect(ids({ permissionsStatus: "complete" })).not.toContain("reporting");
  });

  it("une projection complète avec la permission attendue rend l'entrée visible", () => {
    expect(
      ids({ permissionsStatus: "complete", permissions: ["reporting:view"] }),
    ).toContain("reporting");
    expect(
      ids({ permissionsStatus: "complete", permissions: ["other:view"] }),
    ).not.toContain("reporting");
  });

  it("le statut prime sur la longueur du tableau", () => {
    // Tableau non vide mais projection non déclarée fiable → pas de filtre.
    expect(
      ids({ permissionsStatus: "unknown", permissions: ["other:view"] }),
    ).toContain("reporting");
  });
});

describe("activation BAC — registre résolu (M-006 T1 Lot C)", () => {
  afterEach(() => {
    setBacActivationService(null);
  });

  const fakeActivationService = (
    state: Record<string, boolean>,
  ): BacActivationService => ({
    isEnabled: (bacId) => state[bacId] === true,
    getState: () => ({ ...state }),
    setEnabled: async () => {},
  });

  it("exclut la destination et les actions d'un BAC désactivé du registre résolu", () => {
    setBacActivationService(
      fakeActivationService({ commerce: true, solara: false, imperia: true }),
    );
    const ids = resolveConfigNav(config, admin).map((entry) => entry.id);
    // solara (destination) + sol-feed (action) masqués ; commerce reste.
    expect(ids).not.toContain("solara");
    expect(ids).not.toContain("sol-feed");
    expect(ids).toContain("commerce");
    expect(ids).toContain("com-catalog");
    // Les NavItem globaux (sans bacId) ne sont jamais filtrés.
    expect(ids).toContain("home");
  });

  it("garde un BAC activé présent, et buildNavRegistry reste complet avec bacId", () => {
    setBacActivationService(fakeActivationService({ solara: true }));
    const registry = buildNavRegistry(config);
    // build = registre complet (invariant existant) ; bacId porté pour
    // le filtre de résolution, y compris sur les actions.
    const solara = registry.find((entry) => entry.id === "solara");
    const solFeed = registry.find((entry) => entry.id === "sol-feed");
    expect(solara?.bacId).toBe("solara");
    expect(solFeed?.bacId).toBe("solara");
    expect(registry.find((entry) => entry.id === "home")?.bacId).toBeUndefined();
    const ids = resolveConfigNav(config, member).map((entry) => entry.id);
    expect(ids).toContain("solara");
    expect(ids).toContain("sol-feed");
  });

  it("service absent → comportement historique (solara visible au membre)", () => {
    const ids = resolveConfigNav(config, member).map((entry) => entry.id);
    expect(ids).toContain("solara");
    expect(ids).toContain("sol-feed");
  });

  it("id absent de la map → contribution exclue (fail-closed)", () => {
    setBacActivationService(fakeActivationService({ commerce: true }));
    const ids = resolveConfigNav(config, admin).map((entry) => entry.id);
    expect(ids).not.toContain("imperia");
    expect(ids).not.toContain("imp-status");
    expect(ids).toContain("commerce");
  });
});

describe("buildShellNavigationViewModel", () => {
  it("produit un seul ViewModel avec un activeItemId identique quelle que soit la surface", () => {
    const vm = buildShellNavigationViewModel(config, member, "/solara");
    expect(vm.activeItemId).toBe("solara");
    expect(vm.items.find((item) => item.id === "solara")?.active).toBe(true);
    expect(vm.sections).toBeDefined();
    expect(vm.capabilities).toEqual({
      commandPalette: true,
      notifications: true,
      mobileDrawer: true,
    });
  });

  it("n'expose pas imperia au role non admin dans le ViewModel", () => {
    const vm = buildShellNavigationViewModel(config, member, "/imperia");
    expect(vm.items.some((item) => item.id === "imperia")).toBe(false);
  });

  it("trie les destinations par order explicite croissant, égalités départagées par la déclaration, sans order en dernier", () => {
    const ordered: ShellConfiguration = {
      ...config,
      bacContributions: config.bacContributions.map((bac) =>
        bac.id === "commerce"
          ? { ...bac, order: 20 }
          : bac.id === "solara"
            ? { ...bac, order: 10 }
            : bac.id === "imperia"
              ? { ...bac, order: 10 }
              : bac,
      ),
    };

    const memberVm = buildShellNavigationViewModel(ordered, member, "/");
    expect(memberVm.items.map((item) => item.id)).toEqual([
      "solara",
      "commerce",
      "home",
    ]);

    // À order égal (10), solara précède imperia : ordre de déclaration stable.
    const adminVm = buildShellNavigationViewModel(ordered, admin, "/");
    expect(adminVm.items.map((item) => item.id)).toEqual([
      "solara",
      "imperia",
      "commerce",
      "home",
    ]);
  });
});
