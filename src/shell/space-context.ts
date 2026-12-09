/**
 * @mosaix/shell — Port de résolution du Space actif.
 *
 * Le Shell sélectionne un Space candidat (paramètre de route ou cookie), puis
 * demande au BAC Spaces de le résoudre pour le Principal authentifié. Le
 * cookie n'est jamais une preuve d'appartenance ni d'autorisation : sans
 * résolution explicite, aucun Space actif n'est fourni aux renderers.
 *
 * DIP : le Shell dépend de cette interface ; l'implémentation est installée
 * par la composition root (`src/server/…`), seule à connaître Spaces.
 */

export interface SpaceContext {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly description?: string;
  readonly themeId?: string;
  /** Feature IDs métier activés dans le Space (projection d'affichage). */
  readonly enabledCapabilities: readonly string[];
}

export interface SpaceContextPort {
  /**
   * Résout un Space pour ce principal seul.
   * `undefined` = inexistant, inaccessible ou autre tenant : aucune
   * distinction n'est exposée à l'appelant.
   */
  resolveForViewer(
    spaceId: string,
    viewer: { principalId: string },
  ): Promise<SpaceContext | undefined>;
  /** Spaces accessibles à ce principal (sélecteur du menu utilisateur). */
  listForViewer(
    viewer: { principalId: string },
  ): Promise<readonly SpaceContext[]>;
}

let activePort: SpaceContextPort | undefined;

/** Installation du port au boot (idempotent, dernier gagnant). */
export function setSpaceContextPort(port: SpaceContextPort | undefined): void {
  activePort = port;
}

/** Vrai si une autorité de résolution est installée (tests, boot partiel). */
export function hasSpaceContextPort(): boolean {
  return activePort !== undefined;
}

function cleanId(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

/** Résout un candidat de sélection ; fail-closed sans port ni principal. */
export async function resolveSpaceContextForViewer(
  spaceId: string | undefined,
  principalId: string | undefined,
): Promise<SpaceContext | undefined> {
  const target = cleanId(spaceId);
  const principal = cleanId(principalId);
  if (!target || !principal || activePort === undefined) return undefined;
  try {
    return await activePort.resolveForViewer(target, { principalId: principal });
  } catch {
    return undefined;
  }
}

/** Liste les Spaces accessibles au principal ; vide sans port/principal. */
export async function listSpaceContextsForViewer(
  principalId: string | undefined,
): Promise<readonly SpaceContext[]> {
  const principal = cleanId(principalId);
  if (!principal || activePort === undefined) return [];
  try {
    return await activePort.listForViewer({ principalId: principal });
  } catch {
    return [];
  }
}

// ─── Cookie de sélection ────────────────────────────────────────────────────
// Une sélection souhaitée, jamais une preuve : elle est revalidée à chaque
// requête par `resolveSpaceContextForViewer`.

export const ACTIVE_SPACE_COOKIE = "mosaix_active_space";
const ACTIVE_SPACE_COOKIE_MAX_AGE = 31536000; // 1 an, comme l'historique

function readCookieValue(
  headers: Record<string, string | string[] | undefined>,
): string | undefined {
  const raw = headers.cookie;
  const header = Array.isArray(raw) ? raw.join("; ") : raw;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    if (part.slice(0, index).trim() !== ACTIVE_SPACE_COOKIE) continue;
    const value = part.slice(index + 1).trim();
    if (value.length === 0) return undefined;
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
}

/** Identifiant candidat porté par le cookie, s'il est présent. */
export function parseActiveSpaceCookie(req: {
  headers: Record<string, string | string[] | undefined>;
}): string | undefined {
  return cleanId(readCookieValue(req.headers));
}

export function buildActiveSpaceCookie(spaceId: string): string {
  return `${ACTIVE_SPACE_COOKIE}=${encodeURIComponent(spaceId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ACTIVE_SPACE_COOKIE_MAX_AGE}`;
}

export function clearActiveSpaceCookie(): string {
  return `${ACTIVE_SPACE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
