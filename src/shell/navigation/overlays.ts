/**
 * @shell/navigation/overlays — Contrôleur d'overlay LIFO (D05).
 *
 * Machine à états pure et agnostique du DOM : ouverture, fermeture, Escape,
 * focus, inert, scroll et ARIA sont délégués à un adaptateur injecté (DIP).
 * Tout listener ajouté possède un chemin de nettoyage explicite (AC-15).
 */

export interface OverlayAdapter {
  onOpen?: (id: string, triggerId?: string) => void;
  onClose?: (id: string) => void;
  onFocus?: (id: string) => void;
  onRestoreFocus?: (id: string, triggerId?: string) => void;
  onStackChange?: (openIds: readonly string[]) => void;
}

export interface OverlayController {
  open(id: string, triggerId?: string): void;
  close(id: string): boolean;
  closeTop(): string | undefined;
  closeAll(): void;
  isOpen(id: string): boolean;
  openIds(): string[];
  subscribe(listener: () => void): () => void;
  destroy(): void;
  isDestroyed(): boolean;
}

interface OverlayEntry {
  id: string;
  triggerId?: string;
}

export function createOverlayController(
  adapter: OverlayAdapter = {},
): OverlayController {
  const stack: OverlayEntry[] = [];
  const listeners = new Set<() => void>();
  let destroyed = false;

  const notify = (): void => {
    adapter.onStackChange?.(stack.map((entry) => entry.id));
    for (const listener of listeners) listener();
  };

  const remove = (id: string): boolean => {
    const index = stack.findIndex((entry) => entry.id === id);
    if (index === -1) return false;
    const [entry] = stack.splice(index, 1);
    adapter.onClose?.(entry.id);
    adapter.onRestoreFocus?.(entry.id, entry.triggerId);
    notify();
    return true;
  };

  return {
    open(id, triggerId) {
      if (destroyed || stack.some((entry) => entry.id === id)) return;
      stack.push({ id, triggerId });
      adapter.onOpen?.(id, triggerId);
      adapter.onFocus?.(id);
      notify();
    },
    close: remove,
    closeTop() {
      const top = stack[stack.length - 1];
      if (!top) return undefined;
      return remove(top.id) ? top.id : undefined;
    },
    closeAll() {
      while (stack.length > 0) {
        const entry = stack[stack.length - 1];
        stack.pop();
        adapter.onClose?.(entry.id);
        adapter.onRestoreFocus?.(entry.id, entry.triggerId);
      }
      notify();
    },
    isOpen(id) {
      return stack.some((entry) => entry.id === id);
    },
    openIds() {
      return stack.map((entry) => entry.id);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      if (destroyed) return;
      stack.length = 0;
      listeners.clear();
      destroyed = true;
      adapter.onStackChange?.([]);
    },
    isDestroyed() {
      return destroyed;
    },
  };
}
