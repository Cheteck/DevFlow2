/**
 * @server/routes — Toggle d'activation BAC (M-006 T1 Lot D, design arbitré).
 *
 * Route SYSTÈME native Shell (enregistrée dans `systemRouteRegistry` par
 * `api-dispatcher.ts`, exécutée AVANT le gate d'activation BAC du lot B) :
 *
 * - `POST /api/admin/bacs/{id}/toggle` — body `{ "enabled": boolean }` ->
 *   `BacActivationService.setEnabled(id, enabled, actor)`, réponse 200
 *   `{ id, enabled }` avec l'état appliqué RELU depuis le service.
 * - `GET /api/admin/bacs` — état complet `{ bacs: { id: enabled, … } }`
 *   depuis `getState()` (lecture seule, même garde).
 *
 * `{id}` = un segment non vide, nettoyé des préfixes `@ijideals/`/`@apps/`
 * si présents (même normalisation que `bac-activation.ts` : forme encodée
 * `%40ijideals%2F<id>` décodée, ou forme longue `@ijideals/<id>`).
 *
 * Garde fail-closed (DEUX conditions requises, dans cet ordre) :
 * 1. Principal plateforme admin : `isPlatformAdmin` de `@mosaix/core`
 *    (`packages/core/src/shell-user-state.ts`), alimenté par le contexte
 *    d'auth Shell du handler — `ctx.currentUser` + `ctx.isAuthenticated`
 *    (même source que les routes admin existantes, ex.
 *    `platform-theme-routes` qui reçoit `ctx.currentUser.role`, ici
 *    projetée en `ShellUserState` authentifié avec `roles: [role]`).
 *    Non authentifié (`isAuthenticated !== true`, pas d'utilisateur ou id
 *    vide) -> 401 ; authentifié non admin -> 403.
 * 2. Permission `platform:admin:access:platform` vérifiée sur les
 *    permissions EFFECTIVES du principal via `resolveEffectivePermissions`
 *    (`src/server/effective-permissions.ts` : permissions du profil
 *    `currentUser.permissions` UNION grants gouvernés
 *    `config/capability-grants.json`, évalués par un `PermissionRegistry`
 *    construit à la volée dans ce helper). AUCUN registre Runtime du
 *    kernel n'est exposé dans `ApiDispatcherContext` : ce n'est donc PAS
 *    une vérification contre le registre Runtime vivant, mais la
 *    résolution des grants gouvernés du Shell — fail-closed (grant absent
 *    ou illisible = refus 403, jamais d'allow par défaut).
 *
 * Ordre des refus : 401 (non authentifié) -> 403 (non admin / permission
 * absente) -> 400 (body invalide : `enabled` non-booléen ou JSON illégal)
 * -> 404 (`UNKNOWN_BAC` du service) -> 409 (fermeture de dépendances du
 * coordinateur physique lot B : `DEPENDENCY_CONFLICT` /
 * `CIRCULAR_DEPENDENCY`, sans aucun effet) -> 500 (`PERSISTENCE_FAILED`,
 * ou codes physiques lot B `DEACTIVATION_PARTIAL_FAILURE` /
 * `ACTIVATION_FAILED` avec extensions structurées) -> 503 (service
 * absent du contexte ou non hydraté, jamais de toggle en aveugle).
 * Toutes les erreurs sont en problem+json via `sendProblemResponse`,
 * sans aucun détail interne (ni stack, ni message du service, ni
 * payload) ; les extensions lot B ne portent que code, bacId et noms de
 * surfaces/dépendants.
 *
 * Lot B : quand `deps.bacTogglePhysical` est présent, le handler délègue
 * au coordinateur (`bac-toggle-physical.ts`) qui impose l'ordre
 * transactionnel (désactivation : persister false -> gate -> démontage ;
 * réactivation : remontage complet -> persister true en dernier). Absent,
 * le handler retombe sur le toggle gate-only historique (`setEnabled`
 * direct) — hôtes/tests sans câblage physique ; le pipeline réel injecte
 * toujours le coordinateur.
 *
 * Audit : chaque toggle RÉUSSI est loggé en structuré (`console.info` :
 * actor userId, bacId, enabled appliqué, timestamp ISO) ; chaque refus
 * d'autorisation est loggé en `console.warn` structuré (raison + actor si
 * connu), sans payload. Jamais de secret/signature/payload dans les logs.
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import { isPlatformAdmin, type ShellUserState } from "@mosaix/core";
import type { CapabilityGrant } from "@mosaix/server";
import type { UserProfile } from "../../shell/profiles.js";
import { sendProblemResponse } from "../../shell/http-errors.js";
import {
  BacActivationError,
  type BacActivationActor,
  type BacActivationErrorCode,
  type BacActivationService,
} from "../bac-activation.js";
import { resolveEffectivePermissions } from "../effective-permissions.js";
import {
  PayloadTooLargeError,
  readLimitedJson,
} from "../utils/safe-body-parser.js";
import {
  BacTogglePhysicalError,
  type BacToggleCoordinatorLike,
} from "../bac-toggle-physical.js";
import { ConsoleLogger } from "@mosaix/core";
const logger = new ConsoleLogger("info", { component: "BacActivation" });

export const BAC_ADMIN_PERMISSION = "platform:admin:access:platform" as const;

export interface BacToggleRouteDeps {
  currentUser?: UserProfile | null;
  tenantId?: string;
  isAuthenticated?: boolean;
  /** Service injété par le pipeline via `ApiDispatcherContext.bacActivation` (lot B). */
  bacActivation?: BacActivationService;
  /**
   * Coordinateur physique M-006 T2-2 lot B, injecté via
   * `ApiDispatcherContext.bacTogglePhysical`. Présent = séquences
   * physiques transactionnelles ; absent = gate-only historique.
   */
  bacTogglePhysical?: BacToggleCoordinatorLike;
  /** Injectable pour les tests ; défaut = grants gouvernés du dépôt (cf. `resolveEffectivePermissions`). */
  loadGrants?: () => Promise<readonly CapabilityGrant[]>;
}

export type BacToggleRoute =
  | { kind: "list" }
  | { kind: "toggle"; rawId: string };

const TOGGLE_PREFIXED_PATTERN =
  /^\/api\/admin\/bacs\/(@(?:ijideals|apps))\/([^/]+)\/toggle$/u;
const TOGGLE_SEGMENT_PATTERN = /^\/api\/admin\/bacs\/([^/]+)\/toggle$/u;

/**
 * Matching exact par segments : `/api/admin/bacs` (liste) ou
 * `/api/admin/bacs/{un segment}/toggle`. La forme longue préfixée
 * `@ijideals/{id}` / `@apps/{id}` est acceptée comme équivalent du segment
 * encodé `%40ijideals%2F{id}` — le nettoyage du préfixe est appliqué par
 * `cleanBacId` au moment de l'appel au service.
 */
export function parseBacTogglePath(pathname: string): BacToggleRoute | null {
  if (pathname === "/api/admin/bacs") return { kind: "list" };
  const prefixed = TOGGLE_PREFIXED_PATTERN.exec(pathname);
  if (prefixed) return { kind: "toggle", rawId: `${prefixed[1]}/${prefixed[2]}` };
  const segment = TOGGLE_SEGMENT_PATTERN.exec(pathname);
  if (segment) return { kind: "toggle", rawId: segment[1]! };
  return null;
}

/** Prédicat d'enregistrement pour `systemRouteRegistry`. */
export function matchBacToggleRoute(pathname: string): boolean {
  return parseBacTogglePath(pathname) !== null;
}

/** Même nettoyage canonique que `bac-activation.ts` (`cleanBacId`). */
function cleanBacId(value: string): string {
  return value.trim().replace(/^@(?:apps|ijideals)\//u, "").trim();
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: Record<string, unknown>,
): void {
  const data = Buffer.from(JSON.stringify(body), "utf-8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": data.length.toString(),
  });
  res.end(data);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Warn structuré de refus : raison (+ actor/permission si connus), jamais de payload. */
function warnRefusal(
  reason: string,
  extra: Record<string, unknown> = {},
): void {
  logger.warn("[bac-activation] Refus toggle BAC", { reason, ...extra });
}

function bacActivationErrorCode(error: unknown): BacActivationErrorCode | undefined {
  if (error instanceof BacActivationError) return error.code;
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: unknown }).code;
    if (
      code === "NOT_INITIALIZED" ||
      code === "UNAUTHORIZED" ||
      code === "UNKNOWN_BAC" ||
      code === "PERSISTENCE_FAILED"
    ) {
      return code;
    }
  }
  return undefined;
}

interface BacTogglePhysicalLikeError {
  readonly code: string;
  readonly bacId?: unknown;
  readonly failedSurfaces?: unknown;
  readonly dependents?: unknown;
  readonly cycle?: unknown;
}

function asBacTogglePhysicalError(error: unknown): BacTogglePhysicalLikeError | null {
  if (error instanceof BacTogglePhysicalError) return error;
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code: unknown }).code;
    if (
      code === "DEACTIVATION_PARTIAL_FAILURE" ||
      code === "ACTIVATION_FAILED" ||
      code === "DEPENDENCY_CONFLICT" ||
      code === "CIRCULAR_DEPENDENCY" ||
      code === "RECONCILIATION_FAILED"
    ) {
      return error as BacTogglePhysicalLikeError;
    }
  }
  return null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/**
 * Mapping coordinateur physique (lot B) -> problem+json, sans divulguer
 * de détail interne : extensions = code + bacId + noms de surfaces /
 * dépendants / cycle uniquement.
 *
 * - 409 `DEPENDENCY_CONFLICT` / `CIRCULAR_DEPENDENCY` : refus AVANT
 *   toute persistance, sans aucun effet.
 * - 500 `DEACTIVATION_PARTIAL_FAILURE` : l'état désactivé persisté est
 *   conservé et le gate fermé maintenu, mais le démontage physique est
 *   incomplet — jamais un succès complet (choix 500 documenté plutôt
 *   que 207 : la réponse est un problem unique, les extensions portent
 *   les surfaces en échec).
 * - 500 `ACTIVATION_FAILED` : remontage refusé avant persistance, l'état
 *   désactivé persisté est inchangé.
 *
 * Retourne `true` quand l'erreur a été mappée ici.
 */
function sendBacTogglePhysicalError(
  res: http.ServerResponse,
  error: unknown,
): boolean {
  const physical = asBacTogglePhysicalError(error);
  if (!physical) return false;
  const bacId = typeof physical.bacId === "string" ? physical.bacId : undefined;
  switch (physical.code) {
    case "DEPENDENCY_CONFLICT":
      sendProblemResponse(res, 409, "Conflict", "BAC requis par des BACs encore activés.", {
        code: physical.code,
        ...(bacId !== undefined ? { bacId } : {}),
        dependents: stringList(physical.dependents),
      });
      return true;
    case "CIRCULAR_DEPENDENCY":
      sendProblemResponse(res, 409, "Conflict", "Dépendance circulaire détectée.", {
        code: physical.code,
        ...(bacId !== undefined ? { bacId } : {}),
        cycle: stringList(physical.cycle),
      });
      return true;
    case "DEACTIVATION_PARTIAL_FAILURE":
      sendProblemResponse(
        res,
        500,
        "Internal Server Error",
        "Désactivation physique partielle : le BAC reste désactivé, des surfaces n'ont pas pu être retirées.",
        {
          code: physical.code,
          ...(bacId !== undefined ? { bacId } : {}),
          enabled: false,
          failedSurfaces: stringList(physical.failedSurfaces),
        },
      );
      return true;
    case "ACTIVATION_FAILED":
    default:
      sendProblemResponse(
        res,
        500,
        "Internal Server Error",
        "Échec de réactivation du BAC : il reste désactivé.",
        {
          code: physical.code,
          ...(bacId !== undefined ? { bacId } : {}),
          enabled: false,
          failedSurfaces: stringList(physical.failedSurfaces),
        },
      );
      return true;
  }
}

/** Mapping service -> problem+json, sans divulguer de détail interne. */
function sendBacActivationServiceError(
  res: http.ServerResponse,
  error: unknown,
): void {
  switch (bacActivationErrorCode(error)) {
    case "UNKNOWN_BAC":
      sendProblemResponse(res, 404, "Not Found", "BAC inconnu.");
      return;
    case "NOT_INITIALIZED":
      sendProblemResponse(
        res,
        503,
        "Service Unavailable",
        "Service d'activation BAC indisponible.",
      );
      return;
    case "UNAUTHORIZED":
      sendProblemResponse(res, 401, "Unauthorized", "Authentification requise.");
      return;
    case "PERSISTENCE_FAILED":
    default:
      sendProblemResponse(
        res,
        500,
        "Internal Server Error",
        "Échec de persistance de l'activation BAC.",
      );
  }
}

/**
 * Garde fail-closed : retourne l'acteur autorisé, ou `null` après avoir
 * répondu (401 non authentifié / 403 non admin ou sans permission).
 */
async function authorizeBacToggle(
  res: http.ServerResponse,
  deps: BacToggleRouteDeps,
): Promise<BacActivationActor | null> {
  const knownUserId =
    typeof deps.currentUser?.id === "string" && deps.currentUser.id.trim() !== ""
      ? deps.currentUser.id
      : undefined;

  // 1a. Authentification strictement positive (même règle que le
  // `buildPrincipal` des routes Trust/Solara : jamais de principal sur un
  // état invité ou indéterminé).
  if (deps.isAuthenticated !== true || knownUserId === undefined) {
    warnRefusal(
      "unauthenticated",
      knownUserId !== undefined ? { actor: knownUserId } : {},
    );
    sendProblemResponse(res, 401, "Unauthorized", "Authentification requise.");
    return null;
  }

  // 1b. Administrateur plateforme (core), rôles projetés depuis le profil
  // Shell (`currentUser.role`, unique rôle porté par `UserProfile`).
  const role =
    typeof deps.currentUser?.role === "string" ? deps.currentUser.role : "";
  const roles = role.trim() !== "" ? [role] : [];
  const shellState: ShellUserState = {
    kind: "authenticated",
    userId: knownUserId,
    roles,
    permissions: Array.isArray(deps.currentUser?.permissions)
      ? deps.currentUser.permissions
      : [],
  };
  if (!isPlatformAdmin(shellState)) {
    warnRefusal("not-platform-admin", { actor: knownUserId });
    sendProblemResponse(
      res,
      403,
      "Forbidden",
      "Privilège administrateur plateforme requis.",
    );
    return null;
  }

  // 2. Permission plateforme sur les permissions effectives (profil UNION
  // grants gouvernés — voir l'en-tête : pas le registre Runtime du kernel,
  // absent du contexte dispatcher).
  const effectivePermissions = await resolveEffectivePermissions(deps);
  if (!effectivePermissions.includes(BAC_ADMIN_PERMISSION)) {
    warnRefusal("missing-permission", {
      actor: knownUserId,
      permission: BAC_ADMIN_PERMISSION,
    });
    sendProblemResponse(
      res,
      403,
      "Forbidden",
      "Permission administrateur plateforme requise.",
    );
    return null;
  }

  return { userId: knownUserId, roles };
}

/**
 * Dispatches one BAC activation toggle request. Returns `false` when the
 * path is not one of the two toggle endpoints so a direct caller can fall
 * through (via le registre système, un non-match n'arrive jamais ici).
 */
export async function handleBacToggleRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: BacToggleRouteDeps,
): Promise<boolean> {
  const route = parseBacTogglePath(parsedUrl.pathname);
  if (!route) return false;

  const method = (req.method ?? "").toUpperCase();
  if (route.kind === "list" && method !== "GET") {
    sendProblemResponse(res, 405, "Method Not Allowed", "Méthode non supportée.");
    return true;
  }
  if (route.kind === "toggle" && method !== "POST") {
    sendProblemResponse(res, 405, "Method Not Allowed", "Méthode non supportée.");
    return true;
  }

  const actor = await authorizeBacToggle(res, deps);
  if (!actor) return true;

  // Fail-closed : sans service d'activation injecté, jamais de toggle en
  // aveugle (ni de liste fabriquée).
  const service = deps.bacActivation;
  if (!service) {
    warnRefusal("activation-service-unavailable", { actor: actor.userId });
    sendProblemResponse(
      res,
      503,
      "Service Unavailable",
      "Service d'activation BAC indisponible.",
    );
    return true;
  }

  if (route.kind === "list") {
    try {
      sendJson(res, 200, { bacs: { ...service.getState() } });
    } catch (error) {
      sendBacActivationServiceError(res, error);
    }
    return true;
  }

  // POST /api/admin/bacs/{id}/toggle
  let bacId: string;
  try {
    bacId = cleanBacId(decodeURIComponent(route.rawId));
  } catch {
    sendProblemResponse(res, 400, "Bad Request", "Corps de requête invalide.");
    return true;
  }

  let body: unknown;
  try {
    body = await readLimitedJson(req);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      sendProblemResponse(res, 413, "Payload Too Large", "Corps de requête trop volumineux.");
    } else {
      sendProblemResponse(res, 400, "Bad Request", "Corps de requête invalide.");
    }
    return true;
  }
  if (!isRecord(body) || typeof body["enabled"] !== "boolean") {
    sendProblemResponse(res, 400, "Bad Request", "Corps de requête invalide.");
    return true;
  }
  const enabled = body["enabled"];

  if (bacId === "") {
    sendProblemResponse(res, 404, "Not Found", "BAC inconnu.");
    return true;
  }

  try {
    // Lot B : coordinateur physique transactionnel quand il est injecté
    // (désactivation : persist -> gate -> démontage ; réactivation :
    // remontage complet -> persist en dernier) ; sinon toggle gate-only
    // historique du service persistant.
    if (deps.bacTogglePhysical) {
      await deps.bacTogglePhysical.toggle(bacId, enabled, actor);
    } else {
      await service.setEnabled(bacId, enabled, actor);
    }
    // État appliqué RELU depuis le service (jamais la valeur demandée).
    const state = service.getState();
    const applied = Object.prototype.hasOwnProperty.call(state, bacId)
      ? state[bacId] === true
      : service.isEnabled(bacId) === true;
    // Audit du toggle réussi : acteur, BAC, état appliqué, timestamp.
    // Aucun secret/signature/payload dans cette trace.
    logger.info("[bac-activation] Toggle BAC appliqué", {
      actor: actor.userId,
      bacId,
      enabled: applied,
      timestamp: new Date().toISOString(),
    });
    sendJson(res, 200, { id: bacId, enabled: applied });
  } catch (error) {
    if (!sendBacTogglePhysicalError(res, error)) {
      sendBacActivationServiceError(res, error);
    }
  }
  return true;
}
