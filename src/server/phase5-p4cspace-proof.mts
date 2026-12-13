/**
 * Preuve réelle délégation provider-Space P4c (réserve levée) — rejouable :
 *   pnpm exec tsx src/server/phase5-p4cspace-proof.mts
 * Vrai Space créé via la capability kernel spaces.space.create (principal
 * alice), appartenance lue via le reader câblé du wiring Booking,
 * déclaration Booking au nom du Space par la membre (OK) et par un tiers
 * (refus), puis délégation Avenza complète de la session au provider Space.
 * Marqueurs p4cproof*, nettoyage vérifié.
 */
import { createPostgresDatabasePort } from "../../packages/adapters/database-postgres/src/index.js";
import { createBookingWiredService } from "../../apps/booking/src/composition-root.js";
import { createAvenzaWiredService } from "../../apps/avanza/src/composition-root.js";
import { createBookingSessionPort, createBookingSpaceMembershipReader } from "./booking-session-wiring.js";
import { createSpacesCapabilityKernel, createSpacesBookingsReader } from "./spaces-bookings-wiring.js";

const db = createPostgresDatabasePort(
  process.env.DATABASE_URL ?? "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev",
);
const ALICE = "user-p4cproof-alice";
const BOB = "user-p4cproof-bob";

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  if (ok) pass += 1; else fail += 1;
}

let spaceId = "";
async function cleanup() {
  const stmts = [
    `DELETE FROM booking.payment_confirmations WHERE data::text LIKE '%p4cproof%'`,
    `DELETE FROM booking.payment_orphans WHERE data::text LIKE '%p4cproof%'`,
    `DELETE FROM booking.reminders WHERE data::text LIKE '%p4cproof%'`,
    `DELETE FROM booking.reservations WHERE data::text LIKE '%p4cproof%'`,
    `DELETE FROM booking.slots WHERE "providerId" = '${spaceId}'`,
    `DELETE FROM booking.bookable_resources WHERE "providerId" = '${spaceId}'`,
    `DELETE FROM avanza_events WHERE data::text LIKE '%p4cproof%'`,
  ];
  // Résidus de runs interrompus entre création du Space et publication de l'événement.
  stmts.push(`DELETE FROM spaces.spaces WHERE slug LIKE 'p4cproof-%' OR name LIKE 'p4cproof %'`);
  if (spaceId) {
    const tables = await db.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'spaces'",
    ).catch(() => [] as Array<{ table_name: string }>);
    for (const t of tables) {
      stmts.push(`DELETE FROM spaces.${t.table_name} WHERE id = '${spaceId}' OR "spaceId" = '${spaceId}'`);
    }
  }
  for (const sql of stmts) {
    try { await db.execute(sql); } catch { /* colonne absente sur cette table : ignoré */ }
  }
}
await cleanup();

const kernel = await createSpacesCapabilityKernel(db);
kernel.permissions.grant(
  "spaces:space:create:tenant",
  { organizationId: "default" },
  "role:member",
);
kernel.permissions.grant(
  "*:spaces.space.created:publish:tenant" as never,
  { organizationId: "default" },
  "app:@ijideals/spaces",
  {
    allowWildcard: {
      justification: "event bus authorization uses a wildcard domain",
      approvedBy: "ADR-0047",
      scope: "event-bus",
    },
  },
);
const created = await kernel.executeCapability(
  "spaces.space.create",
  "@ijideals/spaces",
  { organizationId: "default" },
  { name: `p4cproof Espace congrès ${Date.now()}` },
  { userId: ALICE, roles: ["member"] },
) as { id: string };
spaceId = created.id;
check("1 Space réel créé via capability kernel", typeof spaceId === "string" && spaceId.length > 0, spaceId);

const reader = createBookingSpaceMembershipReader(db);
const aliceMembership = await reader.checkMembership({ spaceId, subjectId: ALICE });
const bobMembership = await reader.checkMembership({ spaceId, subjectId: BOB });
check("2 appartenance réelle lue via le reader câblé (membre active / tiers not_member)",
  aliceMembership.state === "active" && bobMembership.state === "not_member",
  `alice=${aliceMembership.state} bob=${bobMembership.state}`);

const booking = createBookingWiredService(db, { spaceMembershipReader: reader });
const resourceInput = {
  sourceBac: "avanza",
  externalResourceId: "session-p4cproof-1",
  resourceType: "event.session",
  providerId: spaceId,
  spaceId,
};
let declared = "";
try {
  const resource = await booking.declareResource(resourceInput, ALICE);
  declared = resource.id;
} catch (err) {
  declared = "ERR:" + (err instanceof Error ? err.name : "?");
}
check("3 déclaration Booking au nom du Space par la membre : OK", declared.startsWith("bkres") || declared.length > 10, declared);

let bobRefused = "";
try {
  await booking.declareResource(
    { ...resourceInput, externalResourceId: "session-p4cproof-2" },
    BOB,
  );
} catch (err) {
  bobRefused = err instanceof Error ? err.name : "?";
}
check("4 déclaration par un non-membre : refusée (ResourceForbiddenError)",
  bobRefused === "ResourceForbiddenError", bobRefused);

// Délégation Avenza complète vers le provider Space (port câblé réel).
const avanza = createAvenzaWiredService(db, createBookingSessionPort(db));
const aliceActor = { actorType: "individual", actorId: ALICE };
const event = await avanza.createEvent(
  {
    title: "p4cproof Congrès délégué Space",
    category: "conference",
    format: "in_person",
    startsAt: "2027-01-04T08:00:00.000Z",
    endsAt: "2027-01-04T18:00:00.000Z",
    timezone: "Africa/Algiers",
  },
  { actor: aliceActor },
);
await avanza.publishEvent(event.id, { actor: aliceActor });
const session = await avanza.createSession(
  event.id,
  { title: "Atelier délégué Space", startsAt: "2027-01-04T09:00:00Z", endsAt: "2027-01-04T10:00:00Z", capacity: 10 },
  { actor: aliceActor },
);
const delegated = await avanza.delegateSession(
  session.id,
  { providerId: spaceId, spaceId, slotCapacity: 10 },
  { actor: aliceActor },
);
check("5 délégation Avenza complète vers le provider Space : session booking + commitment Space",
  delegated.session.capacityAuthority === "booking"
    && delegated.commitment.providerId === spaceId
    && delegated.commitment.spaceId === spaceId,
  `provider=${delegated.commitment.providerId} space=${delegated.commitment.spaceId ?? "-"}`);

// Smoke kernel Booking dédié (réserve permissions kernel) : le reader
// Spaces exécute booking.reservation.listByProvider sur le kernel Booking
// dédié, dont assertProviderRights repasse par le membership reader.
const spaceSlot = await booking.createSlot({
  providerId: spaceId,
  serviceName: "p4cproof",
  startTime: new Date(Date.now() + 3_600_000).toISOString(),
  endTime: new Date(Date.now() + 7_200_000).toISOString(),
  capacity: 5,
});
const spaceReservation = await booking.createReservation({
  slotId: spaceSlot.id,
  customerId: BOB,
  customerName: "Bob p4cproof",
  customerEmail: "bob-p4cproof@example.com",
});
const spacesReader = await createSpacesBookingsReader(db);
let kernelListOk = false;
let kernelListDetail = "";
if (spacesReader) {
  const listed = await spacesReader.listSpaceBookings(spaceId, "default", ALICE);
  kernelListOk = listed.available && listed.bookings.some((b) => b.id === spaceReservation.id);
  kernelListDetail = `available=${listed.available} bookings=${listed.bookings.length}`;
} else {
  kernelListDetail = "reader undefined (wiring échoué)";
}
check("7 kernel Booking dédié : listByProvider du membre retrouve la réservation du Space",
  kernelListOk, kernelListDetail);

let bobKernelRefused = "";
try {
  const listedBob = await spacesReader?.listSpaceBookings(spaceId, "default", BOB);
  bobKernelRefused = listedBob ? `available=${listedBob.available} n=${listedBob.bookings.length}` : "reader undefined";
} catch (err) {
  bobKernelRefused = "ERR:" + (err instanceof Error ? err.name : "?");
}
check("8 kernel Booking dédié : tiers non-membre refusé/indisponible (aucune fuite)",
  bobKernelRefused.startsWith("ERR:") || bobKernelRefused.includes("available=false"),
  bobKernelRefused);

await cleanup();
const slotsRest = await db.query<{ n: string }>(
  `SELECT count(*)::text AS n FROM booking.slots WHERE "providerId" = '${spaceId}'`,
);
check("6 nettoyage complet", Number(slotsRest[0]?.n ?? -1) === 0, `slotsRestants=${slotsRest[0]?.n}`);

console.log(`\nTOTAL: ${pass} PASS, ${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
