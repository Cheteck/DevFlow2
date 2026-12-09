/**
 * @mosaix/shell — Résolution du Space actif (S2).
 *
 * Le cookie n'est qu'une sélection souhaitée : chaque candidat est revalidé
 * par le port Spaces pour le principal authentifié. Aucun repli arbitraire.
 */
import { afterEach, describe, expect, it } from "vitest";
import type * as http from "node:http";
import {
  resolveActiveSpaceContext,
  type SpaceProfile,
} from "./profiles.js";
import {
  buildActiveSpaceCookie,
  clearActiveSpaceCookie,
  parseActiveSpaceCookie,
  setSpaceContextPort,
  type SpaceContext,
  type SpaceContextPort,
} from "./space-context.js";

function ctx(id: string): SpaceContext {
  return {
    id,
    name: `Space ${id}`,
    slug: id,
    enabledCapabilities: ["social.posts"],
  };
}

/** Port factice : appartenance mutable pour simuler une révocation. */
function fakePort(memberships: Map<string, Set<string>>): SpaceContextPort {
  return {
    async resolveForViewer(spaceId, viewer) {
      return memberships.get(spaceId)?.has(viewer.principalId)
        ? ctx(spaceId)
        : undefined;
    },
    async listForViewer(viewer) {
      return [...memberships.entries()]
        .filter(([, members]) => members.has(viewer.principalId))
        .map(([id]) => ctx(id));
    },
  };
}

function req(cookieSpaceId?: string): http.IncomingMessage {
  return {
    headers: {
      cookie: cookieSpaceId ? `mosaix_active_space=${cookieSpaceId}` : "",
    },
  } as unknown as http.IncomingMessage;
}

function url(query = ""): URL {
  return new URL(`http://localhost/solara${query}`);
}

afterEach(() => {
  setSpaceContextPort(undefined);
});

describe("résolution du Space actif", () => {
  it("accepte le cookie d'un membre et expose ses Spaces accessibles", async () => {
    setSpaceContextPort(fakePort(new Map([
      ["space-1", new Set(["user-1"])],
      ["space-2", new Set(["user-2"])],
    ])));

    const resolution = await resolveActiveSpaceContext(req("space-1"), url(), "user-1");
    expect(resolution.profile?.id).toBe("space-1");
    expect(resolution.availableSpaces.map((s: SpaceProfile) => s.id)).toEqual(["space-1"]);
    expect(resolution.shouldClearSelectionCookie).toBe(false);
  });

  it("efface un cookie forgé et ne sélectionne aucun autre Space", async () => {
    setSpaceContextPort(fakePort(new Map([["space-1", new Set(["user-1"])]])));

    const resolution = await resolveActiveSpaceContext(req("space-forge"), url(), "user-1");
    expect(resolution.profile).toBeNull();
    expect(resolution.shouldClearSelectionCookie).toBe(true);
  });

  it("un membre révoqué perd l'accès à la résolution suivante", async () => {
    const memberships = new Map([["space-1", new Set(["user-1"])]]);
    setSpaceContextPort(fakePort(memberships));

    const before = await resolveActiveSpaceContext(req("space-1"), url(), "user-1");
    expect(before.profile?.id).toBe("space-1");

    memberships.get("space-1")!.delete("user-1");
    const after = await resolveActiveSpaceContext(req("space-1"), url(), "user-1");
    expect(after.profile).toBeNull();
    expect(after.shouldClearSelectionCookie).toBe(true);
  });

  it("un candidat explicite inaccessible ne retombe pas sur le cookie", async () => {
    setSpaceContextPort(fakePort(new Map([["space-1", new Set(["user-1"])]])));

    const resolution = await resolveActiveSpaceContext(
      req("space-1"),
      url("?spaceId=space-autre"),
      "user-1",
    );
    expect(resolution.profile).toBeNull();
    expect(resolution.shouldClearSelectionCookie).toBe(true);
  });

  it("sans principal, aucun Space actif et cookie à effacer", async () => {
    setSpaceContextPort(fakePort(new Map([["space-1", new Set(["user-1"])]])));

    const resolution = await resolveActiveSpaceContext(req("space-1"), url(), undefined);
    expect(resolution.profile).toBeNull();
    expect(resolution.availableSpaces).toEqual([]);
    expect(resolution.shouldClearSelectionCookie).toBe(true);
  });

  it("sans port installé, aucun accès et cookie à effacer", async () => {
    const resolution = await resolveActiveSpaceContext(req("space-1"), url(), "user-1");
    expect(resolution.profile).toBeNull();
    expect(resolution.shouldClearSelectionCookie).toBe(true);
  });
});

describe("cookie de sélection", () => {
  it("parse, construit et efface la sélection", () => {
    expect(parseActiveSpaceCookie(req("space-1"))).toBe("space-1");
    expect(buildActiveSpaceCookie("space-1")).toContain("mosaix_active_space=space-1");
    expect(buildActiveSpaceCookie("space-1")).toContain("HttpOnly");
    expect(clearActiveSpaceCookie()).toContain("Max-Age=0");
  });

  it("décode une valeur encodée et ignore les autres cookies", () => {
    const request = {
      headers: { cookie: "autre=1; mosaix_active_space=espace%20x" },
    } as unknown as http.IncomingMessage;
    expect(parseActiveSpaceCookie(request)).toBe("espace x");
  });
});
