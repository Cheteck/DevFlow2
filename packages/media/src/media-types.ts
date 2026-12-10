/**
 * @mosaix/media — formes du service média générique (ADR-0055, lot 1).
 *
 * Formes métier du package uniquement : asset/variante/provenance,
 * politique (quotas + bornes d'upload), entrée d'upload, contexte acteur
 * explicite, et formes du port de transforms alignées une à une sur
 * `@mosaix/image-processing` (`src/types.ts` + `src/image-processing.port.ts`
 * lus dans ce lot). Aucune forme ne dépend d'un BAC consommateur.
 */

import type { ActorReference } from "@mosaix/contracts";
import type {
  AvatarProcessingOptions,
  ConvertOptions,
  CoverProcessingOptions,
  GalleryProcessingOptions,
  GalleryResult,
  ImageInput,
  ProcessedImage,
  ResizeOptions,
  ThumbnailOptions,
} from "@mosaix/image-processing";

/** Visibilité d'un asset : `public` servi librement, `private` seulement via résolution autorisée. */
export type MediaVisibility = "public" | "private";

/** Rôles de variantes fermés produits par le service (ADR-0055 §1). */
export type KnownMediaVariantRole = "gallery" | "avatar" | "cover";

/**
 * Rôle d'une variante persistée. `"original"` est le rôle réservé de
 * l'octet source toujours stocké ; tout autre rôle hors
 * {@link KnownMediaVariantRole} est un rôle `custom` qui n'existe que s'il
 * est déclaré et borné par la politique du consommateur.
 */
export type MediaVariantRole =
  KnownMediaVariantRole | "original" | (string & {});

/** Une variante servable d'un asset : URL persistée + dimensions/format du produit transformé. */
export interface MediaVariant {
  readonly role: MediaVariantRole;
  readonly url: string;
  readonly width?: number;
  readonly height?: number;
  readonly format: string;
}

/** Provenance conservée même après suppression (tombstone, ADR-0055 §3). */
export interface MediaProvenance {
  readonly source: string;
  readonly uploadedBy: string;
  /** ISO 8601 UTC. */
  readonly at: string;
}

/**
 * Asset média générique. `ownerSubject` + `tenantId` forment l'identité
 * propriétaire complète : aucune opération n'est autorisée depuis le
 * payload seul, toujours propriétaire ET tenant (ADR-0055 §1/§4).
 */
export interface MediaAsset {
  readonly id: string;
  readonly ownerSubject: ActorReference;
  readonly tenantId: string;
  readonly mime: string;
  readonly sizeBytes: number;
  readonly variants: readonly MediaVariant[];
  readonly provenance: MediaProvenance;
  readonly visibility: MediaVisibility;
  readonly deletedAt?: string;
}

/** Quotas de la politique injectée par l'hôte (ADR-0055 §4). */
export interface MediaQuotaPolicy {
  readonly maxAssetsPerOwner?: number;
  readonly maxBytesPerAsset?: number;
  readonly maxTotalBytesPerOwner?: number;
}

/**
 * Preuve d'appartenance à un sujet `space`, fournie par le contexte
 * serveur de l'appelant. Le service vérifie la forme et la cohérence du
 * sujet déclaré ; il ne résout jamais l'appartenance lui-même (aucune
 * lecture d'annuaire dans ce lot) — le composition root ne doit remplir
 * ce champ qu'après vérification serveur réelle (même discipline que
 * `OwnerActorResolver.verifyOwnership` de `@mosaix/contracts`).
 */
export interface MediaSpaceMembershipProof {
  readonly spaceSubject: ActorReference;
  readonly role: "member" | "admin" | "owner";
}

/**
 * Contexte acteur explicite d'une opération, dérivé du contexte serveur
 * par l'appelant (jamais du seul payload client).
 *
 * Autorisation (`media-service.ts`) : le principal est autorisé pour un
 * `ownerSubject` si et seulement si l'une des bases suivantes tient —
 * `subject` identique au propriétaire (principal résolu comme le sujet),
 * propriétaire `user` dont l'`id` égale `id`, ou `spaceMembership`
 * explicite visant ce sujet. `tenantId`, quand il est présent, doit
 * toujours égaler le tenant de l'opération ; pour une résolution privée
 * il est exigé.
 *
 * Horloge (discipline Trust, ADR-0051/0053) : `now` est l'horodatage
 * **injecté par opération** — le service ne lit jamais d'horloge interne
 * cachée. Il est exigé (Date valide) sur les mutations `upload`/`delete`
 * (provenance, tombstone) ; absent ou invalide = refus typé fail-closed.
 * Sur `resolveUrl` (lecture) il est ignoré.
 */
export interface MediaActor {
  /** Principal authentifié côté serveur (id opaque du principal). */
  readonly id: string;
  readonly tenantId?: string;
  readonly subject?: ActorReference;
  readonly spaceMembership?: MediaSpaceMembershipProof;
  /** Horodatage injecté de l'opération (exigé sur upload/delete). */
  readonly now?: Date;
  /**
   * Corrélation optionnelle de l'opération (tranche vs Trust, où
   * `correlationId` est requis) : ce lot n'émet aucun journal, donc rien
   * ne consomme cet identifiant ; il est porté pour traçabilité par
   * l'appelant et ne gate aucune mutation.
   */
  readonly correlationId?: string;
}

/**
 * Forme `OperationContext` du patron Trust (`@mosaix/trust`), alignée pour
 * les appelants qui préfèrent un contexte d'opération unique : ses champs
 * se projettent un à un sur {@link MediaActor} (`actorId`→`id`,
 * `now`→`now`, `correlationId`→`correlationId`). Le service accepte
 * `MediaActor` ; cette forme documente la correspondance et reste
 * disponible pour les composition roots qui la construisent déjà.
 */
export interface MediaOperationContext {
  readonly actorId: string;
  readonly now: Date;
  readonly correlationId?: string;
}

/**
 * Entrée d'upload. Exactement l'un de `buffer`/`bytes` doit porter les
 * octets source. `visibility` absente vaut `"private"` (défaut sûr, jamais
 * de présomption de publication). `variantRoles` absents valent les
 * rôles par défaut de la politique, sinon `["gallery"]` pour une image.
 */
export interface MediaUploadInput {
  readonly ownerSubject: ActorReference;
  readonly tenantId: string;
  readonly mime: string;
  readonly buffer?: Buffer | Uint8Array;
  readonly bytes?: Buffer | Uint8Array;
  readonly filename?: string;
  readonly source?: string;
  readonly visibility?: MediaVisibility;
  readonly variantRoles?: readonly MediaVariantRole[];
  /**
   * Chemin relatif COMPLET du blob principal, choisi par l'appelant
   * serveur de confiance (jamais un payload client brut). Validé AVANT
   * toute écriture : segments `[A-Za-z0-9._-]+` uniquement, refus de
   * `..`, `.`, segments vides, backslash et tête `/`, et préfixe
   * obligatoire parmi les `allowedKeyPrefixes` de construction du
   * service (sinon refus `MediaServiceError` explicite). Les variantes
   * sont dérivées sous la même racine (segments internes `thumbs/` /
   * `variants/`, mêmes validations) : `gallery-thumbnail` →
   * `<dir>/thumbs/<stem>.<format>`, `gallery-<suffix>` →
   * `<dir>/variants/<stem>-<suffix>.<format>`, tout autre rôle →
   * `<dir>/<stem>-<role>.<format>` ; le blob principal (`original` et
   * `gallery`) est écrit au `storageKey` exact si celui-ci porte une
   * extension, sinon `<storageKey>.<format>`. Absent = clé générée
   * interne du service ; la racine blob reste celle de l'adapter dans
   * tous les cas (le service ne sort jamais de la racine par construction).
   */
  readonly storageKey?: string;
}

/**
 * Définition `custom` bornée d'une variante : l'opération exacte du port
 * image-processing et ses seules options sont déclarées par l'hôte dans
 * la politique. L'appelant d'upload ne peut nommer que le rôle ; il ne
 * transmet jamais d'options de transformation (ADR-0055 §1).
 */
export interface MediaCustomVariantDefinition {
  readonly operation: "resize" | "convert" | "generateThumbnail";
  readonly resize?: MediaResizeOptions;
  readonly convert?: MediaConvertOptions;
  readonly generateThumbnail?: MediaThumbnailOptions;
}

/**
 * Politique complète injectée par l'hôte à chaque upload. Sa présence est
 * obligatoire (fail-closed : politique absente = upload refusé, ADR-0055
 * §4) et `allowedMimes` non vide borne les types acceptés ; les champs de
 * quota sont optionnels — un champ absent signifie « pas de plafond sur
 * cet axe, par décision explicite de l'hôte », jamais un défaut implicite
 * du service.
 */
export interface MediaPolicy extends MediaQuotaPolicy {
  readonly allowedMimes: readonly string[];
  readonly customVariants?: Readonly<
    Record<string, MediaCustomVariantDefinition>
  >;
  readonly defaultVariantRoles?: readonly MediaVariantRole[];
  readonly galleryOptions?: MediaGalleryProcessingOptions;
  readonly avatarOptions?: MediaAvatarProcessingOptions;
  readonly coverOptions?: MediaCoverProcessingOptions;
}

/** Options de lecture du listing par propriétaire (`includeDeleted` expose les tombstones). */
export interface MediaListOptions {
  readonly includeDeleted?: boolean;
}

// ---------------------------------------------------------------------------
// Formes du port de transforms : alias directs des types réels
// d'`@mosaix/image-processing` (`src/types.ts`, importés en tête de
// fichier). Aucune forme dupliquée : le service consomme le port réel
// (`SharpAdapter`, `ImageProcessingService`) sans conversion, et les
// noms `Media*` restent les noms publics du package media.
// ---------------------------------------------------------------------------

/** Entrée d'un transform (type réel `ImageInput`). */
export type MediaImageInput = ImageInput;

/** Sortie d'un transform (type réel `ProcessedImage`). */
export type MediaProcessedImage = ProcessedImage;

/** Options `resize` (type réel `ResizeOptions`). */
export type MediaResizeOptions = ResizeOptions;

/** Options `convert` (type réel `ConvertOptions`). */
export type MediaConvertOptions = ConvertOptions;

/** Options `generateThumbnail` (type réel `ThumbnailOptions`). */
export type MediaThumbnailOptions = ThumbnailOptions;

/** Options galerie (type réel `GalleryProcessingOptions`). */
export type MediaGalleryProcessingOptions = GalleryProcessingOptions;

/** Options avatar (type réel `AvatarProcessingOptions`). */
export type MediaAvatarProcessingOptions = AvatarProcessingOptions;

/** Options couverture (type réel `CoverProcessingOptions`). */
export type MediaCoverProcessingOptions = CoverProcessingOptions;

/** Résultat galerie (type réel `GalleryResult`). */
export type MediaGalleryResult = GalleryResult;

/** Erreur de refus du service média : messages précis, aucune écriture partielle visible. */
export class MediaServiceError extends Error {
  readonly name = "MediaServiceError";

  constructor(message: string) {
    super(message);
    this.name = "MediaServiceError";
  }
}
