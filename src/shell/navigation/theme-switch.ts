/**
 * @shell/navigation/theme-switch — Sélecteur de thème segmenté canonique.
 *
 * Source unique du contrôle « Clair / Sombre / Auto » de la plateforme :
 * - `renderThemeSwitch()` produit le balisage (icônes + libellés, état actif
 *   rendu côté serveur pour éviter tout flash) ;
 * - `THEME_SWITCH_CSS` fournit le style autonome (tokens `--color-*`, aucun
 *   Tailwind requis) ;
 * - `renderThemeSwitchClientScript()` branche la délégation de clic et
 *   resynchronise l'état actif sur `mosaix:theme-changed`.
 *
 * Le composant s'appuie sur le moteur global `window.setTheme()` de
 * `shell-client-scripts.ts` : aucune logique de thème n'est dupliquée ici.
 */

export type ThemeSwitchVariant = "icon" | "compact" | "full";

export interface ThemeSwitchOptions {
  /** Mode courant (`light` | `dark` | `system`). */
  activeMode?: string;
  /** `icon` = icônes seules, `compact` = libellés à partir de md, `full` = toujours. */
  variant?: ThemeSwitchVariant;
  /** Id du libellé visible ; quand fourni, le groupe utilise `aria-labelledby`. */
  labelledBy?: string;
  /** Classes additionnelles sur la racine. */
  className?: string;
  /** Occupe toute la largeur (trois options à parts égales). */
  block?: boolean;
  /** Ajoute `mx-nav-hit` (cibles tactiles ≥ 44 px) à chaque option. */
  touchTarget?: boolean;
}

interface ThemeOption {
  mode: "light" | "dark" | "system";
  icon: string;
  label: string;
  aria: string;
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  { mode: "light", icon: "light_mode", label: "Clair", aria: "Mode Clair" },
  { mode: "dark", icon: "dark_mode", label: "Sombre", aria: "Mode Sombre" },
  { mode: "system", icon: "settings_brightness", label: "Auto", aria: "Mode Automatique" },
];

/**
 * Rend le sélecteur segmenté. Tous les boutons portent `data-theme-btn` : le
 * script client global les reconnaît sans câblage spécifique à la page.
 */
export function renderThemeSwitch(options: ThemeSwitchOptions = {}): string {
  const {
    activeMode = "system",
    variant = "compact",
    labelledBy,
    className = "",
    block = false,
    touchTarget = false,
  } = options;

  const rootClass = [
    "mx-theme-switch",
    `mx-theme-switch--${variant}`,
    block ? "mx-theme-switch--block" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const accessibleName = labelledBy
    ? `aria-labelledby="${labelledBy}"`
    : `aria-label="Mode d'affichage"`;

  const optionClass = `mx-theme-option${touchTarget ? " mx-nav-hit" : ""}`;
  const buttons = THEME_OPTIONS.map((option) => {
    const active = option.mode === activeMode;
    return `<button type="button" role="radio" aria-checked="${active ? "true" : "false"}" data-theme-btn="${option.mode}" aria-label="${option.aria}" title="${option.aria}" class="${optionClass}${active ? " is-active" : ""}"><span class="material-symbols-outlined" aria-hidden="true">${option.icon}</span><span class="mx-theme-option-label">${option.label}</span></button>`;
  }).join("");

  return `<div class="${rootClass}" role="radiogroup" ${accessibleName}>${buttons}</div>`;
}

/**
 * Style autonome : les couleurs viennent des tokens du thème compilé, avec
 * des repli sûrs. Servi une seule fois par `getShellClientScripts()`.
 */
export const THEME_SWITCH_CSS = `
  .mx-theme-switch {
    display: inline-flex; align-items: center; gap: 2px; padding: 4px;
    box-sizing: border-box; border-radius: 1rem;
    border: 1px solid rgba(120, 120, 130, 0.28);
    background: var(--color-surface-container, #1b1b1f);
    color: var(--color-on-surface-variant, #cbc4d3);
    font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    font-size: 12px; line-height: 1;
  }
  .mx-theme-switch--block { display: flex; width: 100%; }
  .mx-theme-switch--block .mx-theme-option { flex: 1 1 0; }
  .mx-theme-option {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    min-height: 36px; min-width: 36px; padding: 6px 10px; margin: 0;
    border: 0; border-radius: 0.75rem; background: transparent;
    color: inherit; font: inherit; cursor: pointer;
    transition: background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
  }
  .mx-theme-option:hover { color: var(--color-on-surface, #f5f5f5); background: rgba(128, 128, 140, 0.12); }
  .mx-theme-option:focus-visible { outline: 2px solid var(--color-primary, #c9a4ff); outline-offset: 2px; }
  .mx-theme-option.is-active {
    /* Fond plein pour le texte blanc : en sombre --color-primary est la
       teinte TEXTE éclaircie (illisible sous blanc) → primary-solid. */
    background: var(--color-primary-solid, var(--color-primary, #c9a4ff));
    color: var(--color-on-primary, #1b1b1f);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
    font-weight: 600;
  }
  .mx-theme-option.mx-nav-hit { min-height: 44px; min-width: 44px; }
  .mx-theme-option .material-symbols-outlined { font-size: 18px; line-height: 1; }
  .mx-theme-option-label { font-size: 11px; font-weight: 500; white-space: nowrap; }
  .mx-theme-switch--icon .mx-theme-option-label { display: none; }
  @media (max-width: 767px) {
    .mx-theme-switch--compact .mx-theme-option-label { display: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    .mx-theme-option { transition: none; }
  }
`;

/**
 * Script client idempotent : délégation de clic sur `[data-theme-btn]` et
 * synchronisation de l'état actif. Inclus une seule fois par page.
 */
export function renderThemeSwitchClientScript(): string {
  return `<script data-mx-theme-switch>
(function () {
  if (window.__mosaixThemeSwitchBound) return;
  window.__mosaixThemeSwitchBound = true;

  window.mosaixSyncThemeSwitches = function (mode) {
    var active = mode || document.documentElement.getAttribute('data-theme-mode') || 'system';
    var buttons = document.querySelectorAll('[data-theme-btn]');
    for (var i = 0; i < buttons.length; i++) {
      var btn = buttons[i];
      var isActive = btn.getAttribute('data-theme-btn') === active;
      btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
      if (btn.classList) btn.classList.toggle('is-active', isActive);
    }
  };

  document.addEventListener('click', function (event) {
    var target = event.target;
    var btn = target && target.closest ? target.closest('[data-theme-btn]') : null;
    if (!btn) return;
    var mode = btn.getAttribute('data-theme-btn');
    if (typeof window.setTheme === 'function') {
      window.setTheme(mode);
    } else {
      document.documentElement.setAttribute('data-theme-mode', mode);
    }
    window.mosaixSyncThemeSwitches(mode);
  });

  window.addEventListener('mosaix:theme-changed', function (event) {
    window.mosaixSyncThemeSwitches(event && event.detail ? event.detail.mode : null);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { window.mosaixSyncThemeSwitches(); });
  } else {
    window.mosaixSyncThemeSwitches();
  }
})();
</script>`;
}
