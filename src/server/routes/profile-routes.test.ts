import { describe, expect, it } from "vitest";
import { Readable } from "node:stream";
import type {
  Identity,
  IdentityStore,
} from "@mosaix/ports-identity-store";
import type { UserProfile } from "../../shell/profiles.js";
import { handleProfileRoutes } from "./profile-routes.js";

const USER: UserProfile = {
  id: "u-1",
  name: "Alice",
  handle: "@alice",
  role: "member",
  roleLabel: "Membre",
  badgeClass: "",
  avatar: "👤",
  allowedBacs: [],
  permissions: [],
};

function makeIdentity(overrides: Partial<Identity> = {}): Identity {
  return {
    id: "u-1",
    tenantId: "default",
    email: "alice@mosaix.dz",
    displayName: "Alice",
    status: "active",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    externalIdentities: [],
    attributes: {},
    ...overrides,
  };
}

function makeStore(initial: Identity) {
  let current = initial;
  let lastUpdate: Identity | null = null;
  const store: IdentityStore = {
    findById: async (id) => (id === current.id ? current : null),
    findByEmail: async (email) =>
      email.toLowerCase() === (current.email ?? "").toLowerCase()
        ? current
        : null,
    findByExternalIdentity: async () => null,
    create: async () => {},
    update: async (next) => {
      lastUpdate = next;
      current = next;
    },
    linkExternalIdentity: async () => ({
      provider: "test",
      externalId: "x",
      linkedAt: "2026-01-01T00:00:00.000Z",
    }),
    unlinkExternalIdentity: async () => {},
  };
  return { store, get: () => current, lastUpdate: () => lastUpdate };
}

function makeRequest(method: string, body?: unknown) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  const req = Readable.from([Buffer.from(payload)]) as unknown as {
    method: string;
    headers: Record<string, string>;
  };
  req.method = method;
  req.headers = { "content-length": String(Buffer.byteLength(payload)) };
  return req;
}

function makeResponse() {
  const state = {
    status: 0,
    body: "",
    headers: {} as Record<string, string>,
  };
  const res = {
    writeHead(status: number, headers?: Record<string, string>) {
      state.status = status;
      if (headers) state.headers = { ...state.headers, ...headers };
      return res;
    },
    setHeader(name: string, value: string) {
      state.headers[name] = value;
    },
    end(chunk?: string) {
      if (chunk) state.body += String(chunk);
    },
  };
  return { res, state };
}

const URL_PROFILE = new URL("http://localhost/api/user/profile");

describe("handleProfileRoutes", () => {
  it("returns the authenticated profile (GET)", async () => {
    const { store } = makeStore(makeIdentity());
    const { res, state } = makeResponse();

    const handled = await handleProfileRoutes(
      makeRequest("GET") as never,
      res as never,
      URL_PROFILE,
      USER,
      store,
    );

    expect(handled).toBe(true);
    expect(state.status).toBe(200);
    const body = JSON.parse(state.body);
    expect(body.success).toBe(true);
    expect(body.profile).toMatchObject({
      id: "u-1",
      displayName: "Alice",
      email: "alice@mosaix.dz",
    });
  });

  it("updates displayName and email for the current identity (PATCH)", async () => {
    const fake = makeStore(makeIdentity());
    const { res, state } = makeResponse();

    await handleProfileRoutes(
      makeRequest("PATCH", {
        displayName: "  Alice Martin  ",
        email: "  Alice.Martin@Mosaix.DZ ",
      }) as never,
      res as never,
      URL_PROFILE,
      USER,
      fake.store,
    );

    expect(state.status).toBe(200);
    const body = JSON.parse(state.body);
    expect(body.profile.displayName).toBe("Alice Martin");
    expect(body.profile.email).toBe("alice.martin@mosaix.dz");
    expect(fake.lastUpdate()?.displayName).toBe("Alice Martin");
  });

  it("rejects an invalid email and does not write", async () => {
    const fake = makeStore(makeIdentity());
    const { res, state } = makeResponse();

    await handleProfileRoutes(
      makeRequest("PATCH", { email: "not-an-email" }) as never,
      res as never,
      URL_PROFILE,
      USER,
      fake.store,
    );

    expect(state.status).toBe(400);
    expect(fake.lastUpdate()).toBeNull();
  });

  it("rejects an email already used by another identity", async () => {
    const other = makeIdentity({ id: "u-2", email: "taken@mosaix.dz" });
    const store: IdentityStore = {
      ...makeStore(makeIdentity()).store,
      findByEmail: async (email) =>
        email.toLowerCase() === "taken@mosaix.dz" ? other : null,
    };
    const { res, state } = makeResponse();

    await handleProfileRoutes(
      makeRequest("PATCH", { email: "taken@mosaix.dz" }) as never,
      res as never,
      URL_PROFILE,
      USER,
      store,
    );

    expect(state.status).toBe(409);
  });

  it("rejects an unauthenticated / unknown identity", async () => {
    const { store } = makeStore(makeIdentity({ id: "someone-else" }));
    const { res, state } = makeResponse();

    await handleProfileRoutes(
      makeRequest("PATCH", { displayName: "Hacker" }) as never,
      res as never,
      URL_PROFILE,
      USER,
      store,
    );

    expect(state.status).toBe(401);
  });

  it("ignores a body-supplied userId (self-only, no IDOR)", async () => {
    const fake = makeStore(makeIdentity());
    const { res, state } = makeResponse();

    await handleProfileRoutes(
      makeRequest("PATCH", {
        userId: "u-2",
        displayName: "Alice Bis",
      }) as never,
      res as never,
      URL_PROFILE,
      USER,
      fake.store,
    );

    expect(state.status).toBe(200);
    expect(fake.get().id).toBe("u-1");
    expect(fake.get().displayName).toBe("Alice Bis");
  });

  it("exports the authenticated subject as a downloadable JSON attachment", async () => {
    const { store } = makeStore(makeIdentity());
    const { res, state } = makeResponse();

    const handled = await handleProfileRoutes(
      makeRequest("GET") as never,
      res as never,
      new URL("http://localhost/api/user/export"),
      USER,
      store,
    );

    expect(handled).toBe(true);
    expect(state.status).toBe(200);
    expect(state.headers["Content-Disposition"]).toContain("attachment");
    const body = JSON.parse(state.body);
    expect(body.subject.id).toBe("u-1");
    expect(body.subject.email).toBe("alice@mosaix.dz");
    // Credentials never leak into the export.
    expect(JSON.stringify(body)).not.toContain("password");
    expect(JSON.stringify(body)).not.toContain("hash");
  });

  it("rejects an export for an unknown identity", async () => {
    const { store } = makeStore(makeIdentity({ id: "someone-else" }));
    const { res, state } = makeResponse();

    await handleProfileRoutes(
      makeRequest("GET") as never,
      res as never,
      new URL("http://localhost/api/user/export"),
      USER,
      store,
    );

    expect(state.status).toBe(401);
  });

  it("rejects a non-GET export", async () => {
    const { store } = makeStore(makeIdentity());
    const { res, state } = makeResponse();

    await handleProfileRoutes(
      makeRequest("POST", {}) as never,
      res as never,
      new URL("http://localhost/api/user/export"),
      USER,
      store,
    );

    expect(state.status).toBe(405);
  });

  it("returns false for unrelated paths", async () => {
    const { store } = makeStore(makeIdentity());
    const { res } = makeResponse();

    const handled = await handleProfileRoutes(
      makeRequest("GET") as never,
      res as never,
      new URL("http://localhost/api/other"),
      USER,
      store,
    );

    expect(handled).toBe(false);
  });
});
