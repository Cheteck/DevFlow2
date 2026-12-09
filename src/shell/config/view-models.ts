/**
 * @shell/config/view-models — ViewModels de présentation pour le Shell autonome.
 *
 * Les renderers reçoivent ces ViewModels déjà résolus par le composition root
 * (start.ts ou équivalent du projet). Le Shell ne contient plus aucune donnée
 * utilisateur, aucun profil, aucun rôle en dur. Tout provient de la
 * configuration déclarative et du Runtime.
 *
 * Principes :
 * - ISP : chaque ViewModel expose uniquement ce dont le renderer a besoin.
 * - Pas de `allowedBacs` comme autorité d'autorisation : c'est une projection
 *   d'affichage, jamais une décision d'accès.
 * - DIP : le renderer ne connaît pas l'implémentation de la résolution.
 */

// ─── Utilisateur / identité (projection d'affichage seulement) ──────────────

export interface ShellUserViewModel {
  id: string;
  name: string;
  handle?: string;
  avatar?: string;
  roleLabel?: string;
  badgeClass?: string;
  /** État d'authentification (jamais déduit d'une liste de rôles). */
  isAuthenticated: boolean;
  /** Projection d'affichage des BAC visibles — pas une autorité d'accès. */
  visibleBacIds: string[];
  /** Actions disponibles pour cet utilisateur (déjà filtrées par le Runtime). */
  availableActions: ShellActionViewModel[];
}

/** Utilisateur anonyme (défaut fail-safe). */
export const ANONYMOUS_USER_VIEW_MODEL: ShellUserViewModel = {
  id: "anonymous",
  name: "Visiteur",
  avatar: "👤",
  roleLabel: undefined,
  badgeClass: undefined,
  isAuthenticated: false,
  visibleBacIds: [],
  availableActions: [],
};

// ─── Espace / contexte de travail ───────────────────────────────────────────

export interface ShellSpaceViewModel {
  id: string;
  name: string;
  handle?: string;
  badge?: string;
  avatar?: string;
  themeId?: string;
  isActive: boolean;
}

/** Aucun espace actif (contexte personnel par défaut). */
export const NO_ACTIVE_SPACE: ShellSpaceViewModel | null = null;

// ─── Action de navigation (déclarative) ─────────────────────────────────────

export interface ShellActionViewModel {
  id: string;
  label: string;
  icon?: string;
  route?: string;
  type: "navigate" | "open" | "custom";
  active?: boolean;
  badge?: string;
  badgeClass?: string;
  /** Permission requise — validée côté serveur, pas par le Shell. */
  permission?: string;
}

// ─── Navigation primaire (rail latéral) ─────────────────────────────────────

export interface ShellPrimaryNavViewModel {
  /** Items de navigation principale (BACs + liens globaux). */
  items: ShellNavItemViewModel[];
  /** Élément actuellement actif (par correspondance de route). */
  activeItemId?: string;
  /** Branding de la plateforme. */
  branding: {
    platformName: string;
    defaultThemeId: string;
  };
}

export interface ShellNavItemViewModel {
  id: string;
  label: string;
  route: string;
  icon?: string;
  active: boolean;
  visible: boolean;
  /** Groupe déclaratif du registre ; jamais déduit dans un renderer (D01). */
  group?: string;
}

// ─── Navigation secondaire (actions contextuelles d'un BAC) ─────────────────

export interface ShellSecondaryNavViewModel {
  bacId: string;
  bacName: string;
  bacRoute: string;
  contextTitle: string;
  contextSubtitle?: string;
  actions: ShellActionViewModel[];
  /**
   * Optional grouped sections. When present, the secondary sidebar renders
   * labelled sections (e.g. "Gouvernance", "Gestion Plateforme") instead of a
   * flat action list. `actions` stays the flat union for backward compatibility
   * and for the collapse badge count.
   */
  groups?: ShellActionGroupViewModel[];
  cta?: ShellActionViewModel; // Call-to-action principal
  /**
   * Switcher d'espace (acting-as) en tête de sidebar, présent uniquement
   * sur les surfaces dashboard de Space : espaces accessibles au principal
   * (déjà filtrés par le port Spaces côté pipeline), exactement un actif.
   */
  spaces?: readonly ShellSecondaryNavSpaceViewModel[];
}

/** Un espace du switcher de sidebar (nom d'affichage + état actif). */
export interface ShellSecondaryNavSpaceViewModel {
  id: string;
  name: string;
  active: boolean;
}

/** A labelled group of secondary-nav actions. */
export interface ShellActionGroupViewModel {
  id: string;
  label: string;
  icon?: string;
  actions: ShellActionViewModel[];
}

// ─── Navigation unifiée (socle desktop + mobile) ────────────────────────────

/**
 * ViewModel unique alimentant rail, drawer, barre inférieure, palette et menu
 * utilisateur. Extension additive de `ShellPrimaryNavViewModel` : aucune
 * surface ne recalcule ses propres items ou son propre état actif (D03).
 */
export interface ShellNavigationViewModel extends ShellPrimaryNavViewModel {
  sections: Array<{ id: string; label: string; items: ShellNavItemViewModel[] }>;
  quickActions: ShellActionViewModel[];
  userMenu: ShellActionViewModel[];
  capabilities: {
    commandPalette: boolean;
    notifications: boolean;
    mobileDrawer: boolean;
  };
}

// ─── Contexte complet de rendu d'une page Shell ─────────────────────────────

export interface ShellPageContext {
  user: ShellUserViewModel;
  activeSpace: ShellSpaceViewModel | null;
  primaryNav: ShellPrimaryNavViewModel;
  secondaryNav: ShellSecondaryNavViewModel | null;
  themeMode: "light" | "dark" | "system";
  activeRoute: string;
  isAnonymous: boolean;
}
