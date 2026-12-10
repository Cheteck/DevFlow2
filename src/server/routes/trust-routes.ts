/**
 * @server/routes — Trust API surface (ADR-0053, lot 4a).
 *
 * Expose les mutations du service `@mosaix/trust` sous `/api/trust/*`
 * (même patron que `solara-routes.ts` / `portfolio-media-routes.ts`) :
 *
 * - `POST /api/trust/statements` (201 `{statement}`)
 * - `POST /api/trust/challenges` (201 `{challenge}`)
 * - `POST /api/trust/challenges/{id}/resolve` (200 `{challenge}`)
 *
 * `evaluate()` n'a AUCUN endpoint : l'évaluation reste interne au service.
 *
 * Le principal est construit uniquement depuis le contexte authentifié du
 * serveur (règle Solara) : `isAuthenticated === true && tenantId &&
 * currentUser`, permissions via le helper partagé
 * `resolveEffectivePermissions`. Sans principal, refus 401 ; avec
 * principal mais sans la permission requise, refus 403. Le tenant et
 * l'acteur des mutations sont TOUJOURS imposés par le serveur
 * (`provenance.tenantId`, `claimedBy`, `verifiedBy`, `actorId` — jamais
 * lus depuis le body). Pour les preuves vérifiées conservées (appelant
 * détenteur de `trust:evidence:verify:tenant`), `method` est la constante
 * serveur `manual-attestation` et `verifiedAt` l'horloge de l'opération —
 * les valeurs du payload sont ignorées.
 *
 * `correlationId` (décision figée lot 4a) : l'en-tête entrant
 * `x-correlation-id` est conservé tel quel s'il est non vide après trim ;
 * sinon un UUID est généré côté serveur (`crypto.randomUUID()`). Le
 * service exige un correlationId non vide sur toute mutation
 * (fail-fast), donc la génération serveur garantit l'acceptation.
 *
 * Mapping d'erreurs du service (`TrustServiceError`, messages précis du
 * service et des stores, seul type d'erreur métier du lot) :
 *
 * | Message du service                                            | Statut |
 * |----------------------------------------------------------------|--------|
 * | `... not found` (statement/challenge/superseded/corrected)     | 404    |
 * | `tenant mismatch` (statement d'un autre tenant)                | 404 (aucune fuite inter-tenant : traité comme inconnu) |
 * | `statement/challenge already exists`                           | 409    |
 * | `challenge already resolved`                                   | 409    |
 * | `subject mismatch`, `does not supersede`, règles `correctedToId`, `provenance.tenantId is required`, `correlationId must be...` | 400 |
 * | toute autre `TrustServiceError`                                | 400    |
 *
 * Validation du body (forme/énum/champs requis) -> 400 ; JSON illisible
 * -> 400 ; corps trop volumineux (`readLimitedJson` borné) -> 413 ;
 * erreur non métier -> 500 (message non divulgué).
 */

import type * as http from "node:http";
import { randomUUID } from "node:crypto";
import type { URL } from "node:url";
import type { HttpResponse } from "@mosaix/http";
import type {
  ActorReference,
  TrustChallengeOutcome,
  TrustEvidence,
  TrustEvidenceKind,
} from "@mosaix/contracts";
import { TrustServiceError } from "../../../packages/trust/src/index.js";
import type {
  NewTrustStatement,
  OperationContext,
  ResolveChallengeInput,
  TrustService,
} from "../../../packages/trust/src/index.js";
import type { CapabilityGrant } from "@mosaix/server";
import type { UserProfile } from "../../shell/profiles.js";
import { resolveEffectivePermissions } from "../effective-permissions.js";
import {
  PayloadTooLargeError,
  readLimitedJson,
} from "../utils/safe-body-parser.js";

export interface TrustRouteDeps {
  currentUser: UserProfile;
  tenantId?: string;
  isAuthenticated?: boolean;
  service: TrustService;
  /** Injectable pour les tests ; défaut = grants gouvernés du dépôt. */
  loadGrants?: () => Promise<readonly CapabilityGrant[]>;
}

const PERM_RECORD = "trust:statement:record:tenant";
/** Méthode de vérification imposée par le serveur — jamais celle du payload. */
const TRUST_VERIFICATION_METHOD = "manual-attestation";
const PERM_VERIFY = "trust:evidence:verify:tenant";
const PERM_RAISE = "trust:challenge:raise:tenant";
const PERM_RESOLVE = "trust:challenge:resolve:tenant";

interface Principal {
  sub: string;
  tenantId: string;
  roles: string[];
  permissions: string[];
}

class BadRequestError extends Error {
  readonly name = "BadRequestError";
}

function sendJson(res: http.ServerResponse, response: HttpResponse): void {
  const headers: Record<string, string | number> = {
    "Content-Type": "application/json; charset=utf-8",
    ...(response.headers ?? {}),
  };
  const data =
    response.body === undefined ? "" : JSON.stringify(response.body);
  headers["Content-Length"] = Buffer.byteLength(data, "utf-8");
  res.writeHead(response.statusCode, headers);
  res.end(data);
}

type TrustRouteMatch =
  | { kind: "record" }
  | { kind: "raise" }
  | { kind: "resolve"; challengeId: string };

function matchTrustRoute(method: string, pathname: string): TrustRouteMatch | null {
  if (method.toUpperCase() !== "POST") return null;
  if (pathname === "/api/trust/statements") return { kind: "record" };
  if (pathname === "/api/trust/challenges") return { kind: "raise" };
  const resolve = /^\/api\/trust\/challenges\/([^/]+)\/resolve$/.exec(pathname);
  if (resolve) {
    try {
      const challengeId = decodeURIComponent(resolve[1]!);
      if (challengeId.trim().length > 0) return { kind: "resolve", challengeId };
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Principal uniquement sur authentification strictement positive ET
 * tenant résolu par le serveur (patron Solara) : un invité ou un état
 * indéterminé ne produit jamais de principal.
 */
async function buildPrincipal(deps: TrustRouteDeps): Promise<Principal | null> {
  if (!(deps.isAuthenticated === true && deps.tenantId && deps.currentUser)) {
    return null;
  }
  return {
    sub: deps.currentUser.id,
    tenantId: deps.tenantId,
    roles: [deps.currentUser.role],
    permissions: await resolveEffectivePermissions(deps),
  };
}

function operationContext(req: http.IncomingMessage, principal: Principal): OperationContext {
  const header = req.headers["x-correlation-id"];
  const raw = Array.isArray(header) ? header[0] : header;
  const correlationId =
    typeof raw === "string" && raw.trim().length > 0 ? raw : randomUUID();
  return { actorId: principal.sub, now: new Date(), correlationId };
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  try {
    return await readLimitedJson(req);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) throw error;
    throw new BadRequestError("Request body must be valid JSON");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, field: string): Record<string, unknown> {
  if (!isRecord(value)) throw new BadRequestError(`Field "${field}" must be an object`);
  return value;
}

function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new BadRequestError(`Field "${field}" must be a non-empty string`);
  }
  return value;
}

function optionalNonEmptyString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  return requireNonEmptyString(value, field);
}

function requireIsoDateString(value: unknown, field: string): string {
  const text = requireNonEmptyString(value, field);
  if (!Number.isFinite(Date.parse(text))) {
    throw new BadRequestError(`Field "${field}" must be a valid ISO 8601 date`);
  }
  return text;
}

const EVIDENCE_KINDS: ReadonlySet<string> = new Set([
  "attestation",
  "observation",
  "declaration",
  "external-proof",
]);
const VERIFICATION_RESULTS: ReadonlySet<string> = new Set([
  "verified",
  "rejected",
  "pending",
]);
const CHALLENGE_OUTCOMES: ReadonlySet<string> = new Set([
  "rejected",
  "upheld",
  "corrected",
]);

function parseEvidence(
  value: unknown,
  index: number,
  principal: Principal,
  canVerify: boolean,
  now: Date,
): TrustEvidence {
  const field = `evidence[${index}]`;
  const record = requireRecord(value, field);
  const kind = requireNonEmptyString(record["kind"], `${field}.kind`);
  if (!EVIDENCE_KINDS.has(kind)) {
    throw new BadRequestError(
      `Field "${field}.kind" must be one of attestation|observation|declaration|external-proof`,
    );
  }
  const ev: { kind: TrustEvidenceKind; ref: string; hash?: string; verification?: TrustEvidence["verification"] } = {
    kind: kind as TrustEvidenceKind,
    ref: requireNonEmptyString(record["ref"], `${field}.ref`),
  };
  const hash = optionalNonEmptyString(record["hash"], `${field}.hash`);
  if (hash !== undefined) ev.hash = hash;

  const verification = record["verification"];
  if (verification !== undefined) {
    const v = requireRecord(verification, `${field}.verification`);
    const result = requireNonEmptyString(v["result"], `${field}.verification.result`);
    if (!VERIFICATION_RESULTS.has(result)) {
      throw new BadRequestError(
        `Field "${field}.verification.result" must be one of verified|rejected|pending`,
      );
    }
    // Intégrité des métadonnées (ADR-0053) : seul un appelant détenant
    // trust:evidence:verify:tenant conserve l'enregistrement, et TOUTES ses
    // métadonnées sont imposées par le serveur — verifiedBy = principal,
    // method = constante serveur, verifiedAt = horloge de l'opération.
    // Les method/verifiedAt/verifiedBy du payload sont ignorés, jamais
    // acceptés. Sans cette permission, la vérification est retirée de
    // TOUTES les preuves.
    if (canVerify) {
      ev.verification = {
        verifiedBy: principal.sub,
        method: TRUST_VERIFICATION_METHOD,
        verifiedAt: now.toISOString(),
        result: result as NonNullable<TrustEvidence["verification"]>["result"],
      };
    }
  }
  return ev;
}

function parseStatement(
  body: unknown,
  principal: Principal,
  canVerify: boolean,
  now: Date,
): NewTrustStatement {
  const record = requireRecord(body, "body");
  const subjectRecord = requireRecord(record["subject"], "subject");
  const subject: ActorReference = {
    namespace: requireNonEmptyString(subjectRecord["namespace"], "subject.namespace"),
    type: requireNonEmptyString(subjectRecord["type"], "subject.type"),
    id: requireNonEmptyString(subjectRecord["id"], "subject.id"),
  };
  const rawEvidence = record["evidence"];
  if (!Array.isArray(rawEvidence)) {
    throw new BadRequestError('Field "evidence" must be an array');
  }
  const evidence = rawEvidence.map((item, index) =>
    parseEvidence(item, index, principal, canVerify, now),
  );
  const provenanceRecord = requireRecord(record["provenance"], "provenance");
  const expiresAt = optionalNonEmptyString(record["expiresAt"], "expiresAt");
  if (expiresAt !== undefined && !Number.isFinite(Date.parse(expiresAt))) {
    throw new BadRequestError('Field "expiresAt" must be a valid ISO 8601 date');
  }
  const supersedesId = optionalNonEmptyString(record["supersedesId"], "supersedesId");

  return {
    subject,
    kind: requireNonEmptyString(record["kind"], "kind"),
    // Jamais lu depuis le body : l'auteur déclaré est le principal serveur.
    claimedBy: principal.sub,
    evidence,
    observedAt: requireIsoDateString(record["observedAt"], "observedAt"),
    ...(expiresAt !== undefined ? { expiresAt } : {}),
    provenance: {
      source: requireNonEmptyString(provenanceRecord["source"], "provenance.source"),
      contextRef: requireNonEmptyString(provenanceRecord["contextRef"], "provenance.contextRef"),
      // Jamais lu depuis le body : le tenant est celui du contexte serveur.
      tenantId: principal.tenantId,
    },
    ...(supersedesId !== undefined ? { supersedesId } : {}),
  };
}

function parseRaiseChallenge(body: unknown): { statementId: string; reason: string } {
  const record = requireRecord(body, "body");
  return {
    statementId: requireNonEmptyString(record["statementId"], "statementId"),
    reason: requireNonEmptyString(record["reason"], "reason"),
  };
}

function parseResolveChallenge(body: unknown): ResolveChallengeInput {
  const record = requireRecord(body, "body");
  const outcome = requireNonEmptyString(record["outcome"], "outcome");
  if (!CHALLENGE_OUTCOMES.has(outcome)) {
    throw new BadRequestError('Field "outcome" must be one of rejected|upheld|corrected');
  }
  const correctedToId = optionalNonEmptyString(record["correctedToId"], "correctedToId");
  return {
    outcome: outcome as TrustChallengeOutcome,
    ...(correctedToId !== undefined ? { correctedToId } : {}),
  };
}

/** Tranche par type de refus du service (voir la table en tête de module). */
function statusForTrustServiceError(message: string): number {
  if (message.includes("tenant mismatch")) return 404;
  if (message.includes("not found")) return 404;
  if (message.includes("already exists") || message.includes("already resolved")) {
    return 409;
  }
  return 400;
}

/**
 * Dispatches one `/api/trust/*` mutation to the Trust service.
 * Returns `false` when the path/method is not one of the three trust
 * routes so the registry can continue (honest 404 downstream).
 */
export async function handleTrustRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: TrustRouteDeps,
): Promise<boolean> {
  if (!parsedUrl.pathname.startsWith("/api/trust/")) {
    return false;
  }
  const match = matchTrustRoute(req.method ?? "GET", parsedUrl.pathname);
  if (!match) return false;

  const principal = await buildPrincipal(deps);
  if (!principal) {
    sendJson(res, {
      statusCode: 401,
      body: { error: "Authentication required" },
    });
    return true;
  }

  const requiredPermission =
    match.kind === "record"
      ? PERM_RECORD
      : match.kind === "raise"
        ? PERM_RAISE
        : PERM_RESOLVE;
  if (!principal.permissions.includes(requiredPermission)) {
    sendJson(res, {
      statusCode: 403,
      body: { error: `Forbidden: missing permission ${requiredPermission}` },
    });
    return true;
  }

  try {
    const body = await readJsonBody(req);
    const ctx = operationContext(req, principal);

    if (match.kind === "record") {
      const input = parseStatement(
        body,
        principal,
        principal.permissions.includes(PERM_VERIFY),
        ctx.now,
      );
      const statement = await deps.service.recordStatement(input, ctx);
      sendJson(res, { statusCode: 201, body: { statement } });
    } else if (match.kind === "raise") {
      const challenge = await deps.service.raiseChallenge(parseRaiseChallenge(body), ctx);
      sendJson(res, { statusCode: 201, body: { challenge } });
    } else {
      const challenge = await deps.service.resolveChallenge(
        match.challengeId,
        parseResolveChallenge(body),
        ctx,
      );
      sendJson(res, { statusCode: 200, body: { challenge } });
    }
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      sendJson(res, { statusCode: 413, body: { error: error.message } });
    } else if (error instanceof BadRequestError) {
      sendJson(res, { statusCode: 400, body: { error: error.message } });
    } else if (error instanceof TrustServiceError) {
      sendJson(res, {
        statusCode: statusForTrustServiceError(error.message),
        body: { error: error.message },
      });
    } else {
      sendJson(res, {
        statusCode: 500,
        body: { error: "Internal server error" },
      });
    }
  }
  return true;
}
