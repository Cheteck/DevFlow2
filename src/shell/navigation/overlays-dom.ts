/**
 * @shell/navigation/overlays-dom — Adaptateur DOM du contrôleur d'overlay.
 *
 * Responsabilité unique : brancher clavier, focus, inert et ARIA sur le
 * contrôleur pur. Retourne toujours une fonction de nettoyage (AC-15).
 */

import type { OverlayController } from "./overlays.js";

export interface DomOverlayOptions {
  /** Document cible ; `undefined` = environnement SSR, aucun listener posé. */
  doc?: Document;
  /** Résolution personnalisée d'un panneau par identifiant. */
  resolvePanel?: (id: string) => HTMLElement | null;
  /** Déclencheur réel de chaque panneau (ARIA `expanded`/`controls`). */
  triggerIds?: Readonly<Record<string, string>>;
}

/**
 * Attache les comportements DOM et rend la pile utilisable au clavier.
 * Le nettoyeur restaure `inert`, `overflow` et les `aria-expanded`.
 */
export function attachOverlayDomBindings(
  controller: OverlayController,
  options: DomOverlayOptions = {},
): () => void {
  const doc = options.doc ?? (typeof document === "undefined" ? undefined : document);
  if (!doc || !doc.body) return () => undefined;

  // Constante locale : `attachOverlayDomBindings.toString()` reste
  // autosuffisant lorsqu'il est sérialisé dans le script client SSR.
  const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const resolvePanel =
    options.resolvePanel ??
    ((id: string) => doc.getElementById(id) as HTMLElement | null);
  const previouslyInert = new Map<Element, boolean>();
  const previousOverflow = doc.body.style.overflow;

  const triggerFor = (id: string): HTMLElement | null => {
    const triggerId = options.triggerIds?.[id];
    return triggerId ? (doc.getElementById(triggerId) as HTMLElement | null) : null;
  };

  const focusables = (panel: HTMLElement): HTMLElement[] =>
    Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (element) => !element.hasAttribute("hidden"),
    );

  const sync = (): void => {
    const openIds = controller.openIds();
    const top = openIds[openIds.length - 1];
    const panel = top ? resolvePanel(top) : null;
    // Ne verrouille le document que si le panneau existe réellement.
    // Un identifiant orphelin (panneau absent du DOM) ne doit jamais bloquer
    // le scroll ni rendre la page `inert` : c'était un piège clavier.
    const isActive = openIds.length > 0 && panel !== null;

    for (const id of Object.keys(options.triggerIds ?? {})) {
      triggerFor(id)?.setAttribute("aria-expanded", String(openIds.includes(id)));
    }
    for (const sibling of Array.from(doc.body.children)) {
      if (sibling.hasAttribute("data-overlay-root")) continue;
      if (isActive && panel && (sibling === panel || sibling.contains(panel))) {
        // Le panneau ouvert et sa chaîne d'ancêtres restent interactifs.
        if (previouslyInert.has(sibling)) {
          if (previouslyInert.get(sibling)) sibling.setAttribute("inert", "");
          else sibling.removeAttribute("inert");
          previouslyInert.delete(sibling);
        }
        continue;
      }
      if (!isActive) {
        if (previouslyInert.has(sibling)) {
          if (previouslyInert.get(sibling)) sibling.setAttribute("inert", "");
          else sibling.removeAttribute("inert");
          previouslyInert.delete(sibling);
        }
      } else if (!previouslyInert.has(sibling)) {
        previouslyInert.set(sibling, sibling.hasAttribute("inert"));
        sibling.setAttribute("inert", "");
      }
    }
    doc.body.style.overflow = isActive ? "hidden" : previousOverflow;
    if (panel) {
      (focusables(panel)[0] ?? panel).focus();
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && controller.openIds().length > 0) {
      event.preventDefault();
      controller.closeTop();
      return;
    }
    if (event.key !== "Tab") return;
    const top = controller.openIds().at(-1);
    const panel = top ? resolvePanel(top) : null;
    if (!panel) return;
    const items = focusables(panel);
    const first = items[0];
    const last = items.at(-1);
    if (!first || !last) {
      event.preventDefault();
      panel.focus();
      return;
    }
    if (event.shiftKey && doc.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && doc.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const onClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const top = controller.openIds().at(-1);
    if (!top) return;
    const panel = resolvePanel(top);
    const trigger = top ? triggerFor(top) : null;
    if (panel?.contains(target) || trigger?.contains(target)) return;
    controller.closeTop();
  };

  const onPopState = (): void => {
    if (controller.openIds().length > 0) controller.closeTop();
  };

  const unsubscribeState = controller.subscribe(sync);
  doc.addEventListener("keydown", onKeyDown);
  doc.addEventListener("click", onClick);
  doc.addEventListener("popstate", onPopState);

  return () => {
    unsubscribeState();
    doc.removeEventListener("keydown", onKeyDown);
    doc.removeEventListener("click", onClick);
    doc.removeEventListener("popstate", onPopState);
    for (const [sibling, wasInert] of previouslyInert) {
      if (wasInert) sibling.setAttribute("inert", "");
      else sibling.removeAttribute("inert");
    }
    previouslyInert.clear();
    doc.body.style.overflow = previousOverflow;
  };
}
