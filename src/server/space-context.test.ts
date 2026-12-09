/**
 * @server — Adaptateur du port de résolution du Space actif (S2).
 *
 * Le Shell ne transmet que `principalId` ; le tenant vient de la
 * configuration serveur injectée à l'adaptateur.
 */
import { describe, expect, it, vi } from "vitest";
import { createSpaceContextPort } from "./space-context.js";
import type { SpacesSpaceContextResolver } from "../../apps/spaces/src/composition-root.js";

describe("createSpaceContextPort", () => {
  it("transmet uniquement le principal et le tenant serveur au resolver Spaces", async () => {
    const context = {
      id: "space-1",
      name: "Atelier",
      slug: "atelier",
      enabledCapabilities: ["social.posts"],
    };
    const resolver: SpacesSpaceContextResolver = {
      resolveForViewer: vi.fn(async () => context),
      listForViewer: vi.fn(async () => [context]),
    };
    const port = createSpaceContextPort(resolver, () => "tenant-server");

    await expect(
      port.resolveForViewer("space-1", { principalId: "user-1" }),
    ).resolves.toEqual(context);
    expect(resolver.resolveForViewer).toHaveBeenCalledWith(
      "space-1",
      { principalId: "user-1" },
      "tenant-server",
    );

    await expect(port.listForViewer({ principalId: "user-1" })).resolves.toEqual([
      context,
    ]);
    expect(resolver.listForViewer).toHaveBeenCalledWith(
      { principalId: "user-1" },
      "tenant-server",
    );
  });

  it("propage un résultat inaccessible sans transformation", async () => {
    const resolver: SpacesSpaceContextResolver = {
      resolveForViewer: vi.fn(async () => undefined),
      listForViewer: vi.fn(async () => []),
    };
    const port = createSpaceContextPort(resolver, () => "tenant-server");

    await expect(
      port.resolveForViewer("space-1", { principalId: "intrus" }),
    ).resolves.toBeUndefined();
  });
});
