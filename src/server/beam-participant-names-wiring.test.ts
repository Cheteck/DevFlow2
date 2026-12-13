import { describe, expect, it, vi } from "vitest";
import { createBeamParticipantNameResolver } from "./beam-participant-names-wiring.js";

describe("beam participant names wiring", () => {
  it("projects trimmed display names only, omitting unknown/blank users", async () => {
    const lookup = vi.fn(async (id: string) => {
      if (id === "u-1") return { displayName: "  Amina B.  ", email: "a@example.dz" };
      if (id === "u-2") return { displayName: "   " };
      return null;
    });
    const resolver = createBeamParticipantNameResolver(lookup);

    const names = await resolver.resolveDisplayNames(["u-1", "u-2", "u-3", "u-1", " "]);

    expect(names.get("u-1")).toBe("Amina B.");
    expect(names.has("u-2")).toBe(false);
    expect(names.has("u-3")).toBe(false);
    // Dédoublonnage : un seul lookup par id unique non vide.
    expect(lookup.mock.calls.map((call) => call[0]).sort()).toEqual(["u-1", "u-2", "u-3"]);
  });

  it("omits ids whose lookup throws instead of rejecting the whole batch", async () => {
    const resolver = createBeamParticipantNameResolver(async (id) => {
      if (id === "boom") throw new Error("db down");
      return { displayName: `User ${id}` };
    });

    const names = await resolver.resolveDisplayNames(["boom", "u-9"]);

    expect(names.has("boom")).toBe(false);
    expect(names.get("u-9")).toBe("User u-9");
  });

  it("bounds the batch (defensive cap)", async () => {
    const lookup = vi.fn(async (id: string) => ({ displayName: id }));
    const resolver = createBeamParticipantNameResolver(lookup);
    const ids = Array.from({ length: 500 }, (_, i) => `u-${i}`);

    const names = await resolver.resolveDisplayNames(ids);

    expect(names.size).toBe(200);
    expect(lookup).toHaveBeenCalledTimes(200);
  });
});
