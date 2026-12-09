/** Phase 6 — routes d'administration Experience (sans décision de permission locale). */
import { describe, expect, it } from "vitest";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleProfilesGet } from "./profiles.get.js";
import { handlePreviewPost } from "./preview.post.js";

function fakeReq(method: string, body = ""): IncomingMessage {
  const stream = Readable.from([body]) as unknown as IncomingMessage;
  Object.assign(stream, { method });
  return stream;
}

function fakeRes(): ServerResponse & { payload(): unknown } {
  const headers: Record<string, unknown> = {};
  let status = 0;
  let data = "";
  const res = {
    writeHead(code: number, h: Record<string, unknown>) {
      status = code;
      Object.assign(headers, h);
      return this;
    },
    end(chunk?: string) {
      data = chunk ?? "";
      return this;
    },
    payload() {
      return { status, headers, body: JSON.parse(data || "{}") };
    },
  };
  return res as unknown as ServerResponse & { payload(): unknown };
}

describe("server/experience — administration", () => {
  it("GET profiles : 403 sans rôle admin", async () => {
    const res = fakeRes();
    const handled = await handleProfilesGet(
      fakeReq("GET"),
      res,
      new URL("http://x/api/admin/experience/profiles"),
      undefined,
    );
    expect(handled).toBe(true);
    expect(res.payload()).toMatchObject({ status: 403 });
  });

  it("GET profiles : 6 profils valides pour un admin", async () => {
    const res = fakeRes();
    await handleProfilesGet(
      fakeReq("GET"),
      res,
      new URL("http://x/api/admin/experience/profiles"),
      "admin",
    );
    const result = res.payload() as {
      status: number;
      body: { profiles: unknown[] };
    };
    expect(result.status).toBe(200);
    expect(result.body.profiles).toHaveLength(6);
  });

  it("POST preview : résout un profil sans publier", async () => {
    const res = fakeRes();
    await handlePreviewPost(
      fakeReq("POST", JSON.stringify({ profileId: "accessible" })),
      res,
      new URL("http://x/api/admin/experience/preview"),
      "admin",
    );
    const result = res.payload() as {
      status: number;
      body: {
        preview: {
          profileId: string;
          configuration: { accessibility: { contrast: string } };
        };
      };
    };
    expect(result.status).toBe(200);
    expect(result.body.preview.profileId).toBe("accessible");
    expect(result.body.preview.configuration.accessibility.contrast).toBe(
      "AAA",
    );
  });

  it("POST preview : profil inconnu → 400 sans exception", async () => {
    const res = fakeRes();
    await handlePreviewPost(
      fakeReq("POST", JSON.stringify({ profileId: "inexistant" })),
      res,
      new URL("http://x/api/admin/experience/preview"),
      "admin",
    );
    expect(res.payload()).toMatchObject({ status: 400 });
  });

  it("les routes ne répondent pas aux autres chemins", async () => {
    const res = fakeRes();
    const handled = await handleProfilesGet(
      fakeReq("GET"),
      res,
      new URL("http://x/autre"),
      "admin",
    );
    expect(handled).toBe(false);
  });
});
