import { describe, expect, it, vi } from "vitest";
import {
  KernelSpacesMembershipReaderForBooking,
  createSpaceBookingsReaderFromExecutor,
  normalizeSpaceBookings,
} from "./spaces-bookings-wiring.js";

describe("spaces-bookings-wiring (reader Booking du dashboard Spaces)", () => {
  it("propage l'acteur vérifié et le providerId au kernel Booking", async () => {
    const execute = vi.fn(async () => [
      { id: "res-1", status: "confirmed", slotStartTime: "2026-12-20T09:00:00Z" },
      { id: "res-2", status: "cancelled" },
      { broken: true },
    ]);
    const reader = createSpaceBookingsReaderFromExecutor(execute as never);
    const result = await reader.listSpaceBookings("space-1", "tenant-1", "user-medecin");
    expect(result.available).toBe(true);
    expect(result.bookings).toEqual([
      { id: "res-1", status: "confirmed", startsAt: "2026-12-20T09:00:00Z" },
    ]);
    const call = execute.mock.calls[0] as unknown as [
      string,
      string,
      { organizationId: string },
      { providerId: string },
      { userId: string },
    ];
    expect(call[0]).toBe("booking.reservation.listByProvider");
    expect(call[1]).toBe("@ijideals/spaces");
    expect(call[2]).toEqual({ organizationId: "tenant-1" });
    expect(call[3]).toEqual({ providerId: "space-1" });
    expect(call[4]?.userId).toBe("user-medecin");
  });

  it("sans acteur vérifié : indisponible explicite sans appel kernel", async () => {
    const execute = vi.fn(async () => []);
    const reader = createSpaceBookingsReaderFromExecutor(execute as never);
    await expect(reader.listSpaceBookings("space-1", "tenant-1", "")).resolves.toEqual({
      available: false,
      bookings: [],
    });
    expect(execute).not.toHaveBeenCalled();
  });

  it("membership reader : tenant résolu côté serveur quand l'appelant ne le fournit pas", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const execute = vi.fn(async (...args: unknown[]) => {
      seen.push({ capabilityId: args[0], tenant: args[2], input: args[3] });
      return { state: "active" };
    });
    const reader = new KernelSpacesMembershipReaderForBooking(execute as never);
    const result = await reader.checkMembership({
      spaceId: "space-1",
      subjectId: "user-1",
    });
    expect(result.state).toBe("active");
    expect(seen[0]?.capabilityId).toBe("spaces.membership.read");
    expect(seen[0]?.tenant).toEqual({ organizationId: expect.any(String) });
    expect((seen[0]?.tenant as { organizationId: string }).organizationId.length).toBeGreaterThan(0);
  });

  it("normalizeSpaceBookings écarte les entrées malformées", () => {
    expect(normalizeSpaceBookings("nope")).toEqual([]);
    expect(
      normalizeSpaceBookings([
        null,
        { id: "r1", status: "confirmed", startsAt: "2026-12-20T09:00:00Z" },
        { id: 42 },
      ]),
    ).toHaveLength(1);
  });
});
