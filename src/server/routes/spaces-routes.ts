/**
 * @server/routes — Space seller proposal submission API (SELL-FLOW-02).
 *
 * Restores the session work lost before a055b8e (V1.3):
 * `POST /api/spaces/:spaceId/proposals` creates a vendor proposal Draft via
 * `ProposalService.createDraft` (review/approval stays in Portfolio).
 *
 * Auth: an authenticated shell user is required (guest → 401). The path
 * `spaceId` is the owning space; the caller must submit for a space context
 * they operate in — full membership checks belong to Spaces (see backlog).
 */

import type * as http from "node:http";
import type { URL } from "node:url";

export interface ProposalDraftResult {
  id: string;
  spaceId: string;
  status: string;
}

export interface ProposalDraftService {
  createDraft(
    spaceId: string,
    proposerUserId: string,
    input: {
      suggestedReference: string;
      type: "Product" | "Service" | "DigitalProduct" | "Experience";
      content?: Record<string, unknown>;
      classification?: Record<string, unknown>;
      characteristics?: Record<string, unknown>;
      features?: Record<string, unknown>;
      variants?: Record<string, unknown>;
      media?: Record<string, unknown>;
      translations?: Record<string, unknown>;
    },
    tenantId: string,
  ): Promise<ProposalDraftResult>;
}

export interface SpacesProposalRouteDeps {
  /** Authenticated shell user id (`guest`/empty → 401). */
  currentUserId?: string;
  proposalService?: ProposalDraftService;
}

const PATH_RE = /^\/api\/spaces\/([^/]+)\/proposals$/;
const ALLOWED_TYPES = ["Product", "Service", "DigitalProduct", "Experience"] as const;

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk.toString();
    });
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });
}

/**
 * Browser forms post urlencoded; API clients post JSON. Both map onto the
 * same proposal input. Form fields: name, reference, type, price (major
 * units), currency, stock (optional integer → characteristics.stockAllocation).
 */
function parseBody(raw: string, contentType: string): Record<string, unknown> {
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(raw);
    const out: Record<string, unknown> = {};
    for (const key of ["name", "reference", "type", "price", "currency", "stock"]) {
      const value = params.get(key);
      if (value !== null) out[key] = value;
    }
    return out;
  }
  return JSON.parse(raw) as Record<string, unknown>;
}

function wantsHtml(req: http.IncomingMessage): boolean {
  return (req.headers.accept ?? "").includes("text/html");
}

function redirect(res: http.ServerResponse, location: string): void {
  res.writeHead(303, { Location: location });
  res.end();
}

function json(res: http.ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

export async function handleSpacesProposalRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: SpacesProposalRouteDeps = {},
): Promise<boolean> {
  const match = PATH_RE.exec(parsedUrl.pathname);
  if (!match) {
    return false;
  }
  const spaceId = (match[1] ?? "").trim();
  if (!spaceId) {
    return false;
  }

  if (req.method !== "POST") {
    json(res, 405, { error: "Method not allowed, use POST with a JSON proposal body." });
    return true;
  }

  const userId = (deps.currentUserId ?? "").trim();
  if (!userId || userId === "guest") {
    json(res, 401, { error: "Authentication required to submit a vendor proposal." });
    return true;
  }
  if (!deps.proposalService) {
    json(res, 503, { error: "Proposal service unavailable." });
    return true;
  }

  let body: Record<string, unknown>;
  try {
    body = parseBody(await readBody(req), req.headers["content-type"] ?? "");
  } catch {
    json(res, 400, { error: "Malformed body (JSON or urlencoded expected)." });
    return true;
  }

  // JSON shape: { suggestedReference, type, content, ... }.
  // Form shape: { reference, name, type, price, currency, stock }.
  const suggestedReference = (
    typeof body.suggestedReference === "string"
      ? body.suggestedReference
      : typeof body.reference === "string"
        ? body.reference
        : ""
  ).trim();
  const type = typeof body.type === "string" ? body.type : "";
  const fail = (statusCode: number, code: string, error: string): true => {
    if (wantsHtml(req)) {
      redirect(res, `/spaces?view=sell&space=${encodeURIComponent(spaceId)}&error=${code}`);
      return true;
    }
    json(res, statusCode, { error });
    return true;
  };
  if (!suggestedReference) {
    return fail(400, "missing_reference", "Body requires 'suggestedReference' (non-empty string).");
  }
  if (!(ALLOWED_TYPES as readonly string[]).includes(type)) {
    return fail(400, "bad_type", `Body requires 'type' in ${ALLOWED_TYPES.join(", ")}.`);
  }

  const recordOf = (value: unknown): Record<string, unknown> =>
    value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};

  // Form price: decimal major units → cents. JSON callers pass commercialTerms directly.
  let commercialTerms = recordOf(body.commercialTerms);
  const characteristics = recordOf(body.characteristics);
  if (body.price !== undefined || body.name !== undefined || body.stock !== undefined) {
    const price = typeof body.price === "string" && body.price.trim() !== "" ? Number(body.price) : NaN;
    if (body.price !== undefined && !(Number.isFinite(price) && price > 0)) {
      return fail(400, "bad_price", "Field 'price' must be a positive number.");
    }
    const currency =
      typeof body.currency === "string" && body.currency.trim() !== "" ? body.currency.trim() : "EUR";
    const contentName = typeof body.name === "string" ? body.name.trim() : "";
    // Commercial terms live inside content (ProposalService convention:
    // content.commercialTerms), not as a sibling field.
    commercialTerms = {
      ...(Number.isFinite(price) ? { priceInCents: Math.round(price * 100), currency } : {}),
      ...commercialTerms,
    };
    const content = {
      ...(contentName ? { fr: { name: contentName } } : {}),
      ...recordOf(body.content),
      ...(Object.keys(commercialTerms).length > 0 ? { commercialTerms } : {}),
    };
    if (body.stock !== undefined && String(body.stock).trim() !== "") {
      const stock = Number(body.stock);
      if (!Number.isInteger(stock) || stock < 0) {
        return fail(400, "bad_stock", "Field 'stock' must be a non-negative integer.");
      }
      characteristics.stockAllocation = stock;
    }
    body = { ...body, content, characteristics };
  }

  try {
    const draft = await deps.proposalService.createDraft(spaceId, userId, {
      suggestedReference,
      type: type as (typeof ALLOWED_TYPES)[number],
      content: recordOf(body.content),
      classification: recordOf(body.classification),
      characteristics: recordOf(body.characteristics),
      features: recordOf(body.features),
      variants: recordOf(body.variants),
      media: recordOf(body.media),
      translations: recordOf(body.translations),
    }, spaceId);
    if (wantsHtml(req)) {
      redirect(res, `/spaces?view=sell&space=${encodeURIComponent(spaceId)}&submitted=${encodeURIComponent(draft.id)}`);
      return true;
    }
    json(res, 201, { id: draft.id, spaceId: draft.spaceId, status: draft.status });
    return true;
  } catch (err) {
    json(res, 500, { error: err instanceof Error ? err.message : "Proposal submission failed." });
    return true;
  }
}

// ─── Space creation (POST /api/spaces) ──────────────────────────────────────// Powers the "Créer un Space" flow: a live browser form posts urlencoded
// fields, API clients post JSON. The owner is ALWAYS the session user — a
// body-supplied ownerId is ignored so nobody can create a space for someone
// else. HTML submissions get a 303 to the new profile; JSON gets 201.

export const SPACE_TEMPLATES = [
  "business",
  "store",
  "creator",
  "education",
  "organization",
  "project",
  "community",
  "institution",
  "association",
  "beach",
  "medical",
  "government",
  "custom",
] as const;
export type SpaceCreationTemplate = (typeof SPACE_TEMPLATES)[number];

/** Narrow port implemented by the Spaces domain service (composition root). */
export interface SpaceCreationService {
  createSpaceFromTemplate(
    name: string,
    template: SpaceCreationTemplate,
    ownerId: string,
    tenantId: string,
    customDomain?: string,
    subscriptionPlan?: "free" | "pro" | "enterprise",
    metadata?: unknown,
    customSlug?: string,
  ): Promise<{ id: string; name: string; slug: string }>;
}

export interface SpacesCreateRouteDeps {
  /** Session user id (`guest`/empty → 401). */
  currentUserId?: string;
  /** Server-resolved tenant (never a client-supplied header). */
  tenantId?: string;
  spaceService?: SpaceCreationService;
}

const CREATE_PATH = "/api/spaces";

function parseCreateBody(
  raw: string,
  contentType: string,
): Record<string, unknown> {
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(raw);
    const out: Record<string, unknown> = {};
    for (const key of ["name", "slug", "template"]) {
      const value = params.get(key);
      if (value !== null) out[key] = value;
    }
    return out;
  }
  return JSON.parse(raw) as Record<string, unknown>;
}

export async function handleSpacesCreateRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: SpacesCreateRouteDeps = {},
): Promise<boolean> {
  if (parsedUrl.pathname !== CREATE_PATH) {
    return false;
  }

  if (req.method !== "POST") {
    // GET /api/spaces : liste de supervision gardée, déléguée au routeur
    // du BAC (entrée dispatcher 6f) — ce handler ne traite que la création.
    if (req.method === "GET") {
      return false;
    }
    json(res, 405, { error: "Method not allowed, use POST to create a space." });
    return true;
  }

  const userId = (deps.currentUserId ?? "").trim();
  if (!userId || userId === "guest") {
    if (wantsHtml(req)) {
      redirect(
        res,
        `/login?next=${encodeURIComponent("/spaces?view=new")}`,
      );
      return true;
    }
    json(res, 401, { error: "Authentication required to create a space." });
    return true;
  }

  if (!deps.spaceService) {
    json(res, 503, { error: "Space service unavailable." });
    return true;
  }

  let body: Record<string, unknown>;
  try {
    body = parseCreateBody(await readBody(req), req.headers["content-type"] ?? "");
  } catch {
    json(res, 400, { error: "Malformed body (JSON or urlencoded expected)." });
    return true;
  }

  const fail = (statusCode: number, code: string, error: string): true => {
    if (wantsHtml(req)) {
      redirect(res, `/spaces?view=new&error=${code}`);
      return true;
    }
    json(res, statusCode, { error, code });
    return true;
  };

  const name = (typeof body.name === "string" ? body.name : "").trim();
  if (name.length < 2 || name.length > 80) {
    return fail(400, "bad_name", "Field 'name' must be 2 to 80 characters.");
  }

  const template =
    typeof body.template === "string" && body.template.trim() !== ""
      ? body.template.trim()
      : "business";
  if (!(SPACE_TEMPLATES as readonly string[]).includes(template)) {
    return fail(400, "bad_template", `Field 'template' must be one of ${SPACE_TEMPLATES.join(", ")}.`);
  }

  const slug = (typeof body.slug === "string" ? body.slug : "").trim();
  if (slug !== "" && !/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(slug)) {
    return fail(
      400,
      "bad_slug",
      "Field 'slug' must be 2 to 64 lowercase letters, digits or dashes, starting and ending with a letter or digit.",
    );
  }

  try {
    const space = await deps.spaceService.createSpaceFromTemplate(
      name,
      template as SpaceCreationTemplate,
      userId,
      deps.tenantId ?? "default",
      undefined,
      "free",
      undefined,
      slug || undefined,
    );
    if (wantsHtml(req)) {
      redirect(
        res,
        `/spaces?view=profile&space=${encodeURIComponent(space.id)}&created=1`,
      );
      return true;
    }
    json(res, 201, { id: space.id, name: space.name, slug: space.slug });
    return true;
  } catch (err) {
    // The domain raises a named error for slug/domain collisions; anything
    // else is an infrastructure failure and must not masquerade as a conflict.
    if (err instanceof Error && err.name === "SpaceSlugConflictError") {
      return fail(409, "duplicate_slug", err.message);
    }
    json(res, 500, {
      error: err instanceof Error ? err.message : "Space creation failed.",
    });
    return true;
  }
}

// ─── Space profile update (POST /api/spaces/:spaceId/profile) ───────────────
// Editable identity: name, category, custom domain. The slug (stable public
// route key) and the subscription plan (entitlement) are deliberately absent
// from the patch, so even a crafted body cannot rewrite them.

/** Projection minimale du Space, suffisante pour autoriser l'écriture. */
export interface SpaceProfileSubject {
  readonly id: string;
  readonly ownerId: string;
  readonly team: ReadonlyArray<{ readonly userId: string; readonly role: string }>;
}

/** Narrow port implemented by the Spaces domain (composition root adapter). */
export interface SpaceProfileService {
  getSpaceAsync(spaceId: string): Promise<SpaceProfileSubject | undefined>;
  updateSpaceProfile(
    spaceId: string,
    patch: { name?: string; category?: string; customDomain?: string | null },
  ): Promise<{ id: string; name: string; slug: string }>;
}

export interface SpacesProfileRouteDeps {
  /** Session user; `guest`/empty → 401 (HTML → login redirect). */
  currentUser?: {
    readonly id: string;
    readonly roles?: readonly string[];
    readonly permissions?: readonly string[];
  };
  spaceService?: SpaceProfileService;
  /** Autorisation centralisée dans le domaine (`isSpaceManager`). */
  canManage?: (
    space: SpaceProfileSubject,
    viewer: {
      readonly userId: string;
      readonly roles?: readonly string[];
      readonly permissions?: readonly string[];
    },
  ) => boolean;
}

const PROFILE_PATH_RE = /^\/api\/spaces\/([^/]+)\/profile$/;

function parseProfileBody(
  raw: string,
  contentType: string,
): Record<string, unknown> {
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(raw);
    const out: Record<string, unknown> = {};
    for (const key of ["name", "category", "customDomain"]) {
      const value = params.get(key);
      if (value !== null) out[key] = value;
    }
    return out;
  }
  return JSON.parse(raw) as Record<string, unknown>;
}

export async function handleSpacesProfileRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: SpacesProfileRouteDeps = {},
): Promise<boolean> {
  const match = PROFILE_PATH_RE.exec(parsedUrl.pathname);
  if (!match) return false;
  const spaceId = (match[1] ?? "").trim();
  if (!spaceId) return false;

  const settingsPath = `/spaces?view=dashboard&page=settings&space=${encodeURIComponent(spaceId)}`;
  const fail = (statusCode: number, code: string, error: string): true => {
    if (wantsHtml(req)) {
      redirect(res, `${settingsPath}&error=${encodeURIComponent(code)}`);
      return true;
    }
    json(res, statusCode, { error, code });
    return true;
  };

  if (req.method !== "POST") {
    json(res, 405, { error: "Method not allowed, use POST to update a profile." });
    return true;
  }

  const userId = (deps.currentUser?.id ?? "").trim();
  if (!userId || userId === "guest") {
    if (wantsHtml(req)) {
      redirect(
        res,
        `/login?next=${encodeURIComponent(`${settingsPath}`)}`,
      );
      return true;
    }
    json(res, 401, { error: "Authentication required to update a space." });
    return true;
  }

  const spaceService = deps.spaceService;
  const canManage = deps.canManage;
  if (!spaceService || !canManage) {
    json(res, 503, { error: "Space service unavailable." });
    return true;
  }

  const space = await spaceService.getSpaceAsync(spaceId);
  if (!space) {
    return fail(404, "not_found", "Space not found.");
  }

  const viewer = {
    userId,
    roles: deps.currentUser?.roles ?? [],
    permissions: deps.currentUser?.permissions ?? [],
  };
  if (!canManage(space, viewer)) {
    return fail(403, "forbidden", "Your role cannot manage this space.");
  }

  let body: Record<string, unknown>;
  try {
    body = parseProfileBody(await readBody(req), req.headers["content-type"] ?? "");
  } catch {
    return fail(400, "bad_body", "Malformed body (JSON or urlencoded expected).");
  }

  const patch: {
    name?: string;
    category?: string;
    customDomain?: string | null;
  } = {};
  if (body.name !== undefined) {
    if (typeof body.name !== "string") {
      return fail(400, "bad_name", "Field 'name' must be a string.");
    }
    patch.name = body.name;
  }
  if (body.category !== undefined) {
    if (typeof body.category !== "string") {
      return fail(400, "bad_category", "Field 'category' must be a string.");
    }
    patch.category = body.category;
  }
  if (body.customDomain !== undefined) {
    if (body.customDomain !== null && typeof body.customDomain !== "string") {
      return fail(400, "bad_domain", "Field 'customDomain' must be a string or null.");
    }
    patch.customDomain = body.customDomain as string | null;
  }
  if (
    patch.name === undefined &&
    patch.category === undefined &&
    patch.customDomain === undefined
  ) {
    return fail(400, "empty_patch", "Nothing to update: send name, category or customDomain.");
  }

  try {
    const updated = await spaceService.updateSpaceProfile(spaceId, patch);
    if (wantsHtml(req)) {
      redirect(res, `${settingsPath}&saved=1`);
      return true;
    }
    json(res, 200, { id: updated.id, name: updated.name, slug: updated.slug });
    return true;
  } catch (err) {
    if (err instanceof Error && err.name === "SpaceProfileError") {
      const code = (err as Error & { code?: string }).code ?? "invalid";
      return fail(400, code, err.message);
    }
    json(res, 500, {
      error: err instanceof Error ? err.message : "Space update failed.",
    });
    return true;
  }
}

// ─── Space module toggle (POST /api/spaces/:spaceId/capabilities) ───────────
// Bascule d'un module du Space depuis le dashboard (formulaire) ou en JSON.
// L'autorisation est revérifiée ici (tenant de session + gestionnaire via la
// règle domaine) avant délégation au toggle persisté du BAC ; l'action
// explicite `enabled` est requise sur cette route (le bouton l'envoie
// toujours). La surface JSON `/api/spaces/capabilities` (capability
// `spaces.module.toggle`) reste l'équivalent API machine.

/** Projection minimale pour autoriser la bascule (tenant inclus). */
export interface SpaceModuleSubject {
  readonly id: string;
  readonly tenantId: string;
  readonly ownerId: string;
  readonly team: ReadonlyArray<{ readonly userId: string; readonly role: string }>;
}

/** Narrow port implemented by the Spaces domain (composition root adapter). */
export interface SpaceModuleToggleService {
  getSpaceAsync(spaceId: string): Promise<SpaceModuleSubject | undefined>;
  toggleCapability(
    spaceId: string,
    capability: string,
    enabled: boolean,
  ): Promise<{ id: string; enabledCapabilities: readonly string[] }>;
}

export interface SpacesModuleToggleRouteDeps {
  currentUser?: {
    readonly id: string;
    readonly roles?: readonly string[];
    readonly permissions?: readonly string[];
  };
  /** Tenant de session serveur ; un Space d'un autre tenant est refusé. */
  tenantId?: string;
  spaceService?: SpaceModuleToggleService;
  /** Autorisation centralisée dans le domaine (`isSpaceManager`). */
  canManage?: (
    space: SpaceModuleSubject,
    viewer: {
      readonly userId: string;
      readonly roles?: readonly string[];
      readonly permissions?: readonly string[];
    },
  ) => boolean;
}

const MODULES_PATH_RE = /^\/api\/spaces\/([^/]+)\/capabilities$/;

function parseModuleBody(
  raw: string,
  contentType: string,
): Record<string, unknown> {
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(raw);
    const out: Record<string, unknown> = {};
    for (const key of ["capability", "enabled"]) {
      const value = params.get(key);
      if (value !== null) out[key] = value;
    }
    return out;
  }
  return JSON.parse(raw) as Record<string, unknown>;
}

export async function handleSpacesModuleToggleRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: SpacesModuleToggleRouteDeps = {},
): Promise<boolean> {
  const match = MODULES_PATH_RE.exec(parsedUrl.pathname);
  if (!match) return false;
  const spaceId = (match[1] ?? "").trim();
  if (!spaceId) return false;

  const modulesPath = `/spaces?view=dashboard&page=modules&space=${encodeURIComponent(spaceId)}`;
  const fail = (statusCode: number, code: string, error: string): true => {
    if (wantsHtml(req)) {
      redirect(res, `${modulesPath}&error=${encodeURIComponent(code)}`);
      return true;
    }
    json(res, statusCode, { error, code });
    return true;
  };

  if (req.method !== "POST") {
    json(res, 405, { error: "Method not allowed, use POST to toggle a module." });
    return true;
  }

  const userId = (deps.currentUser?.id ?? "").trim();
  if (!userId || userId === "guest") {
    if (wantsHtml(req)) {
      redirect(res, `/login?next=${encodeURIComponent(modulesPath)}`);
      return true;
    }
    json(res, 401, { error: "Authentication required to toggle a space module." });
    return true;
  }

  const spaceService = deps.spaceService;
  const canManage = deps.canManage;
  if (!spaceService || !canManage) {
    json(res, 503, { error: "Space service unavailable." });
    return true;
  }

  const space = await spaceService.getSpaceAsync(spaceId);
  if (!space) {
    return fail(404, "not_found", "Space not found.");
  }
  const sessionTenant = (deps.tenantId ?? "").trim();
  if (sessionTenant !== "" && space.tenantId !== sessionTenant) {
    return fail(403, "forbidden", "Your role cannot manage this space.");
  }

  const viewer = {
    userId,
    roles: deps.currentUser?.roles ?? [],
    permissions: deps.currentUser?.permissions ?? [],
  };
  if (!canManage(space, viewer)) {
    return fail(403, "forbidden", "Your role cannot manage this space.");
  }

  let body: Record<string, unknown>;
  try {
    body = parseModuleBody(await readBody(req), req.headers["content-type"] ?? "");
  } catch {
    return fail(400, "bad_body", "Malformed body (JSON or urlencoded expected).");
  }

  const capability =
    typeof body.capability === "string" ? body.capability.trim() : "";
  if (capability.length === 0) {
    return fail(400, "invalid_capability", "Field 'capability' is required.");
  }
  const enabledRaw = body.enabled;
  const enabled =
    enabledRaw === true || enabledRaw === "true"
      ? true
      : enabledRaw === false || enabledRaw === "false"
        ? false
        : undefined;
  if (enabled === undefined) {
    return fail(400, "invalid_enabled", "Field 'enabled' must be a boolean.");
  }

  try {
    const updated = await spaceService.toggleCapability(spaceId, capability, enabled);
    if (wantsHtml(req)) {
      redirect(res, `${modulesPath}&saved=1`);
      return true;
    }
    json(res, 200, { id: updated.id, enabledCapabilities: updated.enabledCapabilities });
    return true;
  } catch (err) {
    // Registre gouverné (use-case) : un Feature ID hors catalogue est une
    // entrée invalide (400), pas une panne interne. Pattern `err.name`
    // déjà utilisé dans ce fichier pour les erreurs typées du domaine.
    if (err instanceof Error && err.name === "UnknownSpaceCapabilityError") {
      return fail(400, "invalid_capability", err.message);
    }
    json(res, 500, {
      error: err instanceof Error ? err.message : "Module toggle failed.",
    });
    return true;
  }
}
