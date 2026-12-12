/**
 * @server — Wiring Phase 4c Avenza↔Booking (composition Shell uniquement).
 *
 * Deux directions, deux contrats publics des BAC (composition roots) :
 * - `BookingSessionPort` (consommé par Avenza) : déclaré/slot/suspension via
 *   le service Booking câblé, principal propagé inchangé, erreurs Booking
 *   mappées vers le vocabulaire d'erreurs Avenza (403/400) sans fuite interne.
 * - `SessionEligibilityPort` (consommé par Booking) : lit les participations
 *   Avenza en processus via le service câblé — aucun accès aux tables de
 *   l'autre BAC, aucune copie.
 * Mémoïsés par DatabasePort (même patron que les autres wirings).
 */

import type { DatabasePort } from "@mosaix/ports-database";
import {
  createBookingWiredService,
  type SessionEligibilityPort,
} from "../../apps/booking/src/composition-root.js";
import {
  AvanzaValidationError,
  BookingUnavailableError,
  ForbiddenEventActionError,
  createAvenzaWiredService,
  type BookingSessionPort,
} from "../../apps/avanza/src/composition-root.js";
import type {
  SpaceMembershipCheckResult,
  SpaceMembershipReader,
} from "@mosaix/contracts";
import {
  KernelSpacesMembershipReaderForBooking,
  createSpacesCapabilityKernel,
} from "./spaces-bookings-wiring.js";

/**
 * Reader d'appartenance paresseux (délégation provider-Space P4c) : le
 * kernel Spaces dédié n'est créé qu'au premier contrôle d'appartenance
 * réel (les chemins auto-fournisseur ne le touchent jamais) ; échec de
 * création ⇒ `unavailable` fail-closed, jamais d'accès accordé.
 */
export class LazySpacesMembershipReaderForBooking implements SpaceMembershipReader {
  private pending?: Promise<SpaceMembershipReader>;

  constructor(
    private readonly makeReader: () => Promise<SpaceMembershipReader>,
  ) {}

  async checkMembership(input: {
    spaceId: string;
    subjectId: string;
    tenantId?: string;
  }): Promise<SpaceMembershipCheckResult> {
    try {
      this.pending ??= this.makeReader();
      const reader = await this.pending;
      return reader.checkMembership(input);
    } catch {
      this.pending = undefined;
      return { state: "unavailable", reason: "membership service unavailable" };
    }
  }
}

const membershipReaderCache = new WeakMap<DatabasePort, SpaceMembershipReader>();

export function createBookingSpaceMembershipReader(db: DatabasePort): SpaceMembershipReader {
  let reader = membershipReaderCache.get(db);
  if (!reader) {
    reader = new LazySpacesMembershipReaderForBooking(async () => {
      const kernel = await createSpacesCapabilityKernel(db);
      return new KernelSpacesMembershipReaderForBooking(
        kernel.executeCapability.bind(kernel) as never,
      );
    });
    membershipReaderCache.set(db, reader);
  }
  return reader;
}

function mapBookingError(err: unknown): never {
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : String(err);
  if (name === "ResourceForbiddenError" || name === "BookingForbiddenError") {
    throw new ForbiddenEventActionError(message);
  }
  if (
    name === "ResourceValidationError" ||
    name === "SlotValidationError" ||
    name === "SlotNotFoundError" ||
    name === "ResourceNotFoundError"
  ) {
    throw new AvanzaValidationError(message);
  }
  // P4c.2b : toute autre erreur Booking (réseau, pilote, timeout interne)
  // devient une indisponibilité explicite typée — jamais propagée brute,
  // jamais convertie en succès ou en liste vide par l'appelant.
  throw new BookingUnavailableError(`Booking indisponible : ${message}`);
}

const portCache = new WeakMap<DatabasePort, BookingSessionPort>();
const eligibilityCache = new WeakMap<DatabasePort, SessionEligibilityPort>();

export function createBookingSessionPort(db: DatabasePort): BookingSessionPort {
  let port = portCache.get(db);
  if (!port) {
    const booking = createBookingWiredService(db, {
      spaceMembershipReader: createBookingSpaceMembershipReader(db),
    });
    port = {
      async declareSessionResource(args) {
        try {
          const resource = await booking.declareResource(
            {
              sourceBac: "avanza",
              externalResourceId: args.sessionId,
              resourceType: "event.session",
              providerId: args.providerId,
              spaceId: args.spaceId,
              searchProjection: {
                title: args.title,
                locationText: args.locationText ?? null,
                startsAt: args.startsAt,
                endsAt: args.endsAt,
                timezone: args.timezone,
              },
            },
            args.actorId,
          );
          return { resourceId: resource.id, version: resource.version };
        } catch (err) {
          return mapBookingError(err);
        }
      },
      async suspendResource(resourceId, actorId) {
        try {
          await booking.suspendResource(resourceId, actorId);
        } catch (err) {
          return mapBookingError(err);
        }
      },
      async listSlotReservationsForProvider(args) {
        try {
          const rows = await booking.listReservationsByProvider(args.providerId, args.actorId);
          return rows
            .filter((r) => r.slotId === args.slotId)
            .map((r) => ({
              id: r.id,
              customerId: r.customerId,
              status: r.status,
              createdAt: r.createdAt,
              holdExpiresAt: r.holdExpiresAt,
            }));
        } catch (err) {
          return mapBookingError(err);
        }
      },
      async listMySlotReservations(args) {
        try {
          const rows = await booking.listReservationsByCustomer(args.customerId);
          return rows
            .filter((r) => r.slotId === args.slotId)
            .map((r) => ({
              id: r.id,
              customerId: r.customerId,
              status: r.status,
              createdAt: r.createdAt,
              holdExpiresAt: r.holdExpiresAt,
            }));
        } catch (err) {
          return mapBookingError(err);
        }
      },
      async cancelSlot(slotId, actorId) {
        try {
          await booking.cancelSlot(slotId, actorId);
        } catch (err) {
          return mapBookingError(err);
        }
      },
      async withdrawResource(resourceId, actorId) {
        try {
          await booking.withdrawResource(resourceId, actorId);
        } catch (err) {
          return mapBookingError(err);
        }
      },
      async cancelReservation(reservationId, actorId) {
        try {
          await booking.cancelReservation(reservationId, undefined, actorId);
        } catch (err) {
          return mapBookingError(err);
        }
      },
      // P5.3.3 : comptage des confirmations durables (source Booking seule).
      async countPaymentConfirmationsBySlot(args) {
        try {
          return await booking.countPaymentConfirmationsBySlot(args.slotId);
        } catch (err) {
          return mapBookingError(err);
        }
      },
      async ensureSessionSlot(args) {
        try {
          const existing = (await booking.listSlots({ providerId: args.providerId })).find(
            (s) =>
              s.resourceId === args.resourceId &&
              s.status !== "cancelled" &&
              s.startTime === args.startsAt &&
              s.endTime === args.endsAt,
          );
          if (existing) return { slotId: existing.id };
          const slot = await booking.createSlot(
            {
              providerId: args.providerId,
              serviceName: args.serviceName,
              startTime: args.startsAt,
              endTime: args.endsAt,
              timezone: args.timezone,
              capacity: args.capacity,
              location: args.serviceName,
              resourceId: args.resourceId,
            },
            { actorId: args.actorId },
          );
          return { slotId: slot.id };
        } catch (err) {
          return mapBookingError(err);
        }
      },
    };
    portCache.set(db, port);
  }
  return port;
}

export function createSessionEligibilityPort(db: DatabasePort): SessionEligibilityPort {
  let port = eligibilityCache.get(db);
  if (!port) {
    const avanza = createAvenzaWiredService(db);
    port = {
      async checkEligible({ sessionId, actorId }) {
        return avanza.checkSessionEligibility(sessionId, actorId);
      },
    };
    eligibilityCache.set(db, port);
  }
  return port;
}
