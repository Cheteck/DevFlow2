/**
 * @server — Port consommateur Spaces ← Solara (dogfooding `solara.feed.read`).
 * L'executor est factice : on vérifie le contrat d'appel (capability, caller,
 * tenant, input ciblant le Space) et la projection défensive du résultat.
 */
import { describe, expect, it, vi } from "vitest";

// Le boot réel de Solara (imports froids) dépasse le timeout par défaut en charge parallèle.
vi.setConfig({ testTimeout: 30_000 });
import {
  createSpacePublicationsReaderFromExecutor,
  normalizeSpacePublications,
  SPACES_PUBLICATIONS_CALLER_APP,
  SPACES_PUBLICATIONS_CAPABILITY_ID,
} from "./spaces-publications-wiring.js";

describe("createSpacePublicationsReaderFromExecutor", () => {
  it("exécute solara.feed.read ciblant le Space résolu", async () => {
    const execute = vi.fn(async () => [
      {
        id: "post-1",
        actorType: "user",
        actorId: "user-1",
        content: "Bonjour l'espace",
        createdAt: new Date("2026-01-05T10:00:00Z"),
      },
    ]);
    const reader = createSpacePublicationsReaderFromExecutor(execute);

    const publications = await reader.listSpacePublications("space-42", "default");

    expect(execute).toHaveBeenCalledWith(
      SPACES_PUBLICATIONS_CAPABILITY_ID,
      SPACES_PUBLICATIONS_CALLER_APP,
      { organizationId: "default" },
      { targetType: "space", targetId: "space-42" },
    );
    expect(publications).toEqual([
      {
        id: "post-1",
        actorType: "user",
        actorId: "user-1",
        content: "Bonjour l'espace",
        createdAt: new Date("2026-01-05T10:00:00Z"),
      },
    ]);
  });

  it("retombe sur le tenant default quand le contexte n'en fournit pas", async () => {
    const execute = vi.fn(async () => []);
    const reader = createSpacePublicationsReaderFromExecutor(execute);

    await reader.listSpacePublications("space-1", "  ");

    expect(execute).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      { organizationId: "default" },
      expect.anything(),
    );
  });

  it("propage l'échec de l'executor (le consommateur dégrade gracieusement)", async () => {
    const reader = createSpacePublicationsReaderFromExecutor(async () => {
      throw new Error("Permission denied");
    });

    await expect(reader.listSpacePublications("space-1", "default")).rejects.toThrow(
      "Permission denied",
    );
  });
});

describe("intégration kernel réel (Solara en mémoire)", () => {
  it("lit les publications ciblant un Space via solara.feed.read", async () => {
    const { RuntimeKernel } = await import("@mosaix/sdk");
    const { createSolaraApp } = await import("../../apps/solara/src/index.js");
    const TENANT = { organizationId: "default", tenantId: "tenant-1" };
    const kernel = new RuntimeKernel();
    for (const permission of ["solara:post:create:tenant", "solara:feed:read:tenant"]) {
      kernel.permissions.grant(permission as never, TENANT as never, "app:@ijideals/solara");
      kernel.permissions.grant(permission as never, TENANT as never, "user:user-1");
    }
    // Même sujet applicatif que l'adaptateur de production.
    kernel.permissions.grant(
      "solara:feed:read:tenant" as never,
      TENANT as never,
      `app:${SPACES_PUBLICATIONS_CALLER_APP}`,
    );
    for (const eventType of ["solara.post.published", "solara.comment.created", "solara.reaction.added"]) {
      kernel.permissions.grant(`*:${eventType}:publish:tenant` as never, TENANT as never, "app:@ijideals/solara", {
        allowWildcard: {
          justification: "event bus authorization uses a wildcard domain",
          approvedBy: "ADR-0043",
          scope: "test-only",
        },
      });
    }
    const { app } = await createSolaraApp(kernel, TENANT as never);
    await app.executeCapability(
      "solara.post.create",
      { targetType: "space", targetId: "space-42", content: "Bienvenue dans l'espace" },
      { userId: "user-1" },
    );

    const reader = createSpacePublicationsReaderFromExecutor((id, caller, tenant, input) =>
      kernel.executeCapability(id, caller, tenant, input) as Promise<unknown>,
    );

    const publications = await reader.listSpacePublications("space-42", "default");
    expect(publications).toHaveLength(1);
    expect(publications[0]?.content).toBe("Bienvenue dans l'espace");
    expect(publications[0]?.actorId).toBe("user-1");
    await expect(reader.listSpacePublications("space-autre", "default")).resolves.toEqual([]);
  });
});

describe("normalizeSpacePublications", () => {
  it("écarte les entrées malformées sans inventer de contenu", () => {
    expect(
      normalizeSpacePublications([
        null,
        "texte",
        { id: "ok", actorType: "user", actorId: "u1", content: "c", createdAt: "2026-01-01T00:00:00Z" },
        { id: "sans-contenu", actorType: "user", actorId: "u1", createdAt: "2026-01-01T00:00:00Z" },
        { id: "sans-date", actorType: "user", actorId: "u1", content: "c" },
        { actorType: "user", actorId: "u1", content: "c", createdAt: "2026-01-01T00:00:00Z" },
      ]),
    ).toEqual([
      { id: "ok", actorType: "user", actorId: "u1", content: "c", createdAt: "2026-01-01T00:00:00Z" },
    ]);
  });

  it("retourne [] pour un résultat non tableau", () => {
    expect(normalizeSpacePublications(undefined)).toEqual([]);
    expect(normalizeSpacePublications({ posts: [] })).toEqual([]);
  });
});
