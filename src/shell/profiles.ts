import type * as http from "node:http";
import type { URL } from "node:url";
import type { DatabasePort } from "@mosaix/ports-database";

export interface UserProfile {
  id: string;
  name: string;
  handle: string;
  role: "member" | "moderator" | "admin";
  roleLabel: string;
  badgeClass: string;
  avatar: string;
  /** Identity email when the profile is resolved from a real session. */
  email?: string;
  allowedBacs: string[]; // BAC IDs visible in Primary Sidebar
  permissions: string[]; // Specific permission strings
}

/**
 * Profils d'affichage neutres — aucune donnée IJIDeals en dur.
 * Ces profils ne sont qu'une projection d'affichage : les permissions
 * réelles sont évaluées côté Runtime (PermissionRegistry), jamais ici.
 */
export const LOCAL_USER_PROFILE: UserProfile = {
  id: "local-user",
  name: "Utilisateur local",
  handle: "@local",
  role: "member",
  roleLabel: "Membre",
  badgeClass: "bg-blue-500/20 text-blue-300 border-blue-500/30",
  avatar: "👤",
  allowedBacs: [],
  permissions: [],
};

export const USER_PROFILES: Record<string, UserProfile> = {
  member: { ...LOCAL_USER_PROFILE },
};

export interface SpaceProfile {
  id: string;
  name: string;
  description?: string;
  themeId?: string;
  ownerUserRole: "member" | "moderator" | "admin";
  avatar?: string;
  handle?: string;
  badge: string;
}

/**
 * Neutral local identity (no real session resolution yet — see AUTH-REAL
 * backlog). Nothing person-like is displayed in the UI.
 */

let spacesCache: SpaceProfile[] | null = null;
let spacesCacheTime = 0;
const SPACES_CACHE_TTL = 60000; // 1 minute

/**
 * Sync compatibility view over the DB-backed spaces cache.
 *
 * The SSR renderers (`renderer.ts`) resolve a space id synchronously, so
 * they cannot await `getAvailableSpaces()`. This array is kept in sync on
 * every cache fill; `getActiveSpaceProfile()` (called before rendering in
 * `src/start.ts`) populates it, so id lookups keep working without a
 * second query. Treat as read-only outside this module.
 */
export const SPACES_LIST: SpaceProfile[] = [];

function syncSpacesList(spaces: SpaceProfile[]): void {
  SPACES_LIST.length = 0;
  SPACES_LIST.push(...spaces);
}

async function loadSpacesFromDatabase(db: DatabasePort): Promise<SpaceProfile[]> {
  const rows = await db.query<Record<string, unknown>>(
    `SELECT id, name, description, owner_role, badge, avatar, members_count, is_private, created_at FROM spaces`,
  );
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    handle: `@${String(row.name).toLowerCase().replace(/\s+/g, "-")}`,
    avatar: row.avatar ? String(row.avatar) : "📁",
    ownerUserRole: (row.owner_role as "member" | "moderator" | "admin") || "member",
    badge: row.badge ? String(row.badge) : "Space",
  }));
}

export async function getAvailableSpaces(
  db: DatabasePort,
): Promise<SpaceProfile[]> {
  const now = Date.now();
  if (spacesCache && now - spacesCacheTime < SPACES_CACHE_TTL) {
    return spacesCache;
  }

  try {
    spacesCache = await loadSpacesFromDatabase(db);
    spacesCacheTime = now;
    syncSpacesList(spacesCache);
  } catch {
    spacesCache = [];
    syncSpacesList(spacesCache);
  }

  return spacesCache;
}

export async function getActiveSpaceProfile(
  req: http.IncomingMessage,
  parsedUrl: URL,
  db: DatabasePort,
): Promise<SpaceProfile | null> {
  const spaceQuery = parsedUrl.searchParams.get("spaceId");
  const spaces = await getAvailableSpaces(db);

  if (spaceQuery) {
    const space = spaces.find((s) => s.id === spaceQuery);
    if (space) return space;
  }

  const cookieHeader = req.headers.cookie || "";
  const match = cookieHeader.match(/mosaix_active_space=([a-zA-Z0-9_-]+)/);
  if (match) {
    const space = spaces.find((s) => s.id === match[1]);
    if (space) return space;
  }

  return null;
}

export function getActiveUserProfile(
  _req: http.IncomingMessage,
  _parsedUrl: URL,
): UserProfile {
  return LOCAL_USER_PROFILE;
}

/**
 * @deprecated Catalogue de BAC IJIDeals en dur. Le Shell autonome ne doit
 * contenir aucun BAC codé en dur : les BAC sont déclarés via la
 * configuration déclarative (ShellConfiguration.bacContributions) et
 * découverts par le Runtime (ApplicationDiscovery). Conservé pour la
 * rétrocompatibilité des tests existants.
 */
/* AUDIT-RESET a055b8e (2026-10-13) — TRAVAIL DE SESSION NON RETROUVÉ, ÉTAT COHÉRENT.
 * La session annonçait le remplacement de 'identity' par 'citadelle' dans CANONICAL_BAC_IDS (5 occurrences
 * de "identity" subsistent dont ci-dessous ; dernier commit du fichier : df95068, antérieur à la session).
 * État actuel cohérent : les deux suites de tests (shell-production-invariants, security-shell-boundaries)
 * attendent toContain("identity"), et bac-access.ts gère déjà l'alias identity→citadelle. Aucune régression
 * fonctionnelle — décision produit à reprendre explicitement (renommer l'ID canonique OU garder l'alias),
 * en mettant à jour ensemble ce catalogue, les profils et les deux suites de tests. */
export const CANONICAL_BAC_IDS = [
  "identity",
  "solara",
  "solidarity",
  "imperia",
  "spaces",
  "commerce",
  "developer-portal",
  "portfolio",
  "booking",
  "beam",
  "subscription",
  "inventory",
] as const;

export type CanonicalBacId = (typeof CANONICAL_BAC_IDS)[number];

export function isCanonicalBacId(bacId: string): bacId is CanonicalBacId {
  return CANONICAL_BAC_IDS.includes(bacId as CanonicalBacId);
}

export function validateUserPermissions(permissions: string[]): {
  valid: string[];
  invalid: string[];
} {
  const valid: string[] = [];
  const invalid: string[] = [];

  for (const perm of permissions) {
    if (!perm || typeof perm !== "string" || !perm.includes(":")) {
      invalid.push(perm);
      continue;
    }
    const [bacPrefix] = perm.split(":");
    if (isCanonicalBacId(bacPrefix)) {
      valid.push(perm);
    } else {
      invalid.push(perm);
    }
  }

  return { valid, invalid };
}
