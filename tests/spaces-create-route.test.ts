import { describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { URL } from "node:url";
import { handleSpacesCreateRoutes } from "../src/server/routes/spaces-routes.js";

function fakeReq(
  method: string,
  url: string,
  body?: string,
  headers: Record<string, string> = {},
): IncomingMessage {
  const stream = new Readable({
    read() {
      if (body !== undefined) {
        this.push(body);
      }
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

function serviceStub() {
  return {
    createSpaceFromTemplate: vi.fn(async (name: string, template: string) => ({
      id: "space-created-1",
      name,
      slug: name.toLowerCase().replace(/\s+/g, "-"),
      template,
    })),
  };
}

const AUTH = { currentUserId: "usr-owner-1", tenantId: "default" };

describe("POST /api/spaces (création d'un Space)", () => {
  it("ignore les autres chemins", async () => {
    const { res } = fakeRes();
    const handled = await handleSpacesCreateRoutes(
      fakeReq("POST", "/api/spaces/space-1/proposals", "{}", JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces/space-1/proposals"),
      { ...AUTH, spaceService: serviceStub() },
    );
    expect(handled).toBe(false);
  });

  it("délègue GET /api/spaces au routeur BAC (liste gardée, entrée 6f)", async () => {
    const { res } = fakeRes();
    const handled = await handleSpacesCreateRoutes(
      fakeReq("GET", "/api/spaces", undefined, JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces"),
      { ...AUTH, spaceService: serviceStub() },
    );
    expect(handled).toBe(false);
  });

  it("refuse les autres méthodes que POST", async () => {
    const { res, output } = fakeRes();
    const handled = await handleSpacesCreateRoutes(
      fakeReq("PUT", "/api/spaces", undefined, JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces"),
      { ...AUTH, spaceService: serviceStub() },
    );
    expect(handled).toBe(true);
    expect(output.statusCode).toBe(405);
  });

  it("exige une session (invité → 401 JSON)", async () => {
    const { res, output } = fakeRes();
    const handled = await handleSpacesCreateRoutes(
      fakeReq("POST", "/api/spaces", JSON.stringify({ name: "Test" }), JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces"),
      { currentUserId: "guest", spaceService: serviceStub() },
    );
    expect(handled).toBe(true);
    expect(output.statusCode).toBe(401);
  });

  it("redirige un invité navigateur vers la connexion", async () => {
    const { res, output } = fakeRes();
    await handleSpacesCreateRoutes(
      fakeReq("POST", "/api/spaces", "name=Test&template=business", FORM_HEADERS),
      res,
      new URL("http://localhost/api/spaces"),
      { currentUserId: "guest", spaceService: serviceStub() },
    );
    expect(output.statusCode).toBe(303);
    expect(output.location).toBe("/login?next=%2Fspaces%3Fview%3Dnew");
  });

  it("valide le nom, le modèle et le code unique", async () => {
    const service = serviceStub();
    const cases: Array<[Record<string, string>, number, string]> = [
      [{ name: " ", template: "business" }, 400, "bad_name"],
      [{ name: "Atelier", template: "nope" }, 400, "bad_template"],
      [{ name: "Atelier", template: "business", slug: "Bad Slug!" }, 400, "bad_slug"],
    ];
    for (const [payload, status, code] of cases) {
      const { res, output } = fakeRes();
      await handleSpacesCreateRoutes(
        fakeReq("POST", "/api/spaces", JSON.stringify(payload), JSON_HEADERS),
        res,
        new URL("http://localhost/api/spaces"),
        { ...AUTH, spaceService: service },
      );
      expect(output.statusCode).toBe(status);
      expect(output.body).toContain(code);
    }
    expect(service.createSpaceFromTemplate).not.toHaveBeenCalled();
  });

  it("crée l'espace au nom de l'utilisateur en session (JSON → 201)", async () => {
    const service = serviceStub();
    const { res, output } = fakeRes();
    const handled = await handleSpacesCreateRoutes(
      fakeReq(
        "POST",
        "/api/spaces",
        JSON.stringify({ name: "Atelier Céramique", template: "store", slug: "atelier-ceramique" }),
        JSON_HEADERS,
      ),
      res,
      new URL("http://localhost/api/spaces"),
      { ...AUTH, spaceService: service },
    );

    expect(handled).toBe(true);
    expect(output.statusCode).toBe(201);
    expect(output.body).toContain('"id":"space-created-1"');
    const args = service.createSpaceFromTemplate.mock.calls[0]!;
    expect(args[0]).toBe("Atelier Céramique");
    expect(args[1]).toBe("store");
    expect(args[2]).toBe("usr-owner-1");
    expect(args[3]).toBe("default");
    expect(args[7]).toBe("atelier-ceramique");
  });

  it("redirige un formulaire HTML vers le profil du nouvel espace", async () => {
    const service = serviceStub();
    const { res, output } = fakeRes();
    await handleSpacesCreateRoutes(
      fakeReq("POST", "/api/spaces", "name=Atelier+Test&template=creator&slug=atelier-test", FORM_HEADERS),
      res,
      new URL("http://localhost/api/spaces"),
      { ...AUTH, spaceService: service },
    );
    expect(output.statusCode).toBe(303);
    expect(output.location).toBe("/spaces?view=profile&space=space-created-1&created=1");
    expect(service.createSpaceFromTemplate).toHaveBeenCalledOnce();
  });

  it("signale un code déjà pris (409)", async () => {
    const service = {
      createSpaceFromTemplate: vi.fn(async () => {
        const err = new Error("Le code « atelier » est déjà utilisé par un autre espace.");
        err.name = "SpaceSlugConflictError";
        throw err;
      }),
    };
    const { res, output } = fakeRes();
    await handleSpacesCreateRoutes(
      fakeReq("POST", "/api/spaces", JSON.stringify({ name: "Atelier", template: "business" }), JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces"),
      { ...AUTH, spaceService: service },
    );
    expect(output.statusCode).toBe(409);
    expect(output.body).toContain("déjà utilisé");
  });

  it("répond 503 si le service Espaces n'est pas injecté", async () => {
    const { res, output } = fakeRes();
    await handleSpacesCreateRoutes(
      fakeReq("POST", "/api/spaces", JSON.stringify({ name: "Atelier" }), JSON_HEADERS),
      res,
      new URL("http://localhost/api/spaces"),
      AUTH,
    );
    expect(output.statusCode).toBe(503);
  });
});
