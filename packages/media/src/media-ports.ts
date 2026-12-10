/**
 * @mosaix/media — ports propres du package (ADR-0055 §2, lot 1).
 *
 * Deux ports distincts, aucun ne connaît de métier consommateur :
 *  - `MediaMetadataStore` : persistance des faits (assets, tombstones) ;
 *  - `MediaBlobStore` : persistance des octets (originaux + variantes).
 *
 * Réutilisation des ports réels (lus sur le code, jamais modifiés) :
 *  - `@mosaix/ports-storage` n'expose que `StoragePort`
 *    (`write`/`read`/`readString`/`delete`/`exists`, `src/index.ts`) —
 *    aucune interface BlobStore/MetadataStore n'y existe. Le besoin du
 *    service (`put`/`get|null`/`delete` par clé) s'y adosse tel quel :
 *    {@link createStoragePortMediaBlobStore} adapte le `StoragePort`
 *    réel (alias {@link MediaStoragePortLike}) en `MediaBlobStore` ;
 *    les adapters réels (`LocalStorageAdapter`, `S3StorageAdapter`)
 *    s'injectent au composition root sans conversion.
 *  - `@mosaix/image-processing` expose `ImageProcessingPort` (7 ops) et
 *    le seul `SharpAdapter` consomme `sharp` : le service depend du
 *    package en **import type uniquement** (aucune liaison runtime à
 *    l'imagerie native) et {@link MediaImageProcessingPort} en est le
 *    `Pick` des six opérations de transform réellement utilisées —
 *    `SharpAdapter` et `ImageProcessingService` y satisfont tels quels.
 * Dépendances déclarées : `@mosaix/contracts`, `@mosaix/ports-storage`,
 * `@mosaix/image-processing` (workspace) + APIs natives
 * `node:crypto`/`Buffer`. Aucune duplication de transform ici.
 */

import type { ActorReference } from "@mosaix/contracts";
import type { ImageProcessingPort } from "@mosaix/image-processing";
import type { StoragePort } from "@mosaix/ports-storage";

import type { MediaAsset, MediaListOptions } from "./media-types.js";

/** Port de persistance des métadonnées média. Toutes les méthodes sont asynchrones. */
export interface MediaMetadataStore {
  /**
   * Crée l'asset. Doublon d'`id` = refus explicite, rien n'est écrasé.
   * Le service n'appelle `put` qu'en dernier, blobs déjà écrits.
   */
  put(asset: MediaAsset): Promise<void>;
  /** Retrouve un asset y compris tombstoné ; `null` si inconnu. */
  get(id: string): Promise<MediaAsset | null>;
  /**
   * Assets d'un propriétaire dans un tenant. Tombstones exclus sauf
   * `includeDeleted: true` (le comptage de quotas les exclut toujours).
   */
  listByOwner(
    ownerSubject: ActorReference,
    tenantId: string,
    options?: MediaListOptions,
  ): Promise<readonly MediaAsset[]>;
  /**
   * Pose le tombstone `deletedAt` (conserve la première date si déjà
   * tombstoné) et retourne l'asset ; `null` si inconnu. Ne supprime
   * aucun blob : c'est le service qui orchestre le nettoyage.
   */
  tombstone(id: string, deletedAt: string): Promise<MediaAsset | null>;
}

/** Port de persistance des octets, par clé. `delete` est idempotent. */
export interface MediaBlobStore {
  put(key: string, content: Buffer | Uint8Array): Promise<void>;
  /** Octets de la clé, ou `null` si absente. */
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

/**
 * Alias du `StoragePort` réel de `@mosaix/ports-storage`
 * (`write`/`read`/`readString`/`delete`/`exists`). Nom conservé pour les
 * consommateurs du package ; les adapters réels satisfont ce type.
 */
export type MediaStoragePortLike = StoragePort;

/**
 * Adapte un `StoragePort` réel (local, S3…) en `MediaBlobStore` :
 * `put`→`write`, `get`→`exists`+`read` (`null` si absent),
 * `delete`→`delete`. Aucune sémantique nouvelle n'est introduite.
 */
export function createStoragePortMediaBlobStore(
  storage: StoragePort,
): MediaBlobStore {
  return {
    async put(key, content) {
      await storage.write(key, Buffer.from(content));
    },
    async get(key) {
      if (!(await storage.exists(key))) {
        return null;
      }
      return storage.read(key);
    },
    async delete(key) {
      await storage.delete(key);
    },
  };
}

/**
 * Sous-ensemble du `ImageProcessingPort` réel (`@mosaix/image-processing`,
 * `src/image-processing.port.ts`) : les six opérations de transform
 * utilisées par le service (`getMetadata` n'est pas requis). `Pick` sur
 * le port réel — signatures et formes identiques par construction ;
 * `SharpAdapter` et `ImageProcessingService` y satisfont sans conversion.
 */
export type MediaImageProcessingPort = Pick<
  ImageProcessingPort,
  | "resize"
  | "convert"
  | "generateThumbnail"
  | "processForGallery"
  | "processForAvatar"
  | "processForCover"
>;

/**
 * Point d'extension différé (ADR-0055 §5) : file de traitement asynchrone
 * des variantes. AUCUNE file dans ce lot — le traitement est synchrone
 * dans le flux d'upload. Un futur port `MediaJobQueue` ne sera introduit
 * que sur preuve mesurée (volume/latence), jamais par anticipation ;
 * il n'est donc ni défini ni stubé ici.
 */
