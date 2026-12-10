/**
 * @server/routes — Surface média Solara (ADR-0055 lot MEDIA-2) :
 * upload multipart borné gaté, serving public/privé indistinguishable,
 * suppression propriétaire — service générique réel adossé à un stockage
 * temporaire et un port image simulé (aucun asset de test persistant).
 */
import { describe, expect, it } from "vitest";
import { Readable } from "node:stream";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type * as http from "node:http";
import { Router } from "@mosaix/http";
import type { UserProfile } from "../../shell/profiles.js";
import {
  buildMediaServices,
  SOLARA_MEDIA_POLICY,
  type MediaApiServices,
} from "../media-api-wiring.js";
import {
  createInMemoryMediaMetadataStore,
  MediaServiceError,
  type MediaImageProcessingPort,
  type MediaProcessedImage,
} from "../../../packages/media/src/index.js";
import {
  handleSolaraMediaServing,
  handleSolaraRoutes,
  type SolaraRouteDeps,
} from "./solara-routes.js";

const OWNER = { id: "user-1", role: "member", permissions: [] } as unknown as UserProfile;
const OTHER = { id: "user-2", role: "member", permissions: [] } as unknown as UserProfile;

function processed(label: string, format = "webp"): MediaProcessedImage {
  return {
    buffer: Buffer.from(`img:${label}`),
    mimeType: `image/${format}`,
    width: 100,
    height: 100,
    format,
  };
}

function fakeImagePort(): MediaImageProcessingPort {
  return {
    async resize() {
      return processed("resize");
    },
    async convert(_input, options) {
      return processed("convert", options.format);
    },
    async generateThumbnail(_input, options) {
      return processed("thumbnail", options.format ?? "webp");
    },
    async processForGallery(_input, options) {
      const variants: Record<string, MediaProcessedImage> = {};
      for (const variant of options.variants) {
        variants[variant.suffix] = processed(`gallery-${variant.suffix}`, variant.format ?? "webp");
      }
      return {
        original: processed("gallery-original", "jpeg"),
        thumbnail: processed("thumbnail", options.thumbnail.format ?? "webp"),
        variants,
      };
    },
    async processForAvatar(_input, options) {
      return processed("avatar", options.format ?? "webp");
    },
    async processForCover(_input, options) {
      return processed("cover", options.format ?? "webp");
    },
  };
}

function makeServices(): MediaApiServices {
  const storageBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), "solara-media-test-"));
  return buildMediaServices({} as never, {
    storageBaseDir,
    imageProcessing: fakeImagePort(),
    metadataStore: createInMemoryMediaMetadataStore(),
  });
}

function makeDeps(
  services: MediaApiServices,
  overrides: Partial<SolaraRouteDeps> = {},
): SolaraRouteDeps {
  return {
    currentUser: OWNER,
    tenantId: "default",
    isAuthenticated: true,
    router: new Router(),
    mediaServices: () => services,
    ...overrides,
  };
}

function multipartBody(file: Buffer, filename = "test.png", mime = "image/png") {
  const boundary = "----solara-media-test-boundary";
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    body: Buffer.concat([head, file, tail]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

function makeRequest(
  method: string,
  rawBody: Buffer,
  contentType: string,
  headersOverride: Record<string, string> = {},
) {
  const req = Readable.from([rawBody]) as unknown as {
    method: string;
    headers: Record<string, string>;
  };
  req.method = method;
  req.headers = {
    "content-type": contentType,
    "content-length": String(rawBody.length),
    ...headersOverride,
  };
  return req as unknown as http.IncomingMessage;
}

function makeResponse() {
  const state = {
    status: 0,
    bodyText: "",
    bodyBytes: Buffer.alloc(0),
    headers: {} as Record<string, string | number>,
  };
  const res = {
    setHeader(name: string, value: string | number) {
      state.headers[name] = value;
    },
    writeHead(status: number, headers?: Record<string, string | number>) {
      state.status = status;
      if (headers) Object.assign(state.headers, headers);
      return res;
    },
    end(chunk?: Buffer | string) {
      if (chunk !== undefined) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
        state.bodyBytes = Buffer.concat([state.bodyBytes, buf]);
        state.bodyText += buf.toString("utf-8");
      }
    },
  };
  return { res: res as unknown as http.ServerResponse, state };
}

function urlOf(pathname: string): URL {
  return new URL(`http://localhost${pathname}`);
}

async function uploadViaRoute(
  services: MediaApiServices,
  depsOverrides: Partial<SolaraRouteDeps> = {},
  file: Buffer = Buffer.from("pixels"),
  mime = "image/png",
) {
  const { body, contentType } = multipartBody(file, "test.png", mime);
  const req = makeRequest("POST", body, contentType);
  const { res, state } = makeResponse();
  const handled = await handleSolaraRoutes(
    req,
    res,
    urlOf("/api/solara/media/upload"),
    makeDeps(services, depsOverrides),
  );
  return { handled, state };
}

describe("POST /api/solara/media/upload", () => {
  it("401 pour un invité (principal strict exigé)", async () => {
    const services = makeServices();
    const { state } = await uploadViaRoute(services, { isAuthenticated: false });
    expect(state.status).toBe(401);
  });

  it("413 quand le Content-Length dépasse le plafond route (12 Mio)", async () => {
    const services = makeServices();
    const { body, contentType } = multipartBody(Buffer.from("x"));
    const req = makeRequest("POST", body, contentType, {
      "content-length": String(13 * 1024 * 1024),
    });
    const { res, state } = makeResponse();
    await handleSolaraRoutes(req, res, urlOf("/api/solara/media/upload"), makeDeps(services));
    expect(state.status).toBe(413);
  });

  it("upload authentifié → 201 asset + variantes + URLs de serving résolues", async () => {
    const services = makeServices();
    const { state } = await uploadViaRoute(services);
    expect(state.status).toBe(201);
    const body = JSON.parse(state.bodyText) as {
      assetId: string;
      urls: Record<string, string>;
    };
    expect(typeof body.assetId).toBe("string");
    expect(body.urls["gallery"]).toBe(`/media/assets/${body.assetId}/gallery`);
    expect(body.urls["original"]).toBe(`/media/assets/${body.assetId}/original`);
    const asset = await services.service.getAsset(body.assetId);
    expect(asset?.visibility).toBe("public");
    expect(asset?.ownerSubject).toEqual({ namespace: "citadelle", type: "user", id: "user-1" });
    expect(asset?.variants.map((v) => v.role)).toContain("gallery");
  });

  it("mime refusé par la politique → 415 ; quota/taille service → 413", async () => {
    const services = makeServices();
    const mime = await uploadViaRoute(services, {}, Buffer.from("x"), "text/plain");
    expect(mime.state.status).toBe(415);

    const oversized: MediaApiServices = {
      ...services,
      service: {
        ...services.service,
        upload: async () => {
          throw new MediaServiceError(
            "Media upload refused: size 99999999 bytes exceeds maxBytesPerAsset 10485760",
          );
        },
      },
    };
    const quota = await uploadViaRoute(oversized);
    expect(quota.state.status).toBe(413);
    expect(SOLARA_MEDIA_POLICY.maxBytesPerAsset).toBe(10 * 1024 * 1024);
  });
});

describe("DELETE /api/solara/media/{assetId}", () => {
  it("propriétaire → 204 et asset tombstoné ; autre utilisateur → 403", async () => {
    const services = makeServices();
    const uploaded = await uploadViaRoute(services);
    const { assetId } = JSON.parse(uploaded.state.bodyText) as { assetId: string };

    const forbiddenReq = makeRequest("DELETE", Buffer.alloc(0), "application/json");
    const forbidden = makeResponse();
    await handleSolaraRoutes(
      forbiddenReq,
      forbidden.res,
      urlOf(`/api/solara/media/${assetId}`),
      makeDeps(services, { currentUser: OTHER }),
    );
    expect(forbidden.state.status).toBe(403);
    expect(await services.service.getAsset(assetId)).not.toBeNull();

    const deleteReq = makeRequest("DELETE", Buffer.alloc(0), "application/json");
    const deleted = makeResponse();
    await handleSolaraRoutes(
      deleteReq,
      deleted.res,
      urlOf(`/api/solara/media/${assetId}`),
      makeDeps(services),
    );
    expect(deleted.state.status).toBe(204);
    expect(await services.service.getAsset(assetId)).toBeNull();
  });

  it("asset inconnu → 404", async () => {
    const services = makeServices();
    const req = makeRequest("DELETE", Buffer.alloc(0), "application/json");
    const { res, state } = makeResponse();
    await handleSolaraRoutes(
      req,
      res,
      urlOf("/api/solara/media/inconnu-123"),
      makeDeps(services),
    );
    expect(state.status).toBe(404);
  });
});

describe("GET /media/assets/{assetId}/{role} (serving)", () => {
  async function uploadPublic(services: MediaApiServices): Promise<string> {
    const { state } = await uploadViaRoute(services);
    return (JSON.parse(state.bodyText) as { assetId: string }).assetId;
  }

  async function serve(
    services: MediaApiServices,
    assetId: string,
    role: string,
    depsOverrides: Partial<SolaraRouteDeps> = {},
  ) {
    const req = makeRequest("GET", Buffer.alloc(0), "application/json");
    const { res, state } = makeResponse();
    const handled = await handleSolaraMediaServing(
      req,
      res,
      urlOf(`/media/assets/${assetId}/${role}`),
      {
        currentUser: OWNER,
        tenantId: "default",
        isAuthenticated: true,
        mediaServices: () => services,
        ...depsOverrides,
      },
    );
    return { handled, state };
  }

  it("asset public → 200 pour tous, content-type de la variante", async () => {
    const services = makeServices();
    const assetId = await uploadPublic(services);

    const asGuest = await serve(services, assetId, "gallery", { isAuthenticated: false });
    expect(asGuest.handled).toBe(true);
    expect(asGuest.state.status).toBe(200);
    expect(asGuest.state.headers["Content-Type"]).toBe("image/jpeg");
    expect(asGuest.state.bodyBytes.toString("utf-8")).toBe("img:gallery-original");
  });

  it("asset privé → propriétaire du même tenant uniquement (autre/invité → 404)", async () => {
    const services = makeServices();
    const now = new Date();
    const ownerSubject = { namespace: "citadelle", type: "user", id: "user-1" };
    const asset = await services.service.upload(
      {
        ownerSubject,
        tenantId: "default",
        mime: "image/png",
        buffer: Buffer.from("secret-pixels"),
        visibility: "private",
      },
      { id: "user-1", tenantId: "default", subject: ownerSubject, now },
      SOLARA_MEDIA_POLICY,
    );

    const asOwner = await serve(services, asset.id, "gallery");
    expect(asOwner.state.status).toBe(200);

    const asOther = await serve(services, asset.id, "gallery", { currentUser: OTHER });
    expect(asOther.state.status).toBe(404);

    const asGuest = await serve(services, asset.id, "gallery", { isAuthenticated: false });
    expect(asGuest.state.status).toBe(404);
    // Indistinguishable : même corps que l'asset inconnu.
    expect(asGuest.state.bodyText).toBe(asOther.state.bodyText);
  });

  it("rôle invalide et asset inconnu → 404 indistinguishable", async () => {
    const services = makeServices();
    const assetId = await uploadPublic(services);

    const badRole = await serve(services, assetId, "role-inexistant");
    const unknown = await serve(services, "asset-inconnu-123", "gallery");
    expect(badRole.state.status).toBe(404);
    expect(unknown.state.status).toBe(404);
    expect(badRole.state.bodyText).toBe(unknown.state.bodyText);
  });
});
