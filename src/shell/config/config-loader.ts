/**
 * @shell/config/config-loader — Chargeur de configuration déclarative du Shell.
 *
 * Lit la configuration du Shell depuis un fichier JSON (ou une source
 * personnalisée implémentant ShellConfigLoader). Le Shell ne contient aucun
 * code spécifique à un projet : toute personnalisation passe par ce fichier.
 *
 * Usage dans le composition root (start.ts ou bootstrap) :
 *   const loader = new FileShellConfigLoader(path.resolve(cwd, "config/shell.config.json"));
 *   const { config } = await loader.load();
 */

import { ConsoleLogger } from "@mosaix/core";
import type { ShellConfiguration } from "./shell-config.js";
import { MINIMAL_SHELL_CONFIG, resolveBacActions } from "./shell-config.js";
import * as fs from "node:fs";
import * as path from "node:path";

/** Port : charge la configuration du Shell pour un projet donné. */
export interface ShellConfigLoader {
  load(): Promise<ShellConfigResult>;
}

const logger = new ConsoleLogger("warn", { component: "ShellConfigLoader" });

/** Résultat de chargement avec métadonnées. */
export interface ShellConfigResult {
  config: ShellConfiguration;
  source: string;
  loadedAt: number;
}

export class FileShellConfigLoader implements ShellConfigLoader {
  constructor(private readonly configPath: string) {}

  async load(): Promise<ShellConfigResult> {
    let raw: string;
    try {
      raw = fs.readFileSync(this.configPath, "utf-8");
    } catch {
      // Aucun fichier de config : configuration minimale, le projet peut
      // compléter via des contributions de BAC enregistrées plus tard.
      return {
        config: MINIMAL_SHELL_CONFIG,
        source: this.configPath,
        loadedAt: Date.now(),
      };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(
        `[ShellConfig] Invalid JSON in ${this.configPath}: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    }

    const config = this.normalize(parsed as Record<string, unknown>);
    return {
      config,
      source: this.configPath,
      loadedAt: Date.now(),
    };
  }

  private normalize(raw: Record<string, unknown>): ShellConfiguration {
    const branding = this.normalizeBranding(raw.branding);
    const navigation = this.normalizeNavigation(raw.navigation);
    const bacContributions = this.normalizeBacContributions(raw.bacContributions);
    const experience = this.normalizeExperience(raw.experience);
    const theme = this.normalizeTheme(raw.theme);
    const uiCapabilities = this.normalizeUICapabilities(raw.uiCapabilities);

    return {
      version: typeof raw.version === "string" ? raw.version : "1.0.0",
      branding,
      navigation,
      bacContributions,
      experience,
      theme,
      uiCapabilities,
    };
  }

  private normalizeBranding(raw: unknown): ShellConfiguration["branding"] {
    const b = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    return {
      defaultThemeId: typeof b.defaultThemeId === "string" ? b.defaultThemeId : "mosaix-default",
      platformName: typeof b.platformName === "string" ? b.platformName : "MosaiX Platform",
      publicHomeRoute: typeof b.publicHomeRoute === "string" ? b.publicHomeRoute : "/",
      loginRoute: typeof b.loginRoute === "string" ? b.loginRoute : "/login",
      registerRoute: typeof b.registerRoute === "string" ? b.registerRoute : "/register",
    };
  }

  private normalizeNavigation(raw: unknown): ShellConfiguration["navigation"] {
    const n = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const groups: ShellConfiguration["navigation"]["groups"] = Array.isArray(n.groups)
      ? n.groups.map((g: unknown) => this.normalizeNavGroup(g))
      : [];
    const globalItems: ShellConfiguration["navigation"]["globalItems"] = Array.isArray(
      n.globalItems,
    )
      ? n.globalItems.map((i: unknown) => this.normalizeNavItem(i))
      : [];
    return {
      groups,
      globalItems,
      defaultAfterLoginRoute:
        typeof n.defaultAfterLoginRoute === "string"
          ? n.defaultAfterLoginRoute
          : "/",
    };
  }

  private normalizeNavGroup(raw: unknown): ShellConfiguration["navigation"]["groups"][number] {
    const g = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    return {
      id: typeof g.id === "string" ? g.id : "",
      label: typeof g.label === "string" ? g.label : "",
      items: Array.isArray(g.items) ? g.items.map((i: unknown) => this.normalizeNavItem(i)) : [],
    };
  }

  private normalizeNavItem(raw: unknown): ShellConfiguration["navigation"]["globalItems"][number] {
    const i = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    return {
      id: typeof i.id === "string" ? i.id : "",
      label: typeof i.label === "string" ? i.label : "",
      route: typeof i.route === "string" ? i.route : "/",
      icon: typeof i.icon === "string" ? i.icon : undefined,
      category: typeof i.category === "string" ? i.category : undefined,
      ...(typeof i.order === "number" && Number.isFinite(i.order)
        ? { order: i.order }
        : {}),
      visible: i.visible !== undefined ? Boolean(i.visible) : true,
      permission: typeof i.permission === "string" ? i.permission : undefined,
    };
  }

  private normalizeBacContributions(raw: unknown): ShellConfiguration["bacContributions"] {
    if (!raw || !Array.isArray(raw)) return [];
    return raw.map((b: unknown) => this.normalizeBacContribution(b));
  }

  private normalizeBacContribution(raw: unknown): ShellConfiguration["bacContributions"][number] {
    const b = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const audience = this.normalizeAudience(b);

    let permissions = this.normalizeStringList(b.permissions);
    if (b.adminOnly === true && !(permissions ?? []).includes("platform:admin:access:platform")) {
      permissions = [...(permissions ?? []), "platform:admin:access:platform"];
    }
    // `adminOnly` n'est qu'un sucre de compatibilité : `platform:admin:access:platform` est la
    // source unique. Un `adminOnly: false` explicite ne peut donc pas annuler
    // une permission `platform:admin:access:platform` (même sémantique que
    // `buildBacAccessRule`, pour les configs brutes).
    const adminOnly =
      b.adminOnly === true ||
      (permissions?.includes("platform:admin:access:platform") ?? false);

    const publicViews =
      this.normalizeStringList(b.publicViews) ??
      this.normalizeStringList(b.anonymousViews) ??
      (audience === "public" ? [""] : undefined);
    const requiredCapabilities = this.normalizeStringList(b.requiredCapabilities);

    const rawActions = Array.isArray(b.actions)
      ? b.actions.map((a: unknown) => this.normalizeBacAction(a))
      : [];
    const rawGroups = Array.isArray(b.actionGroups)
      ? b.actionGroups.map((g: unknown) => this.normalizeBacActionGroup(g))
      : undefined;

    if (rawGroups !== undefined && rawGroups.length > 0) {
      this.warn(
        '`actionGroups` est déprécié : déclarez chaque action dans `actions` avec `group` / `groupLabel`.',
      );
    }
    if (b.requiresAuth !== undefined && b.audience === undefined) {
      this.warn(
        '`requiresAuth` est déprécié : déclarez `audience` ("public" | "authenticated").',
      );
    }
    if (b.anonymousViews !== undefined && b.publicViews === undefined) {
      this.warn("`anonymousViews` est déprécié : déclarez `publicViews`.");
    }
    if (b.adminOnly === true && !Array.isArray(b.permissions)) {
      this.warn(
        '`adminOnly` est déprécié : déclarez `permissions: ["platform:admin:access:platform"]`.',
      );
    }

    return {
      id: typeof b.id === "string" ? b.id : "",
      name: typeof b.name === "string" ? b.name : "",
      route: typeof b.route === "string" ? b.route : "/",
      ...(typeof b.order === "number" && Number.isFinite(b.order)
        ? { order: b.order }
        : {}),
      themeId: typeof b.themeId === "string" ? b.themeId : undefined,
      visibleInNavigation: b.visibleInNavigation !== undefined ? Boolean(b.visibleInNavigation) : true,
      audience,
      // Champs legacy maintenus comme projections de la nouvelle sémantique,
      // jusqu'à migration complète des consommateurs.
      requiresAuth: audience === "authenticated",
      adminOnly,
      ...(permissions !== undefined ? { permissions } : {}),
      ...(b.spaceScoped !== undefined ? { spaceScoped: Boolean(b.spaceScoped) } : {}),
      ...(requiredCapabilities !== undefined ? { requiredCapabilities } : {}),
      ...(publicViews !== undefined ? { publicViews } : {}),
      ...(publicViews !== undefined ? { anonymousViews: publicViews } : {}),
      defaultView: typeof b.defaultView === "string" ? b.defaultView : undefined,
      strictViews: this.normalizeStringList(b.strictViews),
      // Source unique : les anciens groupes sont fusionnés dans `actions`.
      actions: resolveBacActions({ actions: rawActions, actionGroups: rawGroups }),
      actionGroups: undefined,
    };
  }

  private normalizeAudience(
    b: Record<string, unknown>,
  ): "public" | "authenticated" {
    if (b.audience === "public" || b.audience === "authenticated") {
      return b.audience;
    }
    if (b.requiresAuth !== undefined) {
      return b.requiresAuth ? "authenticated" : "public";
    }
    return "authenticated";
  }

  private warn(message: string): void {
    logger.warn(`[ShellConfig] ${message}`);
  }

  private normalizeBacActionGroup(
    raw: unknown,
  ): NonNullable<ShellConfiguration["bacContributions"][number]["actionGroups"]>[number] {
    const g = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    return {
      id: typeof g.id === "string" ? g.id : "",
      label: typeof g.label === "string" ? g.label : "",
      icon: typeof g.icon === "string" ? g.icon : undefined,
      items: Array.isArray(g.items)
        ? g.items.map((a: unknown) => this.normalizeBacAction(a))
        : [],
    };
  }

  private normalizeStringList(raw: unknown): string[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    return raw.filter((value): value is string => typeof value === "string");
  }

  private normalizeBacAction(raw: unknown): ShellConfiguration["bacContributions"][number]["actions"][number] {
    const a = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    return {
      id: typeof a.id === "string" ? a.id : "",
      label: typeof a.label === "string" ? a.label : "",
      icon: typeof a.icon === "string" ? a.icon : undefined,
      route: typeof a.route === "string" ? a.route : undefined,
      type: ["navigate", "open", "custom"].includes(a.type as string) ? (a.type as "navigate" | "open" | "custom") : "navigate",
      permission: typeof a.permission === "string" ? a.permission : undefined,
      badge: typeof a.badge === "string" ? a.badge : undefined,
      badgeClass: typeof a.badgeClass === "string" ? a.badgeClass : undefined,
      group: typeof a.group === "string" ? a.group : undefined,
      groupLabel: typeof a.groupLabel === "string" ? a.groupLabel : undefined,
      groupIcon: typeof a.groupIcon === "string" ? a.groupIcon : undefined,
    };
  }

  private normalizeExperience(raw: unknown): ShellConfiguration["experience"] {
    const e = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const strat = e.unauthenticatedStrategy;
    return {
      unauthenticatedStrategy:
        ["redirect_login", "render_public_landing", "render_auth_bac"].includes(
          strat as string,
        )
          ? (strat as "redirect_login" | "render_public_landing" | "render_auth_bac")
          : "redirect_login",
      authBacId: typeof e.authBacId === "string" ? e.authBacId : undefined,
      guestExperience: (() => {
        const ge = e.guestExperience;
        const geObj =
          ge && typeof ge === "object" ? (ge as Record<string, unknown>) : {};
        const modeRaw = geObj.mode;
        const mode =
          ["landing", "login", "public-bac"].includes(String(modeRaw ?? "landing"))
            ? (String(modeRaw ?? "landing") as "landing" | "login" | "public-bac")
            : "landing";
        return {
          mode,
          bacId:
            typeof geObj.bacId === "string" ? geObj.bacId : undefined,
          route:
            typeof geObj.route === "string" ? geObj.route : undefined,
        };
      })(),
    };
  }

  private normalizeTheme(raw: unknown): ShellConfiguration["theme"] {
    const t = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    return {
      availableThemeIds: Array.isArray(t.availableThemeIds)
        ? t.availableThemeIds.filter((id) => typeof id === "string")
        : ["mosaix-default"],
      userSelectable: t.userSelectable !== undefined ? Boolean(t.userSelectable) : true,
    };
  }

  private normalizeUICapabilities(raw: unknown): ShellConfiguration["uiCapabilities"] {
    const u = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    return {
      commandPalette: u.commandPalette !== undefined ? Boolean(u.commandPalette) : true,
      liveEditor: u.liveEditor !== undefined ? Boolean(u.liveEditor) : false,
      notifications: u.notifications !== undefined ? Boolean(u.notifications) : true,
      mobileDrawer: u.mobileDrawer !== undefined ? Boolean(u.mobileDrawer) : true,
      presence: u.presence !== undefined ? Boolean(u.presence) : false,
    };
  }

  /** Chemin par défaut du fichier de configuration. */
  static defaultConfigPath(rootDir: string): string {
    return path.resolve(rootDir, "config", "shell.config.json");
  }
}
