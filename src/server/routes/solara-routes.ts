/**
 * @server/routes — Solara API surface.
 *
 * Expose le contrôleur du BAC Solara (monté sur le Router SDK par
 * `src/server/solara-api-wiring.ts`) sous `/api/solara/*` sans importer ses
 * couches internes : le Shell traduit (req, res, parsedUrl, ctx) -> SDK
 * HttpRequest/HttpResponse, même patron que `imperia-routes.ts`.
 *
 * Le principal est construit uniquement depuis le contexte authentifié du
 * serveur — jamais depuis le body ou les paramètres HTTP. Invité
 * (isAuthenticated false) : principal absent, les gardes du contrôleur
 * refusent les écritures (401) ; aucun auteur démo n'est persisté.
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import type { HttpRequest, HttpResponse, Router } from "@mosaix/http";
import type { CapabilityGrant } from "@mosaix/server";
import type { DatabasePort } from "@mosaix/ports-database";
import type { UserProfile } from "../../shell/profiles.js";
import { resolveEffectivePermissions } from "../effective-permissions.js";
import {
  PayloadTooLargeError,
  readLimitedJson,
} from "../utils/safe-body-parser.js";
import {
  buildMediaServices,
  blobKeyFromVariantUrl,
  SOLARA_MEDIA_POLICY,
  type MediaApiServices,
} from "../media-api-wiring.js";
import { MediaServiceError } from "../../../packages/media/src/index.js";
import type { BacActivationService } from "../bac-activation.js";

export interface SolaraRouteDeps {
  currentUser: UserProfile;
  tenantId?: string;
  isAuthenticated?: boolean;
  router: Router;
  /** Injectable pour les tests ; défaut = grants gouvernés du dépôt. */
  loadGrants?: () => Promise<readonly CapabilityGrant[]>;
  /** Base des services média (upload/delete/serving) ; construit depuis `db`. */
  db?: DatabasePort;
  mediaServices?: () => MediaApiServices;
}

/** Upload ceiling: the media policy itself rejects files over 10 MB. */
const MULTIPART_MAX_BYTES = 12 * 1024 * 1024;
const MEDIA_SERVING_PREFIX = "/media/assets/";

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

async function toHttpRequest(
  req: http.IncomingMessage,
  parsedUrl: URL,
  deps: SolaraRouteDeps,
): Promise<HttpRequest> {
  const method = req.method ?? "GET";
  const body =
    method === "GET" || method === "HEAD"
      ? undefined
      : await readLimitedJson(req).catch(() => undefined);

  return {
    method,
    path: parsedUrl.pathname,
    headers: req.headers as Record<string, string>,
    query: Object.fromEntries(parsedUrl.searchParams),
    params: {},
    body,
    // Principal uniquement sur authentification strictement positive ET
    // tenant résolu par le serveur : un état indéterminé ne produit jamais
    // de principal (la demande retombe en lecture anonyme bornée du
    // contrôleur, et les écritures sont refusées par ses gardes).
    principal:
      deps.isAuthenticated === true && deps.tenantId && deps.currentUser
        ? {
            sub: deps.currentUser.id,
            tenantId: deps.tenantId,
            roles: [deps.currentUser.role],
            permissions: await resolveEffectivePermissions(deps),
          }
        : undefined,
  };
}

/**
 * Dispatches one `/api/solara/*` request to the BAC's mounted Router.
 * Returns `false` when the path is not an API path so the registry can
 * continue with the next handler (SSR pages `/solara` stay with the
 * descriptor).
 */
export async function handleSolaraRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: SolaraRouteDeps,
): Promise<boolean> {
  if (!parsedUrl.pathname.startsWith("/api/solara/")) {
    return false;
  }

  // Média du composer (lot MEDIA-2) : body multipart brut, jamais traduit
  // en JSON — intercepté avant `toHttpRequest` (qui lit du JSON borné).
  const mediaMatch = matchSolaraMediaRoute(
    req.method ?? "GET",
    parsedUrl.pathname,
  );
  if (mediaMatch) {
    await handleSolaraMediaRoute(req, res, mediaMatch, deps);
    return true;
  }

  const httpReq = await toHttpRequest(req, parsedUrl, deps);
  const response = await deps.router.handle(httpReq);
  sendJson(res, response);
  return true;
}

// ---------------------------------------------------------------------------
// Média du composer Solara (ADR-0055 lot MEDIA-2) : upload multipart borné,
// suppression propriétaire, serving gaté — le service `@mosaix/media`
// générique reste seul détenteur des métadonnées et des blobs ; aucune clé
// de stockage n'est jamais acceptée depuis le client.
// ---------------------------------------------------------------------------

type SolaraMediaRouteMatch =
  | { kind: "upload" }
  | { kind: "delete"; assetId: string };

function isSafeMediaSegment(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) && !value.includes("..");
}

function matchSolaraMediaRoute(
  method: string,
  pathname: string,
): SolaraMediaRouteMatch | null {
  const verb = method.toUpperCase();
  if (verb === "POST" && pathname === "/api/solara/media/upload") {
    return { kind: "upload" };
  }
  if (verb === "DELETE") {
    const match = /^\/api\/solara\/media\/([^/]+)$/.exec(pathname);
    if (match) {
      try {
        const assetId = decodeURIComponent(match[1]!);
        if (isSafeMediaSegment(assetId)) return { kind: "delete", assetId };
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Lecture brute bornée (avant allocation au-delà du plafond) : 413 si dépassé. */
async function readRawLimitedBody(
  req: http.IncomingMessage,
  maxBytes: number,
): Promise<Buffer> {
  const declared = Number.parseInt(req.headers["content-length"] ?? "", 10);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new PayloadTooLargeError(
      `Declared Content-Length (${declared} bytes) exceeds limit (${maxBytes} bytes).`,
    );
  }
  const chunks: Buffer[] = [];
  let received = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    received += buffer.length;
    if (received > maxBytes) {
      throw new PayloadTooLargeError(
        `Payload stream exceeded maximum allowed size of ${maxBytes} bytes.`,
      );
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

function mimeFromFilename(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "avif":
      return "image/avif";
    case "mp4":
      return "video/mp4";
    case "webm":
      return "video/webm";
    case "pdf":
      return "application/pdf";
    default:
      return "application/octet-stream";
  }
}

/** Extrait la pièce `file` d'un body multipart (binaire-sûr, borné par l'appelant). */
function parseMultipartFile(
  raw: Buffer,
  contentType: string,
): { buffer: Buffer; mime: string; filename: string } | null {
  const boundaryMatch = /boundary=([^;]+)/.exec(contentType);
  if (!boundaryMatch) return null;
  const boundary = boundaryMatch[1]!.trim().replace(/^"|"$/g, "");
  if (!boundary) return null;
  const delimiter = Buffer.from(`--${boundary}`);
  let cursor = raw.indexOf(delimiter);
  while (cursor !== -1) {
    const partStart = cursor + delimiter.length;
    if (raw[partStart] === 0x2d && raw[partStart + 1] === 0x2d) break;
    const headerEnd = raw.indexOf("\r\n\r\n", partStart);
    if (headerEnd === -1) return null;
    const headers = raw.subarray(partStart, headerEnd).toString("latin1");
    const contentStart = headerEnd + 4;
    const next = raw.indexOf(delimiter, contentStart);
    if (next === -1) return null;
    let contentEnd = next;
    if (
      contentEnd >= 2 &&
      raw[contentEnd - 2] === 0x0d &&
      raw[contentEnd - 1] === 0x0a
    ) {
      contentEnd -= 2;
    }
    if (/name="file"/.test(headers)) {
      const filename =
        /filename="([^"]*)"/.exec(headers)?.[1] ?? "upload";
      const mimeHeader = /content-type:\s*([^\r\n]+)/i.exec(headers)?.[1];
      const mime =
        mimeHeader?.split(";")[0]?.trim() || mimeFromFilename(filename);
      return {
        buffer: Buffer.from(raw.subarray(contentStart, contentEnd)),
        mime,
        filename,
      };
    }
    cursor = next;
  }
  return null;
}

function mediaErrorStatus(message: string): number {
  if (message.includes("is not allowed by policy")) return 415;
  if (
    message.includes("exceeds maxBytesPerAsset") ||
    message.includes("quota")
  ) {
    return 413;
  }
  return 400;
}

async function handleSolaraMediaRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  match: SolaraMediaRouteMatch,
  deps: SolaraRouteDeps,
): Promise<void> {
  // Principal strict : authentification positive ET tenant serveur résolu.
  if (!(deps.isAuthenticated === true && deps.tenantId && deps.currentUser)) {
    sendJson(res, {
      statusCode: 401,
      body: { error: "Authentication required" },
    });
    return;
  }
  const services =
    deps.mediaServices?.() ??
    (deps.db ? buildMediaServices(deps.db) : undefined);
  if (!services) {
    sendJson(res, { statusCode: 404, body: { error: "Not found" } });
    return;
  }
  const principalId = deps.currentUser.id;
  const tenantId = deps.tenantId;
  const ownerSubject = {
    namespace: "citadelle",
    type: "user",
    id: principalId,
  };
  const actor = {
    id: principalId,
    tenantId,
    subject: ownerSubject,
    now: new Date(),
  };

  if (match.kind === "upload") {
    const contentType = req.headers["content-type"] ?? "";
    if (!contentType.startsWith("multipart/form-data")) {
      sendJson(res, {
        statusCode: 400,
        body: { error: "Expected multipart/form-data content type" },
      });
      return;
    }
    let raw: Buffer;
    try {
      raw = await readRawLimitedBody(req, MULTIPART_MAX_BYTES);
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        sendJson(res, { statusCode: 413, body: { error: error.message } });
        return;
      }
      throw error;
    }
    const file = parseMultipartFile(raw, contentType);
    if (!file) {
      sendJson(res, {
        statusCode: 400,
        body: { error: 'Field "file" is required' },
      });
      return;
    }
    try {
      const asset = await services.service.upload(
        {
          ownerSubject,
          tenantId,
          mime: file.mime,
          buffer: file.buffer,
          filename: file.filename,
          source: "solara-composer",
          // Politique Solara : visibilité de l'asset = post public du feed.
          visibility: "public",
        },
        actor,
        SOLARA_MEDIA_POLICY,
      );
      const urls: Record<string, string> = {};
      for (const variant of asset.variants) {
        const resolved = await services.service.resolveUrl(
          asset.id,
          variant.role,
          actor,
        );
        if (resolved) {
          urls[variant.role] = `${MEDIA_SERVING_PREFIX}${asset.id}/${variant.role}`;
        }
      }
      sendJson(res, { statusCode: 201, body: { assetId: asset.id, urls } });
    } catch (error) {
      if (error instanceof MediaServiceError) {
        sendJson(res, {
          statusCode: mediaErrorStatus(error.message),
          body: { error: error.message },
        });
        return;
      }
      throw error;
    }
    return;
  }

  try {
    await services.service.delete(match.assetId, actor, tenantId);
    res.writeHead(204);
    res.end();
  } catch (error) {
    if (error instanceof MediaServiceError) {
      const status = error.message.includes("not found")
        ? 404
        : error.message.includes("tenant mismatch")
          ? 404
          : error.message.includes("not the owner")
            ? 403
            : 400;
      sendJson(res, { statusCode: status, body: { error: error.message } });
      return;
    }
    throw error;
  }
}

export interface SolaraMediaServingDeps {
  db?: DatabasePort;
  mediaServices?: () => MediaApiServices;
  currentUser: UserProfile;
  tenantId?: string;
  isAuthenticated?: boolean;
  /**
   * M-006 T1 Lot B : gate d'activation — Solara désactivé => serving en
   * 404 avant tout accès au store. Optionnel : absent = historique.
   * Le dispatcher applique déjà ce garde en wrapper du handler système
   * enregistré ; celui-ci couvre l'appel direct du handler.
   */
  bacActivation?: BacActivationService;
}

function mimeForVariantFormat(format: string): string | undefined {
  switch (format.toLowerCase()) {
    case "webp":
      return "image/webp";
    case "png":
      return "image/png";
    case "jpeg":
    case "jpg":
      return "image/jpeg";
    case "avif":
      return "image/avif";
    case "gif":
      return "image/gif";
    case "mp4":
      return "video/mp4";
    case "webm":
      return "video/webm";
    case "pdf":
      return "application/pdf";
    default:
      return undefined;
  }
}

function sendMediaNotFound(res: http.ServerResponse): void {
  sendJson(res, { statusCode: 404, body: { error: "Not found" } });
}

/**
 * Serving gaté `GET /media/assets/{assetId}/{role}` : métadonnées lues via
 * le service (jamais de chemin blob client), rôle validé contre les
 * variantes réellement enregistrées, public servi à tous, privé réservé
 * au propriétaire du même tenant (tout autre cas → 404 indistinguishable).
 */
export async function handleSolaraMediaServing(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: SolaraMediaServingDeps,
): Promise<boolean> {
  if ((req.method ?? "GET").toUpperCase() !== "GET") return false;
  const match = /^\/media\/assets\/([^/]+)\/([^/]+)$/.exec(parsedUrl.pathname);
  if (!match) return false;
  let assetId: string;
  let role: string;
  try {
    assetId = decodeURIComponent(match[1]!);
    role = decodeURIComponent(match[2]!);
  } catch {
    sendMediaNotFound(res);
    return true;
  }
  if (!isSafeMediaSegment(assetId) || !isSafeMediaSegment(role)) {
    sendMediaNotFound(res);
    return true;
  }
  // M-006 T1 Lot B : Solara désactivé => 404 indistinguishable, avant
  // tout accès aux métadonnées/blobs (lecture fail-closed du gate).
  if (deps.bacActivation) {
    let solaraEnabled: boolean;
    try {
      solaraEnabled = deps.bacActivation.isEnabled("solara") === true;
    } catch {
      solaraEnabled = false;
    }
    if (!solaraEnabled) {
      sendMediaNotFound(res);
      return true;
    }
  }
  const services =
    deps.mediaServices?.() ??
    (deps.db ? buildMediaServices(deps.db) : undefined);
  if (!services) {
    sendMediaNotFound(res);
    return true;
  }
  const asset = await services.service.getAsset(assetId).catch(() => null);
  if (!asset) {
    sendMediaNotFound(res);
    return true;
  }
  const variant = asset.variants.find((v) => v.role === role);
  if (!variant) {
    sendMediaNotFound(res);
    return true;
  }
  if (asset.visibility === "private") {
    const authorized =
      deps.isAuthenticated === true &&
      deps.tenantId === asset.tenantId &&
      deps.currentUser?.id === asset.ownerSubject.id;
    if (!authorized) {
      sendMediaNotFound(res);
      return true;
    }
  }
  const bytes = await services.blobStore
    .get(blobKeyFromVariantUrl(variant.url, services.urlBase))
    .catch(() => null);
  if (!bytes) {
    sendMediaNotFound(res);
    return true;
  }
  res.writeHead(200, {
    "Content-Type": mimeForVariantFormat(variant.format) ?? asset.mime,
    "Content-Length": bytes.length,
    "Cache-Control":
      asset.visibility === "public"
        ? "public, max-age=31536000, immutable"
        : "private, no-store",
  });
  res.end(bytes);
  return true;
}
