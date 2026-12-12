import { describe, expect, it, vi } from "vitest";
import { LazySpacesMembershipReaderForBooking } from "./booking-session-wiring.js";
import type { SpaceMembershipReader } from "@mosaix/contracts";

/**
 * Délégation provider-Space P4c (réserve historique) : le reader
 * d'appartenance du wiring Booking est paresseux (kernel Spaces créé au
 * premier contrôle réel) et fail-closed (échec de création ⇒ unavailable,
 * jamais d'accès accordé par défaut).
 */
describe("LazySpacesMembershipReaderForBooking (P4c provider-Space)", () => {
  it("création paresseuse unique puis délègue au reader du kernel", async () => {
    const makeReader = vi.fn(async (): Promise<SpaceMembershipReader> => ({
      async checkMembership() {
        return { state: "active" };
      },
    }));
    const reader = new LazySpacesMembershipReaderForBooking(makeReader);
    const first = await reader.checkMembership({ spaceId: "space-1", subjectId: "user-1" });
    const second = await reader.checkMembership({ spaceId: "space-1", subjectId: "user-1" });
    expect(first.state).toBe("active");
    expect(second.state).toBe("active");
    expect(makeReader).toHaveBeenCalledTimes(1);
  });

  it("échec de création du kernel ⇒ unavailable fail-closed, réessai possible à l'appel suivant", async () => {
    let attempts = 0;
    const reader = new LazySpacesMembershipReaderForBooking(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("kernel down");
      return {
        async checkMembership() {
          return { state: "not_member" as const };
        },
      };
    });
    const first = await reader.checkMembership({ spaceId: "space-1", subjectId: "user-1" });
    expect(first.state).toBe("unavailable");
    const second = await reader.checkMembership({ spaceId: "space-1", subjectId: "user-1" });
    expect(second.state).toBe("not_member");
    expect(attempts).toBe(2);
  });
});
