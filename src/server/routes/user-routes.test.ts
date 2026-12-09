/**
 * @server/routes — Sélection du Space actif (S2).
 *
 * Le cookie n'est posé qu'après résolution par Spaces pour le principal
 * authentifié. Tout échec efface le cookie et ne sélectionne rien d'autre.
 */
import { afterEach, describe, expect, it } from "vitest";
import type * as http from "node:http";
import { handleUserAndSpaceRoutes } from "./user-routes.js";
import {
  setSpaceContextPort,
  type SpaceContextPort,
} from "../../shell/space-context.js";

class FakeResponse {
  headers = new Map<string, string>();
  statusCode = 0;
  body = "";
  setHeader(name: string, value: string): void {
    this.headers.set(name.toLowerCase(), value);
  }
  writeHead(statusCode: number): void {
    this.statusCode = statusCode;
  }
  end(data?: string): void {
    this.body = data ?? "";
  }
  get cookie(): string {
    return this.headers.get("set-cookie") ?? "";
  }
}

function fakePort(members: ReadonlyMap<string, ReadonlySet<string>>): SpaceContextPort {
  return {
    async resolveForViewer(spaceId, viewer) {
      if (!members.get(spaceId)?.has(viewer.principalId)) return undefined;
      return {
        id: spaceId,
        name: `Space ${spaceId}`,
        slug: spaceId,
        enabledCapabilities: ["social.posts"],
      };
    },
    async listForViewer() {
      return [];
    },
  };
}

function req(query: string): http.IncomingMessage {
  return { method: "POST", headers: {} } as unknown as http.IncomingMessage;
}

function url(query: string): URL {
  return new URL(`http://localhost/api/space/switch?${query}`);
}

const MEMBER = { isAuthenticated: true, principalId: "user-1" };

afterEach(() => {
  setSpaceContextPort(undefined);
});

describe("POST /api/space/switch", () => {
  it("exige une session pour poser un Space actif", async () => {
    setSpaceContextPort(fakePort(new Map([["space-1", new Set(["user-1"])]])));
    const res = new FakeResponse();

    const handled = await handleUserAndSpaceRoutes(
      req(""),
      res as unknown as http.ServerResponse,
      url("spaceId=space-1"),
      { isAuthenticated: false, principalId: "user-1" },
    );

    expect(handled).toBe(true);
    expect(res.statusCode).toBe(401);
    expect(res.cookie).toContain("Max-Age=0");
    expect(res.cookie).not.toContain("space-1");
  });

  it("pose le cookie uniquement pour un membre résolu par Spaces", async () => {
    setSpaceContextPort(fakePort(new Map([["space-1", new Set(["user-1"])]])));
    const res = new FakeResponse();

    await handleUserAndSpaceRoutes(
      req(""),
      res as unknown as http.ServerResponse,
      url("spaceId=space-1"),
      MEMBER,
    );

    expect(res.statusCode).toBe(200);
    expect(res.cookie).toContain("mosaix_active_space=space-1");
    expect(JSON.parse(res.body)).toEqual({ success: true, spaceId: "space-1" });
  });

  it("répond 404 uniforme et efface le cookie pour un non-membre", async () => {
    setSpaceContextPort(fakePort(new Map([["space-1", new Set(["user-2"])]])));
    const res = new FakeResponse();

    await handleUserAndSpaceRoutes(
      req(""),
      res as unknown as http.ServerResponse,
      url("spaceId=space-1"),
      MEMBER,
    );

    expect(res.statusCode).toBe(404);
    expect(res.cookie).toContain("Max-Age=0");
    expect(JSON.parse(res.body).spaceId).toBeUndefined();
  });

  it("échoue fermé (503) sans autorité de résolution installée", async () => {
    const res = new FakeResponse();

    await handleUserAndSpaceRoutes(
      req(""),
      res as unknown as http.ServerResponse,
      url("spaceId=space-1"),
      MEMBER,
    );

    expect(res.statusCode).toBe(503);
    expect(res.cookie).toContain("Max-Age=0");
  });

  it("efface la sélection pour 'none' ou un identifiant vide", async () => {
    const res = new FakeResponse();
    await handleUserAndSpaceRoutes(
      req(""),
      res as unknown as http.ServerResponse,
      url("spaceId=none"),
      MEMBER,
    );
    expect(res.statusCode).toBe(200);
    expect(res.cookie).toContain("Max-Age=0");
    expect(JSON.parse(res.body)).toEqual({ success: true, spaceId: null });
  });

  it("ignore les autres chemins", async () => {
    const res = new FakeResponse();
    const handled = await handleUserAndSpaceRoutes(
      req(""),
      res as unknown as http.ServerResponse,
      new URL("http://localhost/api/autre"),
      MEMBER,
    );
    expect(handled).toBe(false);
    expect(res.statusCode).toBe(0);
  });
});
