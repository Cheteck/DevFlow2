/**
 * @mosaix/media — adapters mémoire des ports propres (ADR-0055, lot 1).
 *
 * Adapters mémoire EXPLICITES et opt-in : volatils, réservés aux
 * tests et au développement sans DB, jamais sélectionnés implicitement
 * ailleurs (même patron que `@mosaix/trust` : fabrique primaire au nom
 * neutre `createMedia*Store`, alias `createInMemory*` documentant
 * l'intention pour les composition roots et les tests qui choisissent
 * cet adapter en connaissance de cause).
 *
 * Sémantique mémoire : les assets sont conservés par référence (vue
 * vivante, comme le store Trust) ; `tombstone` remplace l'entrée par une
 * copie portant `deletedAt`. Les octets sont copiés à l'écriture et à
 * la lecture.
 */

import type { ActorReference } from "@mosaix/contracts";

import type { MediaBlobStore, MediaMetadataStore } from "./media-ports.js";
import type { MediaAsset } from "./media-types.js";
import { MediaServiceError } from "./media-types.js";

function isSameSubject(a: ActorReference, b: ActorReference): boolean {
  return a.namespace === b.namespace && a.type === b.type && a.id === b.id;
}

/** Crée un store de métadonnées mémoire vide (adapter opt-in, volatil). */
export function createMediaMetadataStore(): MediaMetadataStore {
  const assets = new Map<string, MediaAsset>();

  return {
    async put(asset) {
      if (assets.has(asset.id)) {
        throw new MediaServiceError(
          `Media metadata refused: asset already exists: ${asset.id}`,
        );
      }
      assets.set(asset.id, asset);
    },

    async get(id) {
      return assets.get(id) ?? null;
    },

    async listByOwner(ownerSubject, tenantId, options = {}) {
      return [...assets.values()].filter(
        (asset) =>
          isSameSubject(asset.ownerSubject, ownerSubject) &&
          asset.tenantId === tenantId &&
          (options.includeDeleted === true || asset.deletedAt === undefined),
      );
    },

    async tombstone(id, deletedAt) {
      const existing = assets.get(id);
      if (existing === undefined) {
        return null;
      }
      if (existing.deletedAt !== undefined) {
        return existing;
      }
      const tombstoned: MediaAsset = { ...existing, deletedAt };
      assets.set(id, tombstoned);
      return tombstoned;
    },
  };
}

/** Alias explicite de l'adapter mémoire (opt-in), voir l'en-tête du fichier. */
export const createInMemoryMediaMetadataStore: () => MediaMetadataStore =
  createMediaMetadataStore;

/** Crée un store de blobs mémoire vide (adapter opt-in, volatil). */
export function createMediaBlobStore(): MediaBlobStore {
  const blobs = new Map<string, Buffer>();

  return {
    async put(key, content) {
      blobs.set(key, Buffer.from(content));
    },

    async get(key) {
      const content = blobs.get(key);
      return content === undefined ? null : Buffer.from(content);
    },

    async delete(key) {
      blobs.delete(key);
    },
  };
}

/** Alias explicite de l'adapter mémoire (opt-in), voir l'en-tête du fichier. */
export const createInMemoryMediaBlobStore: () => MediaBlobStore =
  createMediaBlobStore;
