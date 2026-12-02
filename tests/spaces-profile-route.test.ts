import { describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { URL } from "node:url";
import {
  handleSpacesProfileRoutes,
  type SpaceProfileService,
  type SpaceProfileSubject,
} from "../src/server/routes/spaces-routes.js";

function fakeReq(
  method: string,
  url: string,
  body?: string,
  headers: Record<string, string> = {},
): IncomingMessage {
  const stream = new Readable({
    read() {
      if (body !== undefined) this.push(body);
      this.push(null);
    },
  });
  return Object.assign(stream, {
    method,
    url,
    headers: { host: "localhost:3000", ...headers },
  }) as unknown as IncomingMessage;
}

function fakeRes(): {
  res: ServerResponse;
  output: { statusCode: number; body: string; location?: string };
} {
  const output = { statusCode: 0, body: "", location: undefined as string | undefined };
  const res = {
    writeHead: (statusCode: number, responseHeaders?: Record<string, string>) => {
      output.statusCode = statusCode;
      if (responseHeaders?.Location) output.location = responseHeaders.Location;
    },
    end: (chunk?: unknown) => {
      output.body = typeof chunk === "string" ? chunk : JSON.stringify(chunk);
    },
  } as unknown as ServerResponse;
  return { res, output };
}

const JSON_HEADERS = { "content-type": "application/json", accept: "application/json" };
const FORM_HEADERS = {
  "content-type": "application/x-www-form-urlencoded",
  accept: "text/html,application/xhtml+xml",
};

const SPACE: SpaceProfileSubject = {
  id: "space-1",
  ownerId: "usr-owner",
  team: [{ userId: "usr-owner", role: "owner" }],
};

function serviceStub(
  overrides: Partial<SpaceProfileService> = {},
): SpaceProfileService {
  return {
    getSpaceAsync: vi.fn(async (id: string) => (id === SPACE.id ? SPACE : undefined)),
    updateSpaceProfile: vi.fn(async () => ({
      id: "space-1",
      name: "Atelier Modifié",
      slug: "atelier",
    })),
    ...overrides,
  };
}

/** Guard identique à `isSpaceManager` sur la projection étroite. */
const canManage = vi.fn(
  (space: SpaceProfileSubject, viewer: { userId: string }) =>
    space.ownerId === viewer.userId,
);

const OWNER = { id: "usr-owner", roles: ["member"], permissions: [] };

function deps(service = serviceStub()) {
  return { currentUser: OWNER, spaceService: service, canManage };
}

describe("POST /api/spaces/:spaceId/profile", () => {
  it("ignore les autres chemins", async () => {
    const { res } = fakeRes();
    const handled = await handleSpacesProfileRoutes(
      fakeReq("POST", "/api/spaces/space-1/proposals", "{}", JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces/space-1/proposals"),
      deps(),
    );
    expect(handled).toBe(false);
  });

  it("refuse les méthodes autres que POST", async () => {
    const { res, output } = fakeRes();
    await handleSpacesProfileRoutes(
      fakeReq("GET", "/api/spaces/space-1/profile", undefined, JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces/space-1/profile"),
      deps(),
    );
    expect(output.statusCode).toBe(405);
  });

  it("exige une session (invité → 401 JSON, redirection HTML)", async () => {
    const { res, output } = fakeRes();
    await handleSpacesProfileRoutes(
      fakeReq("POST", "/api/spaces/space-1/profile", "{}", JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces/space-1/profile"),
      { ...deps(), currentUser: { id: "guest" } },
    );
    expect(output.statusCode).toBe(401);

    const html = fakeRes();
    await handleSpacesProfileRoutes(
      fakeReq("POST", "/api/spaces/space-1/profile", "name=X", FORM_HEADERS),
      html.res,
      new URL("http://localhost/api/spaces/space-1/profile"),
      { ...deps(), currentUser: { id: "guest" } },
    );
    expect(html.output.statusCode).toBe(303);
    expect(html.output.location).toContain("/login?next=");
  });

  it("répond 404 si le Space n'existe pas", async () => {
    const { res, output } = fakeRes();
    await handleSpacesProfileRoutes(
      fakeReq("POST", "/api/spaces/inconnu/profile", "{}", JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces/inconnu/profile"),
      deps(),
    );
    expect(output.statusCode).toBe(404);
    expect(output.body).toContain("not_found");
  });

  it("refuse un viewer qui ne gère pas le Space (403)", async () => {
    const service = serviceStub();
    const { res, output } = fakeRes();
    await handleSpacesProfileRoutes(
      fakeReq("POST", "/api/spaces/space-1/profile", "{}", JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces/space-1/profile"),
      {
        currentUser: { id: "usr-intrus" },
        spaceService: service,
        canManage,
      },
    );
    expect(output.statusCode).toBe(403);
    expect(service.updateSpaceProfile).not.toHaveBeenCalled();
  });

  it("n'accepte jamais un patch vide", async () => {
    const service = serviceStub();
    const { res, output } = fakeRes();
    await handleSpacesProfileRoutes(
      fakeReq("POST", "/api/spaces/space-1/profile", "{}", JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces/space-1/profile"),
      deps(service),
    );
    expect(output.statusCode).toBe(400);
    expect(output.body).toContain("empty_patch");
    expect(service.updateSpaceProfile).not.toHaveBeenCalled();
  });

  it("met à jour l'identité et redirige le formulaire avec saved=1", async () => {
    const service = serviceStub();
    const { res, output } = fakeRes();
    await handleSpacesProfileRoutes(
      fakeReq(
        "POST",
        "/api/spaces/space-1/profile",
        "name=Atelier+Modifi%C3%A9&category=venue&customDomain=atelier.exemple.com",
        FORM_HEADERS,
      ),
      res,
      new URL("http://localhost/api/spaces/space-1/profile"),
      deps(service),
    );
    expect(output.statusCode).toBe(303);
    expect(output.location).toBe(
      "/spaces?view=dashboard&page=settings&space=space-1&saved=1",
    );
    expect(service.updateSpaceProfile).toHaveBeenCalledWith("space-1", {
      name: "Atelier Modifié",
      category: "venue",
      customDomain: "atelier.exemple.com",
    });
  });

  it("renvoie l'identité mise à jour aux clients JSON (200)", async () => {
    const service = serviceStub();
    const { res, output } = fakeRes();
    await handleSpacesProfileRoutes(
      fakeReq(
        "POST",
        "/api/spaces/space-1/profile",
        JSON.stringify({ name: "Atelier Modifié" }),
        JSON_HEADERS,
      ),
      res,
      new URL("http://localhost/api/spaces/space-1/profile"),
      deps(service),
    );
    expect(output.statusCode).toBe(200);
    expect(output.body).toContain('"name":"Atelier Modifié"');
  });

  it("traduit une erreur de domaine en code stable (HTML → error=code)", async () => {
    const service = serviceStub({
      updateSpaceProfile: vi.fn(async () => {
        const error = new Error("Nom trop court.");
        error.name = "SpaceProfileError";
        Object.assign(error, { code: "bad_name" });
        throw error;
      }),
    });
    const { res, output } = fakeRes();
    await handleSpacesProfileRoutes(
      fakeReq("POST", "/api/spaces/space-1/profile", "name=X", FORM_HEADERS),
      res,
      new URL("http://localhost/api/spaces/space-1/profile"),
      deps(service),
    );
    expect(output.statusCode).toBe(303);
    expect(output.location).toContain("error=bad_name");
  });

  it("répond 503 quand le service n'est pas injecté", async () => {
    const { res, output } = fakeRes();
    await handleSpacesProfileRoutes(
      fakeReq("POST", "/api/spaces/space-1/profile", "{}", JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces/space-1/profile"),
      { currentUser: OWNER },
    );
    expect(output.statusCode).toBe(503);
  });
});
