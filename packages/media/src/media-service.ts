/**
 * @mosaix/media — service applicatif média générique (ADR-0055, lot 1).
 *
 * Cycle de vie synchrone : validation par politique -> génération des
 * variantes déclarées via le port image-processing -> persistance des
 * blobs -> métadonnées écrites en dernier. Tout échec intermédiaire
 * nettoie les blobs écrits : aucun asset visible à moitié.
 *
 * Discipline d'autorisation : propriétaire ET tenant, toujours dérivés
 * du contexte acteur explicite fourni par l'appelant serveur, jamais du
 * seul payload (voir `MediaActor` dans `media-types.ts`). Aucune
 * connaissance métier (ni vendables, ni posts) dans ce service.
 *
 * Extension différée : aucun port `MediaJobQueue` dans ce lot — le
 * traitement asynchrone ne sera introduit que sur preuve mesurée
 * (ADR-0055 §5), jamais par anticipation.
 */

import { randomUUID } from "node:crypto";

import type { ActorReference } from "@mosaix/contracts";

import type {
  MediaBlobStore,
  MediaImageProcessingPort,
  MediaMetadataStore,
} from "./media-ports.js";
import {
  createMediaBlobStore,
  createMediaMetadataStore,
} from "./media-store.js";
import type {
  MediaActor,
  MediaAsset,
  MediaCustomVariantDefinition,
  MediaGalleryProcessingOptions,
  MediaListOptions,
  MediaPolicy,
  MediaProcessedImage,
  MediaUploadInput,
  MediaVariant,
  MediaVariantRole,
} from "./media-types.js";
import { MediaServiceError } from "./media-types.js";

/**
 * Options galerie par défaut : valeurs techniques alignées sur
 * `DEFAULT_GALLERY_OPTIONS` d'`@mosaix/image-processing`. Déclarées ici
 * plutôt qu'importées en valeur : l'index du package image-processing
 * lie `sharp` au chargement, et ce service ne doit coupler sa surface
 * qu'au port injecté (import type). Aucun transform n'est dupliqué.
 */
export const MEDIA_DEFAULT_GALLERY_OPTIONS: MediaGalleryProcessingOptions = {
  thumbnail: { maxDimension: 300, format: "webp", quality: 80 },
  variants: [
    { suffix: "lg", width: 1200, format: "webp" },
    { suffix: "md", width: 800, format: "webp" },
    { suffix: "sm", width: 400, format: "webp" },
  ],
};

/** Options avatar par défaut : alignées sur `DEFAULT_AVATAR_OPTIONS` d'`@mosaix/image-processing`. */
export const MEDIA_DEFAULT_AVATAR_OPTIONS = {
  size: 200,
  format: "webp",
  quality: 80,
} as const;

/** Options couverture par défaut : alignées sur `DEFAULT_COVER_OPTIONS` d'`@mosaix/image-processing`. */
export const MEDIA_DEFAULT_COVER_OPTIONS = {
  width: 1200,
  height: 400,
  format: "webp",
  quality: 80,
} as const;

/**
 * Dépendances du service : les deux ports propres + transforms optionnel
 * et ids injectables. Aucune horloge ici : `now` est injecté par
 * opération via `MediaActor.now` (discipline Trust, ADR-0051) — le
 * service ne lit jamais d'horloge interne cachée.
 */
export interface MediaServiceDeps {
  readonly metadataStore: MediaMetadataStore;
  readonly blobStore: MediaBlobStore;
  readonly imageProcessing?: MediaImageProcessingPort;
  readonly urlBase?: string;
  readonly idGenerator?: () => string;
  /**
   * Préfixes de clés autorisés pour les `storageKey` explicites
   * d'upload (config de confiance du composition root, JAMAIS du
   * payload). Absent/vide = aucun `storageKey` explicite accepté
   * (fail-closed) ; les uploads sans `storageKey` (clé générée interne)
   * restent possibles. Chaque entrée est un chemin relatif validé à la
   * construction (mêmes règles de segments que les clés) ; une entrée
   * avec `/` final est normalisée.
   */
  readonly allowedKeyPrefixes?: readonly string[];
}

/** Service média : mutations asynchrones fail-fast, lecture et résolution en lecture seule. */
export interface MediaService {
  /**
   * Upload complet. Politique absente = refus fail-closed (jamais
   * d'upload illimité implicite) ; quotas owner+tenant vérifiés avant
   * toute écriture ; métadonnées persistées en dernier. Les uploads
   * concurrents du même propriétaire dans le même tenant sont
   * sérialisés par le service : les quotas ne peuvent pas être
   * dépassés en agrégé dans une même instance (atomicité
   * multi-processus = responsabilité de l'adapter persistant).
   * `actor.now` (horodatage injecté) est exigé.
   */
  upload(
    input: MediaUploadInput,
    actor: MediaActor,
    policy?: MediaPolicy,
  ): Promise<MediaAsset>;
  /**
   * Suppression autorisée propriétaire+tenant : tombstone puis
   * suppression des blobs/variantes. Les URLs déjà persistées chez les
   * consommateurs deviennent pendantes (résolution `null`), sans
   * réécriture. Réappelable sur asset déjà tombstoné pour achever un
   * nettoyage de blobs interrompu.
   */
  delete(
    assetId: string,
    actor: MediaActor,
    tenantId: string,
  ): Promise<MediaAsset>;
  /**
   * Résout l'URL servie d'une variante. Public : URL directe. Privé :
   * propriétaire du même tenant uniquement, sinon refus typé explicite.
   * Asset absent/tombstoné ou variante absente : `null`.
   */
  resolveUrl(
    assetId: string,
    variantRole: MediaVariantRole,
    requester?: MediaActor,
  ): Promise<string | null>;
  /** Asset courant (tombstones exclus sauf `includeDeleted`). */
  getAsset(
    assetId: string,
    options?: MediaListOptions,
  ): Promise<MediaAsset | null>;
  /** Assets d'un propriétaire/tenant (tombstones exclus sauf `includeDeleted`). */
  listByOwner(
    ownerSubject: ActorReference,
    tenantId: string,
    options?: MediaListOptions,
  ): Promise<readonly MediaAsset[]>;
}

function isNonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isSameSubject(a: ActorReference, b: ActorReference): boolean {
  return a.namespace === b.namespace && a.type === b.type && a.id === b.id;
}

function validateOwnerSubject(owner: ActorReference, label: string): void {
  if (
    !isNonEmpty(owner?.namespace) ||
    !isNonEmpty(owner?.type) ||
    !isNonEmpty(owner?.id)
  ) {
    throw new MediaServiceError(
      `Media ${label} refused: ownerSubject requires non-empty namespace, type and id`,
    );
  }
}

const SPACE_ROLES: ReadonlySet<string> = new Set(["member", "admin", "owner"]);

function isAuthorizedForOwner(
  actor: MediaActor,
  owner: ActorReference,
): boolean {
  if (!isNonEmpty(actor?.id)) {
    return false;
  }
  if (actor.subject !== undefined && isSameSubject(actor.subject, owner)) {
    return true;
  }
  const membership = actor.spaceMembership;
  if (
    membership !== undefined &&
    SPACE_ROLES.has(membership.role) &&
    isSameSubject(membership.spaceSubject, owner)
  ) {
    return true;
  }
  // Acteur nu `{ id }` : seule la propriété directe d'un sujet `user` le couvre.
  return (
    actor.subject === undefined &&
    owner.type === "user" &&
    actor.id === owner.id
  );
}

function assertActorTenant(
  actor: MediaActor,
  tenantId: string,
  label: string,
): void {
  if (actor.tenantId !== undefined && actor.tenantId !== tenantId) {
    throw new MediaServiceError(
      `Media ${label} refused: actor tenant mismatch (expected ${tenantId})`,
    );
  }
}

function assertAuthorizedForOwner(
  actor: MediaActor,
  owner: ActorReference,
  tenantId: string,
  label: string,
): void {
  assertActorTenant(actor, tenantId, label);
  if (!isAuthorizedForOwner(actor, owner)) {
    throw new MediaServiceError(
      `Media ${label} refused: actor is not the owner ${owner.namespace}/${owner.type}/${owner.id} of tenant ${tenantId}`,
    );
  }
}

/**
 * Horodatage de l'opération, injecté par l'appelant (`MediaActor.now`,
 * discipline Trust) : absent ou invalide = refus typé fail-closed.
 * Aucune horloge interne n'est lue en repli.
 */
function operationNow(actor: MediaActor, label: string): string {
  const now = actor?.now;
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new MediaServiceError(
      `Media ${label} refused: actor.now (operation timestamp) is required and must be a valid Date`,
    );
  }
  return now.toISOString();
}

function assertQuotaValue(value: number | undefined, field: string): void {
  if (
    value !== undefined &&
    (!Number.isFinite(value) || value < 0 || !Number.isInteger(value))
  ) {
    throw new MediaServiceError(
      `Media upload refused: policy.${field} must be a non-negative integer`,
    );
  }
}

function validateCustomDefinition(
  role: string,
  definition: MediaCustomVariantDefinition,
): void {
  const operations = ["resize", "convert", "generateThumbnail"];
  if (!operations.includes(definition.operation)) {
    throw new MediaServiceError(
      `Media upload refused: custom variant ${role} declares unknown operation ${String(definition.operation)}`,
    );
  }
  const declared = {
    resize: definition.resize,
    convert: definition.convert,
    generateThumbnail: definition.generateThumbnail,
  } as const;
  for (const operation of operations as Array<keyof typeof declared>) {
    if (
      operation === definition.operation &&
      declared[operation] === undefined
    ) {
      throw new MediaServiceError(
        `Media upload refused: custom variant ${role} operation ${operation} requires its ${operation} options in policy`,
      );
    }
    if (
      operation !== definition.operation &&
      declared[operation] !== undefined
    ) {
      throw new MediaServiceError(
        `Media upload refused: custom variant ${role} declares ${operation} options for operation ${definition.operation}`,
      );
    }
  }
  if (
    definition.operation === "resize" &&
    definition.resize !== undefined &&
    !(
      definition.resize.width !== undefined ||
      definition.resize.height !== undefined
    )
  ) {
    throw new MediaServiceError(
      `Media upload refused: custom variant ${role} resize requires width or height in policy`,
    );
  }
  if (
    definition.operation === "generateThumbnail" &&
    definition.generateThumbnail !== undefined &&
    !(
      Number.isFinite(definition.generateThumbnail.maxDimension) &&
      definition.generateThumbnail.maxDimension > 0
    )
  ) {
    throw new MediaServiceError(
      `Media upload refused: custom variant ${role} generateThumbnail requires a positive maxDimension in policy`,
    );
  }
}

function resolveVariantRoles(
  input: MediaUploadInput,
  policy: MediaPolicy,
  mime: string,
): readonly MediaVariantRole[] {
  const isImage = mime.startsWith("image/");
  const requested =
    input.variantRoles ??
    policy.defaultVariantRoles ??
    (isImage ? ["gallery"] : []);
  if (!isImage) {
    if (requested.length > 0) {
      throw new MediaServiceError(
        `Media upload refused: variant roles require an image mime, got ${mime}`,
      );
    }
    return [];
  }
  const roles = [...new Set(requested)];
  for (const role of roles) {
    if (!isNonEmpty(role)) {
      throw new MediaServiceError(
        "Media upload refused: variant role must be a non-empty string",
      );
    }
    if (role === "original") {
      throw new MediaServiceError(
        'Media upload refused: variant role "original" is reserved for the source blob',
      );
    }
    if (role !== "gallery" && role !== "avatar" && role !== "cover") {
      const definition = policy.customVariants?.[role];
      if (definition === undefined) {
        throw new MediaServiceError(
          `Media upload refused: custom variant role ${role} is not declared in policy (unbounded custom variants are refused)`,
        );
      }
      validateCustomDefinition(role, definition);
    }
  }
  return roles;
}

function sanitizeSegment(value: string): string {
  const sanitized = value.replace(/[^A-Za-z0-9._-]+/g, "-");
  return sanitized.length > 0 ? sanitized : "-";
}

function formatFromMime(mime: string): string {
  const subtype = mime.split("/")[1]?.split(";")[0] ?? "";
  return sanitizeSegment(subtype.length > 0 ? subtype : "bin");
}

const STORAGE_KEY_SEGMENT = /^[A-Za-z0-9._-]+$/;

/**
 * Valide les segments d'une clé relative (storageKey explicite, préfixe
 * configuré ou clé de variante dérivée) : charset strict par segment,
 * refus de `..`, `.`, segments vides (donc `//`, tête `/` et queue `/`),
 * backslash et chemin absolu. Le confinement racine reste garanti par
 * l'adapter blob ; cette validation refuse avant toute écriture.
 */
function validateStorageKeySegments(key: string, label: string): string[] {
  if (typeof key !== "string" || key.length === 0) {
    throw new MediaServiceError(
      `Media upload refused: ${label} must be a non-empty relative path`,
    );
  }
  if (key.startsWith("/")) {
    throw new MediaServiceError(
      `Media upload refused: ${label} must be relative (leading "/" refused): ${key}`,
    );
  }
  if (key.includes("\\")) {
    throw new MediaServiceError(
      `Media upload refused: ${label} must not contain backslash: ${key}`,
    );
  }
  const segments = key.split("/");
  for (const segment of segments) {
    if (segment.length === 0) {
      throw new MediaServiceError(
        `Media upload refused: ${label} contains an empty segment: ${key}`,
      );
    }
    if (segment === "." || segment === "..") {
      throw new MediaServiceError(
        `Media upload refused: ${label} contains a "${segment}" segment: ${key}`,
      );
    }
    if (!STORAGE_KEY_SEGMENT.test(segment)) {
      throw new MediaServiceError(
        `Media upload refused: ${label} contains an invalid segment "${segment}" (allowed charset [A-Za-z0-9._-]+): ${key}`,
      );
    }
  }
  return segments;
}

function normalizeAllowedKeyPrefixes(
  prefixes: readonly string[] | undefined,
): readonly string[] {
  if (prefixes === undefined) {
    return [];
  }
  if (!Array.isArray(prefixes)) {
    throw new MediaServiceError(
      "Media service refused: allowedKeyPrefixes must be an array of relative key prefixes",
    );
  }
  const normalized: string[] = [];
  for (const raw of prefixes) {
    if (typeof raw !== "string" || raw.trim().length === 0) {
      throw new MediaServiceError(
        "Media service refused: allowedKeyPrefixes entries must be non-empty strings",
      );
    }
    const prefix = raw.replace(/\/+$/, "");
    validateStorageKeySegments(prefix, "allowedKeyPrefixes entry");
    if (!normalized.includes(prefix)) {
      normalized.push(prefix);
    }
  }
  return normalized;
}

/**
 * Autorise un `storageKey` explicite uniquement sous un préfixe
 * configuré (frontière de segment `/` exigée : `vendables-evil/…` ne
 * matche pas le préfixe `vendables`). Aucun préfixe configuré = refus
 * explicite fail-closed.
 */
function assertStorageKeyAllowed(
  storageKey: string,
  allowedKeyPrefixes: readonly string[],
): void {
  validateStorageKeySegments(storageKey, "storageKey");
  if (allowedKeyPrefixes.length === 0) {
    throw new MediaServiceError(
      `Media upload refused: storageKey ${storageKey} refused: no allowedKeyPrefixes configured (explicit storage keys are disabled fail-closed)`,
    );
  }
  const matched = allowedKeyPrefixes.some((prefix) =>
    storageKey.startsWith(`${prefix}/`),
  );
  if (!matched) {
    throw new MediaServiceError(
      `Media upload refused: storageKey ${storageKey} does not start with any allowedKeyPrefixes (${allowedKeyPrefixes.join(", ")})`,
    );
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface PlannedVariant {
  readonly role: MediaVariantRole;
  readonly buffer: Buffer;
  readonly format: string;
  readonly width?: number;
  readonly height?: number;
}

/** Compose le service média sur les ports donnés. */
export function createMediaService(deps: MediaServiceDeps): MediaService {
  if (deps?.metadataStore === undefined || deps?.blobStore === undefined) {
    throw new MediaServiceError(
      "Media service refused: metadataStore and blobStore are required",
    );
  }
  const { metadataStore, blobStore, imageProcessing } = deps;
  const idGenerator = deps.idGenerator ?? ((): string => randomUUID());
  const urlBase = (deps.urlBase ?? "/media").replace(/\/+$/, "");
  const allowedKeyPrefixes = normalizeAllowedKeyPrefixes(
    deps.allowedKeyPrefixes,
  );

  function blobKeyFor(
    tenantId: string,
    owner: ActorReference,
    assetId: string,
    role: MediaVariantRole,
    format: string,
  ): string {
    return [
      sanitizeSegment(tenantId),
      sanitizeSegment(owner.namespace),
      sanitizeSegment(owner.type),
      sanitizeSegment(owner.id),
      sanitizeSegment(assetId),
      `${sanitizeSegment(role)}.${sanitizeSegment(format)}`,
    ].join("/");
  }

  function urlForKey(key: string): string {
    return urlBase.length > 0 ? `${urlBase}/${key}` : `/${key}`;
  }

  /**
   * Clés dérivées d'un `storageKey` explicite déjà validé (segments +
   * préfixe autorisé), sous la même racine : le blob principal
   * (`original`/`gallery`) au `storageKey` exact si extension présente
   * sinon suffixé du format, `gallery-thumbnail` sous `thumbs/`,
   * `gallery-<suffix>` sous `variants/`, tout autre rôle suffixé sur le
   * stem. Chaque clé dérivée est revalidée (mêmes règles) AVANT écriture.
   */
  function storageKeysFor(
    storageKey: string,
    planned: readonly PlannedVariant[],
  ): string[] {
    const segments = storageKey.split("/");
    const last = segments[segments.length - 1] as string;
    const dot = last.lastIndexOf(".");
    const hasExt = dot > 0;
    const stem = hasExt ? last.slice(0, dot) : last;
    const dir = segments.slice(0, -1);
    const keys = planned.map((variant) => {
      const format = sanitizeSegment(variant.format);
      if (variant.role === "original" || variant.role === "gallery") {
        return hasExt ? storageKey : `${storageKey}.${format}`;
      }
      if (variant.role === "gallery-thumbnail") {
        return [...dir, "thumbs", `${stem}.${format}`].join("/");
      }
      if (variant.role.startsWith("gallery-")) {
        const suffix = variant.role.slice("gallery-".length);
        return [...dir, "variants", `${stem}-${suffix}.${format}`].join("/");
      }
      return [...dir, `${stem}-${variant.role}.${format}`].join("/");
    });
    for (const key of keys) {
      validateStorageKeySegments(key, "derived variant storage key");
    }
    return keys;
  }

  function blobKeyFromUrl(url: string): string {
    if (urlBase.length > 0 && url.startsWith(`${urlBase}/`)) {
      return url.slice(urlBase.length + 1);
    }
    return url.startsWith("/") ? url.slice(1) : url;
  }

  async function cleanupBlobs(keys: readonly string[]): Promise<number> {
    let failures = 0;
    for (const key of keys) {
      try {
        await blobStore.delete(key);
      } catch {
        failures += 1;
      }
    }
    return failures;
  }

  async function generateVariants(
    roles: readonly MediaVariantRole[],
    imageInput: { buffer: Buffer; mimeType: string; filename?: string },
    policy: MediaPolicy,
  ): Promise<PlannedVariant[]> {
    if (roles.length === 0) {
      return [];
    }
    if (imageProcessing === undefined) {
      throw new MediaServiceError(
        "Media upload refused: imageProcessing port is required to generate variants (no silent fallback)",
      );
    }
    const planned: PlannedVariant[] = [];
    for (const role of roles) {
      try {
        if (role === "gallery") {
          const result = await imageProcessing.processForGallery(
            imageInput,
            policy.galleryOptions ?? MEDIA_DEFAULT_GALLERY_OPTIONS,
          );
          planned.push({
            role: "gallery",
            buffer: result.original.buffer,
            format: result.original.format,
            width: result.original.width,
            height: result.original.height,
          });
          planned.push({
            role: "gallery-thumbnail",
            buffer: result.thumbnail.buffer,
            format: result.thumbnail.format,
            width: result.thumbnail.width,
            height: result.thumbnail.height,
          });
          for (const [suffix, variant] of Object.entries(result.variants)) {
            planned.push({
              role: `gallery-${suffix}`,
              buffer: variant.buffer,
              format: variant.format,
              width: variant.width,
              height: variant.height,
            });
          }
        } else if (role === "avatar") {
          const result = await imageProcessing.processForAvatar(
            imageInput,
            policy.avatarOptions ?? MEDIA_DEFAULT_AVATAR_OPTIONS,
          );
          planned.push({
            role: "avatar",
            buffer: result.buffer,
            format: result.format,
            width: result.width,
            height: result.height,
          });
        } else if (role === "cover") {
          const result = await imageProcessing.processForCover(
            imageInput,
            policy.coverOptions ?? MEDIA_DEFAULT_COVER_OPTIONS,
          );
          planned.push({
            role: "cover",
            buffer: result.buffer,
            format: result.format,
            width: result.width,
            height: result.height,
          });
        } else {
          const definition = policy.customVariants?.[role];
          if (definition === undefined) {
            throw new MediaServiceError(
              `Media upload refused: custom variant role ${role} is not declared in policy (unbounded custom variants are refused)`,
            );
          }
          let result: MediaProcessedImage;
          if (definition.operation === "resize") {
            result = await imageProcessing.resize(
              imageInput,
              definition.resize as NonNullable<
                MediaCustomVariantDefinition["resize"]
              >,
            );
          } else if (definition.operation === "convert") {
            result = await imageProcessing.convert(
              imageInput,
              definition.convert as NonNullable<
                MediaCustomVariantDefinition["convert"]
              >,
            );
          } else {
            result = await imageProcessing.generateThumbnail(
              imageInput,
              definition.generateThumbnail as NonNullable<
                MediaCustomVariantDefinition["generateThumbnail"]
              >,
            );
          }
          planned.push({
            role,
            buffer: result.buffer,
            format: result.format,
            width: result.width,
            height: result.height,
          });
        }
      } catch (error) {
        if (error instanceof MediaServiceError) {
          throw error;
        }
        throw new MediaServiceError(
          `Media upload refused: variant generation failed for role ${role}: ${errorMessage(error)}`,
        );
      }
    }
    return planned;
  }

  // Sérialisation des uploads par (tenant, propriétaire) : le contrôle
  // de quota (lecture des assets existants) et le commit final
  // (métadonnées) doivent être atomiques vis-à-vis des uploads
  // concurrents du même propriétaire dans la même instance de service,
  // sinon deux uploads peuvent passer le quota ensemble. Le verrou est
  // en mémoire, par instance : un adapter persistant multi-processus
  // devra en plus garantir l'atomicité côté store (voir
  // responsibilities.md). Les propriétaires/tenants distincts ne se
  // bloquent jamais entre eux ; `delete` ne prend pas ce verrou (il ne
  // fait que libérer du quota, et ses effets sont idempotents).
  const uploadLocks = new Map<string, Promise<void>>();

  function ownerLockKey(input: MediaUploadInput): string | null {
    const owner = input?.ownerSubject;
    if (
      !isNonEmpty(input?.tenantId) ||
      !isNonEmpty(owner?.namespace) ||
      !isNonEmpty(owner?.type) ||
      !isNonEmpty(owner?.id)
    ) {
      return null;
    }
    return JSON.stringify([
      input.tenantId,
      owner.namespace,
      owner.type,
      owner.id,
    ]);
  }

  async function withOwnerLock<T>(
    key: string,
    run: () => Promise<T>,
  ): Promise<T> {
    const previous = uploadLocks.get(key) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => current);
    uploadLocks.set(key, chained);
    await previous;
    try {
      return await run();
    } finally {
      release();
      if (uploadLocks.get(key) === chained) {
        uploadLocks.delete(key);
      }
    }
  }

  async function uploadOnce(
    input: MediaUploadInput,
    actor: MediaActor,
    policy?: MediaPolicy,
  ): Promise<MediaAsset> {
    if (policy === undefined) {
      throw new MediaServiceError(
        "Media upload refused: policy is required (fail-closed, no implicit unlimited upload)",
      );
    }
    if (
      !Array.isArray(policy.allowedMimes) ||
      policy.allowedMimes.length === 0
    ) {
      throw new MediaServiceError(
        "Media upload refused: policy.allowedMimes must be a non-empty list (fail-closed)",
      );
    }
    assertQuotaValue(policy.maxAssetsPerOwner, "maxAssetsPerOwner");
    assertQuotaValue(policy.maxBytesPerAsset, "maxBytesPerAsset");
    assertQuotaValue(policy.maxTotalBytesPerOwner, "maxTotalBytesPerOwner");

    validateOwnerSubject(input.ownerSubject, "upload");
    if (!isNonEmpty(input.tenantId)) {
      throw new MediaServiceError(
        "Media upload refused: tenantId is required (non-empty string)",
      );
    }
    if (!isNonEmpty(input.mime)) {
      throw new MediaServiceError(
        "Media upload refused: mime is required (non-empty string)",
      );
    }
    const hasBuffer = input.buffer !== undefined;
    const hasBytes = input.bytes !== undefined;
    if (hasBuffer === hasBytes) {
      throw new MediaServiceError(
        "Media upload refused: exactly one of buffer/bytes must carry the source bytes",
      );
    }
    const source = Buffer.from(
      (input.buffer ?? input.bytes) as Buffer | Uint8Array,
    );
    if (source.length === 0) {
      throw new MediaServiceError(
        "Media upload refused: source bytes must not be empty",
      );
    }
    if (
      input.visibility !== undefined &&
      input.visibility !== "public" &&
      input.visibility !== "private"
    ) {
      throw new MediaServiceError(
        `Media upload refused: unknown visibility ${String(input.visibility)}`,
      );
    }

    assertAuthorizedForOwner(
      actor,
      input.ownerSubject,
      input.tenantId,
      "upload",
    );
    const operationAt = operationNow(actor, "upload");

    // storageKey explicite : validation (segments + préfixe configuré)
    // AVANT quotas, transforms et toute écriture de blob.
    if (input.storageKey !== undefined) {
      assertStorageKeyAllowed(input.storageKey, allowedKeyPrefixes);
    }

    if (!policy.allowedMimes.includes(input.mime)) {
      throw new MediaServiceError(
        `Media upload refused: mime ${input.mime} is not allowed by policy`,
      );
    }
    const sizeBytes = source.length;
    if (
      policy.maxBytesPerAsset !== undefined &&
      sizeBytes > policy.maxBytesPerAsset
    ) {
      throw new MediaServiceError(
        `Media upload refused: size ${sizeBytes} bytes exceeds maxBytesPerAsset ${policy.maxBytesPerAsset}`,
      );
    }

    const existing = await metadataStore.listByOwner(
      input.ownerSubject,
      input.tenantId,
    );
    if (
      policy.maxAssetsPerOwner !== undefined &&
      existing.length >= policy.maxAssetsPerOwner
    ) {
      throw new MediaServiceError(
        `Media upload refused: quota maxAssetsPerOwner ${policy.maxAssetsPerOwner} reached for owner in tenant ${input.tenantId}`,
      );
    }
    if (policy.maxTotalBytesPerOwner !== undefined) {
      const total = existing.reduce(
        (sum, asset) => sum + asset.sizeBytes,
        sizeBytes,
      );
      if (total > policy.maxTotalBytesPerOwner) {
        throw new MediaServiceError(
          `Media upload refused: quota maxTotalBytesPerOwner ${policy.maxTotalBytesPerOwner} would be exceeded in tenant ${input.tenantId}`,
        );
      }
    }

    const roles = resolveVariantRoles(input, policy, input.mime);
    const assetId = idGenerator();
    if (!isNonEmpty(assetId)) {
      throw new MediaServiceError(
        "Media upload refused: idGenerator returned an empty asset id",
      );
    }

    let derived: PlannedVariant[];
    try {
      derived = await generateVariants(
        roles,
        { buffer: source, mimeType: input.mime, filename: input.filename },
        policy,
      );
    } catch (error) {
      if (error instanceof MediaServiceError) {
        throw error;
      }
      throw new MediaServiceError(
        `Media upload refused: variant generation failed: ${errorMessage(error)}`,
      );
    }

    const planned: PlannedVariant[] = [
      { role: "original", buffer: source, format: formatFromMime(input.mime) },
      ...derived,
    ];
    const keys =
      input.storageKey !== undefined
        ? storageKeysFor(input.storageKey, planned)
        : planned.map((variant) =>
            blobKeyFor(
              input.tenantId,
              input.ownerSubject,
              assetId,
              variant.role,
              variant.format,
            ),
          );
    const variants: MediaVariant[] = planned.map((variant, index) => ({
      role: variant.role,
      url: urlForKey(keys[index]),
      ...(variant.width !== undefined ? { width: variant.width } : {}),
      ...(variant.height !== undefined ? { height: variant.height } : {}),
      format: variant.format,
    }));

    // Écritures dédupliquées par clé, dernière valeur gagnante : en mode
    // storageKey explicite, `original` (source) et `gallery` (rendu
    // principal) partagent la clé principale — le rendu `gallery`, planifié
    // après la source, est le blob conservé à cette clé.
    const writes = new Map<string, Buffer>();
    planned.forEach((variant, index) => {
      writes.set(keys[index], variant.buffer);
    });
    const writeKeys = [...writes.keys()];

    const written: string[] = [];
    try {
      for (const key of writeKeys) {
        await blobStore.put(key, writes.get(key) as Buffer);
        written.push(key);
      }
    } catch (error) {
      const failures = await cleanupBlobs(written);
      throw new MediaServiceError(
        `Media upload failed: blob persistence failed (${errorMessage(error)}); rolled back ${written.length} blob(s)${failures > 0 ? ` with ${failures} cleanup failure(s)` : ""}`,
      );
    }

    const asset: MediaAsset = {
      id: assetId,
      ownerSubject: input.ownerSubject,
      tenantId: input.tenantId,
      mime: input.mime,
      sizeBytes,
      variants,
      provenance: {
        source: isNonEmpty(input.source) ? input.source : "media-upload",
        uploadedBy: actor.id,
        at: operationAt,
      },
      visibility: input.visibility ?? "private",
    };

    try {
      await metadataStore.put(asset);
    } catch (error) {
      const failures = await cleanupBlobs(writeKeys);
      throw new MediaServiceError(
        `Media upload failed: metadata persistence failed (${errorMessage(error)}); rolled back ${writeKeys.length} blob(s)${failures > 0 ? ` with ${failures} cleanup failure(s)` : ""}`,
      );
    }
    return asset;
  }

  return {
    async upload(input, actor, policy) {
      const lockKey = ownerLockKey(input);
      if (lockKey === null) {
        return uploadOnce(input, actor, policy);
      }
      return withOwnerLock(lockKey, () => uploadOnce(input, actor, policy));
    },

    async delete(assetId, actor, tenantId) {
      if (!isNonEmpty(assetId)) {
        throw new MediaServiceError(
          "Media delete refused: assetId is required (non-empty string)",
        );
      }
      if (!isNonEmpty(tenantId)) {
        throw new MediaServiceError(
          "Media delete refused: tenantId is required (non-empty string)",
        );
      }
      const asset = await metadataStore.get(assetId);
      if (asset === null) {
        throw new MediaServiceError(
          `Media delete refused: asset not found: ${assetId}`,
        );
      }
      if (asset.tenantId !== tenantId) {
        throw new MediaServiceError(
          `Media delete refused: tenant mismatch for asset ${assetId} (expected ${tenantId})`,
        );
      }
      assertAuthorizedForOwner(actor, asset.ownerSubject, tenantId, "delete");

      // Delete idempotent reprenable : un asset déjà tombstoné retombe ici
      // (le store conserve la première date) et re-tente la suppression des
      // blobs restants ; un échec de blob est propagé AVEC l'assetId, le
      // tombstone déjà posé rend l'asset invisible, aucun échec n'est
      // nettoyé silencieusement — le retry termine le nettoyage.
      const tombstoned =
        (await metadataStore.tombstone(
          assetId,
          operationNow(actor, "delete"),
        )) ?? asset;
      const failures = await cleanupBlobs(
        [
          ...new Set(
            tombstoned.variants.map((variant) => blobKeyFromUrl(variant.url)),
          ),
        ],
      );
      if (failures > 0) {
        throw new MediaServiceError(
          `Media delete: tombstone persisted for ${assetId} but ${failures} blob(s) could not be deleted; retry delete to finish cleanup`,
        );
      }
      return tombstoned;
    },

    async resolveUrl(assetId, variantRole, requester) {
      const asset = await metadataStore.get(assetId);
      if (asset === null || asset.deletedAt !== undefined) {
        return null;
      }
      const variant = asset.variants.find(
        (candidate) => candidate.role === variantRole,
      );
      if (variant === undefined) {
        return null;
      }
      if (asset.visibility === "public") {
        return variant.url;
      }
      if (requester === undefined) {
        throw new MediaServiceError(
          `Media resolve refused: private asset ${assetId} requires an authorized requester`,
        );
      }
      if (
        !isNonEmpty(requester.tenantId) ||
        requester.tenantId !== asset.tenantId
      ) {
        throw new MediaServiceError(
          `Media resolve refused: private asset ${assetId} tenant mismatch`,
        );
      }
      if (!isAuthorizedForOwner(requester, asset.ownerSubject)) {
        throw new MediaServiceError(
          `Media resolve refused: requester is not the owner of private asset ${assetId}`,
        );
      }
      return variant.url;
    },

    async getAsset(assetId, options = {}) {
      const asset = await metadataStore.get(assetId);
      if (asset === null) {
        return null;
      }
      if (asset.deletedAt !== undefined && options.includeDeleted !== true) {
        return null;
      }
      return asset;
    },

    async listByOwner(ownerSubject, tenantId, options = {}) {
      validateOwnerSubject(ownerSubject, "listByOwner");
      if (!isNonEmpty(tenantId)) {
        throw new MediaServiceError(
          "Media listByOwner refused: tenantId is required (non-empty string)",
        );
      }
      return metadataStore.listByOwner(ownerSubject, tenantId, options);
    },
  };
}

/** Dépendances de la fabrique mémoire : ports optionnels injectés (tests), sinon adapters mémoire opt-in. `now` reste par opération (`MediaActor.now`). */
export interface InMemoryMediaServiceDeps {
  readonly metadataStore?: MediaMetadataStore;
  readonly blobStore?: MediaBlobStore;
  readonly imageProcessing?: MediaImageProcessingPort;
  readonly urlBase?: string;
  readonly idGenerator?: () => string;
  readonly allowedKeyPrefixes?: readonly string[];
}

/**
 * Adapter mémoire EXPLICITE opt-in : compose le service sur des stores
 * en mémoire volatils (ou ceux injectés). Jamais sélectionné
 * implicitement ailleurs dans ce lot — un composition root choisit cet
 * adapter en connaissance de cause, pour tests/dev sans DB.
 */
export function createInMemoryMediaService(
  deps: InMemoryMediaServiceDeps = {},
): MediaService {
  return createMediaService({
    metadataStore: deps.metadataStore ?? createMediaMetadataStore(),
    blobStore: deps.blobStore ?? createMediaBlobStore(),
    ...(deps.imageProcessing !== undefined
      ? { imageProcessing: deps.imageProcessing }
      : {}),
    ...(deps.urlBase !== undefined ? { urlBase: deps.urlBase } : {}),
    ...(deps.idGenerator !== undefined
      ? { idGenerator: deps.idGenerator }
      : {}),
    ...(deps.allowedKeyPrefixes !== undefined
      ? { allowedKeyPrefixes: deps.allowedKeyPrefixes }
      : {}),
  });
}
