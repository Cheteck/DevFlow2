/**
 * @shell/navigation/active — Unique implémentation du calcul d'état actif (D04).
 *
 * Dérivé du routeur : aucune surface ne duplique l'algorithme. Comparaison
 * query-aware, sur frontière de segment, sans effet de bord ni dépendance.
 */

export interface RouteLike {
  id: string;
  route: string;
}

function splitRoute(route: string): { path: string; query: string } {
  const index = route.indexOf("?");
  return index === -1
    ? { path: route, query: "" }
    : { path: route.slice(0, index), query: route.slice(index + 1) };
}

/**
 * Une entrée est active si son chemin correspond à l'URL courante et que
 * chacun de ses paramètres de requête est présent avec la même valeur.
 * Une règle sans query reste active quelle que soit la query courante.
 */
export function isNavItemActive(route: string | undefined, currentUrl: string): boolean {
  if (!route || !currentUrl) return false;
  if (route === currentUrl) return true;

  const rule = splitRoute(route);
  const current = splitRoute(currentUrl);

  if (rule.query) {
    if (current.path !== rule.path) return false;
    const expected = new URLSearchParams(rule.query);
    const actual = new URLSearchParams(current.query);
    for (const [key, value] of expected.entries()) {
      if (actual.get(key) !== value) return false;
    }
    return true;
  }

  if (current.path === rule.path) return true;
  return current.path.startsWith(rule.path + "/");
}

/** Score de spécificité : query > chemin exact > préfixe ; 0 = inactif. */
function activeScore(route: string, currentUrl: string): number {
  if (!isNavItemActive(route, currentUrl)) return 0;
  const rule = splitRoute(route);
  const current = splitRoute(currentUrl);
  if (rule.query) return 3;
  if (rule.path === current.path) return 2;
  return 1;
}

/**
 * Un seul item actif par niveau : le plus spécifique, départagé par l'ordre
 * du registre (le premier gagne en cas d'égalité).
 */
export function resolveActiveItemId(
  entries: readonly RouteLike[],
  currentUrl: string,
): string | undefined {
  let bestId: string | undefined;
  let bestScore = 0;
  for (const entry of entries) {
    const score = activeScore(entry.route, currentUrl);
    if (score > bestScore) {
      bestScore = score;
      bestId = entry.id;
    }
  }
  return bestId;
}

export type ActiveNavResolver = (url: string) => string | undefined;

/**
 * Noyau abonnable du hook d'état actif : `getSnapshot`/`subscribe` sont
 * directement exploitables par `useSyncExternalStore` sans nouvelle
 * dépendance React dans le Shell. Le notificateur est injecté (DIP).
 */
export interface ActiveNavStore {
  getSnapshot(): string;
  getActiveItemId(): string | undefined;
  setUrl(url: string): void;
  subscribe(listener: () => void): () => void;
  destroy(): void;
}

export function createActiveNavStore(
  initialUrl: string,
  resolve: ActiveNavResolver,
): ActiveNavStore {
  let url = initialUrl;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => url,
    getActiveItemId: () => resolve(url),
    setUrl(nextUrl) {
      if (nextUrl === url) return;
      url = nextUrl;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      listeners.clear();
    },
  };
}

/** Fabrique un résolveur réutilisable par toutes les surfaces. */
export function createActiveNavResolver(
  entries: readonly RouteLike[],
): ActiveNavResolver {
  return (url) => resolveActiveItemId(entries, url);
}
