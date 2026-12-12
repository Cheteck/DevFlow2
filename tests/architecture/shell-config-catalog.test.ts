/**
 * Phase 0 — Invariants d'architecture du catalogue Shell.
 *
 * Ces tests verrouillent les décisions de l'ADR-0042 : une seule déclaration
 * par action, aucune dépendance des BAC à `shell.config.json`, le Shell reste
 * une projection (jamais une autorité), et l'Experience Engine reste prioritaire
 * sur le repli déclaratif.
 */
import { beforeAll, describe, expect, it } from "vitest";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ContributionContract,
  SurfaceContract,
} from "@mosaix/contracts";
import {
  NavigationEngine,
  createContributionRegistry,
  createSurfaceRegistry,
} from "@mosaix/experience-engine";
import { PermissionRegistry } from "@mosaix/core";
import ts from "typescript";
import type { SsrAuthContext } from "../../src/shell/ssr-auth-context.js";
import {
  registerBacAccessRule,
  resetBacAccessRegistry,
  resolveBacAccess,
} from "../../src/shell/bac-access.js";
import { buildBacAccessRules } from "../../src/shell/config/bac-access-rules.js";
import { FileShellConfigLoader } from "../../src/shell/config/config-loader.js";
import {
  MINIMAL_SHELL_CONFIG,
  resolveBacActions,
  type ShellConfiguration,
} from "../../src/shell/config/shell-config.js";
import { USER_PROFILES } from "../../src/shell/profiles.js";
import { buildExperienceSecondaryNav } from "../../src/shell/navigation/experience-secondary-nav.js";
import {
  assertNavRegistry,
  buildNavRegistry,
  resolveConfigNav,
  type NavViewer,
} from "../../src/shell/navigation/registry.js";
import { buildSecondaryNavViewModelFromConfig } from "../../src/shell/navigation/view-model.js";
import type { ShellSecondaryNavViewModel } from "../../src/shell/config/view-models.js";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const configPath = path.join(repoRoot, "config", "shell.config.json");

interface RawAction {
  id: string;
  label: string;
  type: string;
  permission?: string;
}

interface RawBac {
  id: string;
  audience?: "public" | "authenticated";
  permissions?: unknown;
  publicViews?: string[];
  anonymousViews?: unknown;
  defaultView?: string;
  strictViews?: string[];
  actions?: RawAction[];
  actionGroups?: unknown;
  requiresAuth?: unknown;
  adminOnly?: unknown;
}

interface RawConfig {
  bacContributions: RawBac[];
}

let config: ShellConfiguration;
let raw: RawConfig;

beforeAll(async () => {
  const loaded = await new FileShellConfigLoader(configPath).load();
  config = loaded.config;
  raw = JSON.parse(readFileSync(configPath, "utf8")) as RawConfig;

  resetBacAccessRegistry();
  for (const rule of buildBacAccessRules(config)) {
    registerBacAccessRule(rule);
  }
});

const anonymousViewer: NavViewer = {
  authenticated: false,
  admin: false,
  permissions: [],
};
const memberViewer: NavViewer = {
  authenticated: true,
  admin: false,
  permissions: [],
};
const adminViewer: NavViewer = {
  authenticated: true,
  admin: true,
  permissions: [],
};

const anonymousAuth: SsrAuthContext = { kind: "anonymous" };

function sessionAuth(role: "member" | "admin"): SsrAuthContext {
  return {
    kind: "authenticated",
    session: {
      sessionId: "session-test",
      identityId: "identity-test",
      expiresAt: "2030-01-01T00:00:00.000Z",
    },
    profile: {
      ...USER_PROFILES.member,
      role,
      roleLabel: role === "admin" ? "Administrateur" : "Membre",
    },
  };
}

/**
 * Dépendance réelle au contrat de configuration du Shell : specifier
 * d'import (statique ou dynamique) visant shell.config, ou référence de type
 * aux noms du contrat. Les mentions en commentaires et les chaînes littérales
 * ne sont pas des dépendances — l'analyse AST les ignore par construction.
 */
function hasShellConfigDependency(source: string, fileName: string): boolean {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  let found = false;
  const entityNameText = (name: ts.EntityName): string =>
    ts.isQualifiedName(name) ? entityNameText(name.left) : name.text;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (/shell\.config/.test(node.moduleSpecifier.text)) found = true;
    }
    if (ts.isImportTypeNode(node) && ts.isStringLiteral(node.argument) && /shell\.config/.test(node.argument.text)) {
      found = true;
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteral(arg) && /shell\.config/.test(arg.text)) found = true;
    }
    if (ts.isTypeReferenceNode(node)) {
      const typeName = entityNameText(node.typeName);
      if (typeName === "ShellConfiguration" || typeName === "BacContribution") found = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function collectTsFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (["node_modules", "dist", ".git"].includes(entry.name)) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...collectTsFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".ts")) files.push(full);
  }
  return files;
}

// ─── Invariant 1 ────────────────────────────────────────────────────────────

describe("Phase 0 — Invariant 1 : aucun BAC ne dépend de shell.config.json", () => {
  it("aucune source d'application ne référence le contrat de configuration du Shell", () => {
    const appsDir = path.join(repoRoot, "apps");
    const offenders = collectTsFiles(appsDir)
      .filter((file) => hasShellConfigDependency(readFileSync(file, "utf8"), file))
      .map((file) => path.relative(repoRoot, file));

    expect(offenders).toEqual([]);
  });
});

// ─── Invariant 2 ────────────────────────────────────────────────────────────

describe("Phase 0 — Invariant 2 : aucune action à double déclaration", () => {
  it("la configuration brute ne contient plus actionGroups ni champ legacy", () => {
    for (const bac of raw.bacContributions) {
      expect(bac.actionGroups).toBeUndefined();
      expect(bac.anonymousViews).toBeUndefined();
      expect(bac.requiresAuth).toBeUndefined();
      expect(bac.adminOnly).toBeUndefined();
    }
  });

  it("le chargeur fusionne en une source unique et déduplique les identifiants", () => {
    for (const bac of config.bacContributions) {
      expect(bac.actionGroups).toBeUndefined();

      const resolved = resolveBacActions(bac);
      const ids = resolved.map((action) => action.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toEqual(bac.actions.map((action) => action.id));
    }
  });
});

// ─── Invariant 3 ────────────────────────────────────────────────────────────

describe("Phase 0 — Invariant 3 : le Shell ne prend aucune décision d'autorisation", () => {
  function destinationIds(viewer: NavViewer): string[] {
    const bacIds = new Set(config.bacContributions.map((bac) => bac.id));
    return resolveConfigNav(config, viewer)
      .filter((entry) => entry.kind === "destination" && bacIds.has(entry.id))
      .map((entry) => entry.id);
  }

  it("chaque destination affichée est effectivement autorisée par le garde serveur", () => {
    for (const [viewer, auth] of [
      [anonymousViewer, anonymousAuth],
      [memberViewer, sessionAuth("member")],
      [adminViewer, sessionAuth("admin")],
    ] as const) {
      for (const id of destinationIds(viewer)) {
        expect(resolveBacAccess(auth, id).kind).toBe("allowed");
      }
    }
  });

  it("masquer une entrée de navigation ne remplace pas la décision du garde", () => {
    expect(destinationIds(anonymousViewer)).not.toContain("solara");
    expect(resolveBacAccess(anonymousAuth, "solara")).toEqual({ kind: "login" });
  });
});

// ─── Invariant 4 ────────────────────────────────────────────────────────────

describe("Phase 0 — Invariant 4 : une contribution publique fonctionne sans session", () => {
  it("toute contribution déclarée publique est accessible anonymement sur sa vue par défaut", () => {
    const publicBacs = config.bacContributions.filter(
      (bac) => (bac.audience ?? "authenticated") === "public",
    );
    expect(publicBacs.map((bac) => bac.id)).toEqual([
      "commerce",
      "shell_search",
      "developer-portal",
    ]);

    for (const bac of publicBacs) {
      expect(
        resolveBacAccess(anonymousAuth, bac.id, bac.defaultView ?? ""),
      ).toEqual({ kind: "allowed" });
    }
  });

  it("les contributions publiques visibles apparaissent dans la navigation anonyme", () => {
    const ids = resolveConfigNav(config, anonymousViewer).map(
      (entry) => entry.id,
    );
    expect(ids).toContain("commerce");
    // developer-portal est public mais volontairement masqué de la navigation
    // (visibleInNavigation: false) : l'accès direct anonyme reste autorisé,
    // vérifié par le test précédent — masquer l'entrée ne ferme pas la porte.
    expect(ids).not.toContain("developer-portal");
  });
});

// ─── Invariant 5 & 7 : Experience Engine + repli ─────────────────────────────

const SURFACE_ID = "spaces.dashboard";

const surface: SurfaceContract = {
  id: SURFACE_ID,
  kind: "contextual",
  ownedBy: "application",
  label: "Dashboard du Space",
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
  id: "spaces.page.overview",
  contractVersion: "1.0.0",
  ownerApp: "@ijideals/spaces",
  kind: "page",
  title: "Vue d'ensemble",
  icon: "dashboard",
  route: "/spaces?view=dashboard",
  placements: [placement("p-overview", 10)],
  metadata: { group: "pilotage", groupLabel: "Pilotage" },
  content: {},
};

const ordersPage: ContributionContract = {
  id: "spaces.page.orders",
  contractVersion: "1.0.0",
  ownerApp: "@ijideals/spaces",
  kind: "page",
  title: "Commandes",
  icon: "receipt",
  route: "/spaces?view=dashboard&page=orders",
  placements: [placement("p-orders", 20)],
  policies: { requiredCapabilities: ["commerce.orders"] },
  metadata: { group: "modules", groupLabel: "Modules" },
  content: {},
};

const FALLBACK: ShellSecondaryNavViewModel = {
  bacId: "spaces",
  bacName: "Espaces",
  bacRoute: "/spaces",
  contextTitle: "Repli déclaratif",
  actions: [
    { id: "fallback", label: "Repli", route: "/spaces", type: "navigate" },
  ],
};

function buildNav(options: {
  contributions?: readonly ContributionContract[];
  enabledCapabilities?: readonly string[];
  fallback?: ShellSecondaryNavViewModel;
}) {
  const surfaces = createSurfaceRegistry();
  surfaces.register(surface, {
    route: {
      surfaceId: SURFACE_ID,
      pathname: "/spaces",
      query: { view: "dashboard" },
    },
  });
  const contributions = createContributionRegistry();
  for (const contribution of options.contributions ??
    [overviewPage, ordersPage]) {
    contributions.register(contribution);
  }

  return buildExperienceSecondaryNav({
    url: "/spaces?view=dashboard",
    bacId: "spaces",
    bacName: "Espaces",
    bacRoute: "/spaces",
    surfaceRegistry: surfaces,
    contributionRegistry: contributions,
    ...(options.enabledCapabilities !== undefined
      ? { enabledCapabilities: options.enabledCapabilities }
      : {}),
    ...(options.fallback !== undefined ? { fallback: options.fallback } : {}),
  });
}

describe("Phase 0 — Invariant 5 : le contexte Space modifie les contributions résolues", () => {
  it("les capacités activées du Space filtrent les contributions du moteur", () => {
    const enabled = buildNav({
      enabledCapabilities: ["commerce.orders"],
    });
    const disabled = buildNav({ enabledCapabilities: [] });

    expect(enabled?.actions.map((action) => action.id)).toContain(
      "spaces.page.orders",
    );
    expect(disabled?.actions.map((action) => action.id)).not.toContain(
      "spaces.page.orders",
    );
    expect(disabled?.actions.map((action) => action.id)).toContain(
      "spaces.page.overview",
    );
  });

  it("le moteur ne calcule jamais de permission : il reçoit la visibilité", () => {
    const registry = createContributionRegistry();
    registry.register(ordersPage);
    const engine = new NavigationEngine(registry);

    expect(engine.resolveNavigation({ activeCapabilities: [] })).toEqual([]);
    expect(
      engine
        .resolveNavigation({ activeCapabilities: ["commerce.orders"] })
        .map((item) => item.id),
    ).toEqual(["spaces.page.orders"]);
  });
});

// ─── Invariant 6 ────────────────────────────────────────────────────────────

describe("Phase 0 — Invariant 6 : une contribution absente ne casse pas le Shell", () => {
  it("une sous-vue demandée pour un BAC inconnu retourne undefined sans lever", () => {
    expect(
      buildSecondaryNavViewModelFromConfig(
        config,
        "bac-inexistant",
        "/bac-inexistant",
      ),
    ).toBeUndefined();
  });

  it("une surface absente ou une contribution masquée retombe sur le repli", () => {
    const surfaces = createSurfaceRegistry();
    const contributions = createContributionRegistry();

    expect(
      buildExperienceSecondaryNav({
        url: "/inconnu?view=missing",
        bacId: "inconnu",
        bacName: "Inconnu",
        bacRoute: "/inconnu",
        surfaceRegistry: surfaces,
        contributionRegistry: contributions,
        fallback: FALLBACK,
      }),
    ).toEqual(FALLBACK);
  });

  it("une surface sans item visible retombe sur le repli déclaratif", () => {
    const hidden: ContributionContract = {
      ...overviewPage,
      id: "spaces.page.hidden",
      placements: [{ ...placement("p-hidden", 10), hidden: true }],
    };

    expect(
      buildNav({ contributions: [hidden], fallback: FALLBACK }),
    ).toEqual(FALLBACK);
  });
});

// ─── Invariant 7 ────────────────────────────────────────────────────────────

describe("Phase 0 — Invariant 7 : le repli ne concurrence jamais l'Experience Engine", () => {
  it("les contributions du moteur sont rendues à la place du repli", () => {
    const nav = buildNav({ fallback: FALLBACK });

    expect(nav?.actions.map((action) => action.id)).toContain(
      "spaces.page.overview",
    );
    expect(nav?.actions.map((action) => action.id)).not.toContain("fallback");
    expect(nav?.contextTitle).toBe("Espaces");
  });
});

// ─── Conformance du catalogue ───────────────────────────────────────────────

describe("Phase 0 — Conformance du catalogue déclaratif", () => {
  it("le registre réel ne contient aucun identifiant dupliqué", () => {
    expect(() => assertNavRegistry(buildNavRegistry(config))).not.toThrow();
  });

  it("identifiants uniques et audience valide", () => {
    const ids = config.bacContributions.map((bac) => bac.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const bac of config.bacContributions) {
      expect(["public", "authenticated"]).toContain(bac.audience);
      expect(bac.id.length).toBeGreaterThan(0);
      expect(bac.name.length).toBeGreaterThan(0);
      expect(bac.route.startsWith("/")).toBe(true);
    }
  });

  it("les permissions déclaratives sont des listes non vides de chaînes", () => {
    for (const bac of config.bacContributions) {
      if (bac.permissions === undefined) continue;
      expect(Array.isArray(bac.permissions)).toBe(true);
      expect(bac.permissions.length).toBeGreaterThan(0);
      for (const permission of bac.permissions) {
        expect(typeof permission).toBe("string");
        expect(permission.length).toBeGreaterThan(0);
      }
    }
  });

  it("une contribution publique couvre sa vue par défaut et respecte strictViews", () => {
    for (const bac of config.bacContributions) {
      const publicViews = bac.publicViews ?? [];
      if ((bac.audience ?? "authenticated") === "public") {
        expect(publicViews).toContain(bac.defaultView ?? "");
      }
      if (bac.strictViews !== undefined) {
        for (const view of publicViews) {
          expect(bac.strictViews).toContain(view);
        }
        if (bac.defaultView !== undefined) {
          expect(bac.strictViews).toContain(bac.defaultView);
        }
      }
    }
  });

  it("chaque action possède un identifiant, un libellé et un type valide", () => {
    for (const bac of config.bacContributions) {
      for (const action of resolveBacActions(bac)) {
        expect(action.id.length).toBeGreaterThan(0);
        expect(action.label.length).toBeGreaterThan(0);
        expect(["navigate", "open", "custom"]).toContain(action.type);
      }
    }
  });
});

// ─── Audit T1.4 — projection ≠ autorisation (Runtime inchangé) ──────────────

const TENANT = { organizationId: "org-audit" };
const RUNTIME_PERMISSION = "reporting:view:read:tenant";

const permissionedConfig: ShellConfiguration = {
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

function runtimeRegistry(withGrant: boolean): PermissionRegistry {
  const registry = new PermissionRegistry();
  registry.registerPermission({
    key: RUNTIME_PERMISSION,
    description: "Voir les rapports",
    scopes: ["tenant"],
  });
  if (withGrant) {
    registry.grant(RUNTIME_PERMISSION, TENANT, "@ijideals/reporting");
  }
  return registry;
}

function navIds(viewer: NavViewer): string[] {
  return resolveConfigNav(permissionedConfig, viewer).map((entry) => entry.id);
}

describe("Audit T1.4 — aucune projection de permissions n'accorde d'autorisation", () => {
  const statuses = ["absent", "unknown", "loading", "complete"] as const;

  it("sans grant Runtime, aucune autorisation — quel que soit le statut affiché", () => {
    const registry = runtimeRegistry(false);
    for (const permissionsStatus of statuses) {
      const viewer: NavViewer = {
        authenticated: true,
        admin: false,
        permissions: [],
        permissionsStatus,
      };
      // Le Runtime refuse toujours, faute de grant explicite — la projection
      // d'affichage ne crée jamais de permission.
      expect(registry.check(RUNTIME_PERMISSION, TENANT, "@ijideals/reporting")).toBe(
        false,
      );
      // Une projection non autoritaire affiche l'entrée ; seule `complete`
      // applique le filtre déclaratif.
      if (permissionsStatus === "complete") {
        expect(navIds(viewer)).not.toContain("reporting");
      } else {
        expect(navIds(viewer)).toContain("reporting");
      }
    }
  });

  it("seul un grant Runtime explicite autorise, indépendamment de la navigation", () => {
    const registry = runtimeRegistry(true);
    // Même si la navigation masque l'entrée (projection `complete` vide),
    // seule la décision Runtime compte pour l'autorisation réelle.
    const hidden: NavViewer = {
      authenticated: true,
      admin: false,
      permissions: [],
      permissionsStatus: "complete",
    };
    expect(navIds(hidden)).not.toContain("reporting");
    expect(registry.check(RUNTIME_PERMISSION, TENANT, "@ijideals/reporting")).toBe(
      true,
    );
  });

  it("une projection `complete` vide est un fait, pas une absence", () => {
    // `complete` + `[]` masque l'entrée ; `unknown`/`absent`/`loading` non.
    const completeEmpty: NavViewer = {
      authenticated: true,
      admin: false,
      permissions: [],
      permissionsStatus: "complete",
    };
    expect(navIds(completeEmpty)).not.toContain("reporting");
    for (const permissionsStatus of ["absent", "unknown", "loading"] as const) {
      expect(
        navIds({ ...completeEmpty, permissionsStatus }),
      ).toContain("reporting");
    }
  });
});

// ─── Audit T1.4 — adminOnly = sucre de compatibilité, sans voie parallèle ────

describe("Audit T1.4 — adminOnly dérive uniquement de platform:admin:access:platform", () => {
  function derivedAdminOnly(bac: {
    adminOnly?: boolean;
    permissions?: string[];
  }): boolean {
    const rules = buildBacAccessRules({
      bacContributions: [
        {
          id: "audit-bac",
          name: "Audit",
          route: "/audit-bac",
          visibleInNavigation: true,
          actions: [],
          ...bac,
        } as ShellConfiguration["bacContributions"][number],
      ],
    });
    return rules[0]?.adminOnly ?? false;
  }

  it("adminOnly legacy est projeté en platform:admin:access:platform", () => {
    expect(derivedAdminOnly({ adminOnly: true })).toBe(true);
    expect(derivedAdminOnly({ adminOnly: false })).toBe(false);
  });

  it("permissions:[platform:admin:access:platform] suffit à dériver adminOnly", () => {
    expect(derivedAdminOnly({ permissions: ["platform:admin:access:platform"] })).toBe(true);
    expect(derivedAdminOnly({ permissions: ["reporting:view"] })).toBe(false);
    expect(derivedAdminOnly({ permissions: [] })).toBe(false);
  });

  it("le catalogue réel n'expose adminOnly que via platform:admin:access:platform", () => {
    for (const bac of config.bacContributions) {
      const expected = bac.permissions?.includes("platform:admin:access:platform") ?? false;
      // Le chargeur a normalisé : adminOnly est aligné sur platform:admin:access:platform.
      expect(Boolean(bac.adminOnly)).toBe(expected);
    }
    // Aucune contribution n'utilise `adminOnly` seul avec une autre permission.
    const rawAdminOnly = raw.bacContributions.filter((b) => b.adminOnly !== undefined);
    expect(rawAdminOnly).toEqual([]);
  });

  it("un adminOnly:false explicite ne peut pas annuler platform:admin:access:platform", () => {
    // Config brute (consommateur qui caste le JSON sans passer par le loader).
    expect(
      derivedAdminOnly({
        adminOnly: false,
        permissions: ["platform:admin:access:platform"],
      }),
    ).toBe(true);
  });

  it("le chargeur harmonise adminOnly avec platform:admin:access:platform (source unique)", async () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "mosaix-shellcfg-"));
    const file = path.join(directory, "shell.config.json");
    try {
      writeFileSync(
        file,
        JSON.stringify({
          bacContributions: [
            {
              id: "legacy-admin",
              name: "Legacy admin",
              route: "/legacy-admin",
              visibleInNavigation: true,
              adminOnly: false,
              permissions: ["platform:admin:access:platform"],
              actions: [],
            },
          ],
        }),
        "utf8",
      );
      const loaded = await new FileShellConfigLoader(file).load();
      const bac = loaded.config.bacContributions[0];
      // `platform:admin:access:platform` gagne : `adminOnly` n'est qu'une projection.
      expect(bac.adminOnly).toBe(true);
      expect(bac.permissions).toContain("platform:admin:access:platform");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

// ─── Audit T1.4 — aucun consommateur actif ne dépend des champs legacy ───────

describe("Audit T1.4 — les champs legacy ne sont lus que par les shims de migration", () => {
  it("les consommateurs de projection n'accèdent plus aux champs legacy", () => {
    const consumers = [
      "src/shell/navigation/registry.ts",
      "src/shell/navigation/view-model.ts",
      "src/shell/pages/search-page.ts",
    ];
    const legacyAccess = /\bbac\.(actionGroups|requiresAuth|anonymousViews)\b/;
    for (const relative of consumers) {
      const source = readFileSync(path.join(repoRoot, relative), "utf8");
      // Les shims documentés (`bacAudience` dans registry) sont autorisés :
      // ils DÉRIVENT le nouveau champ de l'ancien, au même endroit que le
      // chargeur. Tout autre accès direct serait une double source.
      const offenders = source
        .split("\n")
        .map((line, index) => ({ line: line.trim(), index: index + 1 }))
        .filter(
          ({ line }) =>
            legacyAccess.test(line) &&
            !/Compatibilité|@deprecated|Alias historique|bacAudience|requiresAuth === false/.test(
              line,
            ),
        );
      expect(offenders).toEqual([]);
    }
  });

  it("les champs legacy lus ailleurs sont limités aux shims déclarés", () => {
    const allowed = new Set([
      "src/shell/config/shell-config.ts", // resolveBacActions (source unique)
      "src/shell/config/config-loader.ts", // normalisation + warnings
      "src/shell/config/bac-access-rules.ts", // projection config → règle
      "src/shell/bac-access.ts", // fallback publicViews/anonymousViews
      "src/shell/navigation/registry.ts", // bacAudience / adminOnly (dérivation)
    ]);
    const legacyAccess = /\.(actionGroups|requiresAuth|anonymousViews)\b/;
    const offenders: string[] = [];
    for (const file of collectTsFiles(path.join(repoRoot, "src"))) {
      const relative = path.relative(repoRoot, file).replace(/\\/g, "/");
      if (relative.endsWith(".test.ts") || allowed.has(relative)) continue;
      const source = readFileSync(file, "utf8");
      if (legacyAccess.test(source)) offenders.push(relative);
    }
    expect(offenders).toEqual([]);
  });
});
