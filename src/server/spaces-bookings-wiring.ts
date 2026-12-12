/**
 * @server - Assemblage du port consommateur des réservations d'un Space.
 *
 * Dogfooding Booking : le consommateur (Spaces) définit le port
 * (`SpaceBookingsReaderPort`) ; la composition du Shell exécute la
 * capability `booking.reservation.listByProvider` sur un kernel Booking
 * dédié, avec le principal vérifié de l'appelant (jamais un providerId
 * libre). L'autorisation métier (auto-fournisseur ou membre actif du
 * Space) reste chez Booking, via un `SpaceMembershipReader` adossé à la
 * capability `spaces.membership.read` sur un kernel Spaces dédié.
 * Échec d'assemblage → `undefined` journalisé : le widget Spaces rend
 * alors son état « Données indisponibles » (fail-closed, jamais de
 * contenu inventé ni d'accès direct aux tables Booking).
 */

import { ConsoleLogger, type Logger } from "@mosaix/core";
import type { DatabasePort } from "@mosaix/ports-database";
import type {
  SpaceMembershipCheckResult,
  SpaceMembershipReader,
} from "@mosaix/contracts";
import type {
  SpaceBooking,
  SpaceBookingsReaderPort,
} from "../../apps/spaces/src/composition-root.js";
import { resolveTenantId } from "../shell/tenant-context.js";

const defaultLogger = new ConsoleLogger("warn", {
  component: "spaces-bookings-wiring",
});

export const SPACES_BOOKINGS_CALLER_APP = "@ijideals/spaces";
export const SPACES_BOOKINGS_CAPABILITY_ID = "booking.reservation.listByProvider";
const BOOKING_READ_PERMISSION = "booking:reservation:read:tenant";
const MEMBERSHIP_READ_PERMISSION = "spaces:membership:read:tenant";

const BOOKING_EVENT_PUBLISH_PERMISSIONS = [
  "*:booking.slot.created:publish:tenant",
  "*:booking.reservation.created:publish:tenant",
  "*:booking.reservation.no_show:publish:tenant",
  "*:booking.resource.declared:publish:tenant",
  "*:booking.resource.updated:publish:tenant",
  "*:booking.resource.suspended:publish:tenant",
  "*:booking.resource.withdrawn:publish:tenant",
] as const;

type Executor = (
  capabilityId: string,
  callerApp: string,
  tenant: { organizationId: string },
  input: unknown,
  principal?: { userId: string; roles?: readonly string[] },
) => Promise<unknown>;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Projection défensive des réservations Booking vers le contrat Spaces :
 * seuls id/startsAt/status sont retenus, les entrées malformées écartées.
 */
export function normalizeSpaceBookings(result: unknown): SpaceBooking[] {
  if (!Array.isArray(result)) return [];
  const bookings: SpaceBooking[] = [];
  for (const entry of result) {
    const record = asRecord(entry);
    if (!record) continue;
    const id = typeof record["id"] === "string" ? record["id"] : "";
    const status = typeof record["status"] === "string" ? record["status"] : "";
    const startsAt = record["slotStartTime"] ?? record["startsAt"];
    if (!id || !status) continue;
    if (!(startsAt instanceof Date) && typeof startsAt !== "string") continue;
    bookings.push({ id, status, startsAt });
  }
  return bookings;
}

export function createSpaceBookingsReaderFromExecutor(
  execute: Executor,
): SpaceBookingsReaderPort {
  return {
    async listSpaceBookings(spaceId, tenantId, actorId) {
      const organizationId = tenantId.trim() || "default";
      if (!actorId) {
        return { available: false, bookings: [] };
      }
      const result = await execute(
        SPACES_BOOKINGS_CAPABILITY_ID,
        SPACES_BOOKINGS_CALLER_APP,
        { organizationId },
        { providerId: spaceId },
        { userId: actorId, roles: ["member"] },
      );
      return { available: true, bookings: normalizeSpaceBookings(result) };
    },
  };
}

/** Membership reader consommateur : capability spaces.membership.read (fail-closed). */
export class KernelSpacesMembershipReaderForBooking implements SpaceMembershipReader {
  constructor(private readonly execute: Executor) {}

  async checkMembership(input: {
    spaceId: string;
    subjectId: string;
    tenantId?: string;
  }): Promise<SpaceMembershipCheckResult> {
    // Le tenant vient du contexte serveur vérifié (resolveTenantId, même
    // source que le principal Shell), jamais d'une donnée client libre ;
    // un tenantId explicite fourni par le service consommateur prime.
    const organizationId = input.tenantId?.trim() || resolveTenantId();
    try {
      const result = asRecord(
        await this.execute(
          "spaces.membership.read",
          "@ijideals/booking",
          { organizationId },
          { spaceId: input.spaceId, subjectId: input.subjectId },
        ),
      );
      const state = result?.["state"];
      if (state === "active" || state === "not_member") return { state };
      return { state: "unavailable", reason: "membership service unavailable" };
    } catch {
      return { state: "unavailable", reason: "membership service unavailable" };
    }
  }
}

export async function createSpacesCapabilityKernel(db: DatabasePort) {
  const { InMemoryMetrics, InMemoryTracer, RuntimeKernel } = await import("@mosaix/core");
  const { createSpacesApp } = await import("../../apps/spaces/src/index.js");
  const kernel = new RuntimeKernel(
    {},
    {
      observability: {
        // eslint-disable-next-line no-restricted-syntax -- télémétrie volatile by-design (ADR-0047, patron solara-capability-wiring)
        metrics: new InMemoryMetrics(),
        // eslint-disable-next-line no-restricted-syntax -- télémétrie volatile by-design (ADR-0047, patron solara-capability-wiring)
        tracer: new InMemoryTracer(),
      },
    },
  );
  await createSpacesApp(kernel, { organizationId: "default" }, { databasePort: db });
  kernel.permissions.grant(
    MEMBERSHIP_READ_PERMISSION,
    { organizationId: "default" },
    "app:@ijideals/booking",
  );
  return kernel;
}

async function createBookingCapabilityKernel(
  db: DatabasePort,
  membershipReader: SpaceMembershipReader,
) {
  const { InMemoryMetrics, InMemoryTracer, RuntimeKernel } = await import("@mosaix/core");
  const { createBookingApp } = await import("../../apps/booking/src/index.js");
  const kernel = new RuntimeKernel(
    {},
    {
      observability: {
        // eslint-disable-next-line no-restricted-syntax -- télémétrie volatile by-design (ADR-0047, patron solara-capability-wiring)
        metrics: new InMemoryMetrics(),
        // eslint-disable-next-line no-restricted-syntax -- télémétrie volatile by-design (ADR-0047, patron solara-capability-wiring)
        tracer: new InMemoryTracer(),
      },
    },
  );
  await createBookingApp(
    kernel,
    { organizationId: "default" },
    { databasePort: db, spaceMembershipReader: membershipReader },
  );
  kernel.permissions.grant(
    BOOKING_READ_PERMISSION,
    { organizationId: "default" },
    "role:member",
  );
  kernel.permissions.grant(
    BOOKING_READ_PERMISSION,
    { organizationId: "default" },
    `app:${SPACES_BOOKINGS_CALLER_APP}`,
  );
  for (const permission of BOOKING_EVENT_PUBLISH_PERMISSIONS) {
    kernel.permissions.grant(permission as never, { organizationId: "default" }, "app:@ijideals/booking", {
      allowWildcard: {
        justification: "event bus authorization uses a wildcard domain",
        approvedBy: "ADR-0047",
        scope: "event-bus",
      },
    });
  }
  return kernel;
}

export async function createSpacesBookingsReader(
  db: DatabasePort,
  logger: Logger = defaultLogger,
): Promise<SpaceBookingsReaderPort | undefined> {
  try {
    const spacesKernel = await createSpacesCapabilityKernel(db);
    const membershipReader = new KernelSpacesMembershipReaderForBooking(
      spacesKernel.executeCapability.bind(spacesKernel) as Executor,
    );
    const bookingKernel = await createBookingCapabilityKernel(db, membershipReader);
    return createSpaceBookingsReaderFromExecutor(
      bookingKernel.executeCapability.bind(bookingKernel) as Executor,
    );
  } catch (error) {
    logger.error(
      "[spaces-bookings] reader wiring failed; bookings widget stays unavailable:",
      { error: error instanceof Error ? error.message : String(error) },
    );
    return undefined;
  }
}
