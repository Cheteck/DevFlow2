/**
 * @server — Media API wiring (composition root helper, ADR-0055 lot 3).
 *
 * Service `@mosaix/media` générique assemblé pour le consommateur Solara
 * (même patron que `trust-api-wiring.ts`) : blobs sur le `LocalStorageAdapter`
 * réel ancré à la **même racine physique que Portfolio Media-1**
 * (`<cwd>/storage/portfolio`, les clés génériques Solara y vivent sous le
 * préfixe interne du service `tenant/namespace/type/owner/asset…`), transforms
 * réels via `SharpAdapter` (`@mosaix/image-processing`, aucun couplage sharp
 * direct), et store de métadonnées **mémoire explicite** du package :
 * les assets de ce lot ne survivent pas au redémarrage du processus
 * (la persistance metadata PG est un lot ultérieur — aucune table créée ici).
 *
 * Politique Solara injectée par l'hôte, alignée à l'identique sur les
 * bornes historiques du service Portfolio actuel
 * (`apps/portfolio/.../media-management.service.ts`) : mêmes MIME
 * autorisés, même plafond par asset (10 Mio par défaut historique),
 * aucun plafond nombre/total inventé au-delà. La politique est TOUJOURS
 * fournie par ce wiring (fail-closed du service conservé : sans politique,
 * l'upload est refusé par le service générique).
 *
 * Mémoïsé par DatabasePort (WeakMap), comme les autres factories :
 * une seule instance service par base, jamais recréée par requête.
 * Les imports de packages non liés au root suivent le patron relatif de
 * `trust-api-wiring.ts` vers les entrées publiques des packages.
 */

import * as path from "node:path";
import type { DatabasePort } from "@mosaix/ports-database";
import { LocalStorageAdapter } from "../../packages/adapters/storage-local/src/index.js";
import { SharpAdapter } from "../../packages/image-processing/src/index.js";
import {
  createMediaMetadataStore,
  createMediaService,
  createStoragePortMediaBlobStore,
} from "../../packages/media/src/index.js";
import type {
  MediaBlobStore,
  MediaImageProcessingPort,
  MediaPolicy,
  MediaService,
} from "../../packages/media/src/index.js";

export interface MediaApiServices {
  service: MediaService;
  blobStore: MediaBlobStore;
  urlBase: string;
}

export interface MediaApiWiringOptions {
  /** Racine de stockage injectable (tests) ; défaut = racine Portfolio. */
  readonly storageBaseDir?: string;
  /** Port image-processing injectable (tests) ; défaut = SharpAdapter réel. */
  readonly imageProcessing?: MediaImageProcessingPort;
}

/** Base des URLs persistées des variantes (serving `/media/assets/{id}/{role}`). */
export const MEDIA_URL_BASE = "/media/assets";

/**
 * Politique Solara : bornes **identiques** au service Portfolio actuel
 * (`DEFAULT_ALLOWED_MIMES` + `maxSizeMb` défaut 10) — aucun quota inventé.
 */
export const SOLARA_MEDIA_POLICY: MediaPolicy = {
  allowedMimes: [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/avif",
    "video/mp4",
    "video/webm",
    "application/pdf",
  ],
  maxBytesPerAsset: Math.floor(10 * 1024 * 1024),
  defaultVariantRoles: ["gallery"],
};

const cache = new WeakMap<DatabasePort, MediaApiServices>();

export function buildMediaServices(
  db: DatabasePort,
  options: MediaApiWiringOptions = {},
): MediaApiServices {
  let services = cache.get(db);
  if (!services) {
    const storageBaseDir =
      options.storageBaseDir ??
      path.resolve(process.cwd(), "storage", "portfolio");
    const blobStore = createStoragePortMediaBlobStore(
      new LocalStorageAdapter(storageBaseDir),
    );
    services = {
      service: createMediaService({
        metadataStore: createMediaMetadataStore(),
        blobStore,
        imageProcessing: options.imageProcessing ?? new SharpAdapter(),
        urlBase: MEDIA_URL_BASE,
      }),
      blobStore,
      urlBase: MEDIA_URL_BASE,
    };
    cache.set(db, services);
  }
  return services;
}

/**
 * Clé blob d'une variante persistée : retire le préfixe `urlBase` de son
 * URL (`<urlBase>/<clé>`), jamais exposée au client — le serving résout
 * toujours via les métadonnées du service.
 */
export function blobKeyFromVariantUrl(url: string, urlBase: string): string {
  if (urlBase.length > 0 && url.startsWith(`${urlBase}/`)) {
    return url.slice(urlBase.length + 1);
  }
  return url.startsWith("/") ? url.slice(1) : url;
}
