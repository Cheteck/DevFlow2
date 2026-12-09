/**
 * @server/routes — DEC-14 convergence : POST /api/feed retiré (405),
 * la publication passe par POST /api/solara/posts (surface capability).
 * La lecture legacy GET est inchangée.
 */
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type * as http from "node:http";
import { handleFeedRoutes } from "./feed-routes.js";
import type { UserProfile } from "../../shell/profiles.js";

class FakeResponse {
  statusCode = 0;
  body = "";
  writeHead(statusCode: number): void {
    this.statusCode = statusCode;
  }
  end(data?: string): void {
    this.body = data ?? "";
  }
  json(): Record<string, unknown> {
    return JSON.parse(this.body) as Record<string, unknown>;
  }
}

function req(method: string, body?: unknown): http.IncomingMessage {
  const stream = new PassThrough() as unknown as http.IncomingMessage & {
    headers: Record<string, string>;
    method: string;
  };
  stream.headers = body ? { "content-type": "application/json" } : {};
  stream.method = method;
  if (body !== undefined) stream.write(JSON.stringify(body));
  stream.end();
  return stream;
}

function user(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id: "user-1",
    name: "Nom Visible",
    handle: "@user1",
    role: "member",
    roleLabel: "Membre",
    badgeClass: "",
    avatar: "👤",
    allowedBacs: [],
    permissions: ["solara:post:create:tenant"],
    ...overrides,
  } as UserProfile;
}

function fakes() {
  return {
    feedService: {
      addItem: vi.fn(async () => ({})),
      getFeed: vi.fn(async () => ({ items: [] })),
    },
    eventBackplane: { publish: vi.fn() },
  };
}

const url = new URL("http://localhost/api/feed");

describe("POST /api/feed — retiré (DEC-14 convergence)", () => {
  it("répond 405 sans écriture ni événement, même authentifié et autorisé", async () => {
    const { feedService, eventBackplane } = fakes();
    const res = new FakeResponse();

    await handleFeedRoutes(
      req("POST", { content: "bonjour" }),
      res as unknown as http.ServerResponse,
      url,
      user(),
      feedService as never,
      eventBackplane as never,
    );

    expect(res.statusCode).toBe(405);
    expect(res.json().code).toBe("feed_post_removed");
    expect(feedService.addItem).not.toHaveBeenCalled();
    expect(eventBackplane.publish).not.toHaveBeenCalled();
  });

  it("répond 405 aussi pour un appelant anonyme", async () => {
    const { feedService } = fakes();
    const res = new FakeResponse();

    await handleFeedRoutes(
      req("POST", { content: "anonyme" }),
      res as unknown as http.ServerResponse,
      url,
      user({ id: "local-user", permissions: [] }),
      feedService as never,
      fakes().eventBackplane as never,
    );

    expect(res.statusCode).toBe(405);
    expect(feedService.addItem).not.toHaveBeenCalled();
  });
});

describe("GET /api/feed — lecture legacy inchangée", () => {
  it("retourne le feed vide existant sans écriture", async () => {
    const { feedService, eventBackplane } = fakes();
    const res = new FakeResponse();

    const handled = await handleFeedRoutes(
      req("GET"),
      res as unknown as http.ServerResponse,
      url,
      user({ id: "local-user", permissions: [] }),
      feedService as never,
      eventBackplane as never,
    );

    expect(handled).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ posts: [], hasMore: false });
    expect(feedService.addItem).not.toHaveBeenCalled();
  });
});
