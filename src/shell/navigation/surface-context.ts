/**
 * Port de contexte de surface — capacités activées d'un Space.
 *
 * Le Shell a besoin des features métier activées (`space.enabledCapabilities`)
 * pour projeter une navigation de surface identique à celle du BAC. Il ne peut
 * ni importer `apps/spaces` ni deviner la forme de persistance : le port est
 * déclaré ici et implémenté par la composition root (`src/server/…`), qui seule
 * connaît le service de domaine.
 *
 * DIP : le Shell dépend de cette interface, jamais du service Spaces.
 */

export interface SurfaceContext {
  /** Feature IDs métier activés dans le Space. */
  readonly enabledCapabilities: readonly string[];
}

export interface SurfaceContextPort {
  /** Contexte du Space, ou `undefined` s'il n'existe pas / n'est pas lisible. */
  getSurfaceContext(spaceId: string): Promise<SurfaceContext | undefined>;
}

let activePort: SurfaceContextPort | undefined;

/** Installation du port au boot (idempotent, dernier gagnant). */
export function setSurfaceContextPort(port: SurfaceContextPort | undefined): void {
  activePort = port;
}

/**
 * Contexte du Space pour la projection de navigation.
 *
 * Sans port installé (tests, mode dégradé), renvoie `undefined` : le moteur ne
 * filtre alors pas par capacité, et les pages restent visibles. Le gating réel
 * reste celui du BAC.
 */
export async function resolveSurfaceContext(
  spaceId: string | null | undefined,
): Promise<SurfaceContext | undefined> {
  if (activePort === undefined) return undefined;
  if (spaceId === null || spaceId === undefined || spaceId.length === 0) {
    return undefined;
  }
  return activePort.getSurfaceContext(spaceId);
}
