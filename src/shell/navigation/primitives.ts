/**
 * @shell/navigation/primitives — Primitives SSR partagées (D07).
 *
 * Ce sont des rendus de balisage, pas des composants React : le ShellSSR
 * produit des chaînes HTML. Les composants React équivalents existent déjà
 * dans `@ijideals/ui` (Badge, IconButton, Modal) et ne sont pas dupliqués ici.
 */

import { escapeHtml } from "@mosaix/support";

export interface NavLinkProps {
  label: string;
  href: string;
  active?: boolean;
  icon?: string;
  ariaLabel?: string;
  className?: string;
}

/** Lien de navigation accessible : `aria-current` dérivé du ViewModel. */
export function renderNavLink(props: NavLinkProps): string {
  const {
    label,
    href,
    active = false,
    icon,
    ariaLabel,
    className = "",
  } = props;
  return `<a href="${escapeHtml(href)}"${active ? ' aria-current="page"' : ""} aria-label="${escapeHtml(ariaLabel ?? label)}" class="${escapeHtml(className)}"${active ? ' data-active="true"' : ""}>${icon ? `<span class="material-symbols-outlined" aria-hidden="true">${escapeHtml(icon)}</span>` : ""}<span>${escapeHtml(label)}</span></a>`;
}

export interface BadgeProps {
  label: string;
  tone?: "neutral" | "primary" | "danger";
  dot?: boolean;
}

export function renderBadge({ label, tone = "neutral", dot = false }: BadgeProps): string {
  return `<span class="ui-badge ui-badge--${escapeHtml(tone)}${dot ? " ui-badge--dot" : ""}" aria-label="${escapeHtml(label)}">${escapeHtml(label)}</span>`;
}

/** Pastille d'état : l'état vient du ViewModel, jamais d'une valeur codée en dur. */
export function renderStatusDot(state: "online" | "offline" | "busy", label?: string): string {
  const text = label ?? state;
  return `<span class="ui-status-dot ui-status-dot--${escapeHtml(state)}" role="img" aria-label="${escapeHtml(text)}" data-state="${escapeHtml(state)}"></span>`;
}

export interface IconButtonProps {
  label: string;
  icon: string;
  triggerId?: string;
  controls?: string;
  expanded?: boolean;
  className?: string;
}

/** Bouton d'icône : libellé accessible obligatoire, ARIA synchronisé. */
export function renderIconButton(props: IconButtonProps): string {
  const { label, icon, triggerId, controls, expanded, className = "" } = props;
  const id = triggerId ? ` id="${escapeHtml(triggerId)}"` : "";
  const ariaExpanded = expanded === undefined ? "" : ` aria-expanded="${expanded}"`;
  const ariaControls = controls ? ` aria-controls="${escapeHtml(controls)}"` : "";
  return `<button type="button"${id}${ariaExpanded}${ariaControls} aria-label="${escapeHtml(label)}" class="ui-icon-button ${escapeHtml(className)}"><span class="material-symbols-outlined" aria-hidden="true">${escapeHtml(icon)}</span></button>`;
}

export interface ToggleOption {
  id: string;
  label: string;
  selected: boolean;
}

/** Groupe de bascule thème/langue/présence : un seul contrat partagé. */
export function renderToggleGroup(id: string, options: readonly ToggleOption[]): string {
  const buttons = options
    .map(
      (option) =>
        `<button type="button" role="radio" aria-checked="${option.selected}" data-value="${escapeHtml(option.id)}" class="ui-toggle-option${option.selected ? " is-selected" : ""}">${escapeHtml(option.label)}</button>`,
    )
    .join("");
  return `<div id="${escapeHtml(id)}" role="radiogroup" class="ui-toggle-group">${buttons}</div>`;
}

export interface SheetProps {
  id: string;
  label: string;
  triggerId: string;
  content: string;
  /** Classes de présentation de la surface (mobile, desktop, thème). */
  className?: string;
}

/** Feuille modale : contrat ARIA complet, le contrôleur gère le cycle. */
export function renderSheet({ id, label, triggerId, content, className = "" }: SheetProps): string {
  return `<div id="${escapeHtml(id)}" class="ui-sheet ${escapeHtml(className)}" role="dialog" aria-modal="true" aria-labelledby="${escapeHtml(id)}-title" data-overlay data-overlay-trigger="${escapeHtml(triggerId)}" tabindex="-1"><h2 id="${escapeHtml(id)}-title">${escapeHtml(label)}</h2>${content}</div>`;
}
