/**
 * @server — Port consommateur Solara ← Spaces suggérables (`spaces.space.read`).
 * Contrat d'appel + projection défensive via executor factice, puis
 * intégration kernel réel (Spaces en mémoire, grant `app:@ijideals/solara`
 * scopé default uniquement : l'autre tenant est refusé par le kernel).
 */
import { describe, expect, it, vi } from "vitest";

// Le boot réel de Spaces (imports froids) dépasse le timeout par défaut en charge parallèle.
vi.setConfig({ testTimeout: 60_000 });
import {
  createSolaraSuggestionsReaderFromExecutor,
  normalizeSuggestedSpaces,
  SOLARA_SUGGESTIONS_CALLER_APP,
  SOLARA_SUGGESTIONS_CAPABILITY_ID,
} from "./solara-suggestions-wiring.js";

describe("createSolaraSuggestionsReaderFromExecutor", () => {
  it("exécute spaces.space.read pour l'appelant Solara, entrée vide, tenant normalisé", async () => {
    const execute = vi.fn(async () => [
      { id: "space-1", name: "Atelier", slug: "atelier", ownerId: "owner-9", tenantId: "default", extra: "drop" },
    ]);
    const reader = createSolaraSuggestionsReaderFromExecutor(execute);

    const spaces = await reader.listPublicSpaces("  ");

    expect(execute).toHaveBeenCalledWith(
      SOLARA_SUGGESTIONS_CAPABILITY_ID,
      SOLARA_SUGGESTIONS_CALLER_APP,
      { organizationId: "default" },
      {},
    );
    expect(spaces).toEqual([
      { id: "space-1", name: "Atelier", slug: "atelier", ownerId: "owner-9" },
    ]);
  });

  it("propage l'échec de l'executor (le consommateur dégrade gracieusement)", async () => {
    const reader = createSolaraSuggestionsReaderFromExecutor(async () => {
      throw new Error("Permission denied");
    });
    await expect(reader.listPublicSpaces("default")).rejects.toThrow("Permission denied");
  });
});

describe("normalizeSuggestedSpaces", () => {
  it("écarte les entrées malformées, ne garde que id/name/slug/ownerId", () => {
    expect(
      normalizeSuggestedSpaces([
        null,
        "texte",
        { id: "ok", name: "Atelier", ownerId: "o1" },
        { id: "sans-owner", name: "Orphelin" },
        { id: "", name: "Vide", ownerId: "o2" },
        { id: "s2", name: "Deux", slug: 42, ownerId: "o3", password: "drop" },
      ]),
    ).toEqual([
      { id: "ok", name: "Atelier", slug: undefined, ownerId: "o1" },
      { id: "s2", name: "Deux", slug: undefined, ownerId: "o3" },
    ]);
  });

  it("retourne [] pour un résultat non tableau", () => {
    expect(normalizeSuggestedSpaces(undefined)).toEqual([]);
    expect(normalizeSuggestedSpaces({ spaces: [] })).toEqual([]);
  });
});

describe("intégration kernel réel (Spaces en mémoire, grant applicatif default)", () => {
  it("liste le Space du tenant default via l'adaptateur ; autre tenant refusé", async () => {
    const { RuntimeKernel } = await import("@mosaix/sdk");
    const { createSpacesApp } = await import("../../apps/spaces/src/index.js");
    const { SpaceService } = await import("../../apps/spaces/src/application/space-service.js");
    const TENANT = { organizationId: "default" };
    const kernel = new RuntimeKernel();
    // Grant explicite de production (org default, sujet applicatif Solara).
    kernel.permissions.grant(
      "spaces:space:read:tenant" as never,
      TENANT as never,
      `app:${SOLARA_SUGGESTIONS_CALLER_APP}`,
    );
    kernel.permissions.grant("spaces:space:create:tenant" as never, TENANT as never, "user:user-1");
    for (const eventType of ["spaces.space.created", "spaces.module.enabled", "spaces.module.disabled"]) {
      kernel.permissions.grant(`*:${eventType}:publish:tenant` as never, TENANT as never, "app:@ijideals/spaces", {
        allowWildcard: {
          justification: "event bus authorization uses a wildcard domain",
          approvedBy: "Lot suggestions wiring test",
          scope: "test-only",
        },
      });
    }
    const { container } = await createSpacesApp(kernel, TENANT as never);
    const service = container.resolve(SpaceService);
    const mine = await service.createSpaceFromTemplate("Atelier Lecture", "business", "owner-9", "default");
    await service.createSpaceFromTemplate("Autre Tenant", "business", "owner-9", "tenant-2");

    const reader = createSolaraSuggestionsReaderFromExecutor((id, caller, tenant, input) =>
      kernel.executeCapability(id, caller, tenant, input) as Promise<unknown>,
    );

    const spaces = await reader.listPublicSpaces("default");
    expect(spaces).toHaveLength(1);
    expect(spaces[0]).toMatchObject({ id: mine.id, name: "Atelier Lecture", ownerId: "owner-9" });
    // Grant scopé default : le tenant-2 est refusé par le kernel (repli gracieux côté consommateur).
    await expect(reader.listPublicSpaces("tenant-2")).rejects.toThrow(/Permission denied/);
  });
});
