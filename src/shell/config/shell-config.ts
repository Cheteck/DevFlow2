/**
 * @shell/config — Contrats de configuration déclarative du Shell MosaiX.
 *
 * Un nouveau projet MosaiX configure le Shell uniquement par ces contrats,
 * sans modifier le code source du Shell. Chaque contrat est consommé par le
 * Shell au boot via un chargeur de configuration.
 *
 * Principes :
 * - Configuration over Customization : tout est déclaratif.
 * - La configuration n'est JAMAIS une autorité de sécurité : les permissions
 *   sont toujours validées côté serveur par le Runtime.
 * - Pas de profils, rôles ou BAC codés en dur.
 */

// ─── Identité visuelle et branding ──────────────────────────────────────────

export interface BrandingConfig {
  /** Identifiant du thème par défaut (résolu dans le catalogue thèmes MosaiX). */
  defaultThemeId: string;
  /** Nom de la plateforme affiché dans l'en-tête. */
  platformName: string;
  /** URL de la page d'accueil publique (vitrine). */
  publicHomeRoute: string;
  /** Route de connexion. */
  loginRoute: string;
  /** Route d'inscription. */
  registerRoute: string;
}

/** Valeurs par défaut du branding MosaiX (peuvent être surchargées par projet). */
export const DEFAULT_BRANDING: BrandingConfig = {
  defaultThemeId: "mosaix-default",
  platformName: "MosaiX Platform",
  publicHomeRoute: "/",
  loginRoute: "/login",
  registerRoute: "/register",
};

// ─── Contributions de navigation (déclaratives) ─────────────────────────────

export interface NavItem {
  id: string;
  label: string;
  route: string;
  icon?: string;
  category?: string;
  /**
   * Ordre d'affichage explicite dans la navigation primaire (croissant).
   * Absent = après les items ordonnés, dans l'ordre de déclaration.
   * Préférence d'affichage uniquement : jamais une autorisation.
   */
  order?: number;
  visible?: boolean;
  /** Permission requise pour voir l'item (validée côté serveur, pas par le Shell). */
  permission?: string;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

export interface NavigationConfig {
  /** Groupes de navigation affichés dans la barre latérale primaire. */
  groups: NavGroup[];
  /** Items de navigation globaux (en dehors des groupes). */
  globalItems: NavItem[];
  /** Route par défaut après connexion. */
  defaultAfterLoginRoute: string;
}

// ─── Contributions de BAC ───────────────────────────────────────────────────

export interface BacContribution {
  /** Identifiant canonique du BAC (ex: "commerce", "inventory", "payroll"). */
  id: string;
  /** Nom affiché. */
  name: string;
  /** Route de montage du BAC. */
  route: string;
  /** Icône Material Symbols ou emoji (optionnel). */
  icon?: string;
  /**
   * Ordre d'affichage explicite du BAC dans la navigation primaire
   * (rail, palette, tiroir mobile, recherche — croissant). Absent = après
   * les BAC ordonnés, dans l'ordre de déclaration de `bacContributions`.
   * Préférence de présentation uniquement : jamais une autorisation.
   */
  order?: number;
  /** Identifiant du thème associé (optionnel). */
  themeId?: string;
  /**
   * @deprecated La visibilité doit résulter de la composition (Experience
   * Engine) et de la projection du viewer, pas d'un drapeau statique du BAC.
   * Conservé pendant la migration : `buildNavRegistry` le lit encore.
   */
  visibleInNavigation: boolean;
  /**
   * Audience par défaut des vues du BAC.
   *
   * - `public` : un visiteur anonyme peut ouvrir les vues listées dans
   *   `publicViews`.
   * - `authenticated` : une session est requise, hors `publicViews`.
   *
   * Ce champ décrit **à qui s'adresse la surface**. Il n'accorde aucune
   * autorisation : les `permissions` restent évaluées par le Runtime.
   * Absent = dérivé de `requiresAuth` (compatibilité).
   */
  audience?: "public" | "authenticated";
  /** @deprecated Déprécié au profit de `audience`. */
  requiresAuth?: boolean;
  /** @deprecated Déprécié au profit de `permissions` (sucre `platform:admin`). */
  adminOnly?: boolean;
  /**
   * Permissions déclaratives requises pour voir les entrées de ce BAC.
   * Déclarations uniquement : le Runtime (`PermissionRegistry`) reste
   * l'autorité d'évaluation. Une liste vide = pas de filtre d'affichage.
   */
  permissions?: string[];
  /**
   * La composition du BAC dépend du Space actif (contexte d'exécution).
   * Interprété par la projection de navigation (`activeCapabilities`),
   * jamais comme une autorisation.
   */
  spaceScoped?: boolean;
  /** Capacités métier nécessaires au fonctionnement des contributions du BAC. */
  requiredCapabilities?: string[];
  /**
   * Vues ouvertes aux visiteurs anonymes. `""` = vue par défaut (sans
   * `?view=`). Nom préféré ; `anonymousViews` reste accepté pour la
   * compatibilité pendant la migration.
   */
  publicViews?: string[];
  /** @deprecated Déprécié au profit de `publicViews`. */
  anonymousViews?: string[];
  /**
   * Vue rendue quand `?view=` est absent. Doit correspondre à la vue par
   * défaut réelle du BAC (ex: solara → `feed`).
   */
  defaultView?: string;
  /**
   * Liste exhaustive des vues connues. Quand elle est fournie, toute vue
   * hors liste est refusée, y compris pour un utilisateur authentifié.
   * Absent = les sessions authentifiées conservent le comportement par vue.
   */
  strictViews?: string[];
  /**
   * Actions contextuelles — source unique. Les groupes d'affichage sont
   * portés par `BacAction.group` / `groupLabel`, jamais par une seconde
   * liste concurrente.
   */
  actions: BacAction[];
  /**
   * @deprecated Déprécié : utiliser `BacAction.group` / `groupLabel`.
   * Conservé uniquement pour la lecture des configurations existantes ;
   * le chargeur fusionne ces groupes dans `actions`.
   */
  actionGroups?: BacActionGroup[];
}

/** @deprecated Voir `BacContribution.actionGroups`. */
export interface BacActionGroup {
  id: string;
  label: string;
  icon?: string;
  items: BacAction[];
}

/** Action contextuelle déclarative (jamais de chaîne JavaScript brute). */
export interface BacAction {
  id: string;
  label: string;
  icon?: string;
  route?: string;
  /** Type d'action déclarative. "navigate" = changement de route, "open" = ouverture modale, "custom" = action gérée par le client. */
  type: "navigate" | "open" | "custom";
  /** Permission requise (validée côté serveur). */
  permission?: string;
  badge?: string;
  badgeClass?: string;
  /** Identifiant du groupe d'affichage (remplace `actionGroups`). */
  group?: string;
  /** Libellé humain du groupe d'affichage. */
  groupLabel?: string;
  /** Icône Material Symbols du groupe d'affichage (optionnel). */
  groupIcon?: string;
}

/**
 * Source unique des actions déclarées par un BAC.
 *
 * Fusionne `actions` et l'ancien `actionGroups` (compatibilité de migration),
 * déduplique par `id` et reporte `group` / `groupLabel` sur chaque action.
 * Aucun consommateur ne doit relire `actionGroups` directement : il doit
 * passer par cette fonction, qui applique la même sémantique partout.
 */
export function resolveBacActions(
  bac: Pick<BacContribution, "actions" | "actionGroups">,
): BacAction[] {
  const result: BacAction[] = [];
  const index = new Map<string, number>();

  const push = (action: BacAction): void => {
    const existingIndex = index.get(action.id);
    if (existingIndex !== undefined) {
      const existing = result[existingIndex];
      if (existing !== undefined && existing.group === undefined && action.group !== undefined) {
        result[existingIndex] = {
          ...existing,
          group: action.group,
          ...(action.groupLabel !== undefined ? { groupLabel: action.groupLabel } : {}),
        };
      }
      return;
    }
    index.set(action.id, result.length);
    result.push(action);
  };

  for (const action of bac.actions ?? []) push(action);
  for (const group of bac.actionGroups ?? []) {
    for (const item of group.items) {
      push({
        ...item,
        group: item.group ?? group.id,
        groupLabel: item.groupLabel ?? group.label,
      });
    }
  }

  return result;
}

// ─── Expériences publiques et authentifiées ─────────────────────────────────

export type AuthExperience = "redirect_login" | "render_public_landing" | "render_auth_bac";

export interface ExperienceConfig {
  /** Comportement pour les visiteurs non authentifiés. */
  unauthenticatedStrategy: AuthExperience;
  /** BAC d'authentification (pour le rendu de login). */
  authBacId?: string;
  /** Expérience invité (indépendante du contexte authentifié). */
  guestExperience: {
    mode: "landing" | "login" | "public-bac";
    bacId?: string;
    route?: string;
  };
}

// ─── Thèmes et capacités UI ─────────────────────────────────────────────────

export interface ThemeConfig {
  /** Thèmes disponibles dans ce projet. Les thèmes sont découverts dans le dossier themes/ au boot. */
  availableThemeIds: string[];
  /** Permettre le changement de thème par l'utilisateur final. */
  userSelectable: boolean;
}

/** Capacités UI offertes par le Shell dans ce projet. */
export interface UICapabilities {
  /** Commande globale (⌘K). */
  commandPalette: boolean;
  /** Éditeur de composition live. */
  liveEditor: boolean;
  /** Notifications (toast, badge). */
  notifications: boolean;
  /** Drawer mobile. */
  mobileDrawer: boolean;
  /** Présence (en ligne, occupé, absent…). */
  presence: boolean;
}

// ─── Configuration complète du Shell ────────────────────────────────────────

export interface ShellConfiguration {
  version: string;
  branding: BrandingConfig;
  navigation: NavigationConfig;
  bacContributions: BacContribution[];
  experience: ExperienceConfig;
  theme: ThemeConfig;
  uiCapabilities: UICapabilities;
}

/** Configuration minimale valide (projet vierge). */
export const MINIMAL_SHELL_CONFIG: ShellConfiguration = {
  version: "1.0.0",
  branding: DEFAULT_BRANDING,
  navigation: {
    groups: [],
    globalItems: [],
    defaultAfterLoginRoute: "/",
  },
  bacContributions: [],
  experience: {
    unauthenticatedStrategy: "redirect_login",
    guestExperience: { mode: "landing", bacId: undefined, route: undefined },
  },
  theme: {
    availableThemeIds: ["mosaix-default"],
    userSelectable: true,
  },
  uiCapabilities: {
    commandPalette: true,
    liveEditor: false,
    notifications: true,
    mobileDrawer: true,
    presence: false,
  },
};

// ─── Contrat de chargement de configuration ─────────────────────────────────

/** Port : charge la configuration du Shell pour un projet donné. */
export interface ShellConfigLoader {
  load(): Promise<ShellConfiguration>;
}

/** Résultat de chargement avec métadonnées. */
export interface ShellConfigResult {
  config: ShellConfiguration;
  source: string; // fichier, variable d'env, etc.
  loadedAt: number;
}
