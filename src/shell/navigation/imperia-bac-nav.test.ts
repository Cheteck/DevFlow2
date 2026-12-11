import { describe, expect, it, vi } from "vitest";
import {
  createContributionRegistry,
  type ContributionRegistry,
} from "@mosaix/experience-engine";
import type { ContributionContract } from "@mosaix/contracts";
import {
  appendImperiaBacNavGroups,
  buildImperiaBacNavGroups,
  cleanBacId,
  isImperiaBacId,
  resolveBacHumanLabel,
} from "./imperia-bac-nav.js";
import type { ShellSecondaryNavViewModel } from "../config/view-models.js";
import { renderSecondaryNavFromViewModel } from "../renderer.js";

function adminPage(
  overrides: Partial<ContributionContract> & { id: string },
): ContributionContract {
  const { id, ...rest } = overrides;
  return {
    id,
    contractVersion: "1.0.0",
    ownerApp: "@ijideals/portfolio",
    kind: "page",
    title: id,
    icon: "dashboard",
    route: "/portfolio?view=dashboard",
    placements: [
      {
        id: `placement:${id}`,
        surfaceId: "shell.admin",
        slotId: "imperia.admin.pages",
        order: 10,
      },
    ],
    content: {},
    ...rest,
  } as ContributionContract;
}

function registryWith(
  contributions: readonly ContributionContract[],
): ContributionRegistry {
  const registry = createContributionRegistry();
  for (const contribution of contributions) registry.register(contribution);
  return registry;
}

const BAC_CONTRIBUTIONS = [
  { id: "portfolio", name: "Portfolio" },
  { id: "zeta", name: "Alpha Humain" },
  { id: "booking", name: "Agenda" },
];

describe("buildImperiaBacNavGroups — sections par BAC", () => {
  it("génère une section par BAC visible, triée par nom humain puis id, pages par order puis titre", () => {
    const registry = registryWith([
      adminPage({
        id: "zeta.b.page",
        ownerApp: "@ijideals/zeta",
        title: "Zeta Seconde",
        policies: { requiredPermissions: ["zeta:read:platform"] },
        placements: [
          { id: "pz2", surfaceId: "shell.admin", slotId: "imperia.admin.pages", order: 20 },
        ],
      }),
      adminPage({
        id: "portfolio.b",
        title: "Portfolio B",
        policies: { requiredPermissions: ["portfolio:read:platform"] },
        placements: [
          { id: "ppb", surfaceId: "shell.admin", slotId: "imperia.admin.pages", order: 10 },
        ],
      }),
      adminPage({
        id: "zeta.a.page",
        ownerApp: "@ijideals/zeta",
        title: "Zeta Première",
        policies: { requiredPermissions: ["zeta:read:platform"] },
        placements: [
          { id: "pz1", surfaceId: "shell.admin", slotId: "imperia.admin.pages", order: 20 },
        ],
      }),
      adminPage({
        id: "portfolio.a",
        title: "Portfolio A",
        policies: { requiredPermissions: ["portfolio:read:platform"] },
        placements: [
          { id: "ppa", surfaceId: "shell.admin", slotId: "imperia.admin.pages", order: 5 },
        ],
      }),
    ]);

    const groups = buildImperiaBacNavGroups({
      registry,
      bacContributions: BAC_CONTRIBUTIONS,
      url: "/imperia?tab=apps",
      visiblePermissions: ["portfolio:read:platform", "zeta:read:platform"],
    });

    // « Alpha Humain » (zeta) avant « Portfolio » malgré l'ordre d'id.
    expect(groups.map((group) => group.label)).toEqual([
      "Alpha Humain",
      "Portfolio",
    ]);
    expect(groups[0]?.id).toBe("imperia.bac.zeta");
    // Même order (20) : départage par titre.
    expect(groups[0]?.actions.map((action) => action.id)).toEqual([
      "zeta.a.page",
      "zeta.b.page",
    ]);
    expect(groups[1]?.actions.map((action) => action.id)).toEqual([
      "portfolio.a",
      "portfolio.b",
    ]);
    expect(groups[1]?.actions[0]?.route).toBe(
      "/imperia?tab=apps&page=portfolio.a",
    );
  });

  it("omet un BAC sans page visible et retombe sur l'id nettoyé sans nom configuré", () => {
    const registry = registryWith([
      adminPage({
        id: "inconnu.page",
        ownerApp: "@ijideals/inconnu",
        title: "Page Inconnue",
        policies: { requiredPermissions: ["inconnu:read:platform"] },
      }),
      adminPage({
        id: "booking.page",
        ownerApp: "@ijideals/booking",
        title: "Réservations",
        policies: { requiredPermissions: ["booking:read:platform"] },
      }),
    ]);

    const groups = buildImperiaBacNavGroups({
      registry,
      bacContributions: BAC_CONTRIBUTIONS,
      url: "/imperia?tab=apps",
      visiblePermissions: ["inconnu:read:platform"],
    });

    expect(groups).toHaveLength(1);
    expect(groups[0]?.label).toBe("inconnu");
    expect(groups[0]?.actions.map((action) => action.id)).toEqual(["inconnu.page"]);
  });

  it("projette le badge déclaré (objet AdminBadge) et l'icône de la page", () => {
    const registry = registryWith([
      adminPage({
        id: "booking.page",
        ownerApp: "@ijideals/booking",
        title: "Réservations & Agendas",
        icon: "calendar_month",
        policies: { requiredPermissions: ["booking:slot:read:tenant"] },
        metadata: { badge: { text: "0 Créneaux", variant: "purple" } },
      }),
    ]);

    const groups = buildImperiaBacNavGroups({
      registry,
      bacContributions: BAC_CONTRIBUTIONS,
      url: "/imperia?tab=apps",
      visiblePermissions: ["booking:slot:read:tenant"],
    });

    expect(groups[0]?.label).toBe("Agenda");
    expect(groups[0]?.actions[0]).toMatchObject({
      badge: "0 Créneaux",
      icon: "calendar_month",
      label: "Réservations & Agendas",
    });
  });

  it("marque l'item actif sur ?tab=apps&page=<id> uniquement", () => {
    const registry = registryWith([
      adminPage({
        id: "portfolio.a",
        title: "Portfolio A",
        policies: { requiredPermissions: ["portfolio:read:platform"] },
      }),
      adminPage({
        id: "portfolio.b",
        title: "Portfolio B",
        policies: { requiredPermissions: ["portfolio:read:platform"] },
      }),
    ]);

    const groups = buildImperiaBacNavGroups({
      registry,
      bacContributions: BAC_CONTRIBUTIONS,
      url: "/imperia?tab=apps&page=portfolio.b",
      visiblePermissions: ["portfolio:read:platform"],
    });

    const active = groups.flatMap((group) => group.actions).filter((a) => a.active);
    expect(active.map((action) => action.id)).toEqual(["portfolio.b"]);

    const grille = buildImperiaBacNavGroups({
      registry,
      bacContributions: BAC_CONTRIBUTIONS,
      url: "/imperia?tab=apps",
      visiblePermissions: ["portfolio:read:platform"],
    });
    expect(
      grille.flatMap((group) => group.actions).filter((a) => a.active),
    ).toEqual([]);
  });
});

describe("buildImperiaBacNavGroups — visibilité fail-closed", () => {
  it("masque une page dont le viewer ne détient pas la permission (cas Citadelle sans grant)", () => {
    const registry = registryWith([
      adminPage({
        id: "citadelle.users",
        ownerApp: "@ijideals/citadelle",
        title: "Gestion des Utilisateurs",
        policies: { requiredPermissions: ["citadelle:user:read:tenant"] },
      }),
    ]);

    const sansGrant = buildImperiaBacNavGroups({
      registry,
      bacContributions: [{ id: "citadelle", name: "Citadelle (Sécurité)" }],
      url: "/imperia?tab=apps",
      visiblePermissions: ["imperia:governance:manage:platform"],
    });
    expect(sansGrant).toEqual([]);

    const avecGrant = buildImperiaBacNavGroups({
      registry,
      bacContributions: [{ id: "citadelle", name: "Citadelle (Sécurité)" }],
      url: "/imperia?tab=apps",
      visiblePermissions: ["citadelle:user:read:tenant"],
    });
    expect(avecGrant[0]?.label).toBe("Citadelle (Sécurité)");
    expect(avecGrant[0]?.actions.map((a) => a.id)).toEqual(["citadelle.users"]);
  });

  it("masque une page SANS permission déclarée et journalise une erreur nommée", () => {
    const logger = { error: vi.fn(), debug: vi.fn() };
    const registry = registryWith([
      adminPage({ id: "sans.permission", title: "Sans Permission" }),
      adminPage({
        id: "avec.permission",
        title: "Avec Permission",
        policies: { requiredPermissions: ["portfolio:read:platform"] },
      }),
    ]);

    const groups = buildImperiaBacNavGroups({
      registry,
      bacContributions: BAC_CONTRIBUTIONS,
      url: "/imperia?tab=apps",
      visiblePermissions: ["portfolio:read:platform"],
      logger,
    });

    expect(groups.flatMap((g) => g.actions).map((a) => a.id)).toEqual([
      "avec.permission",
    ]);
    expect(logger.error).toHaveBeenCalledTimes(1);
    const [message, fields] = logger.error.mock.calls[0] as [string, unknown];
    expect(message).toContain("sans.permission");
    expect(fields).toMatchObject({ pageId: "sans.permission" });
  });

  it("viewer inconnu ou sans grant : aucune page déclarée visible (fail-closed)", () => {
    const registry = registryWith([
      adminPage({
        id: "portfolio.a",
        title: "Portfolio A",
        policies: { requiredPermissions: ["portfolio:read:platform"] },
      }),
    ]);

    expect(
      buildImperiaBacNavGroups({
        registry,
        bacContributions: BAC_CONTRIBUTIONS,
        url: "/imperia?tab=apps",
        visiblePermissions: [],
      }),
    ).toEqual([]);
    expect(
      buildImperiaBacNavGroups({
        registry,
        bacContributions: BAC_CONTRIBUTIONS,
        url: "/imperia?tab=apps",
      }),
    ).toEqual([]);
  });

  it("ignore les pages d'autres surfaces (dashboard Spaces) même sans permission", () => {
    const registry = registryWith([
      adminPage({
        id: "spaces.page.team",
        ownerApp: "@ijideals/spaces",
        title: "Équipe",
        placements: [
          { id: "psp", surfaceId: "spaces.dashboard", slotId: "navigation", order: 10 },
        ],
      }),
    ]);

    expect(
      buildImperiaBacNavGroups({
        registry,
        bacContributions: BAC_CONTRIBUTIONS,
        url: "/imperia?tab=apps",
        visiblePermissions: ["*"],
      }),
    ).toEqual([]);
  });
});

describe("appendImperiaBacNavGroups + rendu ViewModel", () => {
  const NATIVE: ShellSecondaryNavViewModel = {
    bacId: "imperia",
    bacName: "Gouvernance",
    bacRoute: "/imperia",
    contextTitle: "Gouvernance",
    actions: [
      {
        id: "imp-status",
        label: "Statut & Conformité",
        route: "/imperia?tab=status",
        type: "navigate",
        group: "governance",
      },
    ],
    groups: [
      {
        id: "governance",
        label: "Gouvernance",
        actions: [
          {
            id: "imp-status",
            label: "Statut & Conformité",
            route: "/imperia?tab=status",
            type: "navigate",
            active: false,
          },
        ],
      },
    ],
  };

  it("ajoute les sections APRÈS les groupes natifs et étend l'union plate", () => {
    const registry = registryWith([
      adminPage({
        id: "portfolio.a",
        title: "Portfolio A",
        policies: { requiredPermissions: ["portfolio:read:platform"] },
      }),
    ]);
    const groups = buildImperiaBacNavGroups({
      registry,
      bacContributions: BAC_CONTRIBUTIONS,
      url: "/imperia?tab=apps&page=portfolio.a",
      visiblePermissions: ["portfolio:read:platform"],
    });

    const vm = appendImperiaBacNavGroups(NATIVE, groups);
    expect(vm.groups?.map((group) => group.label)).toEqual([
      "Gouvernance",
      "Portfolio",
    ]);
    expect(vm.actions.map((action) => action.id)).toEqual([
      "imp-status",
      "portfolio.a",
    ]);
  });

  it("sans section : ViewModel inchangé (même référence)", () => {
    expect(appendImperiaBacNavGroups(NATIVE, [])).toBe(NATIVE);
  });

  it("le renderer ViewModel pose aria-current sur l'item BAC actif, groupes dans l'ordre", () => {
    const registry = registryWith([
      adminPage({
        id: "portfolio.a",
        title: "Portfolio A",
        policies: { requiredPermissions: ["portfolio:read:platform"] },
      }),
    ]);
    const groups = buildImperiaBacNavGroups({
      registry,
      bacContributions: BAC_CONTRIBUTIONS,
      url: "/imperia?tab=apps&page=portfolio.a",
      visiblePermissions: ["portfolio:read:platform"],
    });
    const vm = appendImperiaBacNavGroups(NATIVE, groups);

    const html = renderSecondaryNavFromViewModel(
      vm,
      null,
      "/imperia?tab=apps&page=portfolio.a",
    );

    expect(html.indexOf("Gouvernance")).toBeLessThan(html.indexOf("Portfolio"));
    const activeLink = html.match(/<a[^>]*aria-current="page"[^>]*>/u);
    expect(activeLink?.[0]).toContain('href="/imperia?tab=apps&page=portfolio.a"');
    expect(html.match(/aria-current="page"/gu)).toHaveLength(1);
  });
});

describe("helpers d'identité BAC", () => {
  it("nettoie les préfixes et résout le nom humain avec repli", () => {
    expect(cleanBacId("@ijideals/portfolio")).toBe("portfolio");
    expect(cleanBacId("@apps/spaces")).toBe("spaces");
    expect(isImperiaBacId("@ijideals/imperia")).toBe(true);
    expect(isImperiaBacId("imperia")).toBe(true);
    expect(isImperiaBacId("portfolio")).toBe(false);
    expect(
      resolveBacHumanLabel("@ijideals/portfolio", BAC_CONTRIBUTIONS),
    ).toEqual({ label: "Portfolio", cleanId: "portfolio" });
    expect(resolveBacHumanLabel("@ijideals/inconnu", BAC_CONTRIBUTIONS)).toEqual({
      label: "inconnu",
      cleanId: "inconnu",
    });
  });
});
