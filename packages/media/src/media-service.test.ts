import { describe, expect, it } from "vitest";

import type { ActorReference } from "@mosaix/contracts";

import {
  MEDIA_DEFAULT_GALLERY_OPTIONS,
  MediaServiceError,
  createMediaMetadataStore,
  createMediaService,
  createStoragePortMediaBlobStore,
} from "./index.js";
import type {
  MediaActor,
  MediaBlobStore,
  MediaImageProcessingPort,
  MediaPolicy,
  MediaProcessedImage,
  MediaStoragePortLike,
  MediaUploadInput,
} from "./index.js";

const NOW = new Date("2026-12-10T12:00:00.000Z");
const USER_OWNER: ActorReference = {
  namespace: "solara",
  type: "user",
  id: "user-1",
};
const SPACE_OWNER: ActorReference = {
  namespace: "spaces",
  type: "space",
  id: "space-1",
};
const BYTES = Buffer.from("0123456789");

function ownerActor(overrides: Partial<MediaActor> = {}): MediaActor {
  return { id: "user-1", tenantId: "tenant-1", now: NOW, ...overrides };
}

function makeInput(
  overrides: Partial<MediaUploadInput> = {},
): MediaUploadInput {
  return {
    ownerSubject: USER_OWNER,
    tenantId: "tenant-1",
    mime: "image/png",
    buffer: BYTES,
    ...overrides,
  };
}

function makePolicy(overrides: Partial<MediaPolicy> = {}): MediaPolicy {
  return {
    allowedMimes: ["image/png", "application/pdf"],
    maxAssetsPerOwner: 10,
    maxBytesPerAsset: 1024,
    maxTotalBytesPerOwner: 10000,
    ...overrides,
  };
}

function processed(
  label: string,
  width: number,
  height: number,
  format = "webp",
): MediaProcessedImage {
  return {
    buffer: Buffer.from(`img:${label}`),
    mimeType: `image/${format}`,
    width,
    height,
    format,
  };
}

interface RecordedCall {
  readonly op: string;
  readonly options?: unknown;
}

function makeFakeImagePort(
  options: { failAvatar?: boolean; delayMs?: number } = {},
) {
  const calls: RecordedCall[] = [];
  async function maybeDelay(): Promise<void> {
    if (options.delayMs !== undefined) {
      await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    }
  }
  const port: MediaImageProcessingPort = {
    async resize(input, resizeOptions) {
      calls.push({ op: "resize", options: resizeOptions });
      return processed(
        "resize",
        resizeOptions.width ?? 100,
        resizeOptions.height ?? 100,
      );
    },
    async convert(input, convertOptions) {
      calls.push({ op: "convert", options: convertOptions });
      return processed("convert", 100, 100, convertOptions.format);
    },
    async generateThumbnail(input, thumbnailOptions) {
      calls.push({ op: "generateThumbnail", options: thumbnailOptions });
      return processed(
        "thumbnail",
        thumbnailOptions.maxDimension,
        thumbnailOptions.maxDimension,
        thumbnailOptions.format ?? "webp",
      );
    },
    async processForGallery(input, galleryOptions) {
      calls.push({ op: "processForGallery", options: galleryOptions });
      const variants: Record<string, MediaProcessedImage> = {};
      for (const variant of galleryOptions.variants) {
        variants[variant.suffix] = processed(
          `gallery-${variant.suffix}`,
          variant.width,
          variant.height ?? 600,
          variant.format ?? "webp",
        );
      }
      return {
        original: processed("gallery-original", 1200, 800, "jpeg"),
        thumbnail: processed(
          "gallery-thumbnail",
          galleryOptions.thumbnail.maxDimension,
          galleryOptions.thumbnail.maxDimension,
          galleryOptions.thumbnail.format ?? "webp",
        ),
        variants,
      };
    },
    async processForAvatar(input, avatarOptions) {
      await maybeDelay();
      calls.push({ op: "processForAvatar", options: avatarOptions });
      if (options.failAvatar === true) {
        throw new Error("sharp boom");
      }
      return processed(
        "avatar",
        avatarOptions.size,
        avatarOptions.size,
        avatarOptions.format ?? "webp",
      );
    },
    async processForCover(input, coverOptions) {
      calls.push({ op: "processForCover", options: coverOptions });
      return processed(
        "cover",
        coverOptions.width,
        coverOptions.height,
        coverOptions.format ?? "webp",
      );
    },
  };
  return { port, calls };
}

function makeFakeBlobStore(
  options: { failOnPut?: number; failDeleteKeys?: readonly string[] } = {},
) {
  const blobs = new Map<string, Buffer>();
  const puts: string[] = [];
  // Clés dont le delete échoue (injection d'échec blob, retirable par le test).
  const failDeleteKeys = new Set(options.failDeleteKeys ?? []);
  const store: MediaBlobStore = {
    async put(key, content) {
      puts.push(key);
      if (options.failOnPut === puts.length) {
        throw new Error("disk full");
      }
      blobs.set(key, Buffer.from(content));
    },
    async get(key) {
      const content = blobs.get(key);
      return content === undefined ? null : Buffer.from(content);
    },
    async delete(key) {
      if (failDeleteKeys.has(key)) {
        throw new Error(`delete boom: ${key}`);
      }
      blobs.delete(key);
    },
  };
  return { store, blobs, puts, failDeleteKeys };
}

function setup(
  options: {
    failAvatar?: boolean;
    failOnPut?: number;
    failDeleteKeys?: readonly string[];
    withImagePort?: boolean;
    delayMs?: number;
    allowedKeyPrefixes?: readonly string[];
    urlBase?: string;
  } = {},
) {
  const metadataStore = createMediaMetadataStore();
  const blobFake = makeFakeBlobStore({
    ...(options.failOnPut !== undefined
      ? { failOnPut: options.failOnPut }
      : {}),
    ...(options.failDeleteKeys !== undefined
      ? { failDeleteKeys: options.failDeleteKeys }
      : {}),
  });
  const imageFake = makeFakeImagePort({
    ...(options.failAvatar !== undefined
      ? { failAvatar: options.failAvatar }
      : {}),
    ...(options.delayMs !== undefined ? { delayMs: options.delayMs } : {}),
  });
  let seq = 0;
  const service = createMediaService({
    metadataStore,
    blobStore: blobFake.store,
    ...(options.withImagePort === false
      ? {}
      : { imageProcessing: imageFake.port }),
    idGenerator: () => `asset-${++seq}`,
    ...(options.allowedKeyPrefixes !== undefined
      ? { allowedKeyPrefixes: options.allowedKeyPrefixes }
      : {}),
    ...(options.urlBase !== undefined ? { urlBase: options.urlBase } : {}),
  });
  return { service, metadataStore, blobFake, imageFake };
}

function blobKeyOf(url: string): string {
  return url.replace("/media/", "");
}

describe("upload complet", () => {
  it("génère les variantes via le port enregistré, écrit les blobs, persiste l'asset", async () => {
    const { service, metadataStore, blobFake, imageFake } = setup();

    const asset = await service.upload(
      makeInput({ visibility: "public", variantRoles: ["gallery", "avatar"] }),
      ownerActor(),
      makePolicy(),
    );

    expect(asset.id).toBe("asset-1");
    expect(asset.ownerSubject).toEqual(USER_OWNER);
    expect(asset.tenantId).toBe("tenant-1");
    expect(asset.mime).toBe("image/png");
    expect(asset.sizeBytes).toBe(BYTES.length);
    expect(asset.visibility).toBe("public");
    expect(asset.deletedAt).toBeUndefined();
    expect(asset.provenance).toEqual({
      source: "media-upload",
      uploadedBy: "user-1",
      at: NOW.toISOString(),
    });

    expect(imageFake.calls.map((call) => call.op)).toEqual([
      "processForGallery",
      "processForAvatar",
    ]);
    expect(imageFake.calls[0].options).toEqual(MEDIA_DEFAULT_GALLERY_OPTIONS);

    expect(asset.variants.map((variant) => variant.role)).toEqual([
      "original",
      "gallery",
      "gallery-thumbnail",
      "gallery-lg",
      "gallery-md",
      "gallery-sm",
      "avatar",
    ]);
    const gallery = asset.variants.find(
      (variant) => variant.role === "gallery",
    );
    expect(gallery).toMatchObject({ width: 1200, height: 800, format: "jpeg" });
    expect(gallery?.url).toBe(
      "/media/tenant-1/solara/user/user-1/asset-1/gallery.jpeg",
    );

    for (const variant of asset.variants) {
      const content = await blobFake.store.get(blobKeyOf(variant.url));
      expect(content).not.toBeNull();
    }
    const original = await blobFake.store.get(blobKeyOf(asset.variants[0].url));
    expect(original?.equals(BYTES)).toBe(true);

    expect(
      (await service.listByOwner(USER_OWNER, "tenant-1")).map((a) => a.id),
    ).toEqual(["asset-1"]);
    expect(await metadataStore.get("asset-1")).toMatchObject({ id: "asset-1" });
  });

  it("defaults image uploads to the gallery role and visibility to private", async () => {
    const { service } = setup();

    const asset = await service.upload(makeInput(), ownerActor(), makePolicy());

    expect(asset.visibility).toBe("private");
    expect(asset.variants.map((variant) => variant.role)).toContain("gallery");
  });

  it("stores a non-image upload as original only, without transforms", async () => {
    const { service, imageFake } = setup();

    const asset = await service.upload(
      makeInput({ mime: "application/pdf", buffer: Buffer.from("%PDF-1") }),
      ownerActor(),
      makePolicy(),
    );

    expect(asset.variants.map((variant) => variant.role)).toEqual(["original"]);
    expect(imageFake.calls).toHaveLength(0);

    await expect(
      service.upload(
        makeInput({
          mime: "application/pdf",
          variantRoles: ["gallery"],
        }),
        ownerActor(),
        makePolicy(),
      ),
    ).rejects.toThrow(/variant roles require an image mime/);
  });
});

describe("politique fail-closed et validation", () => {
  it("refuse sans politique, sans appel transform ni écriture", async () => {
    const { service, blobFake, imageFake } = setup();

    await expect(service.upload(makeInput(), ownerActor())).rejects.toThrow(
      MediaServiceError,
    );
    await expect(service.upload(makeInput(), ownerActor())).rejects.toThrow(
      /policy is required/,
    );
    expect(imageFake.calls).toHaveLength(0);
    expect(blobFake.puts).toHaveLength(0);
    expect(await service.listByOwner(USER_OWNER, "tenant-1")).toHaveLength(0);
  });

  it("refuse une politique sans allowedMimes et un mime hors politique", async () => {
    const { service } = setup();

    await expect(
      service.upload(
        makeInput(),
        ownerActor(),
        makePolicy({ allowedMimes: [] }),
      ),
    ).rejects.toThrow(/allowedMimes/);
    await expect(
      service.upload(
        makeInput({ mime: "image/gif" }),
        ownerActor(),
        makePolicy(),
      ),
    ).rejects.toThrow(/not allowed by policy/);
    expect(await service.listByOwner(USER_OWNER, "tenant-1")).toHaveLength(0);
  });

  it("refuse un rôle custom non déclaré et une définition custom ambiguë", async () => {
    const { service, blobFake, imageFake } = setup();

    await expect(
      service.upload(
        makeInput({ variantRoles: ["huge-wall"] }),
        ownerActor(),
        makePolicy(),
      ),
    ).rejects.toThrow(/not declared in policy/);
    await expect(
      service.upload(
        makeInput({ variantRoles: ["card-art"] }),
        ownerActor(),
        makePolicy({
          customVariants: {
            "card-art": {
              operation: "resize",
              resize: { width: 64 },
              convert: { format: "webp" },
            },
          },
        }),
      ),
    ).rejects.toThrow(/declares convert options/);

    expect(imageFake.calls).toHaveLength(0);
    expect(blobFake.puts).toHaveLength(0);
    expect(await service.listByOwner(USER_OWNER, "tenant-1")).toHaveLength(0);
  });

  it("génère un rôle custom borné par la politique via l'opération déclarée", async () => {
    const { service, imageFake } = setup();

    const asset = await service.upload(
      makeInput({ variantRoles: ["card-art"] }),
      ownerActor(),
      makePolicy({
        customVariants: {
          "card-art": { operation: "resize", resize: { width: 64 } },
        },
      }),
    );

    expect(imageFake.calls).toEqual([{ op: "resize", options: { width: 64 } }]);
    expect(asset.variants.map((variant) => variant.role)).toEqual([
      "original",
      "card-art",
    ]);
  });
});

describe("quotas propriétaire+tenant", () => {
  it("refuse au-delà de maxAssetsPerOwner sans écrire", async () => {
    const { service, blobFake } = setup();
    const quotaPolicy = makePolicy({ maxAssetsPerOwner: 1 });

    await service.upload(
      makeInput({ variantRoles: [] }),
      ownerActor(),
      quotaPolicy,
    );
    const putsAfterFirst = blobFake.puts.length;

    await expect(
      service.upload(
        makeInput({ variantRoles: [] }),
        ownerActor(),
        quotaPolicy,
      ),
    ).rejects.toThrow(/maxAssetsPerOwner/);
    expect(blobFake.puts).toHaveLength(putsAfterFirst);
    expect(await service.listByOwner(USER_OWNER, "tenant-1")).toHaveLength(1);
  });

  it("refuse au-delà de maxTotalBytesPerOwner et de maxBytesPerAsset", async () => {
    const { service } = setup();

    await service.upload(
      makeInput({ variantRoles: [] }),
      ownerActor(),
      makePolicy({ maxTotalBytesPerOwner: 15 }),
    );
    await expect(
      service.upload(
        makeInput({ variantRoles: [] }),
        ownerActor(),
        makePolicy({ maxTotalBytesPerOwner: 15 }),
      ),
    ).rejects.toThrow(/maxTotalBytesPerOwner/);

    await expect(
      service.upload(
        makeInput({ variantRoles: [], buffer: Buffer.alloc(20) }),
        ownerActor(),
        makePolicy({ maxBytesPerAsset: 5 }),
      ),
    ).rejects.toThrow(/maxBytesPerAsset/);
    expect(await service.listByOwner(USER_OWNER, "tenant-1")).toHaveLength(1);
  });
});

describe("horodatage injecté par opération (discipline Trust)", () => {
  it("refuse upload et delete sans actor.now valide, sans écriture", async () => {
    const { service, blobFake } = setup();

    await expect(
      service.upload(
        makeInput({ variantRoles: [] }),
        ownerActor({ now: undefined }),
        makePolicy(),
      ),
    ).rejects.toThrow(/actor\.now/);
    expect(blobFake.puts).toHaveLength(0);

    const asset = await service.upload(
      makeInput({ variantRoles: [] }),
      ownerActor(),
      makePolicy(),
    );
    await expect(
      service.delete(asset.id, ownerActor({ now: undefined }), "tenant-1"),
    ).rejects.toThrow(/actor\.now/);
    expect(await service.getAsset(asset.id)).not.toBeNull();
  });

  it("accepte l'entrée bytes du périmètre (alternative à buffer)", async () => {
    const { service } = setup();

    const asset = await service.upload(
      makeInput({ buffer: undefined, bytes: BYTES, variantRoles: [] }),
      ownerActor(),
      makePolicy(),
    );

    expect(asset.sizeBytes).toBe(BYTES.length);
    expect(asset.provenance.at).toBe(NOW.toISOString());
  });
});

describe("uploads concurrents du même propriétaire", () => {
  it("sérialise par propriétaire+tenant : le quota agrégé n'est jamais dépassé", async () => {
    const { service } = setup({ delayMs: 20 });
    const quotaPolicy = makePolicy({ maxAssetsPerOwner: 2 });

    const results = await Promise.allSettled([
      service.upload(
        makeInput({ variantRoles: ["avatar"] }),
        ownerActor(),
        quotaPolicy,
      ),
      service.upload(
        makeInput({ variantRoles: ["avatar"] }),
        ownerActor(),
        quotaPolicy,
      ),
      service.upload(
        makeInput({ variantRoles: ["avatar"] }),
        ownerActor(),
        quotaPolicy,
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(1);
    expect(
      String(rejected[0].status === "rejected" ? rejected[0].reason : ""),
    ).toMatch(/maxAssetsPerOwner/);
    expect(await service.listByOwner(USER_OWNER, "tenant-1")).toHaveLength(2);
  });
});

describe("suppression", () => {
  it("pose le tombstone, supprime les blobs et masque l'asset", async () => {
    const { service, blobFake } = setup();
    const asset = await service.upload(
      makeInput({ visibility: "public" }),
      ownerActor(),
      makePolicy(),
    );

    const deleted = await service.delete(asset.id, ownerActor(), "tenant-1");

    expect(deleted.deletedAt).toBe(NOW.toISOString());
    expect(deleted.provenance.uploadedBy).toBe("user-1");
    expect(await service.getAsset(asset.id)).toBeNull();
    const tombstone = await service.getAsset(asset.id, {
      includeDeleted: true,
    });
    expect(tombstone?.deletedAt).toBe(NOW.toISOString());
    expect(await service.listByOwner(USER_OWNER, "tenant-1")).toHaveLength(0);
    expect(
      await service.listByOwner(USER_OWNER, "tenant-1", {
        includeDeleted: true,
      }),
    ).toHaveLength(1);
    for (const variant of asset.variants) {
      expect(await blobFake.store.get(blobKeyOf(variant.url))).toBeNull();
    }
    await expect(service.resolveUrl(asset.id, "gallery")).resolves.toBeNull();
  });

  it("refuse un delete par un autre propriétaire et par un autre tenant", async () => {
    const { service, blobFake } = setup();
    const asset = await service.upload(
      makeInput({ variantRoles: [] }),
      ownerActor(),
      makePolicy(),
    );

    await expect(
      service.delete(asset.id, ownerActor({ id: "user-2" }), "tenant-1"),
    ).rejects.toThrow(/not the owner/);
    await expect(
      service.delete(asset.id, ownerActor(), "tenant-2"),
    ).rejects.toThrow(/tenant mismatch/);

    expect(await service.getAsset(asset.id)).not.toBeNull();
    expect(
      await blobFake.store.get(blobKeyOf(asset.variants[0].url)),
    ).not.toBeNull();
  });
});

describe("storageKey explicite (Media-2 lot 2)", () => {
  it("écrit le blob principal au storageKey exact et les variantes sous la même racine", async () => {
    const { service, blobFake, imageFake } = setup({
      allowedKeyPrefixes: ["vendables"],
    });

    const asset = await service.upload(
      makeInput({
        visibility: "public",
        storageKey: "vendables/v1/media_x.webp",
        variantRoles: ["gallery"],
      }),
      ownerActor(),
      makePolicy(),
    );

    expect(imageFake.calls.map((call) => call.op)).toEqual([
      "processForGallery",
    ]);
    // Original (source) et gallery (rendu principal) partagent la clé
    // explicite : écriture dédupliquée, dernière valeur gagnante.
    expect(blobFake.puts).toEqual([
      "vendables/v1/media_x.webp",
      "vendables/v1/thumbs/media_x.webp",
      "vendables/v1/variants/media_x-lg.webp",
      "vendables/v1/variants/media_x-md.webp",
      "vendables/v1/variants/media_x-sm.webp",
    ]);
    expect(asset.variants.map((variant) => [variant.role, variant.url])).toEqual([
      ["original", "/media/vendables/v1/media_x.webp"],
      ["gallery", "/media/vendables/v1/media_x.webp"],
      ["gallery-thumbnail", "/media/vendables/v1/thumbs/media_x.webp"],
      ["gallery-lg", "/media/vendables/v1/variants/media_x-lg.webp"],
      ["gallery-md", "/media/vendables/v1/variants/media_x-md.webp"],
      ["gallery-sm", "/media/vendables/v1/variants/media_x-sm.webp"],
    ]);
    expect(
      (await blobFake.store.get("vendables/v1/media_x.webp"))?.toString(),
    ).toBe("img:gallery-original");
    expect(
      (await blobFake.store.get("vendables/v1/thumbs/media_x.webp"))?.toString(),
    ).toBe("img:gallery-thumbnail");
  });

  it("suffixe du format un storageKey sans extension", async () => {
    const { service, blobFake } = setup({
      allowedKeyPrefixes: ["vendables"],
    });

    const asset = await service.upload(
      makeInput({
        mime: "application/pdf",
        buffer: Buffer.from("%PDF-1"),
        storageKey: "vendables/v1/media_x",
        variantRoles: [],
      }),
      ownerActor(),
      makePolicy(),
    );

    expect(asset.variants).toEqual([
      { role: "original", url: "/media/vendables/v1/media_x.pdf", format: "pdf" },
    ]);
    expect(
      (await blobFake.store.get("vendables/v1/media_x.pdf"))?.toString(),
    ).toBe("%PDF-1");
  });

  it("refuse un préfixe hors allowedKeyPrefixes avant toute écriture (frontière incluse)", async () => {
    const { service, blobFake, imageFake } = setup({
      allowedKeyPrefixes: ["vendables"],
    });

    for (const storageKey of ["uploads/v1/x.webp", "vendables-evil/x.webp"]) {
      await expect(
        service.upload(
          makeInput({ storageKey }),
          ownerActor(),
          makePolicy(),
        ),
      ).rejects.toThrow(MediaServiceError);
      await expect(
        service.upload(
          makeInput({ storageKey }),
          ownerActor(),
          makePolicy(),
        ),
      ).rejects.toThrow(/does not start with any allowedKeyPrefixes/);
    }
    expect(blobFake.puts).toHaveLength(0);
    expect(imageFake.calls).toHaveLength(0);
    expect(await service.listByOwner(USER_OWNER, "tenant-1")).toHaveLength(0);
  });

  it("refuse tout storageKey sans allowedKeyPrefixes configuré (fail-closed)", async () => {
    const { service, blobFake } = setup();

    await expect(
      service.upload(
        makeInput({ storageKey: "vendables/v1/x.webp", variantRoles: [] }),
        ownerActor(),
        makePolicy(),
      ),
    ).rejects.toThrow(/no allowedKeyPrefixes configured/);
    expect(blobFake.puts).toHaveLength(0);
  });

  it("refuse les segments invalides avant toute écriture", async () => {
    const { service, blobFake, imageFake } = setup({
      allowedKeyPrefixes: ["vendables"],
    });

    const invalidKeys = [
      "../etc/x.pdf",
      "/vendables/x.pdf",
      "vendables\\x.pdf",
      "vendables//x.pdf",
      "vendables/./x.pdf",
      "vendables/../x.pdf",
      "vendables/x.pdf/",
      "vendables/x y.pdf",
      "",
    ];
    for (const storageKey of invalidKeys) {
      await expect(
        service.upload(
          makeInput({ storageKey, variantRoles: [] }),
          ownerActor(),
          makePolicy(),
        ),
      ).rejects.toThrow(/storageKey/);
    }
    expect(blobFake.puts).toHaveLength(0);
    expect(imageFake.calls).toHaveLength(0);
    expect(await service.listByOwner(USER_OWNER, "tenant-1")).toHaveLength(0);
  });

  it("sans storageKey, la clé générée interne est inchangée", async () => {
    const { service, blobFake } = setup({
      allowedKeyPrefixes: ["vendables"],
    });

    const asset = await service.upload(
      makeInput({ variantRoles: [] }),
      ownerActor(),
      makePolicy(),
    );

    expect(asset.variants[0]?.url).toBe(
      "/media/tenant-1/solara/user/user-1/asset-1/original.png",
    );
    expect(blobFake.puts).toEqual([
      "tenant-1/solara/user/user-1/asset-1/original.png",
    ]);
  });

  it("refuse à la construction un allowedKeyPrefixes invalide", () => {
    const metadataStore = createMediaMetadataStore();
    const blobFake = makeFakeBlobStore();
    expect(() =>
      createMediaService({
        metadataStore,
        blobStore: blobFake.store,
        allowedKeyPrefixes: ["../bad"],
      }),
    ).toThrow(/allowedKeyPrefixes/);
  });
});

describe("delete partiel puis retry (idempotent reprenable)", () => {
  it("échec blob : erreur avec assetId, tombstone posé, retry termine le nettoyage", async () => {
    const thumbKey = "vendables/v1/thumbs/media_x.webp";
    const { service, blobFake } = setup({
      allowedKeyPrefixes: ["vendables"],
      failDeleteKeys: [thumbKey],
    });

    const asset = await service.upload(
      makeInput({
        storageKey: "vendables/v1/media_x.webp",
        variantRoles: ["gallery"],
      }),
      ownerActor(),
      makePolicy(),
    );

    const failure = await service
      .delete(asset.id, ownerActor(), "tenant-1")
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(failure).toBeInstanceOf(MediaServiceError);
    expect(String(failure)).toContain(asset.id);
    expect(String(failure)).toMatch(/retry delete/);

    // Tombstone déjà posé : asset invisible, blobs non encore supprimés présents.
    expect(await service.getAsset(asset.id)).toBeNull();
    const tombstone = await service.getAsset(asset.id, {
      includeDeleted: true,
    });
    expect(tombstone?.deletedAt).toBe(NOW.toISOString());
    expect(await blobFake.store.get(thumbKey)).not.toBeNull();
    expect(await blobFake.store.get("vendables/v1/media_x.webp")).toBeNull();

    // Retry : le delete sur asset tombstoné est toléré et supprime le reste.
    blobFake.failDeleteKeys.delete(thumbKey);
    const deleted = await service.delete(asset.id, ownerActor(), "tenant-1");
    expect(deleted.deletedAt).toBe(NOW.toISOString());
    for (const key of [
      "vendables/v1/media_x.webp",
      thumbKey,
      "vendables/v1/variants/media_x-lg.webp",
      "vendables/v1/variants/media_x-md.webp",
      "vendables/v1/variants/media_x-sm.webp",
    ]) {
      expect(await blobFake.store.get(key)).toBeNull();
    }
  });
});

describe("resolveUrl", () => {
  it("sert un public sans requester et borne un privé au propriétaire du tenant", async () => {
    const { service } = setup();
    const publicAsset = await service.upload(
      makeInput({ visibility: "public", variantRoles: ["gallery"] }),
      ownerActor(),
      makePolicy(),
    );
    const privateAsset = await service.upload(
      makeInput({ visibility: "private", variantRoles: ["gallery"] }),
      ownerActor(),
      makePolicy(),
    );

    const publicUrl = await service.resolveUrl(publicAsset.id, "gallery");
    expect(publicUrl).toBe(
      publicAsset.variants.find((variant) => variant.role === "gallery")?.url,
    );

    await expect(
      service.resolveUrl(privateAsset.id, "gallery"),
    ).rejects.toThrow(/requires an authorized requester/);
    await expect(
      service.resolveUrl(
        privateAsset.id,
        "gallery",
        ownerActor({ tenantId: "tenant-2" }),
      ),
    ).rejects.toThrow(/tenant mismatch/);
    await expect(
      service.resolveUrl(
        privateAsset.id,
        "gallery",
        ownerActor({ id: "user-2" }),
      ),
    ).rejects.toThrow(/not the owner/);

    const privateUrl = await service.resolveUrl(
      privateAsset.id,
      "gallery",
      ownerActor(),
    );
    expect(privateUrl).toBe(
      privateAsset.variants.find((variant) => variant.role === "gallery")?.url,
    );
    await expect(
      service.resolveUrl(privateAsset.id, "cover", ownerActor()),
    ).resolves.toBeNull();
    await expect(
      service.resolveUrl("asset-inconnu", "gallery"),
    ).resolves.toBeNull();
  });
});

describe("échecs en cours d'upload : atomicité visible", () => {
  it("échec transform sur le second rôle : aucun asset visible, aucun blob écrit", async () => {
    const { service, blobFake } = setup({ failAvatar: true });

    await expect(
      service.upload(
        makeInput({ variantRoles: ["gallery", "avatar"] }),
        ownerActor(),
        makePolicy(),
      ),
    ).rejects.toThrow(/variant generation failed for role avatar/);

    expect(blobFake.puts).toHaveLength(0);
    expect(blobFake.blobs.size).toBe(0);
    expect(
      await blobFake.store.get(
        "tenant-1/solara/user/user-1/asset-1/original.png",
      ),
    ).toBeNull();
    expect(await service.getAsset("asset-1")).toBeNull();
    expect(await service.listByOwner(USER_OWNER, "tenant-1")).toHaveLength(0);
  });

  it("échec d'écriture du second blob : le premier blob est nettoyé, aucun asset", async () => {
    const { service, blobFake } = setup({ failOnPut: 2 });

    await expect(
      service.upload(makeInput(), ownerActor(), makePolicy()),
    ).rejects.toThrow(/blob persistence failed/);

    expect(blobFake.blobs.size).toBe(0);
    expect(
      await blobFake.store.get(
        "tenant-1/solara/user/user-1/asset-1/original.png",
      ),
    ).toBeNull();
    expect(await service.listByOwner(USER_OWNER, "tenant-1")).toHaveLength(0);
  });
});

describe("propriété space via contexte explicite", () => {
  it("exige la preuve d'appartenance pour upload/delete d'un sujet space", async () => {
    const { service } = setup();
    const member: MediaActor = {
      id: "user-9",
      tenantId: "tenant-1",
      now: NOW,
      spaceMembership: { spaceSubject: SPACE_OWNER, role: "member" },
    };

    const asset = await service.upload(
      makeInput({ ownerSubject: SPACE_OWNER, variantRoles: [] }),
      member,
      makePolicy(),
    );
    expect(asset.ownerSubject).toEqual(SPACE_OWNER);

    await expect(
      service.upload(
        makeInput({ ownerSubject: SPACE_OWNER, variantRoles: [] }),
        { id: "user-9", tenantId: "tenant-1" },
        makePolicy(),
      ),
    ).rejects.toThrow(/not the owner/);
    await expect(
      service.delete(
        asset.id,
        { id: "user-9", tenantId: "tenant-1" },
        "tenant-1",
      ),
    ).rejects.toThrow(/not the owner/);

    const deleted = await service.delete(asset.id, member, "tenant-1");
    expect(deleted.deletedAt).toBe(NOW.toISOString());
  });
});

describe("adaptation StoragePort réel", () => {
  it("adosse MediaBlobStore sur un StoragePort (write/read/delete/exists)", async () => {
    const files = new Map<string, Buffer>();
    const storage: MediaStoragePortLike = {
      async write(path, content) {
        files.set(path, Buffer.from(content));
      },
      async read(path) {
        const content = files.get(path);
        if (content === undefined) {
          throw new Error(`missing ${path}`);
        }
        return content;
      },
      async readString(path) {
        return (await this.read(path)).toString("utf-8");
      },
      async delete(path) {
        files.delete(path);
      },
      async exists(path) {
        return files.has(path);
      },
    };
    const blobStore = createStoragePortMediaBlobStore(storage);

    await blobStore.put("a/b.png", Buffer.from("bytes"));
    expect((await blobStore.get("a/b.png"))?.toString()).toBe("bytes");
    expect(await blobStore.get("absent.png")).toBeNull();
    await blobStore.delete("a/b.png");
    expect(await blobStore.get("a/b.png")).toBeNull();
  });
});
